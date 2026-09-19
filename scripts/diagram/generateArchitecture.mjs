// Builds the AWS-style architecture diagram: icon nodes joined by labelled
// arrows, written out as both SVG (scalable/editable) and PNG (drop into a
// slide or doc). Run with `npm run diagram:architecture`, then ALWAYS open
// the PNG and look at it before sharing — SVG text rendering depends on the
// system having a Japanese face available, and has silently produced tofu
// boxes in this project before.
import sharp from "sharp";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const OUT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "docs");
const W = 1620;
const H = 820;

// Single quotes inside: the family lands in a double-quoted XML attribute,
// so nested double quotes would break the document.
const JP = "'Hiragino Sans','Hiragino Kaku Gothic ProN','Noto Sans CJK JP','Yu Gothic',sans-serif";
const MONO = "'IBM Plex Mono','SF Mono',Menlo,monospace";

const C = {
  bg: "#ffffff",
  ink: "#101828",
  muted: "#5d6b7f",
  faint: "#8a97a8",
  rule: "#d7dee7",
  panel: "#f6f8fa",
  line: "#06c755", // LINE
  cf: "#f6821f", // Cloudflare
  claude: "#c96442", // Anthropic
  data: "#0e6b63",
  arrow: "#8794a6",
};

const parts = [];
const add = (s) => parts.push(s);
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function text(x, y, s, { size = 15, fill = C.ink, weight = 400, anchor = "start", family = JP } = {}) {
  add(
    `<text x="${x}" y="${y}" font-family="${family}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}">${esc(s)}</text>`
  );
}

/** Node box with an icon, a title and up to three detail lines. */
function box(x, y, w, h, { accent = C.ink, title, sub, lines = [], icon }) {
  add(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="#ffffff" stroke="${C.rule}" stroke-width="1.5"/>`);
  add(`<rect x="${x}" y="${y}" width="4.5" height="${h}" rx="2" fill="${accent}"/>`);
  if (icon) add(icon(x + 24, y + 24, accent));
  text(x + 62, y + 34, title, { size: 17, weight: 700 });
  if (sub) text(x + 62, y + 55, sub, { size: 12.5, fill: C.faint, family: MONO });
  lines.forEach((l, i) => text(x + 24, y + (sub ? 82 : 62) + i * 21, l, { size: 13.5, fill: C.muted }));
}

/* ── icons (hand-drawn glyphs, not brand assets) ───────────────── */
const iconChat = (x, y, c) =>
  `<g fill="none" stroke="${c}" stroke-width="2.2" stroke-linejoin="round"><rect x="${x}" y="${y}" width="26" height="20" rx="6"/><path d="M${x + 7} ${y + 20} L${x + 7} ${y + 27} L${x + 15} ${y + 20}"/></g>`;

const iconPerson = (x, y, c) =>
  `<g fill="none" stroke="${c}" stroke-width="2.2" stroke-linecap="round"><circle cx="${x + 13}" cy="${y + 8}" r="6"/><path d="M${x + 2} ${y + 27} a11 11 0 0 1 22 0"/></g>`;

const iconClock = (x, y, c) =>
  `<g fill="none" stroke="${c}" stroke-width="2.2" stroke-linecap="round"><circle cx="${x + 13}" cy="${y + 14}" r="12"/><path d="M${x + 13} ${y + 6} L${x + 13} ${y + 14} L${x + 19} ${y + 18}"/></g>`;

const iconBrowser = (x, y, c) =>
  `<g fill="none" stroke="${c}" stroke-width="2.2" stroke-linejoin="round"><rect x="${x}" y="${y + 2}" width="27" height="23" rx="4"/><path d="M${x} ${y + 10} L${x + 27} ${y + 10}"/><circle cx="${x + 5}" cy="${y + 6}" r="1.3" fill="${c}" stroke="none"/><circle cx="${x + 10}" cy="${y + 6}" r="1.3" fill="${c}" stroke="none"/></g>`;

const iconWorker = (x, y, c) =>
  `<g fill="none" stroke="${c}" stroke-width="2.2" stroke-linejoin="round"><path d="M${x + 6} ${y + 22} a7 7 0 0 1 1 -13.8 a9 9 0 0 1 17 -1.2 a6 6 0 0 1 0.6 11.9 Z"/><path d="M${x + 10} ${y + 15} l3.5 3.5 l6 -7" stroke-linecap="round"/></g>`;

const iconDb = (x, y, c) =>
  `<g fill="none" stroke="${c}" stroke-width="2.2"><ellipse cx="${x + 13}" cy="${y + 6}" rx="12" ry="4.5"/><path d="M${x + 1} ${y + 6} L${x + 1} ${y + 22} a12 4.5 0 0 0 24 0 L${x + 25} ${y + 6}"/><path d="M${x + 1} ${y + 14} a12 4.5 0 0 0 24 0"/></g>`;

const iconSpark = (x, y, c) =>
  `<g fill="${c}"><path d="M${x + 13} ${y} l3 9 l9 3 l-9 3 l-3 9 l-3 -9 l-9 -3 l9 -3 Z"/><path d="M${x + 23} ${y + 18} l1.6 4.4 l4.4 1.6 l-4.4 1.6 l-1.6 4.4 l-1.6 -4.4 l-4.4 -1.6 l4.4 -1.6 Z" opacity=".55"/></g>`;

const iconDoc = (x, y, c) =>
  `<g fill="none" stroke="${c}" stroke-width="2.2" stroke-linejoin="round"><path d="M${x + 3} ${y} L${x + 17} ${y} L${x + 24} ${y + 7} L${x + 24} ${y + 27} L${x + 3} ${y + 27} Z"/><path d="M${x + 17} ${y} L${x + 17} ${y + 7} L${x + 24} ${y + 7}"/></g>`;

/* ── arrows ────────────────────────────────────────────────────── */
function arrow(pts, label, { dashed = false, side = "above", bidir = false, labelAt = null, labelDx = 0 } = {}) {
  const d = pts.map((p, i) => `${i ? "L" : "M"}${p[0]} ${p[1]}`).join(" ");
  add(
    `<path d="${d}" fill="none" stroke="${C.arrow}" stroke-width="2" ${dashed ? 'stroke-dasharray="7 5"' : ""} ` +
      `marker-end="url(#head)" ${bidir ? 'marker-start="url(#head)"' : ""} stroke-linejoin="round"/>`
  );
  if (!label) return;
  // Auto-placement lands on the middle segment, which is right for most
  // edges; labelAt overrides it where that spot collides with a box.
  let mx, my;
  if (labelAt) {
    [mx, my] = labelAt;
  } else {
    const a = pts[Math.max(0, Math.floor(pts.length / 2) - 1)];
    const b = pts[Math.floor(pts.length / 2)];
    mx = (a[0] + b[0]) / 2 + labelDx;
    my = (a[1] + b[1]) / 2 + (side === "above" ? -11 : 22);
  }
  const w = [...label].length * 13 + 16;
  add(`<rect x="${mx - w / 2}" y="${my - 15}" width="${w}" height="21" rx="4" fill="${C.bg}" opacity=".96"/>`);
  text(mx, my, label, { size: 13, fill: C.muted, anchor: "middle" });
}

/* ── canvas ────────────────────────────────────────────────────── */
add(`<rect width="${W}" height="${H}" fill="${C.bg}"/>`);

text(56, 62, "career-log-bot システム構成", { size: 30, weight: 700 });
text(56, 92, "LINEでの週次インタビューを職務経歴書に変換する。Cloudflareのエッジ上で動作。", {
  size: 15,
  fill: C.muted,
});

/* Cloudflare boundary — sized to its contents so there's no dead space. */
add(
  `<rect x="620" y="130" width="630" height="610" rx="16" fill="${C.panel}" stroke="${C.cf}" stroke-width="1.8" stroke-dasharray="9 6"/>`
);
add(`<rect x="640" y="116" width="188" height="30" rx="6" fill="${C.bg}" stroke="${C.cf}" stroke-width="1.5"/>`);
text(734, 137, "Cloudflare", { size: 15, weight: 700, fill: C.cf, anchor: "middle" });

box(48, 370, 200, 120, {
  accent: C.ink,
  title: "利用者",
  icon: iconPerson,
  lines: ["LINEで会話し、", "リッチメニューから", "Webアプリを開く"],
});

box(300, 196, 225, 164, {
  accent: C.line,
  title: "LINE Platform",
  sub: "Messaging API / Login",
  icon: iconChat,
  lines: ["メッセージ配信", "リッチメニュー", "IDトークン検証"],
});

box(300, 560, 225, 140, {
  accent: C.ink,
  title: "ブラウザ",
  sub: "LIFF",
  icon: iconBrowser,
  lines: ["記録の確認・編集", "経歴書の出力"],
});

box(650, 170, 240, 92, {
  accent: C.ink,
  title: "Cron Trigger",
  sub: "0 9 * * 6",
  icon: iconClock,
  lines: ["毎週金曜 18:00 JST"],
});

box(650, 320, 290, 200, {
  accent: C.cf,
  title: "career-log-bot",
  sub: "Worker",
  icon: iconWorker,
  lines: ["webhook ハンドラ", "API ルータ（15本）", "週次リマインダー", "docx / PDF 生成"],
});

box(650, 580, 270, 120, {
  accent: C.cf,
  title: "career-log-bot-web",
  sub: "Worker (assets)",
  icon: iconWorker,
  lines: ["React + Vite の SPA", "静的アセット配信のみ"],
});

box(980, 580, 215, 120, {
  accent: C.data,
  title: "D1",
  sub: "career-log-bot-db",
  icon: iconDb,
  lines: ["7テーブル・唯一の永続化先"],
});

box(1290, 320, 250, 145, {
  accent: C.claude,
  title: "Anthropic",
  sub: "claude-haiku-4-5",
  icon: iconSpark,
  lines: ["意図分類・追加質問", "記録抽出・各種要約", "PDFの読み取り"],
});

box(1290, 510, 250, 118, {
  accent: C.faint,
  title: "jsDelivr CDN",
  sub: "ipaexg.ttf",
  icon: iconDoc,
  lines: ["PDF用の日本語フォント"],
});

/* ── connections ───────────────────────────────────────────────── */
// 利用者 → LINE / ブラウザ
arrow([[148, 370], [148, 270], [300, 270]], "メッセージ");
arrow([[148, 490], [148, 630], [300, 630]], "開く", { side: "below" });

// LINE ⇄ Worker: separate corridors so each label clearly owns one line.
arrow([[525, 235], [578, 235], [578, 355], [650, 355]], "Webhook");
arrow([[650, 430], [612, 430], [612, 305], [525, 305]], "返信・プッシュ", {
  dashed: true,
  labelAt: [588, 389],
});

// Cron → Worker
arrow([[770, 262], [770, 320]], "定時実行", { side: "below" });

// ブラウザ → 各Worker
arrow([[525, 640], [650, 640]], "静的アセット");
arrow([[525, 590], [600, 590], [600, 480], [650, 480]], "API");

// Worker ⇄ D1 — routed through the gap between the two lower boxes.
arrow([[940, 450], [960, 450], [960, 620], [980, 620]], "読み書き", { bidir: true, labelAt: [960, 540] });

// Worker → 外部API（D1の上を通し、呼び出し元がWorkerだと分かるようにする）
arrow([[940, 380], [1290, 380]], "API", { labelAt: [1115, 369] });
arrow([[940, 410], [1240, 410], [1240, 545], [1290, 545]], "フォント取得", { labelAt: [1105, 399] });

/* legend */
const legend = [
  ["自前のコード", C.cf],
  ["永続化", C.data],
  ["外部サービス", C.claude],
];
legend.forEach(([label, color], i) => {
  const y = 676 + i * 26;
  add(`<rect x="1290" y="${y - 10}" width="12" height="12" rx="3" fill="${color}"/>`);
  text(1310, y, label, { size: 13.5, fill: C.muted });
});
add(`<path d="M1290 770 L1322 770" stroke="${C.arrow}" stroke-width="2" stroke-dasharray="7 5"/>`);
text(1330, 775, "戻りの通信", { size: 13.5, fill: C.muted });

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<defs>
  <marker id="head" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
    <path d="M0 0 L10 5 L0 10 z" fill="${C.arrow}"/>
  </marker>
</defs>
${parts.join("\n")}
</svg>`;

writeFileSync(path.join(OUT_DIR, "architecture.svg"), svg);
await sharp(Buffer.from(svg), { density: 144 }).png().toFile(path.join(OUT_DIR, "architecture.png"));
console.log(`Wrote ${OUT_DIR}/architecture.svg and architecture.png`);
