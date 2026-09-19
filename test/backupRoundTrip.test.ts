import { beforeAll, describe, expect, it } from "vitest";
import { env } from "cloudflare:test";
import schema from "../src/db/schema.sql?raw";
import { getOrCreateUser } from "../src/db/repositories/users";
import { findOrCreateProject, listProjectsForUser, updateProjectSummary } from "../src/db/repositories/projects";
import { insertManualEntry, listEntriesForUser } from "../src/db/repositories/entries";
import { getProfile, updateProfileFields } from "../src/db/repositories/profiles";
import { handleExportRoute } from "../src/routes/api/exportData";
import { handleRestoreRoute } from "../src/routes/api/restoreData";

function parseStatements(sql: string): string[] {
  return sql
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n")
    .split(";")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

const ORIGINAL = "U_roundtrip_before";
const RECOVERED = "U_roundtrip_after";

beforeAll(async () => {
  for (const statement of parseStatements(schema)) {
    await env.DB.prepare(statement).run();
  }

  await getOrCreateUser(env.DB, ORIGINAL);
  await getOrCreateUser(env.DB, RECOVERED);
  await updateProfileFields(env.DB, ORIGINAL, {
    career_summary: "職務要約",
    skills_summary: "スキル一覧",
    self_pr: "自己PR",
    company_name: "株式会社サンプル",
  });

  const past = await findOrCreateProject(env.DB, ORIGINAL, "過去の案件", "past");
  await updateProjectSummary(env.DB, past.id, ORIGINAL, "過去案件のまとめ");
  const main = await findOrCreateProject(env.DB, ORIGINAL, "いまの案件", "main");
  const spot = await findOrCreateProject(env.DB, ORIGINAL, "サブの案件", "spot");

  for (const [project, summary, include] of [
    [past, "過去の記録", true],
    [main, "いまの記録", true],
    [spot, "除外している記録", false],
  ] as const) {
    await insertManualEntry(env.DB, ORIGINAL, {
      project_id: project.id,
      period_start: "2024-01",
      period_end: "2024-06",
      role: "メンバー",
      technologies: ["Java"],
      task_summary: summary,
      achievements: null,
      process: "開発",
      include_in_document: include,
    });
  }
});

/**
 * The whole point of the backup is that a lost database can be rebuilt from
 * the file alone, so this exercises the real export output through the real
 * restore route rather than a hand-written fixture.
 */
describe("backup round trip", () => {
  it("rebuilds an account from its own exported file", async () => {
    const exported = await handleExportRoute(
      new Request("https://example.com/api/export"),
      env,
      ORIGINAL
    );
    const backup = await exported.text();

    const restored = await handleRestoreRoute(
      new Request("https://example.com/api/restore", { method: "POST", body: backup }),
      env,
      RECOVERED
    );
    expect(restored.status).toBe(200);

    const before = await listProjectsForUser(env.DB, ORIGINAL);
    const after = await listProjectsForUser(env.DB, RECOVERED);
    expect(after.map((p) => [p.name, p.kind, p.consolidated_summary]).sort()).toEqual(
      before.map((p) => [p.name, p.kind, p.consolidated_summary]).sort()
    );

    const entriesBefore = await listEntriesForUser(env.DB, ORIGINAL);
    const entriesAfter = await listEntriesForUser(env.DB, RECOVERED);
    const shape = (list: typeof entriesBefore) =>
      list
        .map((e) => [e.project_name, e.task_summary, e.period_start, e.role, e.process, !!e.include_in_document])
        .sort();
    expect(shape(entriesAfter)).toEqual(shape(entriesBefore));

    const profileBefore = await getProfile(env.DB, ORIGINAL);
    const profileAfter = await getProfile(env.DB, RECOVERED);
    expect(profileAfter?.career_summary).toBe(profileBefore?.career_summary);
    expect(profileAfter?.self_pr).toBe(profileBefore?.self_pr);
    expect(profileAfter?.company_name).toBe(profileBefore?.company_name);
  });
});
