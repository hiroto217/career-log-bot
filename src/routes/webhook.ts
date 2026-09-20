import type { Env } from "../types";
import { verifyLineSignature } from "../line/signature";
import {
  getWebhookEventId,
  isFollowEvent,
  isFromUser,
  isMessageEvent,
  isTextMessageEvent,
  isUnfollowEvent,
  type LineWebhookBody,
} from "../line/types";
import { replyText, replyUriButton } from "../line/client";
import { getClaudeClient } from "../ai/claude";
import { getOrCreateUser, setUserStatus } from "../db/repositories/users";
import { handlePendingAction, ONBOARDING_PROMPT, PROFILE_UPDATE_PROMPT } from "../domain/onboarding";
import { dispatchMessage, isDashboardRequest } from "../domain/commands";
import { notifyError } from "../domain/errorNotifier";

async function markProcessedOnce(db: D1Database, eventId: string): Promise<boolean> {
  const result = await db
    .prepare("INSERT OR IGNORE INTO processed_webhook_events (event_id) VALUES (?)")
    .bind(eventId)
    .run();
  return (result.meta.changes ?? 0) > 0;
}

/**
 * The event is marked processed *before* the work runs, so a LINE retry
 * can't double-charge Claude calls or double-reply. That means a failed
 * event would otherwise stay marked and be skipped forever — releasing the
 * marker lets LINE's own retry genuinely re-run it.
 */
async function releaseProcessedMark(db: D1Database, eventId: string): Promise<void> {
  await db.prepare("DELETE FROM processed_webhook_events WHERE event_id = ?").bind(eventId).run();
}

const FAILURE_REPLY =
  "うまく処理できませんでした。お手数ですが、少し時間をおいてもう一度お試しください。";

/** Best-effort apology so a failure is never silent on the user's side. The
 * reply token may already be spent or expired, hence the inner catch. */
async function replyFailure(event: unknown, env: Env): Promise<void> {
  const replyToken = (event as { replyToken?: string }).replyToken;
  if (!replyToken) return;
  try {
    await replyText(env.LINE_CHANNEL_ACCESS_TOKEN, replyToken, [FAILURE_REPLY]);
  } catch (error) {
    console.error("failed to send the failure notice:", error);
  }
}

/**
 * Does the actual work (DB writes, Claude calls, LINE replies) after the
 * webhook HTTP response has already been sent. LINE's webhook connection
 * times out after only a couple of seconds — far too short for a chain of
 * Claude calls — so this must run via ctx.waitUntil(), never inline in the
 * request/response cycle.
 */
async function processEvents(body: LineWebhookBody, env: Env): Promise<void> {
  const client = getClaudeClient(env);

  for (const event of body.events ?? []) {
    const eventId = getWebhookEventId(event);
    if (!eventId) continue;
    const isNew = await markProcessedOnce(env.DB, eventId);
    if (!isNew) continue;

    try {
      await handleEvent(event, env, client);
    } catch (error) {
      // A single bad event must not abandon the rest of the batch, and the
      // user must not be left waiting on a reply that never comes.
      await notifyError(env, `LINEイベント処理 (${eventId})`, error);
      await releaseProcessedMark(env.DB, eventId);
      await replyFailure(event, env);
    }
  }
}

export async function handleEvent(
  event: LineWebhookBody["events"][number],
  env: Env,
  client: ReturnType<typeof getClaudeClient>
): Promise<void> {
  // Blocked, or the chat was deleted. Nothing can be sent back (there's no
  // replyToken); just stop the weekly push so the cron isn't retrying a send
  // LINE will reject every week from here on.
  if (isUnfollowEvent(event) && isFromUser(event.source)) {
    await setUserStatus(env.DB, event.source.userId, "blocked");
    return;
  }

  if (isFollowEvent(event) && isFromUser(event.source)) {
    const user = await getOrCreateUser(env.DB, event.source.userId);
    // Re-following after a block has to undo it, or the weekly reminder
    // would stay silent forever.
    if (user.status !== "active") await setUserStatus(env.DB, event.source.userId, "active");
    if (user.pending_action === "awaiting_profile_name") {
      await replyText(env.LINE_CHANNEL_ACCESS_TOKEN, event.replyToken, [ONBOARDING_PROMPT]);
    } else if (user.pending_action === "awaiting_profile_name_update") {
      await replyText(env.LINE_CHANNEL_ACCESS_TOKEN, event.replyToken, [PROFILE_UPDATE_PROMPT]);
    }
    return;
  }

  if (isMessageEvent(event) && isTextMessageEvent(event) && isFromUser(event.source)) {
    const user = await getOrCreateUser(env.DB, event.source.userId);
    const text = event.message.text;

    // Checked before pending_action so a dashboard request typed mid-
    // onboarding/name-update isn't swallowed as the answer to that prompt.
    if (isDashboardRequest(text)) {
      // A button, not the raw URL as text — https://liff.line.me/<id> is
      // how LINE recognizes a LIFF launch (silent auto-login), but nobody
      // needs to actually see that string.
      await replyUriButton(
        env.LINE_CHANNEL_ACCESS_TOKEN,
        event.replyToken,
        "こちらから記録の確認・編集ができます",
        "マイページを開く",
        env.LIFF_URL
      );
      return;
    }

    if (user.pending_action) {
      const reply = await handlePendingAction(env.DB, user.line_user_id, user.pending_action, text);
      await replyText(env.LINE_CHANNEL_ACCESS_TOKEN, event.replyToken, [reply]);
      return;
    }

    const replies = await dispatchMessage(env.DB, client, user, text, env.LIFF_URL);
    await replyText(env.LINE_CHANNEL_ACCESS_TOKEN, event.replyToken, replies);
  }
}

export async function handleLineWebhook(
  request: Request,
  env: Env,
  ctx: ExecutionContext
): Promise<Response> {
  const rawBody = await request.text();
  const signature = request.headers.get("X-Line-Signature");
  const valid = await verifyLineSignature(rawBody, signature, env.LINE_CHANNEL_SECRET);
  if (!valid) {
    return new Response("invalid signature", { status: 401 });
  }

  let body: LineWebhookBody;
  try {
    body = JSON.parse(rawBody) as LineWebhookBody;
  } catch (error) {
    // The signature already checked out, so this is a malformed payload
    // rather than an attack — answer 400 instead of throwing a 500.
    console.error("failed to parse the LINE webhook body:", error);
    return new Response("invalid body", { status: 400 });
  }

  // Ack immediately; LINE's own webhook timeout is only a couple of seconds,
  // shorter than a chain of Claude calls can reliably complete in.
  ctx.waitUntil(processEvents(body, env));

  return new Response("ok", { status: 200 });
}
