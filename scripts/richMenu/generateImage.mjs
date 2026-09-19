// Generates the LINE rich menu image: a compact (2500x843) menu split into
// two tap areas — "マイページ" (left) and "過去経歴書のインポート" (right).
// Run with `npm run richmenu:generate`, then ALWAYS visually inspect the
// output PNG (via the Read tool) before uploading — SVG->raster text
// rendering depends on system fonts being available and has silently
// mis-rendered CJK text in this project before (see the pdf-lib font
// corruption bug this session already worked around).
import sharp from "sharp";
import { fileURLToPath } from "node:url";
import path from "node:path";

const WIDTH = 2500;
const HEIGHT = 843;
const OUT_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), "rich-menu.png");

const svg = `
<svg width="${WIDTH}" height="${HEIGHT}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <style>
      .label { font-family: "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Noto Sans CJK JP", sans-serif; }
    </style>
  </defs>
  <rect x="0" y="0" width="${WIDTH}" height="${HEIGHT}" fill="#f8fafc" />

  <rect x="0" y="0" width="${WIDTH / 2}" height="${HEIGHT}" fill="#0f172a" />
  <text x="${WIDTH / 4}" y="${HEIGHT / 2 - 20}" class="label" font-size="110" font-weight="700"
        fill="#ffffff" text-anchor="middle" dominant-baseline="middle">マイページ</text>
  <text x="${WIDTH / 4}" y="${HEIGHT / 2 + 110}" class="label" font-size="48"
        fill="#94a3b8" text-anchor="middle" dominant-baseline="middle">記録の確認・編集・出力</text>

  <rect x="${WIDTH / 2}" y="0" width="${WIDTH / 2}" height="${HEIGHT}" fill="#334155" />
  <text x="${WIDTH * 0.75}" y="${HEIGHT / 2 - 20}" class="label" font-size="90" font-weight="700"
        fill="#ffffff" text-anchor="middle" dominant-baseline="middle">過去経歴書の</text>
  <text x="${WIDTH * 0.75}" y="${HEIGHT / 2 + 90}" class="label" font-size="90" font-weight="700"
        fill="#ffffff" text-anchor="middle" dominant-baseline="middle">インポート</text>

  <rect x="${WIDTH / 2 - 2}" y="0" width="4" height="${HEIGHT}" fill="#0f172a" />
</svg>
`;

await sharp(Buffer.from(svg)).png().toFile(OUT_PATH);
console.log(`Wrote ${OUT_PATH}`);
