import { useEffect, useState } from "react";
import { initLiff } from "./liff";
import EntriesPage from "./pages/EntriesPage";
import ProfilePage from "./pages/ProfilePage";
import ImportPage from "./pages/ImportPage";

type Status = "loading" | "ready" | "error";
type Tab = "entries" | "profile" | "import";

/** The rich menu's インポート button links to `?tab=import` so it opens
 * directly into that tab instead of the default 記録 view. */
function initialTabFromQuery(): Tab {
  const tab = new URLSearchParams(window.location.search).get("tab");
  return tab === "import" ? "import" : "entries";
}

export default function App() {
  const [status, setStatus] = useState<Status>("loading");
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>(initialTabFromQuery());

  useEffect(() => {
    initLiff()
      .then(() => setStatus("ready"))
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : String(err));
        setStatus("error");
      });
  }, []);

  if (status === "loading") {
    return <p className="p-6 text-slate-500">読み込み中...</p>;
  }
  if (status === "error") {
    return <p className="p-6 text-red-600">ログインに失敗しました: {error}</p>;
  }

  // Underline tabs rather than filled pills: a filled dark pill was visually
  // identical to the page's primary action buttons (「記録を追加」), so the
  // active tab read as another button.
  // -mb-px drops each tab's own bottom border onto the nav's, so the active
  // one reads as continuous with the content below it.
  const tabClass = (active: boolean) =>
    `-mb-px border-b-2 py-3 text-sm font-medium transition-colors ${
      active
        ? "border-slate-900 text-slate-900"
        : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800"
    }`;

  return (
    <div className="min-h-screen bg-slate-50">
      <nav className="flex gap-5 border-b border-slate-200 bg-white px-4">
        <button className={tabClass(tab === "entries")} onClick={() => setTab("entries")}>
          記録
        </button>
        <button className={tabClass(tab === "profile")} onClick={() => setTab("profile")}>
          職務経歴書の編集
        </button>
        <button className={tabClass(tab === "import")} onClick={() => setTab("import")}>
          過去経歴書のインポート
        </button>
      </nav>
      {tab === "entries" && <EntriesPage />}
      {tab === "profile" && <ProfilePage />}
      {tab === "import" && <ImportPage />}

      {/* No consent gate by design — the policies just need to stay reachable.
          Opened in a new view so the LIFF app isn't torn down and re-launched. */}
      <footer className="mx-auto max-w-2xl px-6 pt-4 pb-24 text-xs text-slate-400">
        <a href="/terms" target="_blank" rel="noreferrer" className="hover:text-slate-600">
          利用規約
        </a>
        <span className="mx-2">·</span>
        <a href="/privacy" target="_blank" rel="noreferrer" className="hover:text-slate-600">
          プライバシーポリシー
        </a>
      </footer>
    </div>
  );
}
