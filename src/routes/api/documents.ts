import type { Env } from "../../types";
import { getClaudeClient } from "../../ai/claude";
import { listEntriesForDocument } from "../../db/repositories/entries";
import { getProfile } from "../../db/repositories/profiles";
import { ensureProjectSummaries } from "../../domain/projectSummaries";
import { buildCareerHistoryDocx } from "../../documents/careerHistoryDocx";
import { buildCareerHistoryPdf } from "../../documents/careerHistoryPdf";

function dateStamp(): string {
  return new Date().toISOString().slice(0, 10);
}

export async function handleDocumentsRoute(
  request: Request,
  env: Env,
  url: URL,
  userId: string
): Promise<Response> {
  if (request.method !== "GET") {
    return new Response("method not allowed", { status: 405 });
  }

  const entries = await listEntriesForDocument(env.DB, userId);
  const profile = (await getProfile(env.DB, userId)) ?? {
    display_name: null,
    career_summary: null,
    skills_summary: null,
    self_pr: null,
    education: null,
    certifications: null,
    company_name: null,
  };
  const consolidate = url.searchParams.get("consolidateMain") === "1";

  // Reuses each project's saved summary, generating only the ones that don't
  // have one yet (so the wording is stable across downloads and checking the
  // box produces a summarized document without visiting the web app first).
  const summaries = consolidate
    ? await ensureProjectSummaries(env.DB, getClaudeClient(env), userId, entries)
    : new Map<number, string>();

  if (url.pathname === "/api/documents/career-history.docx") {
    const blob = await buildCareerHistoryDocx(entries, profile, consolidate, summaries);
    return new Response(blob, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Content-Disposition": `attachment; filename="career-history-${dateStamp()}.docx"`,
      },
    });
  }

  if (url.pathname === "/api/documents/career-history.pdf") {
    const bytes = await buildCareerHistoryPdf(entries, profile, consolidate, summaries);
    return new Response(bytes, {
      headers: {
        "Content-Type": "application/pdf",
        // "inline" (not "attachment") so opening this URL previews in the
        // browser's own PDF viewer instead of forcing a download.
        "Content-Disposition": `inline; filename="career-history-${dateStamp()}.pdf"`,
      },
    });
  }

  return new Response("not found", { status: 404 });
}
