// .docx and .xlsx are both just ZIP archives of XML (OOXML). Claude's document
// API only reads PDFs natively, so for these two we extract plain text
// ourselves first and feed it through the same text-based import prompt.
// A regex-based extractor (rather than a full spreadsheet/document library)
// keeps this to a single well-audited dependency (jszip) — good enough since
// the output only needs to be readable by an LLM, not byte-faithful.
import JSZip from "jszip";

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

export async function extractTextFromDocx(data: ArrayBuffer): Promise<string> {
  const zip = await JSZip.loadAsync(data);
  const documentXml = await zip.file("word/document.xml")?.async("text");
  if (!documentXml) throw new Error("word/document.xml not found — not a valid .docx file");

  const paragraphs: string[] = [];
  for (const paragraphXml of documentXml.split(/<\/w:p>/)) {
    const runs = [...paragraphXml.matchAll(/<w:t[^>]*>(.*?)<\/w:t>/gs)].map((m) => decodeXmlEntities(m[1] ?? ""));
    const paragraph = runs.join("").trim();
    if (paragraph) paragraphs.push(paragraph);
  }
  return paragraphs.join("\n");
}

interface SheetCell {
  ref: string;
  text: string;
}

function columnLetterToIndex(ref: string): number {
  const letters = ref.match(/^[A-Z]+/)?.[0] ?? "A";
  let index = 0;
  for (const ch of letters) index = index * 26 + (ch.charCodeAt(0) - 64);
  return index;
}

function rowNumberFromRef(ref: string): number {
  return Number(ref.match(/\d+/)?.[0] ?? "0");
}

async function loadSharedStrings(zip: JSZip): Promise<string[]> {
  const xml = await zip.file("xl/sharedStrings.xml")?.async("text");
  if (!xml) return [];
  return [...xml.matchAll(/<si>(.*?)<\/si>/gs)].map((si) =>
    [...(si[1] ?? "").matchAll(/<t[^>]*>(.*?)<\/t>/gs)]
      .map((t) => decodeXmlEntities(t[1] ?? ""))
      .join("")
  );
}

function extractSheetCells(sheetXml: string, sharedStrings: string[]): SheetCell[] {
  const cells: SheetCell[] = [];
  for (const cellMatch of sheetXml.matchAll(/<c\b([^>]*)>(.*?)<\/c>/gs)) {
    const attrs = cellMatch[1] ?? "";
    const inner = cellMatch[2] ?? "";
    const ref = attrs.match(/r="([^"]+)"/)?.[1];
    if (!ref) continue;
    const type = attrs.match(/t="([^"]+)"/)?.[1];
    const value = inner.match(/<v>(.*?)<\/v>/s)?.[1];

    let text: string;
    if (type === "s" && value !== undefined) {
      text = sharedStrings[Number(value)] ?? "";
    } else if (type === "inlineStr") {
      text = decodeXmlEntities(inner.match(/<t[^>]*>(.*?)<\/t>/s)?.[1] ?? "");
    } else {
      text = value !== undefined ? decodeXmlEntities(value) : "";
    }
    if (text) cells.push({ ref, text });
  }
  return cells;
}

function cellsToText(cells: SheetCell[]): string {
  const rows = new Map<number, SheetCell[]>();
  for (const cell of cells) {
    const rowNumber = rowNumberFromRef(cell.ref);
    const row = rows.get(rowNumber) ?? [];
    row.push(cell);
    rows.set(rowNumber, row);
  }
  const rowNumbers = [...rows.keys()].sort((a, b) => a - b);
  return rowNumbers
    .map((n) =>
      rows
        .get(n)!
        .sort((a, b) => columnLetterToIndex(a.ref) - columnLetterToIndex(b.ref))
        .map((c) => c.text)
        .join("\t")
    )
    .join("\n");
}

export async function extractTextFromXlsx(data: ArrayBuffer): Promise<string> {
  const zip = await JSZip.loadAsync(data);
  const sharedStrings = await loadSharedStrings(zip);

  const sheetPaths = Object.keys(zip.files)
    .filter((path) => /^xl\/worksheets\/sheet\d+\.xml$/.test(path))
    .sort();
  if (sheetPaths.length === 0) throw new Error("no worksheets found — not a valid .xlsx file");

  const sheetTexts: string[] = [];
  for (const path of sheetPaths) {
    const xml = await zip.file(path)!.async("text");
    const text = cellsToText(extractSheetCells(xml, sharedStrings));
    if (text) sheetTexts.push(text);
  }
  return sheetTexts.join("\n\n");
}
