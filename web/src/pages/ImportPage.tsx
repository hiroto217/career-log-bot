import { useRef, useState } from "react";
import {
  draftImportFromFile,
  draftImportFromText,
  isBackupFile,
  restoreFromBackup,
  saveImport,
  type ImportDraftEntry,
} from "../api/client";

const fieldClass =
  "w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-800 shadow-sm focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500";
const labelClass = "block text-sm font-medium text-slate-700";

function emptyDraftEntry(): ImportDraftEntry {
  return {
    project_name: "",
    period_start: null,
    period_end: null,
    role: null,
    technologies: [],
    process: null,
    task_summary: "",
    achievements: null,
  };
}

/** Editable local shape — technologies as a comma-joined string while the
 * user is typing, converted back to string[] only on save. */
type EditableEntry = Omit<ImportDraftEntry, "technologies"> & { technologies: string };

function toEditable(entry: ImportDraftEntry): EditableEntry {
  return { ...entry, technologies: entry.technologies.join(", ") };
}

function toDraftEntry(entry: EditableEntry): ImportDraftEntry {
  return {
    ...entry,
    technologies: entry.technologies
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean),
  };
}

export default function ImportPage() {
  const [pastedText, setPastedText] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [entries, setEntries] = useState<EditableEntry[]>([]);
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [restored, setRestored] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  async function handleParseText() {
    if (!pastedText.trim()) return;
    setParsing(true);
    setError(null);
    setSaved(false);
    try {
      const drafted = await draftImportFromText(pastedText);
      setEntries((prev) => [...prev, ...drafted.map(toEditable)]);
      setPastedText("");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setParsing(false);
    }
  }

  function clearSelectedFile() {
    setSelectedFile(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  async function handleParseFile() {
    if (!selectedFile) return;
    setParsing(true);
    setError(null);
    setSaved(false);
    setRestored(null);
    try {
      // A JSON backup is exact data — restore it directly instead of running
      // it through AI extraction, which would lose project kinds, the saved
      // per-project summaries and the profile.
      if (isBackupFile(selectedFile)) {
        const result = await restoreFromBackup(selectedFile);
        setRestored(
          `案件${result.projects}件・記録${result.entries}件を復元しました。「記録」タブで確認できます。`
        );
        clearSelectedFile();
        return;
      }

      const drafted = await draftImportFromFile(selectedFile);
      setEntries((prev) => [...prev, ...drafted.map(toEditable)]);
      clearSelectedFile();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setParsing(false);
    }
  }

  function updateEntry(index: number, patch: Partial<EditableEntry>) {
    setEntries((prev) => prev.map((e, i) => (i === index ? { ...e, ...patch } : e)));
  }

  function removeEntry(index: number) {
    setEntries((prev) => prev.filter((_, i) => i !== index));
  }

  function addEntry() {
    setEntries((prev) => [...prev, toEditable(emptyDraftEntry())]);
  }

  async function handleSave() {
    setSaving(true);
    setError(null);
    try {
      await saveImport(entries.map(toDraftEntry));
      setEntries([]);
      setPastedText("");
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  const canSave = entries.length > 0 && entries.every((e) => e.project_name.trim() && e.task_summary.trim());
  const isBackup = !!selectedFile && isBackupFile(selectedFile);

  return (
    <div className="mx-auto max-w-2xl p-6">
      <h1 className="text-xl font-semibold text-slate-900">過去経歴書のインポート</h1>
      <p className="mt-1 text-sm text-slate-500">
        過去に作成した職務経歴書のファイル（PDF・Word・Excel）またはテキストを取り込むと、
        AIが案件ごとに内容を読み取ります。内容を確認・修正してから保存してください。
        バックアップのJSONファイルを選んだ場合は、AI解析ではなくそのままデータを復元します。
      </p>

      <div className="mt-4 rounded-lg border border-slate-200 bg-white p-4">
        <span className="mb-1 block text-sm font-medium text-slate-700">ファイルをアップロード</span>
        <p className="mb-2 text-xs text-slate-500">
          対応形式: PDF, Word（.docx）, Excel（.xlsx）, バックアップ（.json）
        </p>
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.docx,.xlsx,.json,application/json,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
          className="block w-full text-sm text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-slate-700 hover:file:bg-slate-200"
        />
        <button
          className="mt-3 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-slate-700 disabled:opacity-50"
          onClick={handleParseFile}
          disabled={parsing || !selectedFile}
        >
          {parsing
            ? isBackup
              ? "復元中..."
              : "解析中..."
            : isBackup
              ? "バックアップから復元する"
              : "ファイルから解析する"}
        </button>
      </div>

      <div className="mt-4 rounded-lg border border-slate-200 bg-white p-4">
        <label className={labelClass}>
          <span className="mb-1 block">テキストを貼り付け</span>
          <textarea
            className={fieldClass}
            value={pastedText}
            onChange={(e) => setPastedText(e.target.value)}
            rows={8}
            placeholder="ここに過去の職務経歴書の内容を貼り付けてください"
          />
        </label>

        <button
          className="mt-3 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-slate-700 disabled:opacity-50"
          onClick={handleParseText}
          disabled={parsing || !pastedText.trim()}
        >
          {parsing ? "解析中..." : "テキストから解析する"}
        </button>
      </div>

      {error && <p className="mt-3 text-sm text-red-600">エラー: {error}</p>}
      {saved && <p className="mt-3 text-sm text-green-700">保存しました。「記録」タブで確認できます。</p>}
      {restored && <p className="mt-3 text-sm text-green-700">{restored}</p>}

      {entries.length > 0 && (
        <div className="mt-6 flex flex-col gap-4">
          {entries.map((entry, i) => (
            <div key={i} className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex items-start justify-between gap-2">
                <label className={`${labelClass} flex-1`}>
                  <span className="mb-1 block">案件名</span>
                  <input
                    className={fieldClass}
                    value={entry.project_name}
                    onChange={(e) => updateEntry(i, { project_name: e.target.value })}
                    required
                  />
                </label>
                <button
                  type="button"
                  className="mt-6 rounded-md px-2 py-1 text-sm text-red-600 hover:bg-red-50"
                  onClick={() => removeEntry(i)}
                >
                  削除
                </button>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-3">
                <label className={labelClass}>
                  <span className="mb-1 block">期間（開始）</span>
                  <input
                    className={fieldClass}
                    value={entry.period_start ?? ""}
                    onChange={(e) => updateEntry(i, { period_start: e.target.value || null })}
                    placeholder="2020-04"
                  />
                </label>
                <label className={labelClass}>
                  <span className="mb-1 block">期間（終了）</span>
                  <input
                    className={fieldClass}
                    value={entry.period_end ?? ""}
                    onChange={(e) => updateEntry(i, { period_end: e.target.value || null })}
                    placeholder="2021-03"
                  />
                </label>
              </div>

              <label className={`${labelClass} mt-3`}>
                <span className="mb-1 block">役割</span>
                <input
                  className={fieldClass}
                  value={entry.role ?? ""}
                  onChange={(e) => updateEntry(i, { role: e.target.value || null })}
                />
              </label>

              <label className={`${labelClass} mt-3`}>
                <span className="mb-1 block">工程</span>
                <input
                  className={fieldClass}
                  value={entry.process ?? ""}
                  onChange={(e) => updateEntry(i, { process: e.target.value || null })}
                  placeholder="要件定義〜結合テスト"
                />
              </label>

              <label className={`${labelClass} mt-3`}>
                <span className="mb-1 block">使用技術（カンマ区切り）</span>
                <input
                  className={fieldClass}
                  value={entry.technologies}
                  onChange={(e) => updateEntry(i, { technologies: e.target.value })}
                  placeholder="Java, Oracle"
                />
              </label>

              <label className={`${labelClass} mt-3`}>
                <span className="mb-1 block">タスク内容</span>
                <textarea
                  className={fieldClass}
                  value={entry.task_summary}
                  onChange={(e) => updateEntry(i, { task_summary: e.target.value })}
                  rows={3}
                  required
                />
              </label>

              <label className={`${labelClass} mt-3`}>
                <span className="mb-1 block">成果</span>
                <textarea
                  className={fieldClass}
                  value={entry.achievements ?? ""}
                  onChange={(e) => updateEntry(i, { achievements: e.target.value || null })}
                  rows={2}
                />
              </label>
            </div>
          ))}

          <button
            type="button"
            className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            onClick={addEntry}
          >
            ＋手動で1件追加
          </button>

          <div className="flex justify-end">
            <button
              className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-slate-700 disabled:opacity-50"
              onClick={handleSave}
              disabled={saving || !canSave}
            >
              {saving ? "保存中..." : "保存"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
