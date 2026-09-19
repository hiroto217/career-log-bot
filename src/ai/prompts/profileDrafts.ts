import { z } from "zod";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { MODEL_ID } from "../../config";
import type { EntryWithProject } from "../../db/repositories/entries";
import { formatEntriesForPrompt } from "./summarize";

const ProfileDraftSchema = z.object({
  career_summary: z.string(),
  skills_summary: z.string(),
});

export interface ProfileDraft {
  career_summary: string;
  skills_summary: string;
}

const EMPTY_DRAFT: ProfileDraft = { career_summary: "", skills_summary: "" };

/**
 * Drafts the 職務要約 and 活かせる経験・スキル一覧 sections together in one
 * call — both are built from the identical input (all entries) and are
 * filled by the same "AIに下書きさせる" action in the web UI, so splitting
 * into two calls would only double latency/cost. Neither is auto-saved —
 * the caller shows this as an editable draft; saving is a separate action.
 */
export async function generateProfileDraft(
  client: Anthropic,
  entries: EntryWithProject[],
  displayName: string | null
): Promise<ProfileDraft> {
  if (entries.length === 0) return EMPTY_DRAFT;

  const response = await client.messages.parse({
    model: MODEL_ID,
    max_tokens: 2048,
    system: `以下は${displayName ?? "本人"}が蓄積した業務記録です。これをもとに、職務経歴書に掲載する
下書きを2種類作成してください。

1. career_summary（職務要約）: キャリア全体を3〜5文程度に簡潔にまとめてください。
   記録件数が多くても少なくても、常にこの分量に収めてください。敬体（です・ます調）で書いてください。
2. skills_summary（活かせる経験・スキル一覧）: 使用してきた言語・フレームワーク・ツールなどを
   カテゴリ別にグループ化し、改行区切りの箇条書きテキストで出力してください
   （例: 「言語: TypeScript, Python」のように1カテゴリ1行）。

マークダウンの装飾記号（#, ** など）は使わないでください。`,
    messages: [{ role: "user", content: formatEntriesForPrompt(entries) }],
    output_config: { format: zodOutputFormat(ProfileDraftSchema) },
  });

  return response.parsed_output ?? EMPTY_DRAFT;
}
