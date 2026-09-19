import { useEffect, useState } from "react";
import type { EntryWithProject } from "../api/client";
import { projectAnchorId } from "./projectAnchor";
// Shared with the document builders so the list's grouping, ordering and
// merged period/role/工程/使用技術 line are derived exactly like the
// generated 案件詳細 table, instead of being re-implemented here and
// drifting out of sync.
import { buildProjectDetailRows } from "../../../src/documents/entriesFormatter";
import { buildProjectSections } from "../projectSections";

/** busyProjectId sentinel for "all projects are being generated at once". */
export const ALL_PROJECTS = -1;

interface Props {
  entries: EntryWithProject[];
  onEdit: (entry: EntryWithProject) => void;
  onDelete: (entry: EntryWithProject) => void;
  onToggleInclude: (entry: EntryWithProject) => void;
  consolidate: boolean;
  summaries: Record<number, string>;
  busyProjectId: number | null;
  onSaveSummary: (projectId: number, text: string) => Promise<void>;
  onRegenerateSummary: (projectId: number) => Promise<void>;
  onRenameProject: (projectId: number, name: string) => Promise<void>;
}

function parseTechnologies(raw: string | null): string[] {
  if (!raw) return [];
  try {
    return JSON.parse(raw) as string[];
  } catch {
    return [];
  }
}

function IncludeToggle({
  entry,
  onToggle,
}: {
  entry: EntryWithProject;
  onToggle: () => void;
}) {
  const on = entry.include_in_document;
  return (
    <label className="flex shrink-0 items-center gap-1.5 text-[11px] text-slate-500">
      経歴書に含める
      <button
        type="button"
        role="switch"
        aria-checked={on}
        onClick={onToggle}
        className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
          on ? "bg-slate-900" : "bg-slate-300"
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
            on ? "translate-x-4" : "translate-x-1"
          }`}
        />
      </button>
    </label>
  );
}

function EntryCard({
  entry,
  onEdit,
  onDelete,
  onToggleInclude,
}: {
  entry: EntryWithProject;
  onEdit: (entry: EntryWithProject) => void;
  onDelete: (entry: EntryWithProject) => void;
  onToggleInclude: (entry: EntryWithProject) => void;
}) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3 shadow-sm">
      <div className="flex items-start justify-between gap-2 text-xs text-slate-500">
        <span>
          {entry.period_start ?? "不明"} 〜 {entry.period_end ?? "現在"} /{" "}
          {entry.role ?? "-"}
          {entry.process && ` / ${entry.process}`}
        </span>
        <IncludeToggle entry={entry} onToggle={() => onToggleInclude(entry)} />
      </div>
      <div className="my-1 text-sm text-slate-800">{entry.task_summary}</div>
      {entry.achievements && (
        <div className="text-xs text-slate-600">成果: {entry.achievements}</div>
      )}
      {parseTechnologies(entry.technologies).length > 0 && (
        <div className="text-xs text-slate-600">
          技術: {parseTechnologies(entry.technologies).join(", ")}
        </div>
      )}
      <div className="mt-2 flex gap-2">
        <button
          className="rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
          onClick={() => onEdit(entry)}
        >
          編集
        </button>
        <button
          className="rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
          onClick={() => onDelete(entry)}
        >
          削除
        </button>
      </div>
    </div>
  );
}

/** Project heading that can be renamed in place — the names projects start
 * with are picked by the AI from a LINE conversation, so they often need
 * correcting. */
function ProjectHeading({
  name,
  onRename,
}: {
  name: string;
  onRename: (name: string) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(name);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!editing) setDraft(name);
  }, [name, editing]);

  function cancel() {
    setDraft(name);
    setError(null);
    setEditing(false);
  }

  async function handleSave() {
    const trimmed = draft.trim();
    if (!trimmed || trimmed === name) {
      cancel();
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onRename(trimmed);
      setEditing(false);
    } catch (err) {
      // Most likely a duplicate name — keep the editor open so the user can
      // fix it without retyping.
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  if (editing) {
    return (
      <div className="mb-2 border-b border-slate-200 pb-1.5">
        <div className="flex items-center gap-2">
          <input
            autoFocus
            className="min-w-0 flex-1 rounded-md border border-slate-300 px-2 py-1 text-base font-bold text-slate-900 focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleSave();
              if (e.key === "Escape") cancel();
            }}
            disabled={saving}
          />
          <button
            type="button"
            className="shrink-0 rounded-md bg-slate-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-slate-700 disabled:opacity-50"
            onClick={handleSave}
            disabled={saving}
          >
            {saving ? "保存中..." : "保存"}
          </button>
          <button
            type="button"
            className="shrink-0 rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            onClick={cancel}
            disabled={saving}
          >
            キャンセル
          </button>
        </div>
        {error && <p className="mt-1.5 text-xs text-red-600">{error}</p>}
      </div>
    );
  }

  return (
    <div className="group mb-2 flex items-baseline justify-between gap-2 border-b border-slate-200 pb-1.5">
      <h3 className="min-w-0 text-base font-bold text-slate-900">{name}</h3>
      <button
        type="button"
        className="shrink-0 text-xs text-slate-400 transition-colors hover:text-slate-700"
        onClick={() => setEditing(true)}
      >
        名前を変更
      </button>
    </div>
  );
}

/** The consolidated stand-in for one project's individual entries — shows
 * (and lets the user edit) the same saved text the generated document uses,
 * so the list and the document never disagree. */
function ProjectSummaryCard({
  summary,
  meta,
  busy,
  onSave,
  onRegenerate,
}: {
  summary: string;
  meta: { period: string; role: string; process: string; technologies: string };
  busy: boolean;
  onSave: (text: string) => Promise<void>;
  onRegenerate: () => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(summary);
  const [saving, setSaving] = useState(false);

  // Keep the editor in sync when the summary changes underneath it
  // (first auto-generation, or a regenerate) while not editing.
  useEffect(() => {
    if (!editing) setDraft(summary);
  }, [summary, editing]);

  async function handleSave() {
    setSaving(true);
    try {
      await onSave(draft);
      setEditing(false);
    } finally {
      setSaving(false);
    }
  }

  if (busy && !summary.trim()) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-500 shadow-sm">
        AIがまとめを作成しています...
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3 shadow-sm">
      <div className="mb-2 text-xs text-slate-500">
        {meta.period} / {meta.role}
        {meta.process !== "-" && ` / ${meta.process}`}
      </div>
      {meta.technologies !== "-" && (
        <div className="mb-2 text-xs text-slate-600">
          技術: {meta.technologies}
        </div>
      )}
      {editing ? (
        <>
          <textarea
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-800 shadow-sm focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500"
            rows={6}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <div className="mt-2 flex gap-2">
            <button
              className="rounded-md bg-slate-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-slate-700 disabled:opacity-50"
              onClick={handleSave}
              disabled={saving}
            >
              {saving ? "保存中..." : "保存"}
            </button>
            <button
              className="rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              onClick={() => {
                setDraft(summary);
                setEditing(false);
              }}
              disabled={saving}
            >
              キャンセル
            </button>
          </div>
        </>
      ) : (
        <>
          {summary.trim() ? (
            <div className="whitespace-pre-line text-sm text-slate-800">
              {summary}
            </div>
          ) : (
            <div className="text-sm text-slate-500">
              まだまとめがありません。
            </div>
          )}
          <div className="mt-2 flex gap-2">
            <button
              className="rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              onClick={() => setEditing(true)}
              disabled={busy}
            >
              編集
            </button>
            <button
              className="rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              onClick={onRegenerate}
              disabled={busy}
            >
              {busy ? "生成中..." : "AIで作り直す"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

export default function EntryList({
  entries,
  onEdit,
  onDelete,
  onToggleInclude,
  consolidate,
  summaries,
  busyProjectId,
  onSaveSummary,
  onRegenerateSummary,
  onRenameProject,
}: Props) {
  if (entries.length === 0) {
    return (
      <p className="text-sm text-slate-500">
        まだ記録がありません。LINEで話しかけるか、「記録を追加」から入力してください。
      </p>
    );
  }

  // Grouped by kind (過去 → メイン → サブ), oldest project first within each.
  const sections = buildProjectSections(entries);
  const hasSpotProject = sections.some((s) => s.kind === "spot");

  return (
    <div className="flex flex-col gap-10">
      {sections.map((section) => (
        <div key={section.kind} className="flex flex-col gap-6">
          <h2 className="text-xs font-semibold tracking-wide text-slate-400">
            {section.label}
          </h2>
          {section.groups.map((group) => (
            // scroll-mt keeps the heading clear of the fixed hamburger button
            // when the table of contents scrolls to it.
            <section
              key={group.projectId}
              id={projectAnchorId(group.projectId)}
              className="scroll-mt-6"
            >
              <ProjectHeading
                name={group.projectName}
                onRename={(name) => onRenameProject(group.projectId, name)}
              />

              {consolidate ? (
                <ProjectSummaryCard
                  summary={summaries[group.projectId] ?? ""}
                  // Only the merged period/role/工程/技術 are read off this row;
                  // the body text comes from the saved summary above.
                  meta={
                    buildProjectDetailRows(
                      group,
                      true,
                      summaries[group.projectId],
                    )[0]!
                  }
                  busy={
                    busyProjectId === group.projectId ||
                    busyProjectId === ALL_PROJECTS
                  }
                  onSave={(text) => onSaveSummary(group.projectId, text)}
                  onRegenerate={() => onRegenerateSummary(group.projectId)}
                />
              ) : (
                <div className="flex flex-col gap-2">
                  {group.entries.map((entry) => (
                    <EntryCard
                      key={entry.id}
                      entry={entry}
                      onEdit={onEdit}
                      onDelete={onDelete}
                      onToggleInclude={onToggleInclude}
                    />
                  ))}
                </div>
              )}
            </section>
          ))}
        </div>
      ))}

      {!hasSpotProject && (
        <p className="text-xs text-slate-400">
          メイン案件と並行して行っていること（後輩育成・社内発表など）があれば、LINEで「これは別件です」のように
          伝えるか、「記録を追加」から副案件として登録できます。
        </p>
      )}
    </div>
  );
}
