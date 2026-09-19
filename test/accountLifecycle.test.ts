import { beforeAll, describe, expect, it } from "vitest";
import { env } from "cloudflare:test";
import schema from "../src/db/schema.sql?raw";
import { getOrCreateUser, getUser, listActiveUsers, setUserStatus } from "../src/db/repositories/users";
import { findOrCreateProject, listProjectsForUser } from "../src/db/repositories/projects";
import { insertManualEntry, listEntriesForUser } from "../src/db/repositories/entries";
import { updateProfileFields, getProfile } from "../src/db/repositories/profiles";
import { createSession, appendTurn } from "../src/db/repositories/sessions";
import { handleAccountRoute } from "../src/routes/api/account";
import type { UserRow } from "../src/types";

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

/** Builds an account with a row in every table, so deletion is exercised
 * against the full foreign-key graph rather than a bare user row. */
async function seedFullAccount(userId: string) {
  await getOrCreateUser(env.DB, userId);
  await updateProfileFields(env.DB, userId, { career_summary: `${userId} の職務要約` });
  const project = await findOrCreateProject(env.DB, userId, `${userId} の案件`, "main");
  const session = await createSession(env.DB, userId, "adhoc", "opening", project.id);
  await appendTurn(env.DB, session.id, 1, "bot", "今週どうでしたか");
  await appendTurn(env.DB, session.id, 2, "user", "設計をしていました");
  await insertManualEntry(env.DB, userId, {
    project_id: project.id,
    period_start: null,
    period_end: null,
    role: null,
    technologies: [],
    task_summary: `${userId} の記録`,
    achievements: null,
    process: null,
  });
  await env.DB.prepare("UPDATE users SET current_main_project_id = ? WHERE line_user_id = ?")
    .bind(project.id, userId)
    .run();
  return (await getUser(env.DB, userId))!;
}

function del(user: UserRow, { confirm = "delete-my-data", method = "DELETE" } = {}) {
  const url = new URL(`https://example.com/api/account?confirm=${confirm}`);
  return handleAccountRoute(new Request(url, { method }), env, user, url);
}

describe("ブロック・再フォローの状態", () => {
  it("blocked にすると週次リマインダーの対象から外れ、active で戻る", async () => {
    const userId = "U_block";
    await getOrCreateUser(env.DB, userId);
    expect((await listActiveUsers(env.DB)).map((u) => u.line_user_id)).toContain(userId);

    await setUserStatus(env.DB, userId, "blocked");
    expect((await listActiveUsers(env.DB)).map((u) => u.line_user_id)).not.toContain(userId);

    await setUserStatus(env.DB, userId, "active");
    expect((await listActiveUsers(env.DB)).map((u) => u.line_user_id)).toContain(userId);
  });

  it("DEMO_ アカウントは view_as_user_id から参照されていなくても対象から外れる", async () => {
    const owner = "U_view_owner";
    const demo = "DEMO_view_target";
    await getOrCreateUser(env.DB, owner);
    await getOrCreateUser(env.DB, demo);

    // 誰の view_as_user_id からも参照されていない状態（npm run view:real 切り替え後
    // に再現する状態）でも除外されること。
    let ids = (await listActiveUsers(env.DB)).map((u) => u.line_user_id);
    expect(ids).toContain(owner);
    expect(ids).not.toContain(demo);

    await env.DB.prepare("UPDATE users SET view_as_user_id = ? WHERE line_user_id = ?")
      .bind(demo, owner)
      .run();
    ids = (await listActiveUsers(env.DB)).map((u) => u.line_user_id);
    expect(ids).not.toContain(demo);
  });
});

describe("handleAccountRoute", () => {
  it("全テーブルからそのユーザーのデータを消す", async () => {
    const user = await seedFullAccount("U_del_full");
    expect((await del(user)).status).toBe(200);

    expect(await getUser(env.DB, user.line_user_id)).toBeNull();
    expect(await getProfile(env.DB, user.line_user_id)).toBeNull();
    expect(await listProjectsForUser(env.DB, user.line_user_id)).toHaveLength(0);
    expect(await listEntriesForUser(env.DB, user.line_user_id)).toHaveLength(0);

    const sessions = await env.DB.prepare("SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?")
      .bind(user.line_user_id)
      .first<{ n: number }>();
    expect(sessions?.n).toBe(0);
    // conversation_turns hang off sessions, not the user — easy to leave behind.
    const turns = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM conversation_turns WHERE session_id NOT IN (SELECT id FROM sessions)"
    ).first<{ n: number }>();
    expect(turns?.n).toBe(0);
  });

  it("他人のデータには一切触れない", async () => {
    const victim = await seedFullAccount("U_del_victim");
    const bystander = await seedFullAccount("U_del_bystander");

    expect((await del(victim)).status).toBe(200);

    expect(await getUser(env.DB, bystander.line_user_id)).not.toBeNull();
    expect(await listEntriesForUser(env.DB, bystander.line_user_id)).toHaveLength(1);
    expect(await listProjectsForUser(env.DB, bystander.line_user_id)).toHaveLength(1);
  });

  it("他のアカウントから閲覧されていても削除できる", async () => {
    const target = await seedFullAccount("U_del_viewed");
    const viewer = await seedFullAccount("U_del_viewer");
    await env.DB.prepare("UPDATE users SET view_as_user_id = ? WHERE line_user_id = ?")
      .bind(target.line_user_id, viewer.line_user_id)
      .run();

    // The dangling view pointer would otherwise trip the foreign key.
    expect((await del(target)).status).toBe(200);
    expect((await getUser(env.DB, viewer.line_user_id))?.view_as_user_id).toBeNull();
  });

  it("デモ表示中は削除を拒否する", async () => {
    const owner = await seedFullAccount("U_del_owner");
    const demo = await seedFullAccount("DEMO_del");
    await env.DB.prepare("UPDATE users SET view_as_user_id = ? WHERE line_user_id = ?")
      .bind(demo.line_user_id, owner.line_user_id)
      .run();

    const withOverride = (await getUser(env.DB, owner.line_user_id))!;
    expect((await del(withOverride)).status).toBe(409);
    // Neither account may have been touched.
    expect(await getUser(env.DB, owner.line_user_id)).not.toBeNull();
    expect(await getUser(env.DB, demo.line_user_id)).not.toBeNull();
  });

  it("確認パラメータとメソッドを検証する", async () => {
    const user = await seedFullAccount("U_del_guard");
    expect((await del(user, { confirm: "nope" })).status).toBe(400);
    expect((await del(user, { method: "GET" })).status).toBe(405);
    // 弾かれた呼び出しで消えていないこと。
    expect(await getUser(env.DB, user.line_user_id)).not.toBeNull();
  });
});
