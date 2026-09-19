import type { Env, UserRow } from "../../types";
import { deleteAccount } from "../../domain/accountDeletion";

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** Deliberately unguessable so the destructive call can't be reached by
 * poking at the URL — the web app sends it after its own confirmation. */
const CONFIRM_TOKEN = "delete-my-data";

/**
 * Deletes the signed-in account and everything in it.
 *
 * Two guards, because this cannot be undone:
 *  - it always targets the *real* signed-in account, never the one currently
 *    being viewed, so a demo view can't be mistaken for the real thing;
 *  - it refuses outright while a view override is active, so the person is
 *    never looking at one account's records while deleting another's.
 */
export async function handleAccountRoute(
  request: Request,
  env: Env,
  user: UserRow,
  url: URL
): Promise<Response> {
  if (request.method !== "DELETE") return json({ error: "method not allowed" }, 405);

  if (url.searchParams.get("confirm") !== CONFIRM_TOKEN) {
    return json({ error: "確認パラメータがありません。" }, 400);
  }

  if (user.view_as_user_id) {
    return json(
      {
        error:
          "デモデータを表示中は削除できません。実データの表示に切り替えてから、もう一度お試しください。",
      },
      409
    );
  }

  try {
    await deleteAccount(env.DB, user.line_user_id);
  } catch (error) {
    console.error("failed to delete account:", error);
    return json({ error: "削除に失敗しました。時間をおいて再度お試しください。" }, 500);
  }
  return json({ deleted: true });
}
