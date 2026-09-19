import { describe, expect, it } from "vitest";
import type { EntryWithProject } from "../src/db/repositories/entries";
import {
  buildProjectDetailRows,
  groupEntriesByProject,
  sortGroupsChronologically,
} from "../src/documents/entriesFormatter";

let nextId = 1;

function makeEntry(overrides: Partial<EntryWithProject> = {}): EntryWithProject {
  return {
    id: nextId++,
    user_id: "U_test",
    session_id: null,
    project_id: 1,
    period_start: null,
    period_end: null,
    role: null,
    technologies: null,
    task_summary: "タスク",
    achievements: null,
    process: null,
    include_in_document: true,
    source: "manual",
    created_at: "2026-01-01 00:00:00",
    updated_at: "2026-01-01 00:00:00",
    project_name: "テスト案件",
    project_kind: "main",
    ...overrides,
  };
}

describe("sortGroupsChronologically", () => {
  it("orders projects oldest-first by their earliest start, past projects leading", () => {
    const entries = [
      // Deliberately inserted newest-first so the sort has real work to do.
      makeEntry({ project_id: 1, project_name: "現行案件", project_kind: "main", period_start: "2026-06" }),
      makeEntry({ project_id: 2, project_name: "副案件", project_kind: "spot", period_start: "2026-07" }),
      makeEntry({ project_id: 3, project_name: "過去案件B", project_kind: "past", period_start: "2024-04", period_end: "2026-05" }),
      makeEntry({ project_id: 4, project_name: "過去案件A", project_kind: "past", period_start: "2022-04", period_end: "2024-03" }),
    ];
    const ordered = sortGroupsChronologically(groupEntriesByProject(entries));
    expect(ordered.map((g) => g.projectName)).toEqual(["過去案件A", "過去案件B", "現行案件", "副案件"]);
  });

  it("keys each project by its earliest entry, not whichever entry comes first", () => {
    const entries = [
      makeEntry({ project_id: 1, project_name: "後発", period_start: "2025-01" }),
      makeEntry({ project_id: 2, project_name: "先発", period_start: "2024-06" }),
      makeEntry({ project_id: 2, project_name: "先発", period_start: "2023-01" }),
    ];
    const ordered = sortGroupsChronologically(groupEntriesByProject(entries));
    expect(ordered.map((g) => g.projectName)).toEqual(["先発", "後発"]);
  });

  it("falls back to created_at's month for an entry with no period_start", () => {
    const entries = [
      makeEntry({ project_id: 1, project_name: "期間あり", period_start: "2025-01" }),
      makeEntry({ project_id: 2, project_name: "期間なし", period_start: null, created_at: "2021-03-04 10:00:00" }),
    ];
    const ordered = sortGroupsChronologically(groupEntriesByProject(entries));
    expect(ordered.map((g) => g.projectName)).toEqual(["期間なし", "期間あり"]);
  });
});

describe("buildProjectDetailRows", () => {
  it("returns one row per entry when consolidateMain is false, regardless of project kind", () => {
    const entries = [
      makeEntry({ task_summary: "week1" }),
      makeEntry({ task_summary: "week2" }),
    ];
    const [group] = groupEntriesByProject(entries);
    const rows = buildProjectDetailRows(group!, false);
    expect(rows).toHaveLength(2);
  });

  it("merges a main project's entries into a single row when consolidateMain is true", () => {
    const entries = [
      makeEntry({
        period_start: "2024-04",
        period_end: "2024-09",
        role: "メンバー",
        process: "要件定義",
        technologies: JSON.stringify(["TypeScript"]),
        task_summary: "要件定義を担当",
        created_at: "2024-04-01 00:00:00",
      }),
      makeEntry({
        period_start: "2024-10",
        period_end: null,
        role: "リーダー",
        process: "結合テスト",
        technologies: JSON.stringify(["TypeScript", "D1"]),
        task_summary: "結合テストを担当",
        created_at: "2024-10-01 00:00:00",
      }),
    ];
    const [group] = groupEntriesByProject(entries);
    const rows = buildProjectDetailRows(group!, true);

    expect(rows).toHaveLength(1);
    const row = rows[0]!;
    expect(row.period).toBe("2024-04 〜 現在"); // no period_end on the later entry => still ongoing
    expect(row.role).toBe("リーダー"); // most recent non-null role
    expect(row.process).toBe("要件定義〜結合テスト"); // span, not every phase listed
    expect(row.technologies).toBe("TypeScript, D1"); // deduped union, first-seen order
    expect(row.taskAndAchievements).toContain("・要件定義を担当");
    expect(row.taskAndAchievements).toContain("・結合テストを担当");
  });

  it("picks the most frequently recorded role, not the newest one", () => {
    // "PMO" held for most of the project; the newest entry uses a one-off
    // long phrasing that must not win.
    const entries = [
      makeEntry({ role: "PMO" }),
      makeEntry({ role: "PMO" }),
      makeEntry({ role: "サブリーダー" }),
      makeEntry({ role: "QA管理・プロジェクト管理" }),
    ];
    const [group] = groupEntriesByProject(entries);
    expect(buildProjectDetailRows(group!, true)[0]!.role).toBe("PMO");
  });

  it("breaks a tie on role frequency by preferring the more recent one", () => {
    const entries = [makeEntry({ role: "メンバー" }), makeEntry({ role: "リーダー" })];
    const [group] = groupEntriesByProject(entries);
    expect(buildProjectDetailRows(group!, true)[0]!.role).toBe("リーダー");
  });

  it("consolidates past and spot projects too, not just the main one", () => {
    for (const kind of ["past", "spot"] as const) {
      const entries = [
        makeEntry({ project_kind: kind, task_summary: `${kind}1` }),
        makeEntry({ project_kind: kind, task_summary: `${kind}2` }),
      ];
      const [group] = groupEntriesByProject(entries);
      expect(buildProjectDetailRows(group!, true)).toHaveLength(1);
      expect(buildProjectDetailRows(group!, false)).toHaveLength(2);
    }
  });

  it("prefers a saved summary over the mechanical bullet join", () => {
    const entries = [makeEntry({ task_summary: "週次の記録" })];
    const [group] = groupEntriesByProject(entries);
    expect(buildProjectDetailRows(group!, true, "AIが書いたまとめ")[0]!.taskAndAchievements).toBe("AIが書いたまとめ");
    // Blank/whitespace-only saved text must not blank out the cell.
    expect(buildProjectDetailRows(group!, true, "   ")[0]!.taskAndAchievements).toContain("週次の記録");
  });

  it("falls back to '-' for process when no entry has a recognized SDLC phase token", () => {
    const entries = [makeEntry({ process: "お客様対応" })];
    const [group] = groupEntriesByProject(entries);
    const rows = buildProjectDetailRows(group!, true);
    expect(rows[0]!.process).toBe("-");
  });

  it("collapses to a single phase name when all entries share the same process", () => {
    const entries = [makeEntry({ process: "開発" }), makeEntry({ process: "開発" })];
    const [group] = groupEntriesByProject(entries);
    const rows = buildProjectDetailRows(group!, true);
    expect(rows[0]!.process).toBe("開発");
  });
});
