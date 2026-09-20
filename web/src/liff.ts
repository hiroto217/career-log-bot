import liff from "@line/liff";

/**
 * withLoginOnExternalBrowser is required for a valid ID token outside the
 * LINE app's in-app browser (e.g. a desktop browser): without it, init()
 * completes without ever running the LINE Login redirect, so
 * liff.getIDToken() returns a token our backend rejects (or none at all).
 * Inside the LINE app this flag is a no-op — login there already happens
 * automatically during init() regardless.
 */
export async function initLiff(): Promise<void> {
  await liff.init({ liffId: import.meta.env.VITE_LIFF_ID, withLoginOnExternalBrowser: true });
}

/**
 * Always call this fresh right before a request rather than caching the
 * token in React state — LIFF ID tokens are short-lived and the SDK
 * refreshes them internally after init().
 */
export function getIdToken(): string {
  const token = liff.getIDToken();
  if (!token) throw new Error("LIFFのID Tokenを取得できませんでした。再度ログインしてください。");
  return token;
}

/**
 * Opens a URL in the device's actual browser instead of LINE's in-app one.
 * Needed for file downloads: LINE's iOS in-app browser doesn't reliably
 * support the blob-URL + synthetic-click trick (the button silently does
 * nothing), but a real browser handles Content-Disposition natively.
 */
export function openExternal(url: string): void {
  liff.openWindow({ url, external: true });
}

const REAUTH_ATTEMPTED_KEY = "career-log-bot:reauth-attempted";

/**
 * Called when the backend rejects our ID token (401). This happens when a
 * browser has stale LIFF session state left over from an earlier broken
 * login (e.g. a regular — non-private — window that previously hit the
 * external-browser login issue withLoginOnExternalBrowser fixes): the SDK
 * believes it's already logged in and never re-runs the login flow, so it
 * keeps serving an invalid token. logout() clears that cached state so the
 * next login() is genuinely fresh. Guarded by a per-tab sessionStorage flag
 * so a persistently misconfigured backend can't cause a redirect loop.
 */
export function reauthenticate(): void {
  if (sessionStorage.getItem(REAUTH_ATTEMPTED_KEY)) {
    throw new Error("再ログインしても認証に失敗しました。時間をおいて再度お試しください。");
  }
  sessionStorage.setItem(REAUTH_ATTEMPTED_KEY, "1");
  liff.logout();
  liff.login({ redirectUri: window.location.href });
}
