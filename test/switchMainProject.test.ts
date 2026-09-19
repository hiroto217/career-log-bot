import { beforeAll, describe, expect, it } from "vitest";
import { env } from "cloudflare:test";
import schema from "../src/db/schema.sql?raw";
import { getOrCreateUser } from "../src/db/repositories/users";
import { findOrCreateProject, getProjectById } from "../src/db/repositories/projects";
import { switchMainProject } from "../src/domain/projects";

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

describe("switchMainProject", () => {
  it("flips the old main project to past and marks the new one main", async () => {
    const userId = "U_switch_main_1";
    await getOrCreateUser(env.DB, userId);
    const original = await switchMainProject(env.DB, userId, "案件A");
    expect(original.kind).toBe("main");

    const switched = await switchMainProject(env.DB, userId, "案件B");
    expect(switched.kind).toBe("main");
    expect(switched.name).toBe("案件B");

    const oldProject = await getProjectById(env.DB, original.id);
    expect(oldProject?.kind).toBe("past");
  });

  it("forces a project back to main even if it was previously past or spot", async () => {
    const userId = "U_switch_main_2";
    await getOrCreateUser(env.DB, userId);
    const spot = await findOrCreateProject(env.DB, userId, "副案件", "spot");

    await switchMainProject(env.DB, userId, "メイン案件1");
    const revived = await switchMainProject(env.DB, userId, "副案件");
    expect(revived.id).toBe(spot.id);
    expect(revived.kind).toBe("main");
  });
});
