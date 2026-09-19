import type { Env, UserRow } from "../types";
import { getUser } from "../db/repositories/users";

interface LineVerifyResponse {
  sub: string;
  aud: string;
  iss: string;
  exp: number;
}

/**
 * Verifies a LIFF-issued ID token against LINE's endpoint and returns the
 * LINE user ID (the `sub` claim, same value as users.line_user_id) if valid.
 * Re-verifies on every request rather than checking the JWT signature
 * locally — simplest option and negligible latency at this user count.
 */
export async function verifyLiffIdToken(idToken: string, env: Env): Promise<string | null> {
  const res = await fetch("https://api.line.me/oauth2/v2.1/verify", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ id_token: idToken, client_id: env.LIFF_CHANNEL_ID }),
  });
  if (!res.ok) return null;

  const data = (await res.json()) as LineVerifyResponse;
  if (data.aud !== env.LIFF_CHANNEL_ID || data.iss !== "https://access.line.me") return null;
  return data.sub;
}

export type AuthResult =
  | {
      ok: true;
      /** The account that actually logged in. */
      user: UserRow;
      /** The account this request should read and write — the demo
       * account while a view override is set, otherwise the caller's own.
       * Every authenticated route uses this; the LINE webhook and the
       * weekly cron never do, so incoming conversations keep landing in
       * the real account regardless of what the web app is showing. */
      effectiveUserId: string;
    }
  | { ok: false; response: Response };

/**
 * Requires a valid LIFF ID token and a user who has already talked to the
 * bot on LINE. Deliberately looks up the user with getUser (not
 * getOrCreateUser) — someone who's never messaged the bot has no onboarded
 * profile/main-project state, and there's no web-only onboarding flow to
 * resolve that; they're told to message the bot first instead.
 */
export async function requireLineUser(request: Request, env: Env): Promise<AuthResult> {
  const header = request.headers.get("Authorization");
  const idToken = header?.startsWith("Bearer ") ? header.slice(7) : null;
  if (!idToken) {
    return { ok: false, response: new Response("missing bearer token", { status: 401 }) };
  }

  const lineUserId = await verifyLiffIdToken(idToken, env);
  if (!lineUserId) {
    return { ok: false, response: new Response("invalid id token", { status: 401 }) };
  }

  const user = await getUser(env.DB, lineUserId);
  if (!user) {
    return { ok: false, response: new Response("please message the bot on LINE first", { status: 404 }) };
  }

  return { ok: true, user, effectiveUserId: user.view_as_user_id ?? user.line_user_id };
}
