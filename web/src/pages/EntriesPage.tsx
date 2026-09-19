import { useEffect, useMemo, useState } from "react";
import {
  createEntry,
  deleteEntry as apiDeleteEntry,
  ensureProjectSummaries,
  fetchEntries,
  fetchProjects,
  regenerateProjectSummary,
  renameProject,
  saveProjectSummary,
  updateEntry as apiUpdateEntry,
  type EntryInput,
  type EntryWithProject,
} from "../api/client";
import type { ProjectRow } from "../../../src/types";
import EntryList, { ALL_PROJECTS } from "../components/EntryList";
import ProjectToc from "../components/ProjectToc";
// Same grouping/ordering the list itself uses, so the index matches it.
import { buildProjectSections } from "../projectSections";
import EntryFormModal from "../components/EntryFormModal";
import DocumentButtons from "../components/DocumentButtons";

type ModalState = { mode: "add" } | { mode: "edit"; entry: EntryWithProject } | null;

/** Remembers the "まとめて表示" toggle between visits. Kept in localStorage
 * rather than on the server because it's a per-device view preference, and
 * reading it synchronously means the list renders in the right mode
 * immediately instead of flipping once a request comes back. Every access is
 * guarded: storage can throw outright in private-browsing modes. */
const CONSOLIDATE_KEY = "career-log-bot:consolidate";

function readStoredConsolidate(): boolean {
  try {
    return localStorage.getItem(CONSOLIDATE_KEY) === "1";
  } catch {
    return false;
  }
}

function storeConsolidate(value: boolean): void {
  try {
    localStorage.setItem(CONSOLIDATE_KEY, value ? "1" : "0");
  } catch {
    // Preference simply won't persist; not worth surfacing to the user.
  }
}

export default function EntriesPage() {
  const [entries, setEntries] = useState<EntryWithProject[]>([]);
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modal, setModal] = useState<ModalState>(null);

  const [consolidate, setConsolidate] = useState(readStoredConsolidate);
  const [summaries, setSummaries] = useState<Record<number, string>>({});
  const [busyProjectId, setBusyProjectId] = useState<number | null>(null);

  /** Fills in summaries for projects that don't have one saved yet, mirroring
   * what the document download does so the list and the generated document
   * always show the same text. Existing summaries are never overwritten —
   * they may have been edited by hand. */
  async function ensureMissingSummaries(
    projectList: ProjectRow[],
    known: Record<number, string>
  ): Promise<void> {
    if (!projectList.some((p) => !known[p.id]?.trim())) return;
    setBusyProjectId(ALL_PROJECTS);
    setError(null);
    try {
      setSummaries(await ensureProjectSummaries());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyProjectId(null);
    }
  }

  async function loadData() {
    setLoading(true);
    setError(null);
    try {
      const [entriesData, projectsData] = await Promise.all([fetchEntries(), fetchProjects()]);
      setEntries(entriesData);
      setProjects(projectsData);
      const known = Object.fromEntries(
        projectsData.filter((p) => p.consolidated_summary?.trim()).map((p) => [p.id, p.consolidated_summary!])
      );
      setSummaries(known);
      setLoading(false);
      // Only after the list is on screen: a project added via LINE since the
      // last visit has no summary yet, and generating it shouldn't block the
      // whole page from rendering.
      if (consolidate) await ensureMissingSummaries(projectsData, known);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  async function handleConsolidateChange(value: boolean) {
    setConsolidate(value);
    storeConsolidate(value);
    if (value) await ensureMissingSummaries(projects, summaries);
  }

  async function handleSaveSummary(projectId: number, text: string) {
    await saveProjectSummary(projectId, text);
    setSummaries((prev) => ({ ...prev, [projectId]: text }));
  }

  async function handleRegenerateSummary(projectId: number) {
    setBusyProjectId(projectId);
    setError(null);
    try {
      const summary = await regenerateProjectSummary(projectId);
      setSummaries((prev) => ({ ...prev, [projectId]: summary }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyProjectId(null);
    }
  }

  async function handleRenameProject(projectId: number, name: string) {
    await renameProject(projectId, name);
    // Reload so the heading, the index and any grouping all pick up the
    // new name together.
    await loadData();
  }

  async function handleSave(input: EntryInput) {
    if (modal?.mode === "edit") {
      await apiUpdateEntry(modal.entry.id, input);
    } else {
      await createEntry(input);
    }
    await loadData();
  }

  async function handleDelete(entry: EntryWithProject) {
    if (!confirm(`「${entry.task_summary}」を削除しますか？`)) return;
    await apiDeleteEntry(entry.id);
    await loadData();
  }

  async function handleToggleInclude(entry: EntryWithProject) {
    await apiUpdateEntry(entry.id, { include_in_document: !entry.include_in_document });
    await loadData();
  }

  const tocSections = useMemo(
    () =>
      buildProjectSections(entries).map((section) => ({
        label: section.label,
        items: section.groups.map((g) => ({ projectId: g.projectId, name: g.projectName })),
      })),
    [entries]
  );

  if (loading) return <p className="p-6 text-slate-500">読み込み中...</p>;
  if (error && entries.length === 0) return <p className="p-6 text-red-600">読み込みに失敗しました: {error}</p>;

  return (
    <div className="mx-auto max-w-2xl p-6">
      <ProjectToc sections={tocSections} />

      <h1 className="text-xl font-semibold text-slate-900">キャリログ</h1>

      <div className="my-4 grid grid-cols-3 gap-2">
        <button
          className="w-full rounded-md bg-slate-900 px-3 py-2 text-sm font-medium text-white shadow-sm hover:bg-slate-700 disabled:opacity-50"
          onClick={() => setModal({ mode: "add" })}
          disabled={projects.length === 0}
        >
          記録を追加
        </button>
        <DocumentButtons consolidateMain={consolidate} onConsolidateMainChange={handleConsolidateChange} />
      </div>

      {error && <p className="mb-4 text-sm text-red-600">エラー: {error}</p>}

      {projects.length === 0 && (
        <p className="mb-4 text-sm text-slate-500">
          まだ案件が登録されていません。LINEでBotと会話すると自動的に作成されます。
        </p>
      )}

      <EntryList
        entries={entries}
        onEdit={(entry) => setModal({ mode: "edit", entry })}
        onDelete={handleDelete}
        onToggleInclude={handleToggleInclude}
        consolidate={consolidate}
        summaries={summaries}
        busyProjectId={busyProjectId}
        onSaveSummary={handleSaveSummary}
        onRegenerateSummary={handleRegenerateSummary}
        onRenameProject={handleRenameProject}
      />

      {modal && (
        <EntryFormModal
          projects={projects}
          initial={modal.mode === "edit" ? modal.entry : null}
          onSave={handleSave}
          onClose={() => setModal(null)}
        />
      )}
    </div>
  );
}
