import { beforeAll, describe, expect, it } from "vitest";
import { env } from "cloudflare:test";
import schema from "../src/db/schema.sql?raw";
import { getOrCreateUser } from "../src/db/repositories/users";
import { findOrCreateProject, getProjectById, updateProjectName } from "../src/db/repositories/projects";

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

describe("updateProjectName", () => {
  it("renames a project while keeping its entries attached", async () => {
    const userId = "U_rename_1";
    await getOrCreateUser(env.DB, userId);
    const project = await findOrCreateProject(env.DB, userId, "AIがつけた名前", "main");

    expect(await updateProjectName(env.DB, project.id, userId, "自分でつけた名前")).toBe(true);

    const renamed = await getProjectById(env.DB, project.id);
    expect(renamed?.name).toBe("自分でつけた名前");
    // Same row, so anything referencing project_id follows the rename.
    expect(renamed?.id).toBe(project.id);
    expect(renamed?.kind).toBe("main");
  });

  it("does not rename a project belonging to someone else", async () => {
    const owner = "U_rename_owner";
    const other = "U_rename_other";
    await getOrCreateUser(env.DB, owner);
    await getOrCreateUser(env.DB, other);
    const project = await findOrCreateProject(env.DB, owner, "他人の案件", "spot");

    expect(await updateProjectName(env.DB, project.id, other, "乗っ取り")).toBe(false);
    expect((await getProjectById(env.DB, project.id))?.name).toBe("他人の案件");
  });

  it("rejects a rename that collides with another project's name", async () => {
    // UNIQUE(user_id, name) throws rather than no-opping, which is why the
    // route checks for duplicates before calling this.
    const userId = "U_rename_dup";
    await getOrCreateUser(env.DB, userId);
    await findOrCreateProject(env.DB, userId, "案件A", "spot");
    const b = await findOrCreateProject(env.DB, userId, "案件B", "spot");

    await expect(updateProjectName(env.DB, b.id, userId, "案件A")).rejects.toThrow();
  });
});
