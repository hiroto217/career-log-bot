import { z } from "zod";
import type { Env } from "../../types";
import {
  deleteEntry,
  getEntryOwnedByUser,
  insertManualEntry,
  listEntriesForUser,
  updateEntry,
} from "../../db/repositories/entries";
import { findOrCreateProject, listProjectsForUser } from "../../db/repositories/projects";

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const ManualEntrySchema = z.object({
  project_id: z.number().int(),
  period_start: z.string().nullable().default(null),
  period_end: z.string().nullable().default(null),
  role: z.string().nullable().default(null),
  technologies: z.array(z.string()).default([]),
  task_summary: z.string().min(1),
  achievements: z.string().nullable().default(null),
  process: z.string().nullable().default(null),
  include_in_document: z.boolean().default(true),
});

const EntryPatchSchema = z.object({
  project_id: z.number().int().optional(),
  period_start: z.string().nullable().optional(),
  period_end: z.string().nullable().optional(),
  role: z.string().nullable().optional(),
  technologies: z.array(z.string()).optional(),
  task_summary: z.string().min(1).optional(),
  achievements: z.string().nullable().optional(),
  process: z.string().nullable().optional(),
  include_in_document: z.boolean().optional(),
});

function extractEntryId(pathname: string): number | null {
  const match = /^\/api\/entries\/(\d+)$/.exec(pathname);
  if (!match) return null;
  return Number(match[1]);
}

/** project_id arrives from the request body, so it must be checked against
 * the caller's own projects (projects.id is a global sequential id, not
 * scoped or randomized per user) — otherwise an entry can be linked to, and
 * leak the name of, a project owned by someone else. */
async function ownsProject(db: D1Database, userId: string, projectId: number): Promise<boolean> {
  const projects = await listProjectsForUser(db, userId);
  return projects.some((p) => p.id === projectId);
}

export async function handleEntriesRoute(
  request: Request,
  env: Env,
  url: URL,
  userId: string
): Promise<Response> {
  if (url.pathname === "/api/entries" && request.method === "GET") {
    const entries = await listEntriesForUser(env.DB, userId);
    return json(entries);
  }

  if (url.pathname === "/api/entries" && request.method === "POST") {
    const parsed = ManualEntrySchema.safeParse(await request.json());
    if (!parsed.success) return json({ error: parsed.error.message }, 400);
    if (!(await ownsProject(env.DB, userId, parsed.data.project_id))) {
      return json({ error: "project not found" }, 404);
    }
    const entry = await insertManualEntry(env.DB, userId, parsed.data);
    return json(entry, 201);
  }

  const entryId = extractEntryId(url.pathname);
  if (entryId === null) return json({ error: "not found" }, 404);

  if (request.method === "PATCH") {
    const parsed = EntryPatchSchema.safeParse(await request.json());
    if (!parsed.success) return json({ error: parsed.error.message }, 400);
    if (parsed.data.project_id !== undefined && !(await ownsProject(env.DB, userId, parsed.data.project_id))) {
      return json({ error: "project not found" }, 404);
    }
    const updated = await updateEntry(env.DB, entryId, userId, parsed.data);
    if (!updated) return json({ error: "not found" }, 404);
    const entry = await getEntryOwnedByUser(env.DB, entryId, userId);
    return json(entry);
  }

  if (request.method === "DELETE") {
    const deleted = await deleteEntry(env.DB, entryId, userId);
    if (!deleted) return json({ error: "not found" }, 404);
    return new Response(null, { status: 204 });
  }

  return json({ error: "method not allowed" }, 405);
}

const ProjectCreateSchema = z.object({
  name: z.string().min(1),
  kind: z.enum(["main", "spot"]),
});

export async function handleProjectsRoute(
  request: Request,
  env: Env,
  userId: string
): Promise<Response> {
  if (request.method === "GET") {
    const projects = await listProjectsForUser(env.DB, userId);
    return json(projects);
  }

  if (request.method === "POST") {
    const parsed = ProjectCreateSchema.safeParse(await request.json());
    if (!parsed.success) return json({ error: parsed.error.message }, 400);
    const project = await findOrCreateProject(env.DB, userId, parsed.data.name, parsed.data.kind);
    return json(project, 201);
  }

  return json({ error: "method not allowed" }, 405);
}
