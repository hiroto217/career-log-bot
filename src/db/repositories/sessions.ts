import type {
  ConversationTurnRow,
  SessionPhase,
  SessionRow,
  SessionStatus,
  SessionTrigger,
  TurnRole,
} from "../../types";
import { SESSION_STALE_HOURS } from "../../config";

/** Most recent Friday-reminder session for a user, if any (used to build "last week" context). */
export async function getLatestFridaySession(
  db: D1Database,
  userId: string
): Promise<SessionRow | null> {
  const row = await db
    .prepare(
      `SELECT * FROM sessions WHERE user_id = ? AND trigger = 'friday_reminder'
       ORDER BY id DESC LIMIT 1`
    )
    .bind(userId)
    .first<SessionRow>();
  return row ?? null;
}

export async function getLatestOpenSession(
  db: D1Database,
  userId: string
): Promise<SessionRow | null> {
  const row = await db
    .prepare(
      `SELECT * FROM sessions
       WHERE user_id = ? AND status IN ('active','awaiting_confirmation')
       ORDER BY id DESC LIMIT 1`
    )
    .bind(userId)
    .first<SessionRow>();
  return row ?? null;
}

async function getLastTurnAt(db: D1Database, sessionId: number): Promise<string | null> {
  const row = await db
    .prepare(
      "SELECT created_at FROM conversation_turns WHERE session_id = ? ORDER BY id DESC LIMIT 1"
    )
    .bind(sessionId)
    .first<{ created_at: string }>();
  return row?.created_at ?? null;
}

/**
 * Lazily resolves staleness: if the user's latest open session has gone quiet
 * longer than SESSION_STALE_HOURS, mark it abandoned and return null so the
 * caller starts fresh. No scheduled sweep exists — see plan §5.5.
 */
export async function resolveOpenSession(
  db: D1Database,
  userId: string
): Promise<SessionRow | null> {
  const session = await getLatestOpenSession(db, userId);
  if (!session) return null;

  const lastTurnAt = (await getLastTurnAt(db, session.id)) ?? session.created_at;
  // D1's datetime('now') yields "YYYY-MM-DD HH:MM:SS" (UTC, no offset marker).
  const ageMs = Date.now() - new Date(`${lastTurnAt.replace(" ", "T")}Z`).getTime();
  const staleMs = SESSION_STALE_HOURS * 60 * 60 * 1000;

  if (ageMs > staleMs) {
    await setSessionStatus(db, session.id, "abandoned");
    return null;
  }
  return session;
}

export async function createSession(
  db: D1Database,
  userId: string,
  trigger: SessionTrigger,
  phase: SessionPhase,
  mainProjectSnapshotId: number | null,
  turnCount = 0
): Promise<SessionRow> {
  const result = await db
    .prepare(
      `INSERT INTO sessions (user_id, trigger, phase, turn_count, main_project_snapshot_id)
       VALUES (?, ?, ?, ?, ?)`
    )
    .bind(userId, trigger, phase, turnCount, mainProjectSnapshotId)
    .run();
  const id = result.meta.last_row_id as number;
  const row = await db.prepare("SELECT * FROM sessions WHERE id = ?").bind(id).first<SessionRow>();
  if (!row) throw new Error("failed to create session");
  return row;
}

export async function updateSessionProgress(
  db: D1Database,
  sessionId: number,
  fields: Partial<Pick<SessionRow, "phase" | "opening_index" | "turn_count" | "status">>
): Promise<void> {
  const sets: string[] = [];
  const values: unknown[] = [];
  for (const [key, value] of Object.entries(fields)) {
    sets.push(`${key} = ?`);
    values.push(value);
  }
  if (sets.length === 0) return;
  sets.push("updated_at = datetime('now')");
  values.push(sessionId);
  await db
    .prepare(`UPDATE sessions SET ${sets.join(", ")} WHERE id = ?`)
    .bind(...values)
    .run();
}

export async function setSessionStatus(
  db: D1Database,
  sessionId: number,
  status: SessionStatus
): Promise<void> {
  await updateSessionProgress(db, sessionId, { status });
}

export async function appendTurn(
  db: D1Database,
  sessionId: number,
  turnNumber: number,
  role: TurnRole,
  message: string
): Promise<void> {
  await db
    .prepare(
      "INSERT INTO conversation_turns (session_id, turn_number, role, message) VALUES (?, ?, ?, ?)"
    )
    .bind(sessionId, turnNumber, role, message)
    .run();
}

export async function listTurns(
  db: D1Database,
  sessionId: number
): Promise<ConversationTurnRow[]> {
  const { results } = await db
    .prepare("SELECT * FROM conversation_turns WHERE session_id = ? ORDER BY id ASC")
    .bind(sessionId)
    .all<ConversationTurnRow>();
  return results;
}
