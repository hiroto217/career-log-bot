import Anthropic from "@anthropic-ai/sdk";
import { MODEL_ID } from "../../config";
import type { EntryWithProject } from "../../db/repositories/entries";
import { formatEntriesForPrompt } from "./summarize";

/**
 * Answers "what was I doing around <period>?" using only the records that
 * actually overlap that period — the caller filters first (see
 * domain/entryPeriods.ts), so this never sees the rest of the history and
 * can't drift into summarising the whole career.
 */
export async function answerPeriodQuestion(
  client: Anthropic,
  entries: EntryWithProject[],
  periodLabel: string,
  question: string
): Promise<string> {
  if (entries.length === 0) return "";

  const response = await client.messages.create({
    model: MODEL_ID,
    max_tokens: 1024,
    system: `以下は、ユーザーが尋ねた期間「${periodLabel}」に該当する業務記録だけを抜き出したものです。
この期間に何をしていたかを、LINEのメッセージとして返信してください。

- 冒頭で「${periodLabel}は、」のように期間に触れてから答えてください。
- 案件ごとにまとめ、簡潔に書いてください。全体で300文字程度までを目安にしてください。
- 渡された記録に書かれている内容だけを使ってください。推測や創作はしないでください。
- 職務経歴書の全文を出力するのではなく、質問された期間のことだけに答えてください。
- マークダウンの装飾記号（#, **, - など）は使わず、LINEにそのまま表示して自然な文章にしてください。

--- ユーザーの質問 ---
${question}`,
    messages: [{ role: "user", content: formatEntriesForPrompt(entries) }],
  });

  const block = response.content.find((b) => b.type === "text");
  return block?.type === "text" ? block.text.trim() : "";
}
