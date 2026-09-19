import { beforeAll, describe, expect, it } from "vitest";
import { env } from "cloudflare:test";
import schema from "../src/db/schema.sql?raw";
import { getOrCreateUser } from "../src/db/repositories/users";
import { findOrCreateProject } from "../src/db/repositories/projects";
import {
  deleteEntry,
  getEntryOwnedByUser,
  insertManualEntry,
  listEntriesForDocument,
  listEntriesForUser,
  updateEntry,
} from "../src/db/repositories/entries";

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

describe("manual entries CRUD", () => {
  it("creates, reads, updates and deletes a manual entry scoped to its owner", async () => {
    const userId = "U_entries_1";
    const otherUserId = "U_entries_2";
    await getOrCreateUser(env.DB, userId);
    await getOrCreateUser(env.DB, otherUserId);
    const project = await findOrCreateProject(env.DB, userId, "案件X", "main");

    const created = await insertManualEntry(env.DB, userId, {
      project_id: project.id,
      period_start: "2025-01",
      period_end: null,
      role: "実装",
      technologies: ["TypeScript"],
      task_summary: "手動追加したタスク",
      achievements: null,
      process: null,
    });
    expect(created.source).toBe("manual");

    const list = await listEntriesForUser(env.DB, userId);
    expect(list).toHaveLength(1);
    expect(list[0]!.task_summary).toBe("手動追加したタスク");

    // Cross-user access must fail structurally, not just by convention.
    const notOwned = await getEntryOwnedByUser(env.DB, created.id, otherUserId);
    expect(notOwned).toBeNull();

    const updated = await updateEntry(env.DB, created.id, userId, { role: "リーダー", process: "要件定義〜結合テスト" });
    expect(updated).toBe(true);
    const afterUpdate = await getEntryOwnedByUser(env.DB, created.id, userId);
    expect(afterUpdate?.role).toBe("リーダー");
    expect(afterUpdate?.process).toBe("要件定義〜結合テスト");

    const updateByOther = await updateEntry(env.DB, created.id, otherUserId, { role: "乗っ取り" });
    expect(updateByOther).toBe(false);

    const deletedByOther = await deleteEntry(env.DB, created.id, otherUserId);
    expect(deletedByOther).toBe(false);

    const deleted = await deleteEntry(env.DB, created.id, userId);
    expect(deleted).toBe(true);
    expect(await listEntriesForUser(env.DB, userId)).toHaveLength(0);
  });

  it("excludes include_in_document=false entries from the document listing but not the web listing", async () => {
    const userId = "U_entries_include_flag";
    await getOrCreateUser(env.DB, userId);
    const project = await findOrCreateProject(env.DB, userId, "案件Y", "spot");

    const included = await insertManualEntry(env.DB, userId, {
      project_id: project.id,
      period_start: null,
      period_end: null,
      role: null,
      technologies: [],
      task_summary: "経歴書に載せる記録",
      achievements: null,
      process: null,
    });
    expect(included.include_in_document).toBeTruthy();

    const excluded = await insertManualEntry(env.DB, userId, {
      project_id: project.id,
      period_start: null,
      period_end: null,
      role: null,
      technologies: [],
      task_summary: "経歴書には載せない記録",
      achievements: null,
      process: null,
      include_in_document: false,
    });
    expect(excluded.include_in_document).toBeFalsy();

    expect(await listEntriesForUser(env.DB, userId)).toHaveLength(2);

    const forDocument = await listEntriesForDocument(env.DB, userId);
    expect(forDocument).toHaveLength(1);
    expect(forDocument[0]!.task_summary).toBe("経歴書に載せる記録");

    // Toggling an existing entry off must also drop it from the document listing.
    await updateEntry(env.DB, included.id, userId, { include_in_document: false });
    expect(await listEntriesForDocument(env.DB, userId)).toHaveLength(0);
  });
});
