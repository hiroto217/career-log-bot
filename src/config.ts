export const MODEL_ID = "claude-haiku-4-5";

export const TURN_CAP = 5;

export const OPENING_QUESTIONS = [
  "今週取り組んだことを教えてください。どんな案件・タスクに関わりましたか？",
  "その中で使った技術・ツールや、工夫した点・成果があれば教えてください。",
];

export const END_WORDS = ["終了", "おわり", "終わります", "ここまで", "end", "終わり"];

export const DASHBOARD_WORDS = ["マイページ", "編集", "ダッシュボード"];

export const CONFIRM_TEMPLATE =
  "ありがとうございます。これで今回の記録を終えてもよいですか？（「はい」等でお答えください。追加で話したいことがあれば書いてください）";

// If a session's latest turn is older than this, treat it as abandoned the next
// time a message arrives (lazy check, no scheduled sweep — see plan §5.5).
export const SESSION_STALE_HOURS = 12;
