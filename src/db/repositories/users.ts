import type { PendingAction, UserRow } from "../../types";

export async function getUser(db: D1Database, lineUserId: string): Promise<UserRow | null> {
  const row = await db
    .prepare("SELECT * FROM users WHERE line_user_id = ?")
    .bind(lineUserId)
    .first<UserRow>();
  return row ?? null;
}

export async function createUser(db: D1Database, lineUserId: string): Promise<UserRow> {
  await db
    .prepare(
      "INSERT INTO users (line_user_id, pending_action) VALUES (?, 'awaiting_profile_name')"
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

export async function setPendingAction(
  db: D1Database,
  lineUserId: string,
  pendingAction: PendingAction
): Promise<void> {
  await db
    .prepare(
      "UPDATE users SET pending_action = ?, updated_at = datetime('now') WHERE line_user_id = ?"
    )
    .bind(pendingAction, lineUserId)
    .run();
}

export async function setCurrentMainProject(
  db: D1Database,
  lineUserId: string,
  projectId: number
): Promise<void> {
  await db
    .prepare(
      "UPDATE users SET current_main_project_id = ?, updated_at = datetime('now') WHERE line_user_id = ?"
    )
    .bind(projectId, lineUserId)
    .run();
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
  await db
    .prepare("UPDATE users SET status = ?, updated_at = datetime('now') WHERE line_user_id = ?")
    .bind(status, lineUserId)
    .run();
}

/**
 * Excludes any account another user's view_as_user_id points at (e.g.
 * DEMO_showcase): its line_user_id isn't a real LINE user, so the weekly
 * reminder's push fails LINE's 'to' validation every time.
 */
export async function listActiveUsers(db: D1Database): Promise<UserRow[]> {
  const { results } = await db
    .prepare(
      `SELECT * FROM users
       WHERE status = 'active'
         AND line_user_id NOT IN (
           SELECT view_as_user_id FROM users WHERE view_as_user_id IS NOT NULL
         )`
    )
    .all<UserRow>();
  return results;
}
