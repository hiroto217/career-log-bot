import { describe, expect, it } from "vitest";
import type { EntryWithProject } from "../src/db/repositories/entries";
import { filterEntriesByPeriod, formatPeriodLabel } from "../src/domain/entryPeriods";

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
    created_at: "2026-01-15 00:00:00",
    updated_at: "2026-01-15 00:00:00",
    project_name: "テスト案件",
    project_kind: "main",
    ...overrides,
  };
}

describe("filterEntriesByPeriod", () => {
  it("keeps only entries overlapping the asked months", () => {
    const before = makeEntry({ period_start: "2024-01", period_end: "2024-03", task_summary: "前" });
    const during = makeEntry({ period_start: "2024-05", period_end: "2024-07", task_summary: "中" });
    const after = makeEntry({ period_start: "2025-01", period_end: "2025-02", task_summary: "後" });

    const result = filterEntriesByPeriod([before, during, after], "2024-06", "2024-06");
    expect(result.map((e) => e.task_summary)).toEqual(["中"]);
  });

  it("includes a long project that merely spans the asked month", () => {
    // Runs either side of the question, so it must still be reported.
    const spanning = makeEntry({ period_start: "2024-01", period_end: "2025-06" });
    expect(filterEntriesByPeriod([spanning], "2024-09", "2024-09")).toHaveLength(1);
  });

  it("treats a missing period_end as still ongoing", () => {
    const ongoing = makeEntry({ period_start: "2024-01", period_end: null });
    expect(filterEntriesByPeriod([ongoing], "2026-08", "2026-08")).toHaveLength(1);
    // ...but it still doesn't cover months before it started.
    expect(filterEntriesByPeriod([ongoing], "2023-12", "2023-12")).toHaveLength(0);
  });

  it("falls back to the recorded month when no period is set at all", () => {
    const undated = makeEntry({ period_start: null, period_end: null, created_at: "2026-01-15 09:00:00" });
    expect(filterEntriesByPeriod([undated], "2026-01", "2026-01")).toHaveLength(1);
    expect(filterEntriesByPeriod([undated], "2026-02", "2026-02")).toHaveLength(0);
  });

  it("matches entries anywhere inside a multi-month range", () => {
    const jan = makeEntry({ period_start: "2024-01", period_end: "2024-01" });
    const jun = makeEntry({ period_start: "2024-06", period_end: "2024-06" });
    const nextYear = makeEntry({ period_start: "2025-03", period_end: "2025-03" });
    expect(filterEntriesByPeriod([jan, jun, nextYear], "2024-01", "2024-12")).toHaveLength(2);
  });
});

describe("formatPeriodLabel", () => {
  it("collapses a single month and spells out a range", () => {
    expect(formatPeriodLabel("2026-07", "2026-07")).toBe("2026年7月");
    expect(formatPeriodLabel("2024-01", "2024-12")).toBe("2024年1月〜2024年12月");
  });
});
