import { findOrCreateProject, getProjectById, updateProjectKind } from "../db/repositories/projects";
import { getUser, setCurrentMainProject } from "../db/repositories/users";
import type { ProjectRef, ProjectRow } from "../types";

/**
 * Resolves an extracted entry's project reference against the session's
 * frozen main-project snapshot (never the live pointer — see plan §5.4 on
 * why finalization uses a snapshot to avoid retroactively misattributing
 * earlier turns after a mid-session project_switch command).
 */
export async function resolveProjectRef(
  db: D1Database,
  userId: string,
  ref: ProjectRef,
  mainProjectSnapshot: ProjectRow | null
): Promise<ProjectRow> {
  if (ref.type === "spot") {
    return findOrCreateProject(db, userId, ref.name, "spot");
  }

  if (mainProjectSnapshot) return mainProjectSnapshot;

  // No main project existed yet (e.g. onboarding skipped project naming).
  // Establishing one from nothing is not a "switch" in the requirement-7
  // sense, so it's fine to also set it as the live current_main_project_id.
  const created = await findOrCreateProject(db, userId, "メイン案件", "main");
  await setCurrentMainProject(db, userId, created.id);
  return created;
}

export async function switchMainProject(
  db: D1Database,
  userId: string,
  newProjectName: string
): Promise<ProjectRow> {
  const user = await getUser(db, userId);
  if (user?.current_main_project_id) {
    await updateProjectKind(db, user.current_main_project_id, "past");
  }

  const project = await findOrCreateProject(db, userId, newProjectName, "main");
  // The found/created project might already exist as "past" or "spot"
  // (e.g. switching back to a project used before) — force it to "main".
  await updateProjectKind(db, project.id, "main");
  await setCurrentMainProject(db, userId, project.id);

  const refreshed = await getProjectById(db, project.id);
  return refreshed ?? project;
}
