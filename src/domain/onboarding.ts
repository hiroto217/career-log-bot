import { upsertProfileNameStatement } from "../db/repositories/profiles";
import { setPendingAction, setPendingActionStatement } from "../db/repositories/users";
import type { PendingAction } from "../types";

export const ONBOARDING_PROMPT =
  "はじめまして！📝 キャリア記録Botです。日々のお仕事をLINEでゆるっと記録して、職務経歴書づくりをお手伝いします。\n\n" +
  "ご利用の前に利用規約とプライバシーポリシーをご確認ください（入力内容はAIでの解析のため外部サービスに送信されます）。\n" +
  "利用規約: https://career-log-bot-web.hirhiroto217.workers.dev/terms\n" +
  "プライバシーポリシー: https://career-log-bot-web.hirhiroto217.workers.dev/privacy\n\n" +
  "まずはお名前を教えてください（経歴書に使います）！";

export const PROFILE_UPDATE_PROMPT = "新しいお名前を教えてください。";

/**
 * Handles a reply while users.pending_action is set. Returns the bot's next
 * message. Text while pending_action is set is taken as the literal answer —
 * no intent classification runs here (plan §6).
 */
export async function handlePendingAction(
  db: D1Database,
  userId: string,
  pendingAction: Exclude<PendingAction, null>,
  message: string
): Promise<string> {
  const name = message.trim();

  switch (pendingAction) {
    case "awaiting_profile_name":
    case "awaiting_profile_name_update": {
      // Leave pending_action untouched on a blank reply so the next message
      // retries this same step instead of silently saving an empty name.
      if (!name) {
        return pendingAction === "awaiting_profile_name"
          ? "お名前が読み取れませんでした。もう一度、お名前を教えてください。"
          : PROFILE_UPDATE_PROMPT;
      }
      // Batched so a failure between the two writes can't leave
      // pending_action stuck after the name was already saved.
      await db.batch([
        upsertProfileNameStatement(db, userId, name),
        setPendingActionStatement(db, userId, null),
      ]);
      return pendingAction === "awaiting_profile_name"
        ? `${name}さん、よろしくお願いします！🙌\n毎週金曜18時に「今週どうでした？」って聞きに来ますが、それ以外のときでも話しかけてもらえればいつでも記録できます💬\n過去に作った職務経歴書があれば、下のリッチメニューの「過去経歴書のインポート」からサクッと取り込めますよ📄✨`
        : `お名前を「${name}」に更新しました。`;
    }
    case "awaiting_main_project_name": {
      // Reserved for a future onboarding step; not triggered in phase 1 —
      // the main project is instead established lazily on first extraction.
      await setPendingAction(db, userId, null);
      return "承知しました。";
    }
  }
}
