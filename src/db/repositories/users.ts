import type { PendingAction, UserRow } from "../../types";

export async function getUser(db: D1Database, lineUserId: string): Promise<UserRow | null> {
  const row = await db
    .prepare("SELECT * FROM users WHERE line_user_id = ?")
    .bind(lineUserId)
    .first<UserRow>();
  return row ?? null;
}

export async function createUser(db: D1Database, lineUserId: string): Promise<UserRow> {
  // OR IGNORE: two webhook events for the same brand-new user (e.g. the
  // follow event and their first message) can call this concurrently. Without
  // it, the losing INSERT throws a PRIMARY KEY violation instead of just
  // converging on the row the other request created.
  await db
    .prepare(
      "INSERT OR IGNORE INTO users (line_user_id, pending_action) VALUES (?, 'awaiting_profile_name')"
    )
    .bind(lineUserId)
    .run();
  const user = await getUser(db, lineUserId);
  if (!user) throw new Error("failed to create user");
  return user;
}

export async function getOrCreateUser(db: D1Database, lineUserId: string): Promise<UserRow> {
  const existing = await getUser(db, lineUserId);
  if (existing) return existing;
  return createUser(db, lineUserId);
}

export function setPendingActionStatement(
  db: D1Database,
  lineUserId: string,
  pendingAction: PendingAction
): D1PreparedStatement {
  return db
    .prepare(
      "UPDATE users SET pending_action = ?, updated_at = datetime('now') WHERE line_user_id = ?"
    )
    .bind(pendingAction, lineUserId);
}

/** Throws if lineUserId names no row, e.g. a race with account deletion —
 * otherwise the caller's assumption that the update took effect goes
 * unnoticed instead of surfacing through the usual error-handling paths. */
function assertChanged(result: D1Response, lineUserId: string, fn: string): void {
  if ((result.meta.changes ?? 0) === 0) {
    throw new Error(`${fn}: no such user ${lineUserId}`);
  }
}

export async function setPendingAction(
  db: D1Database,
  lineUserId: string,
  pendingAction: PendingAction
): Promise<void> {
  const result = await setPendingActionStatement(db, lineUserId, pendingAction).run();
  assertChanged(result, lineUserId, "setPendingAction");
}

export async function setCurrentMainProject(
  db: D1Database,
  lineUserId: string,
  projectId: number
): Promise<void> {
  const result = await db
    .prepare(
      "UPDATE users SET current_main_project_id = ?, updated_at = datetime('now') WHERE line_user_id = ?"
    )
    .bind(projectId, lineUserId)
    .run();
  assertChanged(result, lineUserId, "setCurrentMainProject");
}

/**
 * Follows/unfollows flip this. listActiveUsers only returns 'active' users,
 * so a blocked user stops receiving the weekly push instead of the cron
 * retrying a send LINE will always reject.
 */
export async function setUserStatus(
  db: D1Database,
  lineUserId: string,
  status: UserRow["status"]
): Promise<void> {
  const result = await db
    .prepare("UPDATE users SET status = ?, updated_at = datetime('now') WHERE line_user_id = ?")
    .bind(status, lineUserId)
    .run();
  assertChanged(result, lineUserId, "setUserStatus");
}

/**
 * Excludes 'DEMO_'-prefixed accounts (same convention scripts/viewAs.mjs
 * uses to find the real owner): a demo line_user_id isn't a real LINE user,
 * so the weekly reminder's push fails LINE's 'to' validation every time.
 * Unlike excluding whatever a view_as_user_id currently points at, this
 * holds regardless of which account the web app is currently previewing.
 */
export async function listActiveUsers(db: D1Database): Promise<UserRow[]> {
  const { results } = await db
    .prepare("SELECT * FROM users WHERE status = 'active' AND line_user_id NOT LIKE 'DEMO_%'")
    .all<UserRow>();
  return results;
}
