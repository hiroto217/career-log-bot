import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { buildCareerHistoryDocx } from "../src/documents/careerHistoryDocx";
import type { EntryWithProject } from "../src/db/repositories/entries";

function entry(overrides: Partial<EntryWithProject>): EntryWithProject {
  return {
    id: 1,
    user_id: "U_docx",
    session_id: null,
    project_id: 1,
    period_start: "2024-01",
    period_end: "2024-06",
    role: "実装",
    technologies: "[]",
    task_summary: "タスク",
    achievements: null,
    process: "要件定義〜結合テスト",
    include_in_document: true,
    source: "manual",
    created_at: "2024-01-01",
    updated_at: "2024-01-01",
    project_name: "案件A",
    project_kind: "past",
    ...overrides,
  };
}

describe("buildCareerHistoryDocx（案件詳細テーブルの構造）", () => {
  it("案件区切りにセル結合(gridSpan)を使わない", async () => {
    // gridSpan は Quick Look（iOSの「ファイル」アプリのプレビュー）で表の
    // 罫線・レイアウトが崩れる原因になった箇所。復活させていないことを
    // 構造レベルで検証する。
    const entries: EntryWithProject[] = [
      entry({ id: 1, project_id: 1, project_name: "案件A", project_kind: "past" }),
      entry({ id: 2, project_id: 2, project_name: "案件B", project_kind: "main" }),
    ];
    const profile = {
      display_name: "テスト太郎",
      career_summary: "要約",
      skills_summary: "スキル",
      self_pr: "PR",
      education: null,
      certifications: null,
      company_name: null,
    };

    const blob = await buildCareerHistoryDocx(entries, profile, false, new Map());
    const buffer = Buffer.from(await blob.arrayBuffer());
    const zip = await JSZip.loadAsync(buffer);
    const documentXml = await zip.file("word/document.xml")!.async("string");

    expect(documentXml).not.toContain("gridSpan");
    // 2つの案件名がテーブルの外の段落として出ていること。
    expect(documentXml).toContain("案件A");
    expect(documentXml).toContain("案件B");
    // 案件ごとのテーブルが独立して存在すること（ヘッダー用+2案件で3つ）。
    expect(documentXml.match(/<w:tbl>/g)?.length).toBe(3);
  });

  it("tblGrid に列ごとの実幅を明示する（セル幅と食い違うダミー値のままにしない）", async () => {
    // tcW（各セルの幅）だけ設定してもdocxライブラリはtblGridに全列同じ
    // ダミー値を書き出す。WordはtcWを優先して正しく描画するが、Quick Look
    // はtblGridをそのまま使うため、これが列が極端に狭くなる実際の原因だった。
    const entries: EntryWithProject[] = [entry({ id: 1, project_id: 1 })];
    const profile = {
      display_name: "テスト太郎",
      career_summary: null,
      skills_summary: null,
      self_pr: null,
      education: null,
      certifications: null,
      company_name: null,
    };

    const blob = await buildCareerHistoryDocx(entries, profile, false, new Map());
    const buffer = Buffer.from(await blob.arrayBuffer());
    const zip = await JSZip.loadAsync(buffer);
    const documentXml = await zip.file("word/document.xml")!.async("string");

    const grids = [...documentXml.matchAll(/<w:tblGrid>(.*?)<\/w:tblGrid>/g)];
    expect(grids.length).toBeGreaterThan(0);
    for (const [, gridInner] of grids) {
      const widths = [...gridInner!.matchAll(/w:w="(\d+)"/g)].map((m) => Number(m[1]));
      expect(widths).toHaveLength(5);
      // 列同士で幅が違うこと（=ダミーの均等割りに戻っていないこと）。
      expect(new Set(widths).size).toBeGreaterThan(1);
      // どの列も「1文字ずつ縦に折り返す」ほど狭くない（150dxa ≈ 0.1インチ）。
      for (const w of widths) expect(w).toBeGreaterThan(150);
    }
  });
});
