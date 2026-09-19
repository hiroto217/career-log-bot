import { beforeAll, describe, expect, it } from "vitest";
import { env } from "cloudflare:test";
import schema from "../src/db/schema.sql?raw";
import { getOrCreateUser, getUser } from "../src/db/repositories/users";
import { findOrCreateProject } from "../src/db/repositories/projects";
import { insertManualEntry, listEntriesForUser } from "../src/db/repositories/entries";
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

const REAL = "U_view_real";
const DEMO = "DEMO_view";

beforeAll(async () => {
  for (const statement of parseStatements(schema)) {
    await env.DB.prepare(statement).run();
  }

  for (const id of [REAL, DEMO]) {
    await getOrCreateUser(env.DB, id);
    const project = await findOrCreateProject(env.DB, id, `${id} の案件`, "main");
    await insertManualEntry(env.DB, id, {
      project_id: project.id,
      period_start: null,
      period_end: null,
      role: null,
      technologies: [],
      task_summary: `${id} の記録`,
      achievements: null,
      process: null,
    });
  }
});

/** Mirrors what requireLineUser does once the ID token has been verified. */
async function effectiveUserIdFor(lineUserId: string): Promise<string> {
  const user = await getUser(env.DB, lineUserId);
  return user!.view_as_user_id ?? user!.line_user_id;
}

async function setViewAs(lineUserId: string, target: string | null): Promise<void> {
  await env.DB.prepare("UPDATE users SET view_as_user_id = ? WHERE line_user_id = ?")
    .bind(target, lineUserId)
    .run();
}

describe("view_as_user_id", () => {
  it("defaults to the caller's own account", async () => {
    await setViewAs(REAL, null);
    expect(await effectiveUserIdFor(REAL)).toBe(REAL);
  });

  it("redirects the authenticated view to the demo account when set", async () => {
    await setViewAs(REAL, DEMO);
    expect(await effectiveUserIdFor(REAL)).toBe(DEMO);

    // Reading through the effective id must surface the demo's records only.
    const shown = await listEntriesForUser(env.DB, await effectiveUserIdFor(REAL));
    expect(shown.map((e) => e.task_summary)).toEqual([`${DEMO} の記録`]);
  });

  it("leaves the real account's own records untouched while the view is switched", async () => {
    await setViewAs(REAL, DEMO);
    // The LINE webhook and cron address the real id directly, never the
    // effective one — so records keep landing here while the web app shows
    // the demo.
    const project = (await findOrCreateProject(env.DB, REAL, `${REAL} の案件`, "main")).id;
    await insertManualEntry(env.DB, REAL, {
      project_id: project,
      period_start: null,
      period_end: null,
      role: null,
      technologies: [],
      task_summary: "切り替え中に届いた週次の記録",
      achievements: null,
      process: null,
    });

    const real = await listEntriesForUser(env.DB, REAL);
    expect(real.map((e) => e.task_summary)).toContain("切り替え中に届いた週次の記録");

    // ...and that new record must not leak into what the demo view shows.
    const shown = await listEntriesForUser(env.DB, await effectiveUserIdFor(REAL));
    expect(shown.map((e) => e.task_summary)).not.toContain("切り替え中に届いた週次の記録");
  });

  it("exports whichever account the view points at", async () => {
    await setViewAs(REAL, DEMO);
    const demoBody = (await (
      await handleExportRoute(new Request("https://example.com/api/export"), env, await effectiveUserIdFor(REAL))
    ).json()) as { entries: { task_summary: string }[] };
    expect(demoBody.entries.map((e) => e.task_summary)).toEqual([`${DEMO} の記録`]);

    await setViewAs(REAL, null);
    const realBody = (await (
      await handleExportRoute(new Request("https://example.com/api/export"), env, await effectiveUserIdFor(REAL))
    ).json()) as { entries: { task_summary: string }[] };
    expect(realBody.entries.map((e) => e.task_summary)).toContain("切り替え中に届いた週次の記録");
  });
});
