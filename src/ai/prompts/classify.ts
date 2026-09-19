import { z } from "zod";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { MODEL_ID } from "../../config";
import type { ClassifyResult } from "../../types";

const IntentSchema = z.object({
  intent: z.enum([
    "career_history_request",
    "skills_inventory_request",
    "period_activity_question",
    "profile_update",
    "project_switch",
    "continue_conversation",
  ]),
  extracted: z.object({
    new_project_name: z.string().nullable(),
    new_profile_name: z.string().nullable(),
    period_start: z.string().nullable(),
    period_end: z.string().nullable(),
  }),
});

export async function classifyIntent(
  client: Anthropic,
  params: {
    message: string;
    hasActiveSession: boolean;
    activeSessionPhase: string | null;
    currentMainProjectName: string | null;
    today: string;
  }
): Promise<ClassifyResult> {
  const response = await client.messages.parse({
    model: MODEL_ID,
    max_tokens: 512,
    system: `あなたはLINE Botに届いたユーザーのメッセージの意図を分類します。
現在の状況: 進行中の会話セッション=${params.hasActiveSession ? `あり(phase=${params.activeSessionPhase})` : "なし"}、現在のメイン案件=${params.currentMainProjectName ?? "未設定"}。

分類先:
- career_history_request: 職務経歴書・経歴の一覧を求めている（期間の指定がないもの）
- period_activity_question: 特定の時期・期間に何をしていたかを尋ねている
  （例:「2024年の夏は何をしていましたか」「去年の今頃は何をしてた？」「今年の4月から6月は？」）
  期間の指定がある場合は career_history_request ではなく必ずこちらに分類してください
- skills_inventory_request: スキル棚卸し・使用技術の一覧を求めている
- profile_update: 名前などプロフィールの変更を求めている
- project_switch: メイン案件の切り替えを明示的に要求している
- continue_conversation: 上記のいずれでもなく、インタビューへの回答や雑談として扱うべき内容

new_project_name / new_profile_name は、該当する場合のみ本文から読み取れた値を入れ、読み取れなければnullにしてください。

period_start / period_end は period_activity_question の場合のみ、質問されている期間を "YYYY-MM" 形式で入れてください。
- 単月を指す場合は period_start と period_end に同じ値を入れる（例:「2024年7月」→ 2024-07 と 2024-07）
- 年だけの場合は 01月〜12月（例:「2024年」→ 2024-01 と 2024-12）
- 「去年」「先月」「今年の春」などの相対表現は、今日の日付 ${params.today} を基準に解決してください
- 期間が読み取れない場合は両方nullにしてください
それ以外の分類では両方nullにしてください。`,
    messages: [{ role: "user", content: params.message }],
    output_config: { format: zodOutputFormat(IntentSchema) },
  });

  if (!response.parsed_output) {
    return {
      intent: "continue_conversation",
      extracted: { new_project_name: null, new_profile_name: null, period_start: null, period_end: null },
      is_affirmative: null,
    };
  }
  return { ...response.parsed_output, is_affirmative: null };
}

const AffirmativeSchema = z.object({
  is_affirmative: z.boolean(),
});

export async function classifyAffirmative(
  client: Anthropic,
  transcript: string,
  message: string
): Promise<boolean> {
  const response = await client.messages.parse({
    model: MODEL_ID,
    max_tokens: 256,
    system: `これまでの会話の締めくくりとして、Botが「この内容で記録してよいか」を確認したところです。
ユーザーの返信が、記録内容の確定に同意する内容かどうかを判定してください。
「はい」のような完全一致だけでなく、以下のような自然な同意表現もすべて同意（true）と判定してください:
「大丈夫です」「OK」「それで問題ありません」「それでいいです」「お願いします」など、
言い回しは違っても内容的に「このまま確定してよい」という意味であれば同意とみなしてください。
一方で、追加で話したいことがある、内容を修正・訂正したい、といった内容は同意とみなさないでください
（例:「〜というより〜です」「あと〜も追加で」「そこは違って」等）。

--- これまでの会話 ---
${transcript}`,
    messages: [{ role: "user", content: message }],
    output_config: { format: zodOutputFormat(AffirmativeSchema) },
  });
  return response.parsed_output?.is_affirmative ?? false;
}
