import { z } from "zod";
import type { Env } from "../../types";
import { getClaudeClient } from "../../ai/claude";
import { summarizeProjectWork } from "../../ai/prompts/consolidateProject";
import { listEntriesForDocument } from "../../db/repositories/entries";
import { listProjectsForUser, updateProjectName, updateProjectSummary } from "../../db/repositories/projects";
import { ensureProjectSummaries } from "../../domain/projectSummaries";
import { groupEntriesByProject } from "../../documents/entriesFormatter";

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const SummaryPatchSchema = z.object({ consolidated_summary: z.string() });
const ProjectPatchSchema = z.object({ name: z.string().trim().min(1) });

const PROJECT_PATH = /^\/api\/projects\/(\d+)$/;
const SUMMARY_PATH = /^\/api\/projects\/(\d+)\/summary(\/regenerate)?$/;

function extractProjectId(pathname: string): number | null {
  const match = PROJECT_PATH.exec(pathname) ?? SUMMARY_PATH.exec(pathname);
  return match ? Number(match[1]) : null;
}

export function isProjectDetailPath(pathname: string): boolean {
  return pathname === "/api/projects/summaries" || extractProjectId(pathname) !== null;
}

export async function handleProjectDetailRoute(
  request: Request,
  env: Env,
  url: URL,
  userId: string
): Promise<Response> {
  // Generates any summaries that don't exist yet and returns all of them —
  // called when the web app's "まとめて表示" toggle is switched on.
  if (url.pathname === "/api/projects/summaries" && request.method === "POST") {
    const summaries = await ensureProjectSummaries(env.DB, getClaudeClient(env), userId);
    return json({ summaries: Object.fromEntries(summaries) });
  }

  const projectId = extractProjectId(url.pathname);
  if (projectId === null) return json({ error: "not found" }, 404);

  const projects = await listProjectsForUser(env.DB, userId);
  const project = projects.find((p) => p.id === projectId);
  if (!project) return json({ error: "not found" }, 404);

  if (PROJECT_PATH.test(url.pathname)) {
    if (request.method !== "PATCH") return json({ error: "method not allowed" }, 405);
    const parsed = ProjectPatchSchema.safeParse(await request.json());
    if (!parsed.success) return json({ error: parsed.error.message }, 400);

    const name = parsed.data.name.trim();
    // projects has UNIQUE(user_id, name), so a colliding rename would throw
    // a raw constraint error — check first and answer with something the web
    // app can show the user.
    if (projects.some((p) => p.id !== projectId && p.name === name)) {
      return json({ error: "同じ名前の案件がすでにあります。別の名前を入力してください。" }, 409);
    }
    await updateProjectName(env.DB, projectId, userId, name);
    return json({ ...project, name });
  }

  if (url.pathname.endsWith("/regenerate") && request.method === "POST") {
    const entries = await listEntriesForDocument(env.DB, userId);
    const group = groupEntriesByProject(entries).find((g) => g.projectId === projectId);
    if (!group) return json({ error: "no entries for this project" }, 400);

    const summary = await summarizeProjectWork(getClaudeClient(env), group.entries);
    if (summary.trim()) await updateProjectSummary(env.DB, projectId, userId, summary);
    return json({ consolidated_summary: summary });
  }

  if (request.method === "PATCH") {
    const parsed = SummaryPatchSchema.safeParse(await request.json());
    if (!parsed.success) return json({ error: parsed.error.message }, 400);
    await updateProjectSummary(env.DB, projectId, userId, parsed.data.consolidated_summary);
    return json({ consolidated_summary: parsed.data.consolidated_summary });
  }

  return json({ error: "method not allowed" }, 405);
}
