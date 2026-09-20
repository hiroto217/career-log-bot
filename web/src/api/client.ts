import { getIdToken, openExternal, reauthenticate } from "../liff";
import type { EntryRow, ProjectKind, ProjectRow } from "../../../src/types";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL;

export interface EntryWithProject extends EntryRow {
  project_name: string;
  project_kind: ProjectKind;
}

async function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      ...init?.headers,
      Authorization: `Bearer ${getIdToken()}`,
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
    },
  });
  if (res.status === 401) {
    // The backend rejected our token — most likely stale LIFF session state
    // in this browser. reauthenticate() clears it and redirects to a fresh
    // login (or throws if we already tried that once this tab session).
    reauthenticate();
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    // Routes answer with { error: "<日本語メッセージ>" }; surface that
    // directly so the UI can show something the user can act on.
    let message = "";
    try {
      message = (JSON.parse(text) as { error?: string }).error ?? "";
    } catch {
      message = text;
    }
    throw new Error(message || `API error ${res.status}`);
  }
  return res;
}

export async function fetchEntries(): Promise<EntryWithProject[]> {
  const res = await apiFetch("/api/entries");
  return res.json();
}

export async function fetchProjects(): Promise<ProjectRow[]> {
  const res = await apiFetch("/api/projects");
  return res.json();
}

export interface EntryInput {
  project_id: number;
  period_start: string | null;
  period_end: string | null;
  role: string | null;
  process: string | null;
  technologies: string[];
  task_summary: string;
  achievements: string | null;
  include_in_document?: boolean;
}

export async function createEntry(input: EntryInput): Promise<EntryRow> {
  const res = await apiFetch("/api/entries", { method: "POST", body: JSON.stringify(input) });
  return res.json();
}

export async function updateEntry(id: number, input: Partial<EntryInput>): Promise<EntryRow> {
  const res = await apiFetch(`/api/entries/${id}`, { method: "PATCH", body: JSON.stringify(input) });
  return res.json();
}

export async function deleteEntry(id: number): Promise<void> {
  await apiFetch(`/api/entries/${id}`, { method: "DELETE" });
}

export async function createProject(name: string, kind: "main" | "spot"): Promise<ProjectRow> {
  const res = await apiFetch("/api/projects", { method: "POST", body: JSON.stringify({ name, kind }) });
  return res.json();
}

export interface ProfileData {
  display_name: string | null;
  career_summary: string | null;
  skills_summary: string | null;
  self_pr: string | null;
  education: string | null;
  certifications: string | null;
  company_name: string | null;
}

export interface ProfileDraft {
  career_summary: string;
  skills_summary: string;
}

export async function fetchProfile(): Promise<ProfileData> {
  const res = await apiFetch("/api/profile");
  return res.json();
}

export async function saveProfile(
  fields: Partial<
    Pick<
      ProfileData,
      | "career_summary"
      | "skills_summary"
      | "self_pr"
      | "education"
      | "certifications"
      | "company_name"
    >
  >
): Promise<ProfileData> {
  const res = await apiFetch("/api/profile", { method: "PATCH", body: JSON.stringify(fields) });
  return res.json();
}

/** Calls Claude for a fresh draft — does NOT save it; the caller persists via saveProfile. */
export async function draftProfileSummaries(): Promise<ProfileDraft> {
  const res = await apiFetch("/api/profile/draft", { method: "POST" });
  return res.json();
}

/** Renames a project. The name must be unique among the user's projects —
 * the server answers 409 with a Japanese message if it isn't. */
export async function renameProject(projectId: number, name: string): Promise<void> {
  await apiFetch(`/api/projects/${projectId}`, { method: "PATCH", body: JSON.stringify({ name }) });
}

/** Generates and saves a consolidated summary for every project that doesn't
 * have one yet, returning projectId -> summary for all of them. Called when
 * the "まとめて表示" toggle is switched on. */
export async function ensureProjectSummaries(): Promise<Record<number, string>> {
  const res = await apiFetch("/api/projects/summaries", { method: "POST" });
  const data = (await res.json()) as { summaries: Record<number, string> };
  return data.summaries;
}

/** Re-runs Claude for one project and saves the result. */
export async function regenerateProjectSummary(projectId: number): Promise<string> {
  const res = await apiFetch(`/api/projects/${projectId}/summary/regenerate`, { method: "POST" });
  const data = (await res.json()) as { consolidated_summary: string };
  return data.consolidated_summary;
}

export async function saveProjectSummary(projectId: number, summary: string): Promise<void> {
  await apiFetch(`/api/projects/${projectId}/summary`, {
    method: "PATCH",
    body: JSON.stringify({ consolidated_summary: summary }),
  });
}

/**
 * Opens a download/preview URL in the device's real browser rather than
 * fetching it as a blob — LINE's iOS in-app browser doesn't reliably
 * support the blob-URL + synthetic-click/window.open tricks (the button
 * silently does nothing). A plain link can't carry the Authorization
 * header, so the ID token travels as a query param instead (accepted only
 * for these download routes — see requireLineUser).
 */
function openDownload(path: string): void {
  const url = new URL(`${API_BASE_URL}${path}`);
  url.searchParams.set("token", getIdToken());
  openExternal(url.toString());
}

/** Triggers a save of the Word document. Browsers can't preview .docx
 * inline, so this stays a direct download (Content-Disposition: attachment). */
export async function downloadWordDocument(consolidateMain: boolean): Promise<void> {
  openDownload(`/api/documents/career-history.docx${consolidateMain ? "?consolidateMain=1" : ""}`);
}

/** Opens the PDF in the device's browser (preview before deciding to save —
 * the viewer itself offers print/save; Content-Disposition: inline). */
export async function previewPdfDocument(consolidateMain: boolean): Promise<void> {
  openDownload(`/api/documents/career-history.pdf${consolidateMain ? "?consolidateMain=1" : ""}`);
}

/** Downloads a full JSON backup (profile + projects + entries). */
export async function downloadDataBackup(): Promise<void> {
  openDownload("/api/export");
}

/** Irreversibly deletes the signed-in account and everything in it. The
 * server refuses while the demo view is active, so this can never be aimed
 * at the wrong account. */
export async function deleteAccount(): Promise<void> {
  await apiFetch("/api/account?confirm=delete-my-data", { method: "DELETE" });
}

export interface ImportDraftEntry {
  project_name: string;
  period_start: string | null;
  period_end: string | null;
  role: string | null;
  technologies: string[];
  process: string | null;
  task_summary: string;
  achievements: string | null;
}

export const IMPORT_FILE_MIME_TYPES = {
  "application/pdf": "PDF",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "Word",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "Excel",
} as const;

const EXTENSION_MIME_FALLBACK: Record<string, keyof typeof IMPORT_FILE_MIME_TYPES> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

/** A backup file is exact data, not something to run through AI extraction,
 * so it's detected up front and sent down the restore path instead. */
export function isBackupFile(file: File): boolean {
  return file.type === "application/json" || file.name.toLowerCase().endsWith(".json");
}

export interface RestoreResult {
  projects: number;
  entries: number;
  profile: boolean;
}

export async function restoreFromBackup(file: File): Promise<RestoreResult> {
  const res = await apiFetch("/api/restore", { method: "POST", body: await file.text() });
  const data = (await res.json()) as { restored: RestoreResult };
  return data.restored;
}

/** file.type is unreliable across browsers/OSes for office formats (can come
 * back empty or generic) — fall back to the file extension when it doesn't
 * match one of the types we accept. */
export function detectImportFileMimeType(file: File): string | null {
  if (file.type in IMPORT_FILE_MIME_TYPES) return file.type;
  const ext = file.name.split(".").pop()?.toLowerCase();
  return ext ? (EXTENSION_MIME_FALLBACK[ext] ?? null) : null;
}

async function fileToBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** Calls Claude to extract entries from pasted past career-history text —
 * does NOT save anything; the caller reviews/edits and persists via saveImport. */
export async function draftImportFromText(text: string): Promise<ImportDraftEntry[]> {
  const res = await apiFetch("/api/import/draft", { method: "POST", body: JSON.stringify({ text }) });
  const data = (await res.json()) as { entries: ImportDraftEntry[] };
  return data.entries;
}

/** Same as draftImportFromText, but for an uploaded PDF/Word/Excel file —
 * PDFs are read natively by Claude; Word/Excel are text-extracted server-side
 * first (see src/import/officeExtractors.ts). */
export async function draftImportFromFile(file: File): Promise<ImportDraftEntry[]> {
  const mimeType = detectImportFileMimeType(file);
  if (!mimeType) {
    throw new Error("対応していないファイル形式です（PDF, Word, Excelのいずれかを選択してください）");
  }
  const data = await fileToBase64(file);
  const res = await apiFetch("/api/import/draft", {
    method: "POST",
    body: JSON.stringify({ file: { data, mimeType } }),
  });
  const body = (await res.json()) as { entries: ImportDraftEntry[] };
  return body.entries;
}

export async function saveImport(entries: ImportDraftEntry[]): Promise<number> {
  const res = await apiFetch("/api/import/save", { method: "POST", body: JSON.stringify({ entries }) });
  const data = (await res.json()) as { saved: number };
  return data.saved;
}
