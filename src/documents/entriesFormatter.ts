import type { EntryWithProject } from "../db/repositories/entries";
import type { ProjectKind } from "../types";

export interface ProjectGroup {
  projectId: number;
  projectName: string;
  projectKind: ProjectKind;
  entries: EntryWithProject[];
}

/** Groups entries by project, preserving each project's first-appearance order. */
export function groupEntriesByProject(entries: EntryWithProject[]): ProjectGroup[] {
  const groups = new Map<number, ProjectGroup>();
  for (const entry of entries) {
    let group = groups.get(entry.project_id);
    if (!group) {
      group = {
        projectId: entry.project_id,
        projectName: entry.project_name,
        projectKind: entry.project_kind,
        entries: [],
      };
      groups.set(entry.project_id, group);
    }
    group.entries.push(entry);
  }
  return Array.from(groups.values());
}

/**
 * Sorts project groups oldest-first for the 案件詳細 table, so the document
 * reads as a career timeline starting from the earliest (past) projects and
 * ending with current work. Each group is keyed by the earliest start date
 * among its entries; an entry with no period_start falls back to its
 * created_at month (trimmed to YYYY-MM so it compares consistently against
 * the "YYYY-MM"-shaped period values).
 *
 * Best-effort string comparison, not date parsing — acceptable since
 * period_start/period_end are free-form "YYYY-MM目安" values (see extract.ts)
 * in this personal-scale tool.
 */
export function sortGroupsChronologically(groups: ProjectGroup[]): ProjectGroup[] {
  function startKey(entries: EntryWithProject[]): string {
    let earliest = "";
    for (const entry of entries) {
      const key = entry.period_start ?? entry.created_at.slice(0, 7);
      if (earliest === "" || key < earliest) earliest = key;
    }
    return earliest;
  }
  return [...groups].sort((a, b) => startKey(a.entries).localeCompare(startKey(b.entries)));
}

/** Shared column layout for the 案件詳細 table — used by both the docx and
 * PDF builders so the two outputs stay visually consistent. */
export const PROJECT_TABLE_COLUMNS = [
  { key: "period", label: "期間", widthFraction: 0.13 },
  { key: "role", label: "役割", widthFraction: 0.1 },
  { key: "process", label: "工程", widthFraction: 0.13 },
  { key: "technologies", label: "使用技術", widthFraction: 0.16 },
  { key: "task_and_achievements", label: "業務内容・成果", widthFraction: 0.48 },
] as const;

export function parseTechnologies(technologies: string | null): string[] {
  if (!technologies) return [];
  try {
    return JSON.parse(technologies) as string[];
  } catch {
    return [];
  }
}

/** Combined 業務内容・成果 cell text, shared by the docx and PDF table builders. */
export function formatTaskAndAchievements(entry: EntryWithProject): string {
  return entry.achievements?.trim() ? `${entry.task_summary}\n成果: ${entry.achievements}` : entry.task_summary;
}

/** Canonical SDLC phase order — matches the wording already used in the AI
 * extraction prompts (src/ai/prompts/extract.ts, importDraft.ts) and the web
 * form's 工程 placeholder (EntryFormModal.tsx), so entries' free-text
 * `process` values reliably contain these tokens. */
const PROCESS_PHASES = ["要件定義", "基本設計", "詳細設計", "開発", "単体テスト", "結合テスト", "総合テスト", "運用保守"];

function parseProcessTokens(process: string | null): string[] {
  if (!process) return [];
  return process
    .split(/[〜~・,、，\-]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** The span of recognized SDLC phases across all entries, e.g. "要件定義〜結合テスト"
 * — used instead of listing every phase separately when consolidating a
 * project's entries into a single row (see buildProjectDetailRows). Tokens
 * that aren't one of PROCESS_PHASES (free-text the user typed) are ignored
 * since they can't be placed in the ordering. */
function summarizeProcessRange(entries: EntryWithProject[]): string {
  const indices = new Set<number>();
  for (const entry of entries) {
    for (const token of parseProcessTokens(entry.process)) {
      const idx = PROCESS_PHASES.indexOf(token);
      if (idx !== -1) indices.add(idx);
    }
  }
  if (indices.size === 0) return "-";
  const sorted = [...indices].sort((a, b) => a - b);
  const min = sorted[0]!;
  const max = sorted[sorted.length - 1]!;
  return min === max ? PROCESS_PHASES[min]! : `${PROCESS_PHASES[min]}〜${PROCESS_PHASES[max]}`;
}

/** Earliest period_start to latest period_end across all entries — an entry
 * with no period_end counts as still ongoing ("現在"), same convention as
 * the per-entry row display. */
function summarizePeriod(entries: EntryWithProject[]): string {
  let minStart: string | null = null;
  let maxEnd: string | null = null;
  let ongoing = false;
  for (const entry of entries) {
    if (entry.period_start && (minStart === null || entry.period_start < minStart)) minStart = entry.period_start;
    if (!entry.period_end) ongoing = true;
    else if (maxEnd === null || entry.period_end > maxEnd) maxEnd = entry.period_end;
  }
  return `${minStart ?? "不明"} 〜 ${ongoing ? "現在" : (maxEnd ?? "現在")}`;
}

/**
 * The role recorded most often across the project's entries, so the merged
 * row reads as one short, recognizable job label (e.g. "PMO") rather than
 * whichever wording happened to be used in the newest weekly record — a
 * single week's ad-hoc phrasing ("QA管理・プロジェクト管理") shouldn't
 * outweigh the role held for most of the project. Ties go to the more
 * recent one.
 */
function summarizeRole(entries: EntryWithProject[]): string {
  const counts = new Map<string, { count: number; lastIndex: number }>();
  entries.forEach((entry, index) => {
    const role = entry.role?.trim();
    if (!role) return;
    counts.set(role, { count: (counts.get(role)?.count ?? 0) + 1, lastIndex: index });
  });

  let best = "-";
  let bestCount = -1;
  let bestIndex = -1;
  for (const [role, { count, lastIndex }] of counts) {
    if (count > bestCount || (count === bestCount && lastIndex > bestIndex)) {
      best = role;
      bestCount = count;
      bestIndex = lastIndex;
    }
  }
  return best;
}

function summarizeTechnologies(entries: EntryWithProject[]): string {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const entry of entries) {
    for (const tech of parseTechnologies(entry.technologies)) {
      if (!seen.has(tech)) {
        seen.add(tech);
        result.push(tech);
      }
    }
  }
  return result.length ? result.join(", ") : "-";
}

/** Each entry's own 業務内容・成果 text as one bullet, continuation lines
 * indented — a mechanical join (no AI summarization) so consolidating adds
 * no extra latency/cost and the merged cell's content is always traceable
 * back to the original per-week records. */
function summarizeTaskAndAchievements(entries: EntryWithProject[]): string {
  return entries.map((entry) => `・${formatTaskAndAchievements(entry).replace(/\n/g, "\n　")}`).join("\n");
}

export interface ProjectDetailRow {
  period: string;
  role: string;
  process: string;
  technologies: string;
  taskAndAchievements: string;
}

function entryToRow(entry: EntryWithProject): ProjectDetailRow {
  const tech = parseTechnologies(entry.technologies);
  return {
    period: `${entry.period_start ?? "不明"} 〜 ${entry.period_end ?? "現在"}`,
    role: entry.role ?? "-",
    process: entry.process ?? "-",
    technologies: tech.length ? tech.join(", ") : "-",
    taskAndAchievements: formatTaskAndAchievements(entry),
  };
}

/**
 * One row per entry (existing per-week/per-report granularity) — or, for a
 * "main" (currently in-progress) project group when consolidateMain is on,
 * a single merged row. A long-running current project otherwise produces
 * one row per Friday check-in, which can make the 案件詳細 table (and
 * especially the combined length with imported past projects) unreasonably
 * long for an actual submission document.
 */
export function buildProjectDetailRows(
  group: ProjectGroup,
  consolidate: boolean,
  summaryText?: string
): ProjectDetailRow[] {
  if (consolidate) {
    return [
      {
        period: summarizePeriod(group.entries),
        role: summarizeRole(group.entries),
        process: summarizeProcessRange(group.entries),
        technologies: summarizeTechnologies(group.entries),
        // Prefers the AI-rewritten passage saved on the project (see
        // ai/prompts/consolidateProject.ts); falls back to a mechanical
        // bullet join if none has been generated yet.
        taskAndAchievements: summaryText?.trim() ? summaryText : summarizeTaskAndAchievements(group.entries),
      },
    ];
  }
  return group.entries.map(entryToRow);
}
