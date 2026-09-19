import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { env } from "cloudflare:test";
import schema from "../src/db/schema.sql?raw";
import { getOrCreateUser } from "../src/db/repositories/users";
import { runWeeklyReminder, type RemindUser } from "../src/cron/weeklyReminder";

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
  for (const id of ["U_reminder_1", "U_reminder_2", "U_reminder_3"]) {
    await getOrCreateUser(env.DB, id);
  }
});

describe("runWeeklyReminder", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("still reminds everyone else when one user's reminder throws", async () => {
    const attempted: string[] = [];
    const remind: RemindUser = vi.fn(async (_env, _client, user) => {
      attempted.push(user.line_user_id);
      // A Claude call or LINE push failing for one user used to abort the
      // whole loop, silently skipping everyone after them.
      if (user.line_user_id === "U_reminder_2") throw new Error("LINE push failed");
    });

    // The failure above makes runWeeklyReminder call notifyError, which is
    // not injectable and pushes to the real LINE API with real .dev.vars
    // credentials if fetch isn't stubbed — this used to page the admin's
    // actual LINE account on every test run.
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(runWeeklyReminder(env, remind)).resolves.toBeUndefined();

    expect(attempted).toEqual(["U_reminder_1", "U_reminder_2", "U_reminder_3"]);
    expect(consoleError).toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.line.me/v2/bot/message/push",
      expect.anything()
    );
    consoleError.mockRestore();
  });

  it("reminds every active user when nothing fails", async () => {
    const attempted: string[] = [];
    const remind: RemindUser = async (_env, _client, user) => {
      attempted.push(user.line_user_id);
    };
    await runWeeklyReminder(env, remind);
    expect(attempted).toHaveLength(3);
  });
});
