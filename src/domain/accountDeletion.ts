/**
 * Erases everything belonging to one account. Used for "退会したい / 消して
 * ほしい" — the records are work history (employers, project names, what the
 * person actually did), so leaving no way to remove them isn't acceptable
 * once other people use this.
 *
 * D1 enforces foreign keys and offers no way to defer them (see migration
 * 0006), so the order below matters: every reference has to be broken or
 * removed before its target row goes. Children first, then the pointers
 * users/sessions hold into projects, then the parents.
 */
export async function deleteAccount(db: D1Database, userId: string): Promise<void> {
  // db.batch runs every statement in one atomic transaction, so a failure
  // partway through leaves nothing changed instead of a half-deleted account.
  await db.batch([
    // Another account may be *viewing* this one (the demo switch). Deleting
    // the target while that pointer stands would violate the FK, so clear
    // it first.
    db.prepare("UPDATE users SET view_as_user_id = NULL WHERE view_as_user_id = ?").bind(userId),

    // Drop the pointers into projects before the projects themselves.
    db.prepare("UPDATE users SET current_main_project_id = NULL WHERE line_user_id = ?").bind(userId),
    db.prepare("UPDATE sessions SET main_project_snapshot_id = NULL WHERE user_id = ?").bind(userId),

    db.prepare("DELETE FROM entries WHERE user_id = ?").bind(userId),
    db
      .prepare("DELETE FROM conversation_turns WHERE session_id IN (SELECT id FROM sessions WHERE user_id = ?)")
      .bind(userId),
    db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM projects WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM profiles WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM users WHERE line_user_id = ?").bind(userId),
  ]);
}
