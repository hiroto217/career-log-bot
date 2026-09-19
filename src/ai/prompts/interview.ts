import { z } from "zod";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { MODEL_ID, CONFIRM_TEMPLATE } from "../../config";
import type { InterviewDecision } from "../../types";

const DecisionSchema = z.object({
  action: z.enum(["ask_followup", "confirm"]),
  followup_question: z.string().nullable(),
});

/**
 * Decides whether the conversation so far is concrete enough to record, or
 * still vague (abstract verbs, qualitative-only results, unclear role — see
 * the prompt) and needs one more targeted follow-up. The Worker enforces
 * TURN_CAP separately — this call can only shorten the interview, never
 * extend it past the cap (plan §5.1).
 */
export async function decideFollowupOrConfirm(
  client: Anthropic,
  transcript: string,
  turnsRemaining: number
): Promise<InterviewDecision> {
  const response = await client.messages.parse({
    model: MODEL_ID,
    max_tokens: 512,
    system: `あなたはキャリア記録用のインタビュアーです。以下の会話を見て、
「案件・役割・使用技術・タスク内容・成果」の内容が、経歴書に書ける程度に具体的かどうかを判定してください。

次の3つの観点のいずれかに当てはまる場合は、まだ曖昧とみなし ask_followup を選んでください。
1. 動詞が抽象的（例:「対応した」「調整した」「頑張った」）で、具体的に何をしたのかが読み取れない
2. 成果が定性的すぎる（例:「うまくいった」「良い評価を得た」）で、何がどう良くなったのか、
   具体的な変化や数字が読み取れない
3. 役割が曖昧（例:「手伝った」「関わった」）で、実際にどこを担当したのかが不明

上記のいずれにも当てはまらず、固有名詞・数字・技術名などの具体性が十分にあれば confirm を選んでください。

ask_followupの場合、followup_questionには上記1〜3のうち最も曖昧だった一点だけを狙って、
柔らかい丁寧な口調で深掘りする質問を一つ書いてください（詰問調にせず、
「〜について、もう少し詳しく教えていただけますか？」のような聞き方にしてください。
他の話題には広げず、既出の内容だけを深掘りしてください）。
残りターン数は${turnsRemaining}です。confirmの場合、followup_questionはnullにしてください。

--- 会話 ---
${transcript}`,
    messages: [{ role: "user", content: "上記を踏まえて判定してください。" }],
    output_config: { format: zodOutputFormat(DecisionSchema) },
  });

  const parsed = response.parsed_output;
  if (!parsed || parsed.action === "confirm" || !parsed.followup_question) {
    return { action: "confirm", message: CONFIRM_TEMPLATE };
  }
  return { action: "ask_followup", message: parsed.followup_question };
}
