import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { env } from "cloudflare:test";
import schema from "../src/db/schema.sql?raw";
import { getOrCreateUser } from "../src/db/repositories/users";
import { requireLineUser } from "../src/api/auth";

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

afterEach(() => {
  vi.unstubAllGlobals();
});

function mockLineVerify(response: unknown, ok = true) {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      ok,
      json: async () => response,
    })
  );
}

describe("requireLineUser", () => {
  it("rejects a request with no Authorization header", async () => {
    const request = new Request("https://example.com/api/entries");
    const result = await requireLineUser(request, env);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(401);
  });

  it("rejects when LINE's verify endpoint reports failure", async () => {
    mockLineVerify({}, false);
    const request = new Request("https://example.com/api/entries", {
      headers: { Authorization: "Bearer bad-token" },
    });
    const result = await requireLineUser(request, env);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(401);
  });

  it("rejects when the token's audience doesn't match the configured channel", async () => {
    mockLineVerify({ sub: "Uabc", aud: "someone-elses-channel", iss: "https://access.line.me" });
    const request = new Request("https://example.com/api/entries", {
      headers: { Authorization: "Bearer token" },
    });
    const result = await requireLineUser(request, env);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(401);
  });

  it("rejects a valid token for a user who has never messaged the bot", async () => {
    mockLineVerify({ sub: "U_never_messaged", aud: env.LIFF_CHANNEL_ID, iss: "https://access.line.me" });
    const request = new Request("https://example.com/api/entries", {
      headers: { Authorization: "Bearer token" },
    });
    const result = await requireLineUser(request, env);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(404);
  });

  it("resolves an authenticated existing user", async () => {
    const userId = "U_auth_existing";
    await getOrCreateUser(env.DB, userId);
    mockLineVerify({ sub: userId, aud: env.LIFF_CHANNEL_ID, iss: "https://access.line.me" });
    const request = new Request("https://example.com/api/entries", {
      headers: { Authorization: "Bearer token" },
    });
    const result = await requireLineUser(request, env);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.user.line_user_id).toBe(userId);
  });

  it("accepts a ?token= query param on a download route (no Authorization header possible from a direct browser navigation)", async () => {
    const userId = "U_auth_download";
    await getOrCreateUser(env.DB, userId);
    mockLineVerify({ sub: userId, aud: env.LIFF_CHANNEL_ID, iss: "https://access.line.me" });
    const request = new Request("https://example.com/api/documents/career-history.pdf?token=token");
    const result = await requireLineUser(request, env);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.user.line_user_id).toBe(userId);
  });

  it("ignores ?token= on a non-download route — it isn't a second auth channel for the whole API", async () => {
    const userId = "U_auth_not_download";
    await getOrCreateUser(env.DB, userId);
    mockLineVerify({ sub: userId, aud: env.LIFF_CHANNEL_ID, iss: "https://access.line.me" });
    const request = new Request("https://example.com/api/entries?token=token");
    const result = await requireLineUser(request, env);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(401);
  });
});
