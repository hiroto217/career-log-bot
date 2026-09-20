import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { env } from "cloudflare:test";
import schema from "../src/db/schema.sql?raw";
import { getOrCreateUser, setPendingAction } from "../src/db/repositories/users";
import { getClaudeClient } from "../src/ai/claude";
import { handleEvent } from "../src/routes/webhook";
import { ONBOARDING_PROMPT, PROFILE_UPDATE_PROMPT } from "../src/domain/onboarding";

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

function followEvent(userId: string) {
  return {
    type: "follow",
    webhookEventId: `ev_${userId}`,
    replyToken: `reply_${userId}`,
    source: { type: "user", userId },
    timestamp: Date.now(),
  };
}

function messageEvent(userId: string, text: string) {
  return {
    type: "message",
    webhookEventId: `ev_${userId}_${text}`,
    replyToken: `reply_${userId}_${text}`,
    source: { type: "user", userId },
    timestamp: Date.now(),
    message: { type: "text", id: "msg_1", text },
  };
}

function stubLineFetch() {
  const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function repliedTexts(fetchMock: ReturnType<typeof vi.fn>): string[] {
  const call = fetchMock.mock.calls[0]!;
  const body = JSON.parse((call[1] as RequestInit).body as string);
  return body.messages.map((m: { text: string }) => m.text);
}

describe("handleEvent（follow：再フォロー時のプロンプト再送）", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("awaiting_profile_name のとき ONBOARDING_PROMPT を再送する", async () => {
    const userId = "U_follow_new";
    await getOrCreateUser(env.DB, userId);
    const fetchMock = stubLineFetch();

    await handleEvent(followEvent(userId), env, getClaudeClient(env));

    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.line.me/v2/bot/message/reply",
      expect.anything()
    );
    expect(repliedTexts(fetchMock)).toEqual([ONBOARDING_PROMPT]);
  });

  it("awaiting_profile_name_update のとき PROFILE_UPDATE_PROMPT を再送する", async () => {
    const userId = "U_follow_update";
    await getOrCreateUser(env.DB, userId);
    await setPendingAction(env.DB, userId, "awaiting_profile_name_update");
    const fetchMock = stubLineFetch();

    await handleEvent(followEvent(userId), env, getClaudeClient(env));

    expect(repliedTexts(fetchMock)).toEqual([PROFILE_UPDATE_PROMPT]);
  });

  it("pending_action が null のときは何も再送しない", async () => {
    const userId = "U_follow_onboarded";
    await getOrCreateUser(env.DB, userId);
    await setPendingAction(env.DB, userId, null);
    const fetchMock = stubLineFetch();

    await handleEvent(followEvent(userId), env, getClaudeClient(env));

    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("handleEvent（マイページ要求：LIFF URLはボタンの裏に隠す）", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("「マイページ」に対してボタン付きテンプレートで返信し、本文にはLIFF URLを出さない", async () => {
    const userId = "U_dashboard_1";
    await getOrCreateUser(env.DB, userId);
    const fetchMock = stubLineFetch();

    await handleEvent(messageEvent(userId, "マイページ"), env, getClaudeClient(env));

    expect(fetchMock).toHaveBeenCalledWith("https://api.line.me/v2/bot/message/reply", expect.anything());
    const call = fetchMock.mock.calls[0]!;
    const body = JSON.parse((call[1] as RequestInit).body as string);
    const message = body.messages[0];

    expect(message.type).toBe("template");
    // The raw liff.line.me URL must never appear where the user can see it
    // — only inside the button's own uri field.
    expect(message.altText).not.toContain("liff.line.me");
    expect(message.template.text).not.toContain("liff.line.me");
    expect(message.template.actions[0].uri).toBe(env.LIFF_URL);
    expect(message.template.actions[0].label).toBeTruthy();
  });

  it("pending_action 中でも「マイページ」を優先し、保留中の回答としては扱わない", async () => {
    const userId = "U_dashboard_2";
    await getOrCreateUser(env.DB, userId); // pending_action = awaiting_profile_name
    const fetchMock = stubLineFetch();

    await handleEvent(messageEvent(userId, "マイページ"), env, getClaudeClient(env));

    const call = fetchMock.mock.calls[0]!;
    const body = JSON.parse((call[1] as RequestInit).body as string);
    expect(body.messages[0].type).toBe("template");
  });
});
