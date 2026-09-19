import type Anthropic from "@anthropic-ai/sdk";
import { summarizeProjectWork } from "../ai/prompts/consolidateProject";
import { listEntriesForDocument, type EntryWithProject } from "../db/repositories/entries";
import { listProjectsForUser, updateProjectSummary } from "../db/repositories/projects";
import { groupEntriesByProject } from "../documents/entriesFormatter";

/**
 * Makes sure every project the user has records for has a saved consolidated
 * summary, generating (and persisting) only the missing ones. Shared by the
 * document routes and the web app so downloading and browsing both work
 * without the user having to pre-generate anything, and so a summary is only
 * ever written by AI once — after that it's the user's saved text, edited or
 * regenerated explicitly.
 *
 * Returns projectId -> summary for every project that has one.
 */
export async function ensureProjectSummaries(
  db: D1Database,
  client: Anthropic,
  userId: string,
  entries?: EntryWithProject[]
): Promise<Map<number, string>> {
  const resolvedEntries = entries ?? (await listEntriesForDocument(db, userId));
  const groups = groupEntriesByProject(resolvedEntries);
  const projects = await listProjectsForUser(db, userId);
  const savedById = new Map(projects.map((p) => [p.id, p.consolidated_summary?.trim() ?? ""]));

  const missing = groups.filter((g) => !savedById.get(g.projectId));

  // Generated in parallel: a user with several projects would otherwise wait
  // through one sequential Claude call per project on their first download.
  const generated = await Promise.all(
    missing.map(async (group) => ({
      projectId: group.projectId,
      summary: await summarizeProjectWork(client, group.entries),
    }))
  );

  for (const { projectId, summary } of generated) {
    if (!summary.trim()) continue;
    await updateProjectSummary(db, projectId, userId, summary);
    savedById.set(projectId, summary);
  }

  const result = new Map<number, string>();
  for (const [projectId, summary] of savedById) {
    if (summary) result.set(projectId, summary);
  }
  return result;
}
