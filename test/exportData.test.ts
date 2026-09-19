import { beforeAll, describe, expect, it } from "vitest";
import { env } from "cloudflare:test";
import schema from "../src/db/schema.sql?raw";
import { getOrCreateUser } from "../src/db/repositories/users";
import { findOrCreateProject, updateProjectSummary } from "../src/db/repositories/projects";
import { insertManualEntry } from "../src/db/repositories/entries";
import { updateProfileFields } from "../src/db/repositories/profiles";
import { handleExportRoute } from "../src/routes/api/exportData";

function parseStatements(sql: string): string[] {
  return sql
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n")
    .split(";")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

const USER = "U_export";
const OTHER = "U_export_other";

beforeAll(async () => {
  for (const statement of parseStatements(schema)) {
    await env.DB.prepare(statement).run();
  }

  await getOrCreateUser(env.DB, USER);
  await getOrCreateUser(env.DB, OTHER);
  await updateProfileFields(env.DB, USER, { career_summary: "5年間の開発経験", self_pr: "粘り強い" });

  const project = await findOrCreateProject(env.DB, USER, "バックアップ対象案件", "past");
  await updateProjectSummary(env.DB, project.id, USER, "案件のまとめ");
  await insertManualEntry(env.DB, USER, {
    project_id: project.id,
    period_start: "2024-04",
    period_end: "2025-03",
    role: "メンバー",
    technologies: ["Java", "AWS"],
    task_summary: "バックアップに含まれるべき記録",
    achievements: "成果あり",
    process: "開発",
  });

  // Another user's data must never leak into this export.
  const otherProject = await findOrCreateProject(env.DB, OTHER, "他人の案件", "main");
  await insertManualEntry(env.DB, OTHER, {
    project_id: otherProject.id,
    period_start: null,
    period_end: null,
    role: null,
    technologies: [],
    task_summary: "他人の記録",
    achievements: null,
    process: null,
  });
});

async function runExport(method = "GET") {
  return handleExportRoute(new Request("https://example.com/api/export", { method }), env, USER);
}

describe("handleExportRoute", () => {
  it("exports everything needed to rebuild the career history", async () => {
    const res = await runExport();
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Disposition")).toContain("career-log-backup-");

    const body = (await res.json()) as {
      format_version: number;
      exported_at: string;
      profile: { career_summary: string | null; self_pr: string | null } | null;
      projects: { name: string; kind: string; consolidated_summary: string | null }[];
      entries: { task_summary: string; technologies: string | null; project_name: string }[];
    };

    expect(body.format_version).toBe(1);
    expect(Date.parse(body.exported_at)).not.toBeNaN();

    expect(body.profile?.career_summary).toBe("5年間の開発経験");
    expect(body.profile?.self_pr).toBe("粘り強い");

    expect(body.projects).toHaveLength(1);
    expect(body.projects[0]!.kind).toBe("past");
    // The per-project AI summary is user-edited content, so it has to survive.
    expect(body.projects[0]!.consolidated_summary).toBe("案件のまとめ");

    expect(body.entries).toHaveLength(1);
    expect(body.entries[0]!.task_summary).toBe("バックアップに含まれるべき記録");
    expect(body.entries[0]!.technologies).toBe(JSON.stringify(["Java", "AWS"]));
    expect(body.entries[0]!.project_name).toBe("バックアップ対象案件");
  });

  it("scopes the export to the requesting user", async () => {
    const body = (await (await runExport()).json()) as {
      projects: { name: string }[];
      entries: { task_summary: string }[];
    };
    expect(body.projects.map((p) => p.name)).not.toContain("他人の案件");
    expect(body.entries.map((e) => e.task_summary)).not.toContain("他人の記録");
  });

  it("rejects non-GET requests", async () => {
    expect((await runExport("POST")).status).toBe(405);
  });
});
