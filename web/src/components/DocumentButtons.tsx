import { useState } from "react";
import { downloadWordDocument, previewPdfDocument } from "../api/client";

interface Props {
  consolidateMain: boolean;
  onConsolidateMainChange: (value: boolean) => void;
}

/** The consolidate toggle's state lives in the parent (EntriesPage) because
 * it now drives the entry list's rendering too, not just what gets written
 * into the generated document. */
export default function DocumentButtons({ consolidateMain, onConsolidateMainChange }: Props) {
  const [busy, setBusy] = useState<"docx" | "pdf" | null>(null);

  async function handleWord() {
    setBusy("docx");
    try {
      await downloadWordDocument(consolidateMain);
    } catch (err) {
      alert(`ダウンロードに失敗しました: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(null);
    }
  }

  async function handlePdf() {
    setBusy("pdf");
    try {
      await previewPdfDocument(consolidateMain);
    } catch (err) {
      alert(`プレビューに失敗しました: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(null);
    }
  }

  const buttonClass =
    "w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-50";

  // The checkbox and the two buttons are separate grid items — the parent
  // lays these out as part of a shared 3-column grid alongside the "記録を
  // 追加" button, so no wrapping element around the buttons themselves.
  // order-first pins the checkbox to its own full-width row above the
  // buttons regardless of DOM position, so the 3 buttons still land evenly
  // spaced in a row together as before.
  return (
    <>
      <label className="order-first col-span-3 mb-1 flex flex-col gap-0.5 text-xs text-slate-600">
        <span className="flex items-center gap-1.5">
          <input
            type="checkbox"
            checked={consolidateMain}
            onChange={(e) => onConsolidateMainChange(e.target.checked)}
          />
          案件ごとに記録をまとめて表示する
        </span>
        <span className="pl-5 text-[11px] text-slate-400">
          各案件の記録をAIが1つの文章にまとめます。下の一覧と経歴書の両方に反映され、
          内容は案件ごとに保存・編集できます（初回のみ自動生成）
        </span>
      </label>
      <button className={buttonClass} onClick={handleWord} disabled={busy !== null}>
        {busy === "docx" ? "生成中..." : "Wordでダウンロード"}
      </button>
      <button className={buttonClass} onClick={handlePdf} disabled={busy !== null}>
        {busy === "pdf" ? "生成中..." : "PDFをプレビュー"}
      </button>
    </>
  );
}
