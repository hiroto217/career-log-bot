import Anthropic from "@anthropic-ai/sdk";
import { MODEL_ID } from "../../config";
import type { EntryWithProject } from "../../db/repositories/entries";

export function formatEntriesForPrompt(entries: EntryWithProject[]): string {
  return entries
    .map((e) => {
      const tech = (() => {
        try {
          return (JSON.parse(e.technologies ?? "[]") as string[]).join(", ");
        } catch {
          return "";
        }
      })();
      return [
        `- 案件: ${e.project_name} (${e.project_kind === "main" ? "メイン" : "スポット"})`,
        `  期間: ${e.period_start ?? "?"} 〜 ${e.period_end ?? "現在"}`,
        `  役割: ${e.role ?? "-"}`,
        `  工程: ${e.process ?? "-"}`,
        `  技術: ${tech || "-"}`,
        `  タスク: ${e.task_summary}`,
        `  成果: ${e.achievements ?? "-"}`,
      ].join("\n");
    })
    .join("\n\n");
}

/**
 * One or two conversational sentences recapping last week's recorded
 * entries, used to open the Friday reminder (e.g. "先週は〇〇のようなタスクを
 * 実施しました。"). Returns "" when there's nothing to recap (first-time
 * user or a quiet week) so the caller can fall back to the plain question.
 */
export async function summarizeLastWeek(
  client: Anthropic,
  entries: EntryWithProject[]
): Promise<string> {
  if (entries.length === 0) return "";

  const summaryLines = entries
    .map((e) => `- ${e.project_name}: ${e.task_summary}`)
    .join("\n");

  const response = await client.messages.create({
    model: MODEL_ID,
    max_tokens: 256,
    system: `以下は先週記録された業務内容です。これを踏まえて、LINEチャットの冒頭で使う
一文（最大2文）の振り返りメッセージを書いてください。「先週は」で始め、「〜のようなタスクを実施しました。」
のように自然な話し言葉で締めてください。箇条書きや装飾記号は使わないでください。`,
    messages: [{ role: "user", content: summaryLines }],
  });
  const block = response.content.find((b) => b.type === "text");
  return block?.type === "text" ? block.text.trim() : "";
}

export async function generateCareerHistoryText(
  client: Anthropic,
  entries: EntryWithProject[],
  displayName: string | null
): Promise<string> {
  if (entries.length === 0) {
    return "まだ記録がありません。週次の会話やチャットで実績を蓄積してから、もう一度お試しください。";
  }
  const response = await client.messages.create({
    model: MODEL_ID,
    max_tokens: 4096,
    system: `以下は${displayName ?? "本人"}が蓄積した業務記録です。これを簡易な職務経歴書として、
案件ごとにグループ化した箇条書きのプレーンテキストで出力してください。マークダウンの装飾記号（#, **, など）は使わず、
LINEのテキストメッセージにそのまま貼れる形式にしてください。`,
    messages: [{ role: "user", content: formatEntriesForPrompt(entries) }],
  });
  const block = response.content.find((b) => b.type === "text");
  return block?.type === "text" ? block.text : "";
}

export async function generateSkillsInventoryText(
  client: Anthropic,
  entries: EntryWithProject[],
  displayName: string | null
): Promise<string> {
  if (entries.length === 0) {
    return "まだ記録がありません。週次の会話やチャットで実績を蓄積してから、もう一度お試しください。";
  }
  const response = await client.messages.create({
    model: MODEL_ID,
    max_tokens: 4096,
    system: `以下は${displayName ?? "本人"}が蓄積した業務記録です。これを技術・スキル別にグループ化した
スキル棚卸しシートとして、箇条書きのプレーンテキストで出力してください（各技術について、どの案件で使ったかを添える）。
マークダウンの装飾記号は使わず、LINEのテキストメッセージにそのまま貼れる形式にしてください。`,
    messages: [{ role: "user", content: formatEntriesForPrompt(entries) }],
  });
  const block = response.content.find((b) => b.type === "text");
  return block?.type === "text" ? block.text : "";
}
