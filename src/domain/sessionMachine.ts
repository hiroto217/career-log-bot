import type Anthropic from "@anthropic-ai/sdk";
import { END_WORDS, OPENING_QUESTIONS, TURN_CAP } from "../config";
import { classifyAffirmative } from "../ai/prompts/classify";
import { decideFollowupOrConfirm } from "../ai/prompts/interview";
import { extractEntries } from "../ai/prompts/extract";
import { summarizeLastWeek } from "../ai/prompts/summarize";
import {
  appendTurn,
  createSession,
  getLatestFridaySession,
  listTurns,
  resolveOpenSession,
  setSessionStatus,
  updateSessionProgress,
} from "../db/repositories/sessions";
import { buildEntryStatements, listEntriesSince } from "../db/repositories/entries";
import { getProjectById } from "../db/repositories/projects";
import { resolveProjectRef } from "./projects";
import type { ConversationTurnRow, ExtractedEntry, SessionRow } from "../types";

export function isEndWord(message: string): boolean {
  const trimmed = message.trim();
  return END_WORDS.some((w) => trimmed === w || trimmed.startsWith(w));
}

function transcriptOf(turns: ConversationTurnRow[]): string {
  return turns.map((t) => `${t.role === "bot" ? "Bot" : "User"}: ${t.message}`).join("\n");
}

function formatExtractedBullets(entries: ExtractedEntry[]): string {
  return entries
    .map((e) => `・${e.task_summary}${e.technologies.length ? `（${e.technologies.join(", ")}）` : ""}`)
    .join("\n");
}

interface Transition {
  phase: "opening" | "followup" | "confirm";
  openingIndex: number;
  message: string;
}

/**
 * Pure decision step for "what does the bot say next", given the turn count
 * just reached and the transcript including the latest user message. Shared
 * by both the in-session continuation path and the ad-hoc session bootstrap
 * (plan §5.1 / §5.2) so opening-question logic only ever fires when the
 * session is actually in the 'opening' phase — ad-hoc sessions start in
 * 'followup' and never see it.
 *
 * When this returns phase 'confirm', the `message` here is just a
 * placeholder — callers always replace it with buildConfirmPreview()'s
 * actual extracted-content summary before persisting/sending, regardless of
 * which of the three routes (AI-decided, end word, turn cap) got here.
 */
async function decideTransition(
  client: Anthropic,
  currentPhase: SessionRow["phase"],
  turnCount: number,
  transcript: string
): Promise<Transition> {
  if (currentPhase === "opening" && turnCount < OPENING_QUESTIONS.length) {
    return { phase: "opening", openingIndex: turnCount, message: OPENING_QUESTIONS[turnCount]! };
  }
  if (turnCount >= TURN_CAP) {
    return { phase: "confirm", openingIndex: turnCount, message: "" };
  }
  const decision = await decideFollowupOrConfirm(client, transcript, TURN_CAP - turnCount);
  return { phase: decision.action === "confirm" ? "confirm" : "followup", openingIndex: turnCount, message: decision.message };
}

/**
 * Builds the "here's what I'm about to record — is this right?" preview
 * shown whenever the session reaches confirm phase, so the user can correct
 * it before anything is saved (rather than only confirming a generic "end
 * here?" question with no visibility into the actual extracted content).
 */
async function buildConfirmPreview(db: D1Database, client: Anthropic, session: SessionRow): Promise<string> {
  const transcript = transcriptOf(await listTurns(db, session.id));
  const mainProjectSnapshot = session.main_project_snapshot_id
    ? await getProjectById(db, session.main_project_snapshot_id)
    : null;

  const extracted = await extractEntries(client, transcript, mainProjectSnapshot?.name ?? null, session.created_at);

  if (extracted.length === 0) {
    return "今回の内容から記録できる項目が見つかりませんでした。このまま終了してよいですか？（「はい」で終了、追加で話したいことがあれば教えてください）";
  }

  return `以下の内容で記録します。よろしいですか？\n${formatExtractedBullets(extracted)}\n\n問題なければ「はい」とお答えください。修正したい点があれば、そのまま教えてください。`;
}

async function finalizeSession(
  db: D1Database,
  client: Anthropic,
  session: SessionRow,
  userId: string
): Promise<string> {
  const turns = await listTurns(db, session.id);
  const transcript = transcriptOf(turns);
  const mainProjectSnapshot = session.main_project_snapshot_id
    ? await getProjectById(db, session.main_project_snapshot_id)
    : null;

  const extracted = await extractEntries(
    client,
    transcript,
    mainProjectSnapshot?.name ?? null,
    session.created_at
  );

  if (extracted.length === 0) {
    await setSessionStatus(db, session.id, "completed");
    return "今回は記録できる内容が見つかりませんでした。また次回お聞きします、ありがとうございました。";
  }

  const resolved = await Promise.all(
    extracted.map(async (entry) => ({
      projectId: (await resolveProjectRef(db, userId, entry.project, mainProjectSnapshot)).id,
      entry,
    }))
  );

  const entryStatements = buildEntryStatements(db, userId, session.id, session.trigger, resolved);
  const statusStatement = db
    .prepare("UPDATE sessions SET status = 'completed', updated_at = datetime('now') WHERE id = ?")
    .bind(session.id);
  await db.batch([...entryStatements, statusStatement]);

  return `記録しました。お疲れさまでした。\n${formatExtractedBullets(extracted)}`;
}

async function persistTransition(
  db: D1Database,
  session: SessionRow,
  turnCount: number,
  transition: Transition
): Promise<void> {
  await appendTurn(db, session.id, turnCount + 1, "bot", transition.message);
  await updateSessionProgress(db, session.id, {
    phase: transition.phase,
    opening_index: transition.openingIndex,
    turn_count: turnCount,
    status: transition.phase === "confirm" ? "awaiting_confirmation" : "active",
  });
}

/**
 * Starts a Friday-reminder session and returns the opening message to push.
 * When there's a previous week to recap, prefixes the fixed opening question
 * with a short AI-written "先週は〇〇のようなタスクを実施しました。" recap
 * built from entries recorded since the last Friday session.
 */
export async function startFridaySession(
  db: D1Database,
  client: Anthropic,
  userId: string,
  mainProjectSnapshotId: number | null
): Promise<string> {
  const previousFriday = await getLatestFridaySession(db, userId);
  let recap = "";
  if (previousFriday) {
    const lastWeekEntries = await listEntriesSince(db, userId, previousFriday.created_at);
    recap = await summarizeLastWeek(client, lastWeekEntries);
  }

  const session = await createSession(db, userId, "friday_reminder", "opening", mainProjectSnapshotId, 0);
  const opening = recap ? `${recap}\n${OPENING_QUESTIONS[0]!}` : OPENING_QUESTIONS[0]!;
  await appendTurn(db, session.id, 0, "bot", opening);
  return opening;
}

/** Continues an existing active/awaiting_confirmation session with a new user message. */
async function advanceSession(
  db: D1Database,
  client: Anthropic,
  userId: string,
  session: SessionRow,
  message: string
): Promise<string> {
  if (session.status === "awaiting_confirmation") {
    const transcriptSoFar = transcriptOf(await listTurns(db, session.id));
    const isAffirmative = await classifyAffirmative(client, transcriptSoFar, message);
    if (isAffirmative) {
      return finalizeSession(db, client, session, userId);
    }

    // Not a plain "yes" — treat as a correction and loop back into confirm,
    // still bounded by the same TURN_CAP as the rest of the interview so
    // this can never run indefinitely.
    const turnCount = session.turn_count + 1;
    await appendTurn(db, session.id, turnCount, "user", message);

    if (turnCount >= TURN_CAP) {
      return finalizeSession(db, client, session, userId);
    }

    const previewMessage = await buildConfirmPreview(db, client, session);
    await persistTransition(db, session, turnCount, {
      phase: "confirm",
      openingIndex: turnCount,
      message: previewMessage,
    });
    return previewMessage;
  }

  if (isEndWord(message)) {
    const turnCount = session.turn_count + 1;
    await appendTurn(db, session.id, turnCount, "user", message);
    const previewMessage = await buildConfirmPreview(db, client, session);
    await persistTransition(db, session, turnCount, {
      phase: "confirm",
      openingIndex: turnCount,
      message: previewMessage,
    });
    return previewMessage;
  }

  const turnCount = session.turn_count + 1;
  await appendTurn(db, session.id, turnCount, "user", message);
  const transcript = transcriptOf(await listTurns(db, session.id));
  const transition = await decideTransition(client, session.phase, turnCount, transcript);
  if (transition.phase === "confirm") {
    transition.message = await buildConfirmPreview(db, client, session);
  }
  await persistTransition(db, session, turnCount, transition);
  return transition.message;
}

/** Bootstraps an ad-hoc session from a user's unprompted message (plan §5.2). */
async function startAdhocSession(
  db: D1Database,
  client: Anthropic,
  userId: string,
  mainProjectSnapshotId: number | null,
  message: string
): Promise<string> {
  const session = await createSession(db, userId, "adhoc", "followup", mainProjectSnapshotId, 1);
  await appendTurn(db, session.id, 1, "user", message);

  if (isEndWord(message)) {
    const previewMessage = await buildConfirmPreview(db, client, session);
    await persistTransition(db, session, 1, { phase: "confirm", openingIndex: 1, message: previewMessage });
    return previewMessage;
  }

  const transcript = transcriptOf(await listTurns(db, session.id));
  const transition = await decideTransition(client, session.phase, 1, transcript);
  if (transition.phase === "confirm") {
    transition.message = await buildConfirmPreview(db, client, session);
  }
  await persistTransition(db, session, 1, transition);
  return transition.message;
}

/**
 * Entry point for intent=continue_conversation: resolves whether the user
 * has an open (non-stale) session and dispatches accordingly (plan §6).
 */
export async function handleContinueConversation(
  db: D1Database,
  client: Anthropic,
  userId: string,
  currentMainProjectId: number | null,
  message: string
): Promise<string> {
  const openSession = await resolveOpenSession(db, userId);
  if (openSession) {
    return advanceSession(db, client, userId, openSession, message);
  }
  return startAdhocSession(db, client, userId, currentMainProjectId, message);
}
