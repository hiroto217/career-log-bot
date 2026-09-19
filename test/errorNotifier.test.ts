import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { env } from "cloudflare:test";
import schema from "../src/db/schema.sql?raw";
import { notifyError } from "../src/domain/errorNotifier";
import type { Env } from "../src/types";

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

afterEach(async () => {
  await env.DB.prepare("DELETE FROM error_notifications").run();
  vi.restoreAllMocks();
});

/** Counts LINE push calls without hitting the network. */
function stubLinePush() {
  return vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 200 }));
}

function envWithAdmin(adminId?: string): Env {
  return { ...env, ADMIN_LINE_USER_ID: adminId } as unknown as Env;
}

async function rows() {
  const { results } = await env.DB.prepare(
    "SELECT context, message, notified FROM error_notifications ORDER BY id"
  ).all<{ context: string; message: string; notified: number }>();
  return results;
}

describe("notifyError", () => {
  it("記録したうえで管理者にLINE通知する", async () => {
    const push = stubLinePush();
    vi.spyOn(console, "error").mockImplementation(() => {});

    await notifyError(envWithAdmin("U_admin"), "週次リマインダー", new Error("送信に失敗"));

    const saved = await rows();
    expect(saved).toHaveLength(1);
    expect(saved[0]!.context).toBe("週次リマインダー");
    expect(saved[0]!.message).toContain("送信に失敗");
    expect(saved[0]!.notified).toBe(1);
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("1時間あたりの通知数を超えたら記録だけ行い、通知は止める", async () => {
    const push = stubLinePush();
    vi.spyOn(console, "error").mockImplementation(() => {});

    // 上限は3件。5件起こしても押し出されるのは3件まで。
    for (let i = 0; i < 5; i++) {
      await notifyError(envWithAdmin("U_admin"), "LINEイベント処理", new Error(`失敗 ${i}`));
    }

    const saved = await rows();
    // 失敗はすべて記録に残ること（通知を止めても調査できる）。
    expect(saved).toHaveLength(5);
    expect(saved.filter((r) => r.notified === 1)).toHaveLength(3);
    expect(push).toHaveBeenCalledTimes(3);
  });

  it("管理者IDが未設定なら記録だけ行う", async () => {
    const push = stubLinePush();
    vi.spyOn(console, "error").mockImplementation(() => {});

    await notifyError(envWithAdmin(undefined), "テスト", new Error("通知先なし"));

    const saved = await rows();
    expect(saved).toHaveLength(1);
    expect(saved[0]!.notified).toBe(0);
    expect(push).not.toHaveBeenCalled();
  });

  it("通知そのものが失敗しても例外を投げない", async () => {
    // 障害対応の途中で呼ばれるため、ここで throw すると本体まで巻き込む。
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("LINE API down"));
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(
      notifyError(envWithAdmin("U_admin"), "テスト", new Error("元のエラー"))
    ).resolves.toBeUndefined();
    expect(consoleError).toHaveBeenCalled();
  });
});
