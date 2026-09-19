import { z } from "zod";
import type { Env, ProjectKind } from "../../types";
import { listEntriesForUser } from "../../db/repositories/entries";
import { findOrCreateProject, listProjectsForUser, updateProjectSummary } from "../../db/repositories/projects";
import { updateProfileFields } from "../../db/repositories/profiles";

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** Only fields we can meaningfully restore; ids, user_id and timestamps in the
 * backup belong to the old database and are deliberately not carried over. */
const BackupProjectSchema = z.object({
  name: z.string().min(1),
  kind: z.enum(["main", "spot", "past"]),
  consolidated_summary: z.string().nullable().optional(),
});

const BackupEntrySchema = z.object({
  project_name: z.string().min(1),
  period_start: z.string().nullable().optional(),
  period_end: z.string().nullable().optional(),
  role: z.string().nullable().optional(),
  technologies: z.string().nullable().optional(),
  task_summary: z.string(),
  achievements: z.string().nullable().optional(),
  process: z.string().nullable().optional(),
  include_in_document: z.union([z.boolean(), z.number()]).optional(),
  source: z.string().optional(),
});

const BackupSchema = z.object({
  format_version: z.number(),
  profile: z
    .object({
      display_name: z.string().nullable().optional(),
      career_summary: z.string().nullable().optional(),
      skills_summary: z.string().nullable().optional(),
      self_pr: z.string().nullable().optional(),
      education: z.string().nullable().optional(),
      certifications: z.string().nullable().optional(),
      company_name: z.string().nullable().optional(),
    })
    .nullable()
    .optional(),
  projects: z.array(BackupProjectSchema),
  entries: z.array(BackupEntrySchema),
});

const SUPPORTED_FORMAT_VERSION = 1;

/**
 * Restores a JSON backup produced by /api/export. Refuses outright if the
 * account already holds any records: this exists for "the database was
 * lost", where the account is empty, and bailing out makes a double restore
 * or an accidental overwrite of real data impossible.
 *
 * Unlike the 過去経歴書 import, nothing here goes through Claude — the
 * backup is exact data, so project kinds, per-project summaries and the
 * include-in-document flags are written back verbatim.
 */
export async function handleRestoreRoute(request: Request, env: Env, userId: string): Promise<Response> {
  if (request.method !== "POST") return json({ error: "method not allowed" }, 405);

  const parsed = BackupSchema.safeParse(await request.json());
  if (!parsed.success) {
    return json({ error: "バックアップファイルの形式が正しくありません。" }, 400);
  }
  if (parsed.data.format_version !== SUPPORTED_FORMAT_VERSION) {
    return json(
      { error: `このバックアップ形式(v${parsed.data.format_version})には対応していません。` },
      400
    );
  }

  const [existingEntries, existingProjects] = await Promise.all([
    listEntriesForUser(env.DB, userId),
    listProjectsForUser(env.DB, userId),
  ]);
  if (existingEntries.length > 0 || existingProjects.length > 0) {
    return json(
      {
        error:
          "すでに記録があるため復元を中止しました。復元はデータが空のときにのみ実行できます（二重登録を防ぐためです）。",
      },
      409
    );
  }

  const { profile, projects, entries } = parsed.data;

  if (profile) {
    await updateProfileFields(env.DB, userId, {
      career_summary: profile.career_summary ?? null,
      skills_summary: profile.skills_summary ?? null,
      self_pr: profile.self_pr ?? null,
      education: profile.education ?? null,
      certifications: profile.certifications ?? null,
      company_name: profile.company_name ?? null,
    });
    if (profile.display_name) {
      await env.DB.prepare(
        `INSERT INTO profiles (user_id, display_name) VALUES (?, ?)
         ON CONFLICT (user_id) DO UPDATE SET display_name = excluded.display_name`
      )
        .bind(userId, profile.display_name)
        .run();
    }
  }

  const projectIdsByName = new Map<string, number>();
  for (const project of projects) {
    const created = await findOrCreateProject(env.DB, userId, project.name, project.kind as ProjectKind);
    projectIdsByName.set(project.name, created.id);
    if (project.consolidated_summary?.trim()) {
      await updateProjectSummary(env.DB, created.id, userId, project.consolidated_summary);
    }
  }

  let restoredEntries = 0;
  for (const entry of entries) {
    const projectId = projectIdsByName.get(entry.project_name);
    // An entry naming a project the backup didn't list would otherwise be
    // silently dropped; recreate the project so no record is lost.
    const resolvedId =
      projectId ?? (await findOrCreateProject(env.DB, userId, entry.project_name, "past")).id;
    projectIdsByName.set(entry.project_name, resolvedId);

    await env.DB.prepare(
      `INSERT INTO entries
         (user_id, project_id, period_start, period_end, role, technologies,
          task_summary, achievements, process, include_in_document, source)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        userId,
        resolvedId,
        entry.period_start ?? null,
        entry.period_end ?? null,
        entry.role ?? null,
        entry.technologies ?? null,
        entry.task_summary,
        entry.achievements ?? null,
        entry.process ?? null,
        entry.include_in_document === undefined || entry.include_in_document ? 1 : 0,
        // Old exports may carry a source this build no longer accepts; fall
        // back rather than failing the whole restore on a CHECK constraint.
        ["friday_reminder", "adhoc", "manual", "imported"].includes(entry.source ?? "")
          ? entry.source!
          : "manual"
      )
      .run();
    restoredEntries += 1;
  }

  return json({
    restored: { projects: projectIdsByName.size, entries: restoredEntries, profile: !!profile },
  });
}
