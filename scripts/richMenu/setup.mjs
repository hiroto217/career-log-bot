// Creates the LINE rich menu, uploads its image, and sets it as the default
// menu for all users. Run with `npm run richmenu:setup` AFTER
// `npm run richmenu:generate` and after visually confirming rich-menu.png
// looks correct. Reads LINE_CHANNEL_ACCESS_TOKEN from .dev.vars and LIFF_URL
// from wrangler.toml (both already used elsewhere in this project).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const IMAGE_PATH = path.join(ROOT, "scripts", "richMenu", "rich-menu.png");

function readDevVar(name) {
  const content = readFileSync(path.join(ROOT, ".dev.vars"), "utf-8");
  const match = content.match(new RegExp(`^${name}=(.*)$`, "m"));
  if (!match) throw new Error(`${name} not found in .dev.vars`);
  return match[1].trim();
}

function readWranglerVar(name) {
  const content = readFileSync(path.join(ROOT, "wrangler.toml"), "utf-8");
  const match = content.match(new RegExp(`^${name}\\s*=\\s*"(.*)"$`, "m"));
  if (!match) throw new Error(`${name} not found in wrangler.toml`);
  return match[1].trim();
}

const ACCESS_TOKEN = readDevVar("LINE_CHANNEL_ACCESS_TOKEN");
const LIFF_URL = readWranglerVar("LIFF_URL");

const WIDTH = 2500;
const HEIGHT = 843;

async function lineFetch(url, init) {
  const res = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${ACCESS_TOKEN}`, ...init.headers },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`${init.method ?? "GET"} ${url} -> ${res.status}: ${text}`);
  }
  return res;
}

console.log("Creating rich menu...");
const createRes = await lineFetch("https://api.line.me/v2/bot/richmenu", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    size: { width: WIDTH, height: HEIGHT },
    selected: true,
    name: "career-log-bot main menu",
    chatBarText: "メニュー",
    areas: [
      {
        bounds: { x: 0, y: 0, width: WIDTH / 2, height: HEIGHT },
        action: { type: "uri", label: "マイページ", uri: LIFF_URL },
      },
      {
        bounds: { x: WIDTH / 2, y: 0, width: WIDTH / 2, height: HEIGHT },
        action: { type: "uri", label: "過去経歴書のインポート", uri: `${LIFF_URL}?tab=import` },
      },
    ],
  }),
});
const { richMenuId } = await createRes.json();
console.log(`Created rich menu: ${richMenuId}`);

console.log("Uploading image...");
const imageBuffer = readFileSync(IMAGE_PATH);
await lineFetch(`https://api-data.line.me/v2/bot/richmenu/${richMenuId}/content`, {
  method: "POST",
  headers: { "Content-Type": "image/png" },
  body: imageBuffer,
});
console.log("Image uploaded.");

console.log("Setting as default rich menu for all users...");
await lineFetch(`https://api.line.me/v2/bot/user/all/richmenu/${richMenuId}`, {
  method: "POST",
});
console.log("Done. Rich menu is now live for all users.");
