// Switches which account the web app and the generated documents show.
//   node scripts/viewAs.mjs demo   → デモデータを表示
//   node scripts/viewAs.mjs real   → 実データを表示
//   node scripts/viewAs.mjs status → 現在の状態を確認
//
// Only the authenticated web/API path follows this pointer. The LINE webhook
// and the weekly cron always write to the real account, so switching the view
// never diverts incoming conversations.
import { execFileSync } from "node:child_process";

const DEMO_USER_ID = "DEMO_showcase";

function d1(sql) {
  const out = execFileSync(
    "npx",
    ["wrangler", "d1", "execute", "career-log-bot-db", "--remote", "--command", sql],
    { encoding: "utf-8", stdio: ["ignore", "pipe", "pipe"] }
  );
  return JSON.parse(out.slice(out.indexOf("[")))[0].results;
}

const mode = process.argv[2];

if (!["demo", "real", "status"].includes(mode)) {
  console.error("使い方: node scripts/viewAs.mjs <demo|real|status>");
  process.exit(1);
}

const owner = d1("SELECT line_user_id, view_as_user_id FROM users WHERE line_user_id NOT LIKE 'DEMO_%'")[0];
if (!owner) {
  console.error("実ユーザーが見つかりません。");
  process.exit(1);
}

if (mode !== "status") {
  const target = mode === "demo" ? `'${DEMO_USER_ID}'` : "NULL";
  if (mode === "demo" && d1(`SELECT 1 AS ok FROM users WHERE line_user_id = '${DEMO_USER_ID}'`).length === 0) {
    console.error(`デモユーザー ${DEMO_USER_ID} がまだ作られていません。`);
    process.exit(1);
  }
  d1(`UPDATE users SET view_as_user_id = ${target} WHERE line_user_id = '${owner.line_user_id}'`);
}

const now = d1("SELECT line_user_id, view_as_user_id FROM users WHERE line_user_id NOT LIKE 'DEMO_%'")[0];
const showing = now.view_as_user_id ?? now.line_user_id;
const counts = d1(
  `SELECT u.line_user_id AS id,
          (SELECT COUNT(*) FROM entries e WHERE e.user_id = u.line_user_id) AS entries,
          (SELECT COUNT(*) FROM projects p WHERE p.user_id = u.line_user_id) AS projects
   FROM users u ORDER BY u.line_user_id`
);

console.log(`\n表示中: ${now.view_as_user_id ? "デモデータ" : "実データ"}  (${showing})`);
console.log("LINE・週次リマインダーの書き込み先は常に実データ側です。\n");
for (const c of counts) {
  const mark = c.id === showing ? "→" : " ";
  const label = c.id.startsWith("DEMO_") ? "デモ" : "実データ";
  console.log(`${mark} ${label.padEnd(6)} ${c.id.padEnd(36)} 案件 ${String(c.projects).padStart(2)} / 記録 ${String(c.entries).padStart(3)}`);
}
console.log();
