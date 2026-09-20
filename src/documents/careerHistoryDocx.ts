import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  sectionMarginDefaults,
  sectionPageSizeDefaults,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  WidthType,
} from "docx";
import type { EntryWithProject } from "../db/repositories/entries";
import type { ProfileRow } from "../types";
import {
  buildProjectDetailRows,
  groupEntriesByProject,
  PROJECT_TABLE_COLUMNS,
  sortGroupsChronologically,
  type ProjectGroup,
} from "./entriesFormatter";

type DocProfile = Pick<
  ProfileRow,
  | "display_name"
  | "career_summary"
  | "skills_summary"
  | "self_pr"
  | "education"
  | "certifications"
  | "company_name"
>;

function dateStamp(): string {
  return new Date().toISOString().slice(0, 10);
}

function textBlock(text: string | null, placeholder: string): Paragraph[] {
  const value = text && text.trim().length > 0 ? text : placeholder;
  return value.split("\n").map((line) => new Paragraph(line));
}

/** All section headings share the same before/after spacing so they read
 * clearly separated from both the preceding and following content. */
function heading(text: string): Paragraph {
  return new Paragraph({
    text,
    heading: HeadingLevel.HEADING_1,
    spacing: { before: 400, after: 200 },
  });
}

/** Basic-info fields are genuinely optional supplementary data (unlike the
 * always-shown summary sections) — the whole section is skipped if none are
 * filled, and only the filled ones are listed (no placeholder clutter). */
function buildBasicInfoParagraphs(profile: DocProfile): Paragraph[] {
  const lines: string[] = [];
  if (profile.company_name?.trim()) lines.push(`所属企業名: ${profile.company_name}`);
  if (profile.education?.trim()) lines.push(`学歴: ${profile.education}`);
  if (profile.certifications?.trim()) lines.push(`資格: ${profile.certifications}`);
  if (lines.length === 0) return [];

  return [heading("基本情報"), ...lines.map((line) => new Paragraph(line))];
}

const TABLE_BORDER = { style: BorderStyle.SINGLE, size: 4, color: "999999" };
const TABLE_BORDERS = {
  top: TABLE_BORDER,
  bottom: TABLE_BORDER,
  left: TABLE_BORDER,
  right: TABLE_BORDER,
  insideHorizontal: TABLE_BORDER,
  insideVertical: TABLE_BORDER,
};

/**
 * Absolute (DXA/twip) widths, not PERCENTAGE — Quick Look (the iOS
 * "ファイル" app's preview, distinct from Word itself) doesn't reliably
 * honor percentage-based table/cell widths and squeezes every column to a
 * sliver, wrapping text one character per line. Derived from the
 * document's actual page width and default margins (no explicit page or
 * margin is set anywhere else in this file) rather than a hardcoded
 * number, so it stays correct if those are ever set.
 */
const TABLE_WIDTH_DXA = sectionPageSizeDefaults.WIDTH - sectionMarginDefaults.LEFT - sectionMarginDefaults.RIGHT;

/** Per-column widths (DXA) matching PROJECT_TABLE_COLUMNS' fractions. Passed
 * to every Table as columnWidths — without it, docx writes a placeholder
 * <w:tblGrid> (equal-width gridCol entries) that ignores each cell's own
 * width; Word reconciles that against the per-cell tcW and renders fine
 * regardless, but Quick Look apparently takes the tblGrid at face value,
 * which is the real source of the sliver-width columns.
 *
 * Every Table also sets layout: FIXED. Without it, tblGrid/tcW are only
 * hints and a renderer is free to auto-fit each column to its own content
 * (the default "autofit" layout) — since each project now gets its own
 * separate Table, that made the same column land at a different width in
 * every project's table depending on how short/long that project's values
 * happened to be (e.g. a lone "-" shrinking a column). FIXED forces every
 * table to actually use these widths, so columns line up project to
 * project regardless of content length.
 *
 * The last column absorbs whatever Math.round leaves over, so the sum
 * always equals TABLE_WIDTH_DXA exactly — a stray 1-2 dxa mismatch between
 * the declared table width and the sum of its columns is exactly the kind
 * of inconsistency an already-loose renderer could use as an excuse to
 * fall back to auto-fitting. */
const COLUMN_WIDTHS_DXA = (() => {
  const widths = PROJECT_TABLE_COLUMNS.map((col) => Math.round(TABLE_WIDTH_DXA * col.widthFraction));
  const remainder = TABLE_WIDTH_DXA - widths.reduce((sum, w) => sum + w, 0);
  widths[widths.length - 1] = widths[widths.length - 1]! + remainder;
  return widths;
})();

function buildColumnHeaderTable(): Table {
  const headerRow = new TableRow({
    tableHeader: true,
    children: PROJECT_TABLE_COLUMNS.map(
      (col, i) =>
        new TableCell({
          width: { size: COLUMN_WIDTHS_DXA[i]!, type: WidthType.DXA },
          shading: { fill: "D9D9D9" },
          children: [new Paragraph({ text: col.label, alignment: AlignmentType.CENTER })],
        })
    ),
  });
  return new Table({
    width: { size: TABLE_WIDTH_DXA, type: WidthType.DXA },
    columnWidths: COLUMN_WIDTHS_DXA,
    layout: TableLayoutType.FIXED,
    borders: TABLE_BORDERS,
    rows: [headerRow],
  });
}

/**
 * A shaded full-width paragraph, not a spanned table cell, so it sits
 * outside the table's grid entirely. iOS's Quick Look preview (the default
 * viewer when opening a downloaded .docx from the "ファイル" app — distinct
 * from Word itself) doesn't reliably render a table row with a spanned
 * cell, breaking that table's borders/layout; a real Word desktop/mobile
 * app renders the old spanned-cell version fine, but Quick Look is how
 * most people will actually first open this file.
 */
function buildProjectDivider(group: ProjectGroup): Paragraph {
  return new Paragraph({
    shading: { fill: "F2F2F2" },
    spacing: { before: 200 },
    text: `${group.projectName}${group.projectKind === "main" ? "（進行中）" : ""}`,
  });
}

function buildProjectRowsTable(
  group: ProjectGroup,
  consolidate: boolean,
  summary: string | undefined
): Table {
  const rows = buildProjectDetailRows(group, consolidate, summary).map((row) => {
    const values = [row.period, row.role, row.process, row.technologies, row.taskAndAchievements];
    return new TableRow({
      children: values.map((value, i) => {
        const isLast = i === values.length - 1;
        return new TableCell({
          width: { size: COLUMN_WIDTHS_DXA[i]!, type: WidthType.DXA },
          children: isLast ? value.split("\n").map((line) => new Paragraph(line)) : [new Paragraph(value)],
        });
      }),
    });
  });
  return new Table({
    width: { size: TABLE_WIDTH_DXA, type: WidthType.DXA },
    columnWidths: COLUMN_WIDTHS_DXA,
    layout: TableLayoutType.FIXED,
    borders: TABLE_BORDERS,
    rows,
  });
}

function buildProjectDetailsSection(
  entries: EntryWithProject[],
  consolidate: boolean,
  summaries: Map<number, string>
): (Paragraph | Table)[] {
  const children: (Paragraph | Table)[] = [buildColumnHeaderTable()];
  for (const group of sortGroupsChronologically(groupEntriesByProject(entries))) {
    children.push(buildProjectDivider(group));
    children.push(buildProjectRowsTable(group, consolidate, summaries.get(group.projectId)));
  }
  return children;
}

export async function buildCareerHistoryDocx(
  entries: EntryWithProject[],
  profile: DocProfile,
  consolidate: boolean,
  summaries: Map<number, string>
): Promise<Blob> {
  const children: (Paragraph | Table)[] = [
    new Paragraph({ text: "職務経歴書", heading: HeadingLevel.TITLE, alignment: AlignmentType.CENTER }),
    new Paragraph({ text: `作成日: ${dateStamp()}`, alignment: AlignmentType.RIGHT }),
    new Paragraph(profile.display_name ? `氏名: ${profile.display_name}` : "氏名: -"),
    ...buildBasicInfoParagraphs(profile),
    heading("職務要約"),
    ...textBlock(profile.career_summary, "（未入力です。Webアプリで下書きを生成し保存してください）"),
    heading("活かせる経験・スキル一覧"),
    ...textBlock(profile.skills_summary, "（未入力です）"),
    heading("案件詳細"),
    ...buildProjectDetailsSection(entries, consolidate, summaries),
    heading("自己PR"),
    ...textBlock(profile.self_pr, "（未入力です）"),
  ];

  const doc = new Document({ sections: [{ children }] });
  return Packer.toBlob(doc);
}
