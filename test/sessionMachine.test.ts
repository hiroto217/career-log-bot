import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { env } from "cloudflare:test";
import type Anthropic from "@anthropic-ai/sdk";
import schema from "../src/db/schema.sql?raw";

vi.mock("../src/ai/prompts/interview", () => ({
  decideFollowupOrConfirm: vi.fn(),
}));
vi.mock("../src/ai/prompts/classify", () => ({
  classifyAffirmative: vi.fn(),
  classifyIntent: vi.fn(),
}));
vi.mock("../src/ai/prompts/extract", () => ({
  extractEntries: vi.fn(),
}));

import { decideFollowupOrConfirm } from "../src/ai/prompts/interview";
import { classifyAffirmative } from "../src/ai/prompts/classify";
import { extractEntries } from "../src/ai/prompts/extract";
import { handleContinueConversation, isEndWord, startFridaySession } from "../src/domain/sessionMachine";
import { createSession, updateSessionProgress, appendTurn } from "../src/db/repositories/sessions";
import { getOrCreateUser } from "../src/db/repositories/users";
import { TURN_CAP } from "../src/config";

const fakeClient = {} as Anthropic;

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

beforeEach(() => {
  vi.mocked(decideFollowupOrConfirm).mockReset();
  vi.mocked(classifyAffirmative).mockReset();
  vi.mocked(extractEntries).mockReset();
});

describe("isEndWord", () => {
  it("matches an exact end word", () => {
    expect(isEndWord("終了")).toBe(true);
    expect(isEndWord("ここまで")).toBe(true);
  });
  it("does not match unrelated text", () => {
    expect(isEndWord("今週はAPIを実装しました")).toBe(false);
  });
});

describe("session flow: opening -> followup -> confirm -> finalize", () => {
  it("walks a Friday session through both fixed questions before calling the AI", async () => {
    const userId = "U_flow_1";
    await getOrCreateUser(env.DB, userId);

    const opening = await startFridaySession(env.DB, fakeClient, userId, null);
    expect(opening).toContain("取り組んだこと");

    // First answer: still within the fixed opening questions, no AI call yet.
    const reply1 = await handleContinueConversation(env.DB, fakeClient, userId, null, "案件Aの実装をしました");
    expect(reply1).toContain("技術・ツール");
    expect(decideFollowupOrConfirm).not.toHaveBeenCalled();

    // Second answer: opening questions exhausted, falls through to the AI decision.
    vi.mocked(decideFollowupOrConfirm).mockResolvedValueOnce({
      action: "confirm",
      message: "これで終えてよいですか？（未使用のプレースホルダー）",
    });
    // Entering confirm phase now builds a real preview from extraction, so
    // the caller-supplied placeholder message above is always overridden.
    vi.mocked(extractEntries).mockResolvedValueOnce([
      {
        project: { type: "main" },
        period_start: null,
        period_end: null,
        role: "実装",
        technologies: ["TypeScript", "D1"],
        task_summary: "案件Aの実装",
        achievements: null,
        process: null,
      },
    ]);
    const reply2 = await handleContinueConversation(env.DB, fakeClient, userId, null, "TypeScriptとD1を使いました");
    expect(reply2).toContain("以下の内容で記録します");
    expect(reply2).toContain("案件Aの実装");
    expect(decideFollowupOrConfirm).toHaveBeenCalledTimes(1);

    // Confirmation: affirmative reply re-extracts (same transcript) and finalizes.
    vi.mocked(classifyAffirmative).mockResolvedValueOnce(true);
    vi.mocked(extractEntries).mockResolvedValueOnce([
      {
        project: { type: "main" },
        period_start: null,
        period_end: null,
        role: "実装",
        technologies: ["TypeScript", "D1"],
        task_summary: "案件Aの実装",
        achievements: null,
        process: null,
      },
    ]);
    const reply3 = await handleContinueConversation(env.DB, fakeClient, userId, null, "はい");
    expect(reply3).toContain("記録しました");

    const entries = await env.DB.prepare("SELECT * FROM entries WHERE user_id = ?").bind(userId).all();
    expect(entries.results).toHaveLength(1);
    expect(entries.results[0]!.task_summary).toBe("案件Aの実装");

    const session = await env.DB.prepare("SELECT status FROM sessions WHERE user_id = ? ORDER BY id DESC LIMIT 1")
      .bind(userId)
      .first<{ status: string }>();
    expect(session?.status).toBe("completed");
  });

  it("short-circuits to confirm on an end word without calling the AI decision", async () => {
    const userId = "U_flow_2";
    await getOrCreateUser(env.DB, userId);
    await startFridaySession(env.DB, fakeClient, userId, null);
    await handleContinueConversation(env.DB, fakeClient, userId, null, "案件Aの件です");

    // Nothing extractable in this stub conversation — buildConfirmPreview
    // falls back to its "found nothing" wording rather than a bullet list.
    vi.mocked(extractEntries).mockResolvedValueOnce([]);
    const reply = await handleContinueConversation(env.DB, fakeClient, userId, null, "ここまでにします");
    expect(reply).toContain("終了してよいですか");
    expect(decideFollowupOrConfirm).not.toHaveBeenCalled();

    const session = await env.DB.prepare(
      "SELECT status, phase FROM sessions WHERE user_id = ? ORDER BY id DESC LIMIT 1"
    )
      .bind(userId)
      .first<{ status: string; phase: string }>();
    expect(session?.status).toBe("awaiting_confirmation");
    expect(session?.phase).toBe("confirm");
  });

  it("forces confirm once TURN_CAP is reached, regardless of what the AI would suggest", async () => {
    const userId = "U_flow_3";
    await getOrCreateUser(env.DB, userId);
    const session = await createSession(env.DB, userId, "adhoc", "followup", null, TURN_CAP - 1);
    await appendTurn(env.DB, session.id, TURN_CAP - 1, "user", "seed turn");

    // Even if the AI would want to keep going, the Worker must not call it once the cap is hit.
    vi.mocked(decideFollowupOrConfirm).mockResolvedValueOnce({
      action: "ask_followup",
      message: "もっと教えてください",
    });
    vi.mocked(extractEntries).mockResolvedValueOnce([]);

    const reply = await handleContinueConversation(env.DB, fakeClient, userId, null, "最後の回答です");
    expect(reply).toContain("終了してよいですか");
    expect(decideFollowupOrConfirm).not.toHaveBeenCalled();

    const updated = await env.DB.prepare("SELECT status, turn_count FROM sessions WHERE id = ?")
      .bind(session.id)
      .first<{ status: string; turn_count: number }>();
    expect(updated?.status).toBe("awaiting_confirmation");
    expect(updated?.turn_count).toBe(TURN_CAP);
  });

  it("loops back to a fresh preview when the user corrects the confirm summary, then finalizes on affirmation", async () => {
    const userId = "U_flow_correction";
    await getOrCreateUser(env.DB, userId);

    // First message bootstraps an ad-hoc session (turn 1); AI immediately
    // decides we have enough, so the preview shows "案件Bの設計".
    vi.mocked(decideFollowupOrConfirm).mockResolvedValueOnce({ action: "confirm", message: "unused" });
    vi.mocked(extractEntries).mockResolvedValueOnce([
      {
        project: { type: "main" },
        period_start: null,
        period_end: null,
        role: null,
        technologies: [],
        task_summary: "案件Bの設計",
        achievements: null,
        process: null,
      },
    ]);
    const preview1 = await handleContinueConversation(env.DB, fakeClient, userId, null, "案件Bの設計をしました");
    expect(preview1).toContain("案件Bの設計");

    // User corrects instead of affirming — must not finalize yet, and must
    // show an updated preview built from the corrected transcript.
    vi.mocked(classifyAffirmative).mockResolvedValueOnce(false);
    vi.mocked(extractEntries).mockResolvedValueOnce([
      {
        project: { type: "main" },
        period_start: null,
        period_end: null,
        role: null,
        technologies: ["Figma"],
        task_summary: "案件Bの画面設計",
        achievements: null,
        process: null,
      },
    ]);
    const preview2 = await handleContinueConversation(
      env.DB,
      fakeClient,
      userId,
      null,
      "設計というより画面設計です、Figmaを使いました"
    );
    expect(preview2).toContain("以下の内容で記録します");
    expect(preview2).toContain("案件Bの画面設計");
    expect(await env.DB.prepare("SELECT COUNT(*) as c FROM entries WHERE user_id = ?").bind(userId).first<{ c: number }>()).toEqual({ c: 0 });

    // Now affirming finalizes using the corrected content.
    vi.mocked(classifyAffirmative).mockResolvedValueOnce(true);
    vi.mocked(extractEntries).mockResolvedValueOnce([
      {
        project: { type: "main" },
        period_start: null,
        period_end: null,
        role: null,
        technologies: ["Figma"],
        task_summary: "案件Bの画面設計",
        achievements: null,
        process: null,
      },
    ]);
    const final = await handleContinueConversation(env.DB, fakeClient, userId, null, "はい");
    expect(final).toContain("記録しました");

    const entries = await env.DB.prepare("SELECT task_summary FROM entries WHERE user_id = ?")
      .bind(userId)
      .all<{ task_summary: string }>();
    expect(entries.results).toHaveLength(1);
    expect(entries.results[0]!.task_summary).toBe("案件Bの画面設計");
  });

  it("bootstraps an ad-hoc session from an unprompted message instead of asking the fixed opener", async () => {
    const userId = "U_flow_4";
    await getOrCreateUser(env.DB, userId);

    vi.mocked(decideFollowupOrConfirm).mockResolvedValueOnce({
      action: "ask_followup",
      message: "もう少し詳しく教えてください",
    });

    const reply = await handleContinueConversation(
      env.DB,
      fakeClient,
      userId,
      null,
      "今日は後輩のレビューをしました"
    );
    expect(reply).toBe("もう少し詳しく教えてください");

    const session = await env.DB.prepare(
      "SELECT trigger, phase, turn_count FROM sessions WHERE user_id = ? ORDER BY id DESC LIMIT 1"
    )
      .bind(userId)
      .first<{ trigger: string; phase: string; turn_count: number }>();
    expect(session?.trigger).toBe("adhoc");
    expect(session?.turn_count).toBe(1);
  });
});

describe("stale session handling", () => {
  it("treats a long-silent session as abandoned and starts fresh", async () => {
    const userId = "U_stale_1";
    await getOrCreateUser(env.DB, userId);
    const session = await createSession(env.DB, userId, "adhoc", "followup", null, 1);
    // Backdate the only turn well past SESSION_STALE_HOURS.
    await env.DB.prepare(
      "INSERT INTO conversation_turns (session_id, turn_number, role, message, created_at) VALUES (?, 1, 'user', 'old message', datetime('now', '-2 days'))"
    )
      .bind(session.id)
      .run();
    await updateSessionProgress(env.DB, session.id, { status: "active" });

    vi.mocked(decideFollowupOrConfirm).mockResolvedValueOnce({
      action: "ask_followup",
      message: "新しい会話です",
    });

    await handleContinueConversation(env.DB, fakeClient, userId, null, "新しい話題です");

    const oldSession = await env.DB.prepare("SELECT status FROM sessions WHERE id = ?")
      .bind(session.id)
      .first<{ status: string }>();
    expect(oldSession?.status).toBe("abandoned");

    const sessionCount = await env.DB.prepare("SELECT COUNT(*) as c FROM sessions WHERE user_id = ?")
      .bind(userId)
      .first<{ c: number }>();
    expect(sessionCount?.c).toBe(2);
  });
});
