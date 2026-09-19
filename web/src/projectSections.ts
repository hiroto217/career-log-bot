import type { ProjectKind } from "../../src/types";
import { groupEntriesByProject, sortGroupsChronologically } from "../../src/documents/entriesFormatter";
import type { EntryWithProject } from "./api/client";

type ProjectGroup = ReturnType<typeof groupEntriesByProject>[number];

/** Past work first, then what's current, then the side activities — the same
 * "oldest first" reading order the generated document uses. */
const KIND_ORDER: ProjectKind[] = ["past", "main", "spot"];

export const KIND_LABELS: Record<ProjectKind, string> = {
  past: "過去案件",
  main: "メイン案件",
  spot: "サブ案件",
};

export interface ProjectSection {
  kind: ProjectKind;
  label: string;
  groups: ProjectGroup[];
}

/**
 * Groups projects by kind for the web app's list and index, chronologically
 * within each kind. The generated 職務経歴書 deliberately stays a flat
 * chronological list — "メイン案件"/"サブ案件" are this tool's own categories,
 * not something to print on a submitted résumé.
 */
export function buildProjectSections(entries: EntryWithProject[]): ProjectSection[] {
  const ordered = sortGroupsChronologically(groupEntriesByProject(entries));
  return KIND_ORDER.map((kind) => ({
    kind,
    label: KIND_LABELS[kind],
    groups: ordered.filter((g) => g.projectKind === kind),
  })).filter((section) => section.groups.length > 0);
}
