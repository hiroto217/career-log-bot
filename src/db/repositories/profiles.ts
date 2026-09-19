import type { ProfileRow } from "../../types";

export function upsertProfileNameStatement(
  db: D1Database,
  lineUserId: string,
  displayName: string
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO profiles (user_id, display_name) VALUES (?, ?)
       ON CONFLICT (user_id) DO UPDATE SET display_name = excluded.display_name, updated_at = datetime('now')`
    )
    .bind(lineUserId, displayName);
}

export async function upsertProfileName(
  db: D1Database,
  lineUserId: string,
  displayName: string
): Promise<void> {
  await upsertProfileNameStatement(db, lineUserId, displayName).run();
}

export async function getProfileName(db: D1Database, lineUserId: string): Promise<string | null> {
  const row = await db
    .prepare("SELECT display_name FROM profiles WHERE user_id = ?")
    .bind(lineUserId)
    .first<{ display_name: string | null }>();
  return row?.display_name ?? null;
}

/** Defensive no-op insert: a web-only user may not have a profiles row yet
 * (e.g. LINE onboarding's name step was never completed). */
export async function ensureProfileRow(db: D1Database, userId: string): Promise<void> {
  await db
    .prepare("INSERT INTO profiles (user_id) VALUES (?) ON CONFLICT (user_id) DO NOTHING")
    .bind(userId)
    .run();
}

export async function getProfile(db: D1Database, userId: string): Promise<ProfileRow | null> {
  const row = await db
    .prepare(
      `SELECT user_id, display_name, career_summary, skills_summary, self_pr,
              education, certifications, company_name, updated_at
       FROM profiles WHERE user_id = ?`
    )
    .bind(userId)
    .first<ProfileRow>();
  return row ?? null;
}

export interface ProfileEditableFields {
  career_summary?: string | null;
  skills_summary?: string | null;
  self_pr?: string | null;
  education?: string | null;
  certifications?: string | null;
  company_name?: string | null;
}

export async function updateProfileFields(
  db: D1Database,
  userId: string,
  fields: ProfileEditableFields
): Promise<ProfileRow> {
  await ensureProfileRow(db, userId);

  const sets: string[] = [];
  const values: unknown[] = [];
  for (const [key, value] of Object.entries(fields)) {
    sets.push(`${key} = ?`);
    values.push(value);
  }
  if (sets.length > 0) {
    sets.push("updated_at = datetime('now')");
    values.push(userId);
    await db
      .prepare(`UPDATE profiles SET ${sets.join(", ")} WHERE user_id = ?`)
      .bind(...values)
      .run();
  }

  const row = await getProfile(db, userId);
  if (!row) throw new Error("profile row missing after update");
  return row;
}
