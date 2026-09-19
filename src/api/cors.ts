import type { Env } from "../types";

/**
 * Allowlist-based CORS (never "*") — these responses carry personal career
 * data, so origin checking is cheap insurance even though bearer-token auth
 * (not cookies) means a wildcard would technically also "work".
 */
export function corsHeaders(origin: string | null, env: Env): HeadersInit {
  const allowed = env.ALLOWED_ORIGINS.split(",").map((s) => s.trim());
  const allowOrigin = origin && allowed.includes(origin) ? origin : allowed[0]!;
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "GET,POST,PATCH,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    Vary: "Origin",
  };
}

export function withCorsHeaders(res: Response, headers: HeadersInit): Response {
  const merged = new Response(res.body, res);
  for (const [key, value] of Object.entries(headers)) {
    merged.headers.set(key, value as string);
  }
  return merged;
}
