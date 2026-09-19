import { z } from "zod";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { MODEL_ID } from "../../config";
import type { ExtractedEntry } from "../../types";

const ProjectRefSchema = z.union([
  z.object({ type: z.literal("main") }),
  z.object({ type: z.literal("spot"), name: z.string() }),
]);

const EntrySchema = z.object({
  project: ProjectRefSchema,
  period_start: z.string().nullable(),
  period_end: z.string().nullable(),
  role: z.string().nullable(),
  technologies: z.array(z.string()),
  task_summary: z.string(),
  achievements: z.string().nullable(),
  process: z.string().nullable(),
});

const ExtractionSchema = z.object({
  entries: z.array(EntrySchema),
});

export async function extractEntries(
  client: Anthropic,
  transcript: string,
  mainProjectName: string | null,
  sessionDate: string
): Promise<ExtractedEntry[]> {
  const response = await client.messages.parse({
    model: MODEL_ID,
    max_tokens: 2048,
    system: `以下の会話から、業務経歴として記録すべき内容を構造化データとして抽出してください。

- セッション日: ${sessionDate}
- 現在のメイン案件名: ${mainProjectName ?? "未設定"}
- 会話内容がメイン案件についての話であれば project は {"type":"main"} としてください。
- ユーザーが「これは別件（後輩育成・部署教育など）の話です」のように明示した内容だけ、
  project を {"type":"spot","name":"<案件名>"} としてタグ付けしてください。案件名は会話から
  自然に読み取れる短い名前にしてください。明示がなければ必ずmainとして扱ってください。
- period_start / period_end は会話や日付から推測できる範囲（YYYY-MM形式目安）。不明ならnull。
- task_summary は必須。役割・技術・成果は読み取れなければnullまたは空配列。
- process（担当工程: 要件定義・基本設計・詳細設計・開発・単体テスト・結合テスト・総合テスト・運用保守 等）は、
  会話から自然に読み取れた場合のみ入れてください。聞き返す必要はなく、読み取れなければnullのままで構いません。
- 内容が複数の案件/テーマにまたがる場合のみ複数エントリに分けてください。基本は1エントリで構いません。

--- 会話 ---
${transcript}`,
    messages: [{ role: "user", content: "上記の会話から抽出してください。" }],
    output_config: { format: zodOutputFormat(ExtractionSchema) },
  });

  return response.parsed_output?.entries ?? [];
}
