import Anthropic from "@anthropic-ai/sdk";
import { MODEL_ID } from "../../config";
import type { EntryWithProject } from "../../db/repositories/entries";
import { formatTaskAndAchievements } from "../../documents/entriesFormatter";

/**
 * Rewrites one project's accumulated records into a single cohesive
 * 業務内容・成果 passage — used when the "まとめて表示" toggle is on, as an
 * alternative to listing every record as its own table row. The result is
 * saved on the project (projects.consolidated_summary) so the wording stays
 * stable across downloads and stays user-editable.
 */
export async function summarizeProjectWork(client: Anthropic, entries: EntryWithProject[]): Promise<string> {
  if (entries.length === 0) return "";

  const timeline = entries
    .map((e) => `- ${e.period_start ?? "不明"}〜${e.period_end ?? "現在"}: ${formatTaskAndAchievements(e)}`)
    .join("\n");

  const response = await client.messages.create({
    model: MODEL_ID,
    max_tokens: 1024,
    system: `以下は、ある1つの案件について時系列で記録された業務内容・成果です。
これらをその案件の「業務内容・成果」として、職務経歴書に載せる簡潔な文章に要約し直してください。

【分量】厳守してください
- 全体で150文字以内。
- 1つの段落にまとめず、必ず2〜3行に改行して分けてください（記録が1件だけの場合は1行で構いません）。
- 各行は50〜60文字程度にしてください。長くなりそうな場合は内容を削って短くしてください。
- 記録が何件あっても分量は増やさないでください。網羅性よりも簡潔さを優先し、
  最も代表的な取り組みと成果を2〜3点だけ選んでください。選ばなかった内容は省略して構いません。

【書き方】
- 各行は「どのような施策・工夫を行い、その結果どうなったか」がセットで伝わるように書いてください。
- 記録にある数値（人数・件数・割合・期間など）を積極的に盛り込んでください。
- 体言止め・常体で書いてください（「です・ます」調は使わない）。
- 1行1トピックとし、行と行の間に空行を入れないでください。
- 箇条書き記号（・, -, • など）やマークダウンの装飾記号は使わないでください。
- 記録に書かれていない内容を推測・創作しないでください。特に数値を捏造しないでください。

【出力例】この程度の分量・密度にしてください
社内勤怠システムの刷新において、メンバー5名のリーダーとして要件定義から本番移行まで担当し、月次締め作業を従来比60%短縮した。
移行後は運用手順の整備と問い合わせ対応を主導し、リリース後半年間の重大障害ゼロを達成した。

繰り返します。全体で150文字以内、2〜3行、各行50〜60文字程度です。この分量を必ず守ってください。`,
    messages: [{ role: "user", content: timeline }],
  });
  const block = response.content.find((b) => b.type === "text");
  return block?.type === "text" ? block.text.trim() : "";
}
