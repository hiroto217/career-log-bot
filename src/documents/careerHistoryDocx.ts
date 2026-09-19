import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  Table,
  TableCell,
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

function buildProjectDetailsTable(
  entries: EntryWithProject[],
  consolidate: boolean,
  summaries: Map<number, string>
): Table {
  const headerRow = new TableRow({
    tableHeader: true,
    children: PROJECT_TABLE_COLUMNS.map(
      (col) =>
        new TableCell({
          width: { size: col.widthFraction * 100, type: WidthType.PERCENTAGE },
          shading: { fill: "D9D9D9" },
          children: [new Paragraph({ text: col.label, alignment: AlignmentType.CENTER })],
        })
    ),
  });

  const rows: TableRow[] = [headerRow];
  for (const group of sortGroupsChronologically(groupEntriesByProject(entries))) {
    rows.push(
      new TableRow({
        children: [
          new TableCell({
            columnSpan: PROJECT_TABLE_COLUMNS.length,
            shading: { fill: "F2F2F2" },
            children: [
              new Paragraph(`${group.projectName}${group.projectKind === "main" ? "（進行中）" : ""}`),
            ],
          }),
        ],
      })
    );
    for (const row of buildProjectDetailRows(group, consolidate, summaries.get(group.projectId))) {
      rows.push(
        new TableRow({
          children: [
            new TableCell({ children: [new Paragraph(row.period)] }),
            new TableCell({ children: [new Paragraph(row.role)] }),
            new TableCell({ children: [new Paragraph(row.process)] }),
            new TableCell({ children: [new Paragraph(row.technologies)] }),
            new TableCell({
              children: row.taskAndAchievements.split("\n").map((line) => new Paragraph(line)),
            }),
          ],
        })
      );
    }
  }

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: TABLE_BORDER,
      bottom: TABLE_BORDER,
      left: TABLE_BORDER,
      right: TABLE_BORDER,
      insideHorizontal: TABLE_BORDER,
      insideVertical: TABLE_BORDER,
    },
    rows,
  });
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
    buildProjectDetailsTable(entries, consolidate, summaries),
    heading("自己PR"),
    ...textBlock(profile.self_pr, "（未入力です）"),
  ];

  const doc = new Document({ sections: [{ children }] });
  return Packer.toBlob(doc);
}
