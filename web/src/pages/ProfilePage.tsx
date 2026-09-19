import { useEffect, useState } from "react";
import {
  deleteAccount,
  downloadDataBackup,
  draftProfileSummaries,
  fetchProfile,
  saveProfile,
} from "../api/client";

export default function ProfilePage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [drafting, setDrafting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [backingUp, setBackingUp] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleted, setDeleted] = useState(false);

  const [companyName, setCompanyName] = useState("");
  const [education, setEducation] = useState("");
  const [certifications, setCertifications] = useState("");
  const [careerSummary, setCareerSummary] = useState("");
  const [skillsSummary, setSkillsSummary] = useState("");
  const [selfPr, setSelfPr] = useState("");

  useEffect(() => {
    fetchProfile()
      .then((profile) => {
        setCompanyName(profile.company_name ?? "");
        setEducation(profile.education ?? "");
        setCertifications(profile.certifications ?? "");
        setCareerSummary(profile.career_summary ?? "");
        setSkillsSummary(profile.skills_summary ?? "");
        setSelfPr(profile.self_pr ?? "");
      })
      .catch((err) => setError(err instanceof Error ? err.message : String(err)))
      .finally(() => setLoading(false));
  }, []);

  async function handleDraft() {
    setDrafting(true);
    setError(null);
    try {
      const draft = await draftProfileSummaries();
      setCareerSummary(draft.career_summary);
      setSkillsSummary(draft.skills_summary);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setDrafting(false);
    }
  }

  async function handleSave() {
    setSaving(true);
    setError(null);
    try {
      await saveProfile({
        company_name: companyName,
        education,
        certifications,
        career_summary: careerSummary,
        skills_summary: skillsSummary,
        self_pr: selfPr,
      });
      setSavedAt(new Date().toLocaleTimeString("ja-JP"));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleBackup() {
    setBackingUp(true);
    setError(null);
    try {
      await downloadDataBackup();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBackingUp(false);
    }
  }

  async function handleDelete() {
    // Two steps on purpose: this cannot be undone, and a single misplaced tap
    // shouldn't be enough to trigger it.
    if (!confirm("すべての記録・案件・プロフィールを削除します。元に戻せません。続けますか？")) return;
    if (!confirm("本当に削除しますか？先にJSONで書き出しておくことをおすすめします。")) return;

    setDeleting(true);
    setError(null);
    try {
      await deleteAccount();
      setDeleted(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setDeleting(false);
    }
  }

  if (loading) return <p className="p-6 text-slate-500">読み込み中...</p>;

  const fieldClass =
    "w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-800 shadow-sm focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500";
  const labelClass = "mb-4 block text-sm font-medium text-slate-700";

  return (
    <div className="mx-auto max-w-2xl p-6">
      <h1 className="text-xl font-semibold text-slate-900">職務経歴書の編集</h1>
      <p className="mt-1 mb-6 text-sm text-slate-500">
        ここで保存した内容が、Word/PDFダウンロード時にそのまま使われます（ダウンロードのたびに再生成はされません）。
      </p>

      {error && <p className="mb-4 text-sm text-red-600">エラー: {error}</p>}

      <section className="mb-8 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="mb-4 text-sm font-semibold text-slate-900">基本情報</h2>
        <label className={labelClass}>
          <span className="mb-1 block">所属企業名</span>
          <input className={fieldClass} value={companyName} onChange={(e) => setCompanyName(e.target.value)} />
        </label>
        <label className={labelClass}>
          <span className="mb-1 block">学歴</span>
          <textarea
            className={fieldClass}
            rows={2}
            value={education}
            onChange={(e) => setEducation(e.target.value)}
          />
        </label>
        <label className="block text-sm font-medium text-slate-700">
          <span className="mb-1 block">資格</span>
          <textarea
            className={fieldClass}
            rows={2}
            value={certifications}
            onChange={(e) => setCertifications(e.target.value)}
          />
        </label>
      </section>

      <div className="mb-4">
        <button
          className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-slate-700 disabled:opacity-50"
          onClick={handleDraft}
          disabled={drafting}
        >
          {drafting ? "生成中..." : "AIに下書きさせる（職務要約・スキル一覧）"}
        </button>
      </div>

      <label className={labelClass}>
        <span className="mb-1 block">職務要約</span>
        <textarea
          className={fieldClass}
          rows={5}
          value={careerSummary}
          onChange={(e) => setCareerSummary(e.target.value)}
        />
      </label>

      <label className={labelClass}>
        <span className="mb-1 block">活かせる経験・スキル一覧</span>
        <textarea
          className={fieldClass}
          rows={5}
          value={skillsSummary}
          onChange={(e) => setSkillsSummary(e.target.value)}
        />
      </label>

      <label className={labelClass}>
        <span className="mb-1 block">自己PR</span>
        <textarea className={fieldClass} rows={5} value={selfPr} onChange={(e) => setSelfPr(e.target.value)} />
      </label>

      <div className="flex items-center gap-3">
        <button
          className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-slate-700 disabled:opacity-50"
          onClick={handleSave}
          disabled={saving}
        >
          {saving ? "保存中..." : "保存"}
        </button>
        {savedAt && <span className="text-sm text-slate-500">{savedAt} に保存しました</span>}
      </div>

      <section className="mt-10 border-t border-slate-200 pt-6">
        <h2 className="mb-1 text-sm font-semibold text-slate-900">データのバックアップ</h2>
        <p className="mb-3 text-xs text-slate-500">
          プロフィール・案件・記録のすべてをJSONファイルとして書き出します。万が一データが失われたときに
          備えて、ときどき手元に保存しておくことをおすすめします。
        </p>
        <button
          className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-50"
          onClick={handleBackup}
          disabled={backingUp}
        >
          {backingUp ? "書き出し中..." : "JSONで書き出す"}
        </button>
      </section>

      <section className="mt-10 rounded-lg border border-red-200 bg-red-50/60 p-4">
        <h2 className="mb-1 text-sm font-semibold text-red-700">データの削除</h2>
        {deleted ? (
          <p className="text-sm text-slate-700">
            削除しました。LINEでBotに話しかけると、また最初から始められます。
          </p>
        ) : (
          <>
            <p className="mb-3 text-xs text-slate-600">
              記録・案件・プロフィールをすべて削除します。元に戻せないので、必要な場合は先に
              上の「JSONで書き出す」でバックアップを取ってください。
            </p>
            <button
              className="rounded-md border border-red-300 bg-white px-4 py-2 text-sm font-medium text-red-700 shadow-sm hover:bg-red-50 disabled:opacity-50"
              onClick={handleDelete}
              disabled={deleting}
            >
              {deleting ? "削除中..." : "すべてのデータを削除する"}
            </button>
          </>
        )}
      </section>
    </div>
  );
}
