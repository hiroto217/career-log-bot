import { beforeAll, describe, expect, it } from "vitest";
import { env } from "cloudflare:test";
import schema from "../src/db/schema.sql?raw";
import { getOrCreateUser } from "../src/db/repositories/users";
import { findOrCreateProject, listProjectsForUser } from "../src/db/repositories/projects";
import { insertManualEntry, listEntriesForUser } from "../src/db/repositories/entries";
import { getProfile } from "../src/db/repositories/profiles";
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

beforeAll(async () => {
  for (const statement of parseStatements(schema)) {
    await env.DB.prepare(statement).run();
  }
});

const BACKUP = {
  format_version: 1,
  exported_at: "2026-09-05T00:00:00.000Z",
  profile: {
    display_name: "山田太郎",
    career_summary: "5年間の開発経験",
    skills_summary: "言語: Java",
    self_pr: null,
    education: null,
    certifications: null,
    company_name: null,
  },
  projects: [
    { name: "旧・保守案件", kind: "past", consolidated_summary: "保守案件のまとめ" },
    { name: "現行案件", kind: "main", consolidated_summary: null },
  ],
  entries: [
    {
      project_name: "旧・保守案件",
      period_start: "2022-04",
      period_end: "2024-03",
      role: "メンバー",
      technologies: JSON.stringify(["Java", "Oracle"]),
      task_summary: "保守を担当",
      achievements: "30%短縮",
      process: "運用保守",
      include_in_document: 1,
      source: "imported",
    },
    {
      project_name: "現行案件",
      period_start: "2026-06",
      period_end: null,
      role: "PMO",
      technologies: JSON.stringify(["AWS"]),
      task_summary: "経歴書に載せない記録",
      achievements: null,
      process: null,
      include_in_document: 0,
      source: "friday_reminder",
    },
  ],
};

function restore(userId: string, body: unknown) {
  return handleRestoreRoute(
    new Request("https://example.com/api/restore", { method: "POST", body: JSON.stringify(body) }),
    env,
    userId
  );
}

describe("handleRestoreRoute", () => {
  it("restores projects, entries and profile verbatim into an empty account", async () => {
    const userId = "U_restore_ok";
    await getOrCreateUser(env.DB, userId);

    const res = await restore(userId, BACKUP);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ restored: { projects: 2, entries: 2, profile: true } });

    const projects = await listProjectsForUser(env.DB, userId);
    // Project kinds must survive — routing everything through the past-résumé
    // import path would have flattened these all to 'past'.
    expect(projects.find((p) => p.name === "現行案件")?.kind).toBe("main");
    expect(projects.find((p) => p.name === "旧・保守案件")?.kind).toBe("past");
    expect(projects.find((p) => p.name === "旧・保守案件")?.consolidated_summary).toBe("保守案件のまとめ");

    const entries = await listEntriesForUser(env.DB, userId);
    expect(entries).toHaveLength(2);
    const kept = entries.find((e) => e.task_summary === "保守を担当")!;
    expect(kept.period_start).toBe("2022-04");
    expect(kept.technologies).toBe(JSON.stringify(["Java", "Oracle"]));
    expect(kept.source).toBe("imported");
    // The web-only flag has to come back too, or excluded records would
    // silently reappear in the generated document.
    expect(entries.find((e) => e.task_summary === "経歴書に載せない記録")?.include_in_document).toBeFalsy();

    const profile = await getProfile(env.DB, userId);
    expect(profile?.display_name).toBe("山田太郎");
    expect(profile?.career_summary).toBe("5年間の開発経験");
  });

  it("refuses to restore when the account already has data", async () => {
    const userId = "U_restore_existing";
    await getOrCreateUser(env.DB, userId);
    const project = await findOrCreateProject(env.DB, userId, "既存案件", "main");
    await insertManualEntry(env.DB, userId, {
      project_id: project.id,
      period_start: null,
      period_end: null,
      role: null,
      technologies: [],
      task_summary: "消えては困る記録",
      achievements: null,
      process: null,
    });

    const res = await restore(userId, BACKUP);
    expect(res.status).toBe(409);

    // Nothing may have been touched.
    const entries = await listEntriesForUser(env.DB, userId);
    expect(entries).toHaveLength(1);
    expect(entries[0]!.task_summary).toBe("消えては困る記録");
    expect(await listProjectsForUser(env.DB, userId)).toHaveLength(1);
  });

  it("rejects a malformed file and an unsupported format version", async () => {
    const userId = "U_restore_bad";
    await getOrCreateUser(env.DB, userId);

    expect((await restore(userId, { hello: "world" })).status).toBe(400);
    expect((await restore(userId, { ...BACKUP, format_version: 99 })).status).toBe(400);
    // A rejected file must not have partially written anything.
    expect(await listProjectsForUser(env.DB, userId)).toHaveLength(0);
  });

  it("rejects non-POST requests", async () => {
    const res = await handleRestoreRoute(
      new Request("https://example.com/api/restore", { method: "GET" }),
      env,
      "U_restore_bad"
    );
    expect(res.status).toBe(405);
  });
});
