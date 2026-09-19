import type { EntryRow, EntrySource, ExtractedEntry, ProjectKind, SessionTrigger } from "../../types";

export interface EntryEditableFields {
  project_id?: number;
  period_start?: string | null;
  period_end?: string | null;
  role?: string | null;
  technologies?: string[];
  task_summary?: string;
  achievements?: string | null;
  process?: string | null;
  include_in_document?: boolean;
}

export interface EntryToInsert {
  projectId: number;
  entry: ExtractedEntry;
}

export function buildEntryStatements(
  db: D1Database,
  userId: string,
  sessionId: number,
  source: SessionTrigger,
  entries: EntryToInsert[]
): D1PreparedStatement[] {
  return entries.map(({ projectId, entry }) =>
    db
      .prepare(
        `INSERT INTO entries
           (user_id, session_id, project_id, period_start, period_end, role, technologies, task_summary, achievements, process, source)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        userId,
        sessionId,
        projectId,
        entry.period_start,
        entry.period_end,
        entry.role,
        JSON.stringify(entry.technologies ?? []),
        entry.task_summary,
        entry.achievements,
        entry.process,
        source
      )
  );
}

export interface EntryWithProject extends EntryRow {
  project_name: string;
  project_kind: ProjectKind;
}

export async function listEntriesSince(
  db: D1Database,
  userId: string,
  sinceIso: string
): Promise<EntryWithProject[]> {
  const { results } = await db
    .prepare(
      `SELECT e.*, p.name AS project_name, p.kind AS project_kind
       FROM entries e
       JOIN projects p ON p.id = e.project_id
       WHERE e.user_id = ? AND e.created_at >= ?
       ORDER BY e.created_at ASC`
    )
    .bind(userId, sinceIso)
    .all<EntryWithProject>();
  return results;
}

export async function getEntryOwnedByUser(
  db: D1Database,
  id: number,
  userId: string
): Promise<EntryWithProject | null> {
  const row = await db
    .prepare(
      `SELECT e.*, p.name AS project_name, p.kind AS project_kind
       FROM entries e
       JOIN projects p ON p.id = e.project_id
       WHERE e.id = ? AND e.user_id = ?`
    )
    .bind(id, userId)
    .first<EntryWithProject>();
  return row ?? null;
}

/** Returns false (no-op) if the entry doesn't exist or isn't owned by userId. */
export async function updateEntry(
  db: D1Database,
  id: number,
  userId: string,
  fields: EntryEditableFields
): Promise<boolean> {
  const sets: string[] = [];
  const values: unknown[] = [];
  for (const [key, value] of Object.entries(fields)) {
    sets.push(`${key} = ?`);
    if (key === "technologies") {
      values.push(JSON.stringify(value ?? []));
    } else if (key === "include_in_document") {
      values.push(value ? 1 : 0);
    } else {
      values.push(value);
    }
  }
  if (sets.length === 0) return false;
  sets.push("updated_at = datetime('now')");
  values.push(id, userId);

  const result = await db
    .prepare(`UPDATE entries SET ${sets.join(", ")} WHERE id = ? AND user_id = ?`)
    .bind(...values)
    .run();
  return (result.meta.changes ?? 0) > 0;
}

/** Returns false (no-op) if the entry doesn't exist or isn't owned by userId. */
export async function deleteEntry(db: D1Database, id: number, userId: string): Promise<boolean> {
  const result = await db
    .prepare("DELETE FROM entries WHERE id = ? AND user_id = ?")
    .bind(id, userId)
    .run();
  return (result.meta.changes ?? 0) > 0;
}

export async function insertManualEntry(
  db: D1Database,
  userId: string,
  fields: Required<Omit<EntryEditableFields, "project_id" | "include_in_document">> & {
    project_id: number;
    include_in_document?: boolean;
  },
  source: EntrySource = "manual"
): Promise<EntryRow> {
  const result = await db
    .prepare(
      `INSERT INTO entries
         (user_id, project_id, period_start, period_end, role, technologies, task_summary, achievements, process, include_in_document, source)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      userId,
      fields.project_id,
      fields.period_start,
      fields.period_end,
      fields.role,
      JSON.stringify(fields.technologies ?? []),
      fields.task_summary,
      fields.achievements,
      fields.process,
      fields.include_in_document ?? true ? 1 : 0,
      source
    )
    .run();

  const id = result.meta.last_row_id as number;
  const row = await db.prepare("SELECT * FROM entries WHERE id = ?").bind(id).first<EntryRow>();
  if (!row) throw new Error("failed to create manual entry");
  return row;
}

export async function listEntriesForUser(
  db: D1Database,
  userId: string
): Promise<EntryWithProject[]> {
  const { results } = await db
    .prepare(
      `SELECT e.*, p.name AS project_name, p.kind AS project_kind
       FROM entries e
       JOIN projects p ON p.id = e.project_id
       WHERE e.user_id = ?
       ORDER BY e.created_at ASC`
    )
    .bind(userId)
    .all<EntryWithProject>();
  return results;
}

/** Entries to actually put in a generated career-history document — excludes
 * entries the user has flagged as web-only (include_in_document = 0). Used
 * only by document generation; the web app's own entry list still uses
 * listEntriesForUser so excluded entries stay visible/editable there. */
export async function listEntriesForDocument(
  db: D1Database,
  userId: string
): Promise<EntryWithProject[]> {
  const { results } = await db
    .prepare(
      `SELECT e.*, p.name AS project_name, p.kind AS project_kind
       FROM entries e
       JOIN projects p ON p.id = e.project_id
       WHERE e.user_id = ? AND e.include_in_document = 1
       ORDER BY e.created_at ASC`
    )
    .bind(userId)
    .all<EntryWithProject>();
  return results;
}
