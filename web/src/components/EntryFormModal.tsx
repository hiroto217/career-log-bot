import { useState } from "react";
import type { ProjectRow } from "../../../src/types";
import { createProject, type EntryInput } from "../api/client";
import type { EntryWithProject } from "../api/client";

interface Props {
  projects: ProjectRow[];
  initial: EntryWithProject | null;
  onSave: (input: EntryInput) => Promise<void>;
  onClose: () => void;
}

/** Sentinel select value for "create a new 副案件" — real project ids start at 1. */
const NEW_SPOT_PROJECT = 0;

function parseTechnologies(raw: string | null): string[] {
  if (!raw) return [];
  try {
    return JSON.parse(raw) as string[];
  } catch {
    return [];
  }
}

const fieldClass =
  "w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-800 shadow-sm focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500";
const labelClass = "block text-sm font-medium text-slate-700";

export default function EntryFormModal({ projects, initial, onSave, onClose }: Props) {
  const [projectId, setProjectId] = useState<number>(initial?.project_id ?? projects[0]?.id ?? 0);
  const [newProjectName, setNewProjectName] = useState("");
  const [periodStart, setPeriodStart] = useState(initial?.period_start ?? "");
  const [periodEnd, setPeriodEnd] = useState(initial?.period_end ?? "");
  const [role, setRole] = useState(initial?.role ?? "");
  const [process, setProcess] = useState(initial?.process ?? "");
  const [technologies, setTechnologies] = useState(
    parseTechnologies(initial?.technologies ?? null).join(", ")
  );
  const [taskSummary, setTaskSummary] = useState(initial?.task_summary ?? "");
  const [achievements, setAchievements] = useState(initial?.achievements ?? "");
  const [saving, setSaving] = useState(false);

  const creatingNewProject = projectId === NEW_SPOT_PROJECT;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!taskSummary.trim()) return;
    if (creatingNewProject && !newProjectName.trim()) return;
    setSaving(true);
    try {
      const resolvedProjectId = creatingNewProject
        ? (await createProject(newProjectName.trim(), "spot")).id
        : projectId;

      await onSave({
        project_id: resolvedProjectId,
        period_start: periodStart.trim() || null,
        period_end: periodEnd.trim() || null,
        role: role.trim() || null,
        process: process.trim() || null,
        technologies: technologies
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
        task_summary: taskSummary.trim(),
        achievements: achievements.trim() || null,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 flex items-center justify-center bg-black/40 p-4">
      <form
        onSubmit={handleSubmit}
        className="flex max-h-[90vh] w-full max-w-md flex-col gap-3 overflow-y-auto rounded-lg bg-white p-5 shadow-xl"
      >
        <h2 className="text-lg font-semibold text-slate-900">{initial ? "記録を編集" : "記録を追加"}</h2>

        <label className={labelClass}>
          <span className="mb-1 block">案件</span>
          <select
            className={fieldClass}
            value={projectId}
            onChange={(e) => setProjectId(Number(e.target.value))}
            required
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}（{p.kind === "main" ? "メイン" : "副"}）
              </option>
            ))}
            <option value={NEW_SPOT_PROJECT}>＋ 新しい副案件を追加</option>
          </select>
        </label>

        {creatingNewProject && (
          <label className={labelClass}>
            <span className="mb-1 block">新しい副案件の名前</span>
            <input
              className={fieldClass}
              value={newProjectName}
              onChange={(e) => setNewProjectName(e.target.value)}
              placeholder="例: 新人エンジニア教育（OJTメンター）"
              required
            />
          </label>
        )}

        <label className={labelClass}>
          <span className="mb-1 block">期間（開始）</span>
          <input
            className={fieldClass}
            value={periodStart}
            onChange={(e) => setPeriodStart(e.target.value)}
            placeholder="2026-01"
          />
        </label>
        <label className={labelClass}>
          <span className="mb-1 block">期間（終了、空欄なら現在）</span>
          <input
            className={fieldClass}
            value={periodEnd}
            onChange={(e) => setPeriodEnd(e.target.value)}
            placeholder="2026-06"
          />
        </label>
        <label className={labelClass}>
          <span className="mb-1 block">役割</span>
          <input className={fieldClass} value={role} onChange={(e) => setRole(e.target.value)} />
        </label>
        <label className={labelClass}>
          <span className="mb-1 block">工程</span>
          <input
            className={fieldClass}
            value={process}
            onChange={(e) => setProcess(e.target.value)}
            placeholder="要件定義〜結合テスト"
          />
        </label>
        <label className={labelClass}>
          <span className="mb-1 block">使用技術（カンマ区切り）</span>
          <input
            className={fieldClass}
            value={technologies}
            onChange={(e) => setTechnologies(e.target.value)}
            placeholder="TypeScript, D1"
          />
        </label>
        <label className={labelClass}>
          <span className="mb-1 block">タスク内容</span>
          <textarea
            className={fieldClass}
            value={taskSummary}
            onChange={(e) => setTaskSummary(e.target.value)}
            required
            rows={3}
          />
        </label>
        <label className={labelClass}>
          <span className="mb-1 block">成果</span>
          <textarea
            className={fieldClass}
            value={achievements}
            onChange={(e) => setAchievements(e.target.value)}
            rows={2}
          />
        </label>

        <div className="mt-2 flex justify-end gap-2">
          <button
            type="button"
            className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            onClick={onClose}
            disabled={saving}
          >
            キャンセル
          </button>
          <button
            type="submit"
            className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-slate-700 disabled:opacity-50"
            disabled={saving}
          >
            {saving ? "保存中..." : "保存"}
          </button>
        </div>
      </form>
    </div>
  );
}
