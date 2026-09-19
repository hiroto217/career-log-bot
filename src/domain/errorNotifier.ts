import type { Env } from "../types";
import { pushText } from "../line/client";

/**
 * Most a systematic failure can cost in LINE pushes per hour. The free plan
 * allows 200 push messages a month, so an unthrottled alert on every failed
 * webhook event could drain a month's quota in minutes — every error is
 * still recorded, only the pushes are capped.
 */
const MAX_PUSHES_PER_HOUR = 3;

/** Keeps a stack trace from blowing past LINE's message length limit. */
const MAX_DETAIL_CHARS = 700;

function describe(error: unknown): string {
  if (error instanceof Error) {
    return `${error.name}: ${error.message}`.slice(0, MAX_DETAIL_CHARS);
  }
  return String(error).slice(0, MAX_DETAIL_CHARS);
}

async function pushedInLastHour(db: D1Database): Promise<number> {
  const row = await db
    .prepare(
      "SELECT COUNT(*) AS n FROM error_notifications WHERE notified = 1 AND created_at >= datetime('now', '-1 hour')"
    )
    .first<{ n: number }>();
  return row?.n ?? 0;
}

/**
 * Records a background failure and, unless the hourly push cap is already
 * spent, tells the operator over LINE.
 *
 * Never throws: this runs inside the catch blocks that keep the weekly
 * reminder and the webhook alive, so a failure to report a failure must not
 * become a second failure.
 */
export async function notifyError(env: Env, context: string, error: unknown): Promise<void> {
  const detail = describe(error);
  console.error(`[${context}]`, error);

  try {
    const shouldPush = Boolean(env.ADMIN_LINE_USER_ID) && (await pushedInLastHour(env.DB)) < MAX_PUSHES_PER_HOUR;

    await env.DB.prepare(
      "INSERT INTO error_notifications (context, message, notified) VALUES (?, ?, ?)"
    )
      .bind(context, detail, shouldPush ? 1 : 0)
      .run();

    if (!shouldPush) return;

    await pushText(env.LINE_CHANNEL_ACCESS_TOKEN, env.ADMIN_LINE_USER_ID!, [
      `⚠️ キャリログでエラーが発生しました\n\n発生箇所: ${context}\n${detail}`,
    ]);
  } catch (reportingError) {
    // Reporting is best-effort by design — the caller is already handling a
    // failure and must not be derailed by this one.
    console.error("failed to report an error:", reportingError);
  }
}
