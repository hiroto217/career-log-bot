import type { EntryWithProject } from "../db/repositories/entries";

/** Sentinel end bound for work that has a start but no recorded end — it's
 * still ongoing, so it overlaps any period at or after its start. Sorts above
 * every real "YYYY-MM" value under plain string comparison. */
const ONGOING = "9999-12";

/**
 * The months an entry covers, as inclusive "YYYY-MM" bounds. Entries with no
 * period_start at all fall back to the month they were recorded, which is the
 * best available signal for ad-hoc records captured over LINE.
 */
export function entryPeriodRange(entry: EntryWithProject): { start: string; end: string } {
  const start = entry.period_start ?? entry.created_at.slice(0, 7);
  const end = entry.period_end ?? (entry.period_start ? ONGOING : start);
  return { start, end };
}

/**
 * Entries whose own period overlaps [start, end] at all — not just those
 * fully inside it, so a project running 2024-01〜2025-06 still answers a
 * question about 2024-09. Bounds are inclusive "YYYY-MM" strings; comparison
 * is lexicographic, which is correct for that fixed-width format.
 */
export function filterEntriesByPeriod(
  entries: EntryWithProject[],
  start: string,
  end: string
): EntryWithProject[] {
  return entries.filter((entry) => {
    const range = entryPeriodRange(entry);
    return range.start <= end && range.end >= start;
  });
}

/** "2026-07" -> "2026年7月"; a range collapses to a single month when equal. */
export function formatPeriodLabel(start: string, end: string): string {
  const toJa = (value: string): string => {
    const [year, month] = value.split("-");
    return month ? `${year}年${Number(month)}月` : value;
  };
  return start === end ? toJa(start) : `${toJa(start)}〜${toJa(end)}`;
}
