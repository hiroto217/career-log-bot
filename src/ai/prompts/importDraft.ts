import { z } from "zod";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { MODEL_ID } from "../../config";

const ImportDraftEntrySchema = z.object({
  project_name: z.string(),
  period_start: z.string().nullable(),
  period_end: z.string().nullable(),
  role: z.string().nullable(),
  technologies: z.array(z.string()),
  process: z.string().nullable(),
  task_summary: z.string(),
  achievements: z.string().nullable(),
});

export type ImportDraftEntry = z.infer<typeof ImportDraftEntrySchema>;

const ImportDraftSchema = z.object({
  entries: z.array(ImportDraftEntrySchema),
});

const EXTRACTION_RULES = `記載されている案件ごとに、構造化データとして抽出してください。

- project_name は案件名。自然に読み取れる名前にしてください。
- period_start / period_end は記載があれば YYYY-MM 形式目安。不明ならnull。
- task_summary は必須。役割・使用技術・成果・工程は読み取れなければnullまたは空配列。
- process（担当工程: 要件定義・基本設計・詳細設計・開発・単体テスト・結合テスト・総合テスト・運用保守 等）は、
  自然に読み取れた場合のみ入れてください。読み取れなければnullのままで構いません。
- 書かれている内容以外を推測・創作しないでください。書かれていない情報はnullまたは空にしてください。
- 案件が複数記載されている場合は、それぞれ別のエントリに分けてください。同じ案件内で期間や役割が
  明確に分かれる複数フェーズがある場合も、無理に1件にまとめず分けて構いません。`;

export async function draftImportEntries(client: Anthropic, pastedText: string): Promise<ImportDraftEntry[]> {
  const response = await client.messages.parse({
    model: MODEL_ID,
    max_tokens: 4096,
    system: `以下は、ユーザーが貼り付けた過去の職務経歴書のテキストです。${EXTRACTION_RULES}

--- 経歴書テキスト ---
${pastedText}`,
    messages: [{ role: "user", content: "上記のテキストから抽出してください。" }],
    output_config: { format: zodOutputFormat(ImportDraftSchema) },
  });

  return response.parsed_output?.entries ?? [];
}

/** Claude reads PDF documents natively (text + layout), so a pasted-text
 * extraction step isn't needed for this format — unlike .docx/.xlsx, which
 * are extracted to plain text first (see src/import/officeExtractors.ts)
 * and go through draftImportEntries above instead. */
export async function draftImportEntriesFromPdf(client: Anthropic, base64Pdf: string): Promise<ImportDraftEntry[]> {
  const response = await client.messages.parse({
    model: MODEL_ID,
    max_tokens: 4096,
    system: `添付のPDFは、ユーザーが過去に作成した職務経歴書です。${EXTRACTION_RULES}`,
    messages: [
      {
        role: "user",
        content: [
          {
            type: "document",
            source: { type: "base64", media_type: "application/pdf", data: base64Pdf },
          },
          { type: "text", text: "上記のPDFから抽出してください。" },
        ],
      },
    ],
    output_config: { format: zodOutputFormat(ImportDraftSchema) },
  });

  return response.parsed_output?.entries ?? [];
}
