import { PDFDocument, PDFPage, rgb, type PDFFont } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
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

/**
 * pdf-lib's StandardFonts (Helvetica etc.) only cover WinAnsi/Latin glyphs —
 * every field here is Japanese, so a standard font silently renders blank
 * boxes. A real Japanese font must be embedded via @pdf-lib/fontkit. The
 * font file is several MB, so it's fetched at request time from a CDN
 * rather than bundled into the Worker script (script-size ceiling, and
 * would inflate cold start for every request, not just PDF ones).
 *
 * Must be a TrueType (glyf-outline) font, not CFF/OTF: fontkit's subsetter
 * has a known bug that corrupts CJK glyphs when subsetting CFF-flavored
 * fonts (confirmed against real output — Noto Sans CJK JP's .otf produced
 * garbled text here). IPAexGothic is TrueType and a long-established,
 * known-working choice for pdf-lib + fontkit Japanese PDF generation.
 */
const JAPANESE_FONT_URL =
  "https://cdn.jsdelivr.net/gh/loveencounterflow/jizura-fonts@master/fonts/ipaexg.ttf";

const PAGE_WIDTH = 595.28; // A4, points
const PAGE_HEIGHT = 841.89;
const MARGIN = 50;
const FONT_SIZE = 11;
const LINE_HEIGHT = 16;
const MAX_LINE_WIDTH = PAGE_WIDTH - MARGIN * 2;
const HEADING_FONT_SIZE = 14;
const HEADING_GAP_BEFORE = 24;
const HEADING_GAP_AFTER = 16;
const CELL_FONT_SIZE = 9;
const CELL_LINE_HEIGHT = 12;
const CELL_PADDING = 4;
const BLACK = rgb(0, 0, 0);
const BORDER_COLOR = rgb(0.6, 0.6, 0.6);
const HEADER_FILL = rgb(0.85, 0.85, 0.85);
const BAND_FILL = rgb(0.93, 0.93, 0.93);
const BORDER_THICKNESS = 0.5;

const TABLE_COLUMN_WIDTHS = PROJECT_TABLE_COLUMNS.map((c) => Math.round(c.widthFraction * MAX_LINE_WIDTH));

function columnX(index: number): number {
  return MARGIN + TABLE_COLUMN_WIDTHS.slice(0, index).reduce((a, b) => a + b, 0);
}

/** Basic-info fields are genuinely optional supplementary data — returns []
 * (skip the whole section) when none are filled, matching careerHistoryDocx.ts. */
function buildBasicInfoLines(profile: DocProfile): string[] {
  const lines: string[] = [];
  if (profile.company_name?.trim()) lines.push(`所属企業名: ${profile.company_name}`);
  if (profile.education?.trim()) lines.push(`学歴: ${profile.education}`);
  if (profile.certifications?.trim()) lines.push(`資格: ${profile.certifications}`);
  return lines;
}

/**
 * Splits text into atomic wrapping units. A run of Latin letters/digits
 * (keeping internal . + # _ - so "Node.js", "C++", "Spring_Boot" survive) is
 * one indivisible unit, so "AWS" can never render as "AW" / "S" on separate
 * lines. Japanese has no spaces and may break almost anywhere, so every
 * other character is its own unit.
 */
function tokenizeForWrap(text: string): string[] {
  return text.match(/[A-Za-z0-9]+(?:[.+#_-][A-Za-z0-9]+)*|[\s\S]/g) ?? [];
}

/** Characters that must not start a line (simplified 禁則処理) — without
 * this, "AWS, Java" breaking after "AWS" would leave a line beginning with
 * a stray comma. */
const NO_LINE_START = /^[、。，．,.)\]}）】」』〕>＞!?！？:;：；ー〜~]$/;

function wrapLine(text: string, font: PDFFont, fontSize: number, maxWidth: number): string[] {
  if (text.length === 0) return [""];

  const lines: string[] = [];
  let current: string[] = [];
  const widthOf = (tokens: string[]) => font.widthOfTextAtSize(tokens.join(""), fontSize);

  function flush(): void {
    const line = current.join("").trimEnd();
    if (line.length > 0) lines.push(line);
    current = [];
  }

  /** Last-resort per-character split for a single unit wider than the whole
   * column (e.g. a very long URL) — without it such a unit would overflow. */
  function splitOversizedToken(token: string): string {
    let piece = "";
    for (const ch of token) {
      if (piece.length > 0 && font.widthOfTextAtSize(piece + ch, fontSize) > maxWidth) {
        lines.push(piece);
        piece = ch;
      } else {
        piece += ch;
      }
    }
    return piece;
  }

  for (const token of tokenizeForWrap(text)) {
    if (current.length === 0 && token === " ") continue; // never start a line with a space

    if (current.length > 0 && widthOf([...current, token]) > maxWidth) {
      // 追い出し: rather than letting a prohibited character start the next
      // line (or overshooting the column to keep it on this one), carry the
      // preceding unit down with it so both stay inside the column.
      if (NO_LINE_START.test(token) && current.length > 1) {
        const carried = current[current.length - 1]!;
        if (widthOf([carried, token]) <= maxWidth) {
          current.pop();
          flush();
          current = [carried, token];
          continue;
        }
      }

      flush();
      if (font.widthOfTextAtSize(token, fontSize) > maxWidth) {
        current = [splitOversizedToken(token)];
      } else if (token !== " ") {
        current = [token];
      }
      continue;
    }

    current.push(token);
  }

  flush();
  return lines.length > 0 ? lines : [""];
}

/** Like wrapLine, but first splits on embedded newlines (e.g. the merged
 * 業務内容・成果 cell) so each explicit line wraps independently. */
function wrapMultiline(text: string, font: PDFFont, fontSize: number, maxWidth: number): string[] {
  return text.split("\n").flatMap((rawLine) => wrapLine(rawLine, font, fontSize, maxWidth));
}

/**
 * Tracks the current page/y position and provides block-drawing helpers that
 * all share the same "fits here, else new page" pagination rule. A table
 * row is treated as atomic: it either fits whole or starts a fresh page
 * (re-drawing the header row) — it is never split mid-row across pages.
 */
class PdfCursor {
  page: PDFPage;
  y: number;

  constructor(
    private pdfDoc: PDFDocument,
    private font: PDFFont
  ) {
    this.page = pdfDoc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    this.y = PAGE_HEIGHT - MARGIN;
  }

  private newPage(): void {
    this.page = this.pdfDoc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    this.y = PAGE_HEIGHT - MARGIN;
  }

  private ensureSpace(height: number): void {
    if (this.y - height < MARGIN) this.newPage();
  }

  /**
   * Always adds a gap before drawing, even directly after a table: without
   * it, a heading whose ensureSpace check narrowly avoids a page break gets
   * its baseline placed right at the previous block's bottom edge — since
   * text extends upward from its baseline, that reads as the heading
   * visually overlapping the content above it (this is exactly what caused
   * "自己PR" to overlap the 案件詳細 table in earlier output).
   */
  drawHeading(text: string): void {
    this.y -= HEADING_GAP_BEFORE;
    this.ensureSpace(HEADING_FONT_SIZE + 12);
    this.page.drawText(text, { x: MARGIN, y: this.y, size: HEADING_FONT_SIZE, font: this.font, color: BLACK });
    this.y -= HEADING_FONT_SIZE + 2;
    this.page.drawLine({
      start: { x: MARGIN, y: this.y },
      end: { x: PAGE_WIDTH - MARGIN, y: this.y },
      thickness: 1,
      color: BORDER_COLOR,
    });
    this.y -= HEADING_GAP_AFTER;
  }

  drawParagraph(text: string): void {
    for (const rawLine of text.split("\n")) {
      for (const line of wrapLine(rawLine, this.font, FONT_SIZE, MAX_LINE_WIDTH)) {
        this.ensureSpace(LINE_HEIGHT);
        this.page.drawText(line, { x: MARGIN, y: this.y, size: FONT_SIZE, font: this.font, color: BLACK });
        this.y -= LINE_HEIGHT;
      }
    }
    this.y -= 6;
  }

  /** A shaded band spanning the full table width, used for project-name rows. */
  drawBand(text: string): void {
    const height = LINE_HEIGHT + CELL_PADDING * 2;
    this.ensureSpace(height);
    const top = this.y;
    this.page.drawRectangle({ x: MARGIN, y: top - height, width: MAX_LINE_WIDTH, height, color: BAND_FILL });
    this.page.drawText(text, {
      x: MARGIN + CELL_PADDING,
      y: top - CELL_PADDING - FONT_SIZE,
      size: FONT_SIZE,
      font: this.font,
      color: BLACK,
    });
    this.y = top - height;
  }

  drawTableHeaderRow(): void {
    this.drawTableRow(
      PROJECT_TABLE_COLUMNS.map((c) => c.label),
      { header: true }
    );
  }

  /**
   * A row never splits mid-row across pages — it fits whole or starts a
   * fresh page. This means a single row whose wrapped content exceeds a
   * full page's usable height would still overflow past the bottom margin;
   * acceptable here since task_summary/achievements are short work-log
   * fields, not long-form text.
   */
  drawTableRow(cells: string[], opts: { header?: boolean } = {}): void {
    const wrappedCells = cells.map((text, i) =>
      wrapMultiline(text, this.font, CELL_FONT_SIZE, TABLE_COLUMN_WIDTHS[i]! - CELL_PADDING * 2)
    );
    const rowLines = Math.max(...wrappedCells.map((w) => w.length), 1);
    const rowHeight = rowLines * CELL_LINE_HEIGHT + CELL_PADDING * 2;

    if (this.y - rowHeight < MARGIN) {
      this.newPage();
      if (!opts.header) this.drawTableHeaderRow();
    }

    const top = this.y;
    if (opts.header) {
      this.page.drawRectangle({ x: MARGIN, y: top - rowHeight, width: MAX_LINE_WIDTH, height: rowHeight, color: HEADER_FILL });
    }

    wrappedCells.forEach((lines, i) => {
      const x = columnX(i) + CELL_PADDING;
      lines.forEach((line, li) => {
        this.page.drawText(line, {
          x,
          y: top - CELL_PADDING - CELL_FONT_SIZE - li * CELL_LINE_HEIGHT,
          size: CELL_FONT_SIZE,
          font: this.font,
          color: BLACK,
        });
      });
    });

    this.page.drawLine({ start: { x: MARGIN, y: top }, end: { x: MARGIN + MAX_LINE_WIDTH, y: top }, thickness: BORDER_THICKNESS, color: BORDER_COLOR });
    this.page.drawLine({ start: { x: MARGIN, y: top - rowHeight }, end: { x: MARGIN + MAX_LINE_WIDTH, y: top - rowHeight }, thickness: BORDER_THICKNESS, color: BORDER_COLOR });
    for (let i = 0; i <= TABLE_COLUMN_WIDTHS.length; i++) {
      const x = i === TABLE_COLUMN_WIDTHS.length ? MARGIN + MAX_LINE_WIDTH : columnX(i);
      this.page.drawLine({ start: { x, y: top }, end: { x, y: top - rowHeight }, thickness: BORDER_THICKNESS, color: BORDER_COLOR });
    }

    this.y = top - rowHeight;
  }
}

export async function buildCareerHistoryPdf(
  entries: EntryWithProject[],
  profile: DocProfile,
  consolidate: boolean,
  summaries: Map<number, string>
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.registerFontkit(fontkit);

  const fontBytes = await fetch(JAPANESE_FONT_URL).then((res) => res.arrayBuffer());
  const font = await pdfDoc.embedFont(fontBytes, { subset: true });

  const cursor = new PdfCursor(pdfDoc, font);

  cursor.drawHeading("職務経歴書");
  cursor.drawParagraph(`作成日: ${new Date().toISOString().slice(0, 10)}`);
  cursor.drawParagraph(profile.display_name ? `氏名: ${profile.display_name}` : "氏名: -");

  const basicInfoLines = buildBasicInfoLines(profile);
  if (basicInfoLines.length > 0) {
    cursor.drawHeading("基本情報");
    for (const line of basicInfoLines) cursor.drawParagraph(line);
  }

  cursor.drawHeading("職務要約");
  cursor.drawParagraph(profile.career_summary?.trim() || "（未入力です。Webアプリで下書きを生成し保存してください）");

  cursor.drawHeading("活かせる経験・スキル一覧");
  cursor.drawParagraph(profile.skills_summary?.trim() || "（未入力です）");

  cursor.drawHeading("案件詳細");
  cursor.drawTableHeaderRow();
  for (const group of sortGroupsChronologically(groupEntriesByProject(entries))) {
    cursor.drawBand(`${group.projectName}${group.projectKind === "main" ? "（進行中）" : ""}`);
    for (const row of buildProjectDetailRows(group, consolidate, summaries.get(group.projectId))) {
      cursor.drawTableRow([row.period, row.role, row.process, row.technologies, row.taskAndAchievements]);
    }
  }

  cursor.drawHeading("自己PR");
  cursor.drawParagraph(profile.self_pr?.trim() || "（未入力です）");

  return pdfDoc.save();
}
