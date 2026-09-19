import { z } from "zod";
import type { Env } from "../../types";
import { getClaudeClient } from "../../ai/claude";
import { draftImportEntries, draftImportEntriesFromPdf } from "../../ai/prompts/importDraft";
import { extractTextFromDocx, extractTextFromXlsx } from "../../import/officeExtractors";
import { insertManualEntry } from "../../db/repositories/entries";
import { findOrCreateProject } from "../../db/repositories/projects";

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const DraftRequestSchema = z.union([
  z.object({ text: z.string().min(1) }),
  z.object({
    file: z.object({
      data: z.string().min(1),
      mimeType: z.enum(["application/pdf", DOCX_MIME, XLSX_MIME]),
    }),
  }),
]);

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

const ImportEntrySchema = z.object({
  project_name: z.string().min(1),
  period_start: z.string().nullable().default(null),
  period_end: z.string().nullable().default(null),
  role: z.string().nullable().default(null),
  technologies: z.array(z.string()).default([]),
  process: z.string().nullable().default(null),
  task_summary: z.string().min(1),
  achievements: z.string().nullable().default(null),
});

const SaveRequestSchema = z.object({
  entries: z.array(ImportEntrySchema),
});

export async function handleImportRoute(request: Request, env: Env, url: URL, userId: string): Promise<Response> {
  if (url.pathname === "/api/import/draft" && request.method === "POST") {
    const parsed = DraftRequestSchema.safeParse(await request.json());
    if (!parsed.success) return json({ error: parsed.error.message }, 400);
    const client = getClaudeClient(env);

    if ("text" in parsed.data) {
      const entries = await draftImportEntries(client, parsed.data.text);
      return json({ entries });
    }

    const { data, mimeType } = parsed.data.file;
    if (mimeType === "application/pdf") {
      const entries = await draftImportEntriesFromPdf(client, data);
      return json({ entries });
    }

    const buffer = base64ToArrayBuffer(data);
    let text: string;
    try {
      text = mimeType === DOCX_MIME ? await extractTextFromDocx(buffer) : await extractTextFromXlsx(buffer);
    } catch {
      return json({ error: "ファイルを読み取れませんでした。破損しているか、対応していない形式の可能性があります。" }, 400);
    }
    const entries = await draftImportEntries(client, text);
    return json({ entries });
  }

  if (url.pathname === "/api/import/save" && request.method === "POST") {
    const parsed = SaveRequestSchema.safeParse(await request.json());
    if (!parsed.success) return json({ error: parsed.error.message }, 400);

    let saved = 0;
    for (const entry of parsed.data.entries) {
      const project = await findOrCreateProject(env.DB, userId, entry.project_name, "past");
      await insertManualEntry(
        env.DB,
        userId,
        {
          project_id: project.id,
          period_start: entry.period_start,
          period_end: entry.period_end,
          role: entry.role,
          technologies: entry.technologies,
          task_summary: entry.task_summary,
          achievements: entry.achievements,
          process: entry.process,
        },
        "imported"
      );
      saved += 1;
    }
    return json({ saved });
  }

  return json({ error: "not found" }, 404);
}
