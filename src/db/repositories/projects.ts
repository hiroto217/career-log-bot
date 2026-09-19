import type { ProjectKind, ProjectRow } from "../../types";

export async function getProjectById(db: D1Database, id: number): Promise<ProjectRow | null> {
  const row = await db.prepare("SELECT * FROM projects WHERE id = ?").bind(id).first<ProjectRow>();
  return row ?? null;
}

export async function findOrCreateProject(
  db: D1Database,
  userId: string,
  name: string,
  kind: ProjectKind
): Promise<ProjectRow> {
  const existing = await db
    .prepare("SELECT * FROM projects WHERE user_id = ? AND name = ?")
    .bind(userId, name)
    .first<ProjectRow>();
  if (existing) return existing;

  await db
    .prepare("INSERT INTO projects (user_id, name, kind) VALUES (?, ?, ?)")
    .bind(userId, name, kind)
    .run();

  const created = await db
    .prepare("SELECT * FROM projects WHERE user_id = ? AND name = ?")
    .bind(userId, name)
    .first<ProjectRow>();
  if (!created) throw new Error("failed to create project");
  return created;
}

export async function updateProjectKind(db: D1Database, projectId: number, kind: ProjectKind): Promise<void> {
  await db
    .prepare("UPDATE projects SET kind = ?, updated_at = datetime('now') WHERE id = ?")
    .bind(kind, projectId)
    .run();
}

/**
 * Returns false (no-op) if the project doesn't exist or isn't owned by userId.
 * Callers must reject duplicate names first: projects has UNIQUE(user_id,
 * name), so renaming onto an existing name throws rather than returning false.
 */
export async function updateProjectName(
  db: D1Database,
  projectId: number,
  userId: string,
  name: string
): Promise<boolean> {
  const result = await db
    .prepare("UPDATE projects SET name = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?")
    .bind(name, projectId, userId)
    .run();
  return (result.meta.changes ?? 0) > 0;
}

/** Returns false (no-op) if the project doesn't exist or isn't owned by userId. */
export async function updateProjectSummary(
  db: D1Database,
  projectId: number,
  userId: string,
  summary: string
): Promise<boolean> {
  const result = await db
    .prepare("UPDATE projects SET consolidated_summary = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?")
    .bind(summary, projectId, userId)
    .run();
  return (result.meta.changes ?? 0) > 0;
}

export async function listProjectsForUser(db: D1Database, userId: string): Promise<ProjectRow[]> {
  const { results } = await db
    .prepare("SELECT * FROM projects WHERE user_id = ?")
    .bind(userId)
    .all<ProjectRow>();
  return results;
}
