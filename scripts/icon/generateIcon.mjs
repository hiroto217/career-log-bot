// Builds the LINE official account icon for キャリログ.
//
// LINE crops the icon to a circle and renders it as small as ~60px in the
// chat list, so: nothing important outside the inscribed circle, and the
// silhouette has to survive being shrunk. Run `npm run icon:generate`, then
// LOOK at both the full-size and the 64px renders before using either.
import sharp from "sharp";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "docs", "icon");
const S = 640;

const C = {
  ground: "#22303f", // deep slate-navy: stands out against LINE's light UI
  fur: "#f6ece0",
  furShade: "#e4d5c5",
  ink: "#2b3a4a",
  blush: "#e9a3ab",
  pencil: "#e2a253",
  pencilDark: "#c98634",
};

const cx = 320;

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}">
  <rect width="${S}" height="${S}" fill="${C.ground}"/>

  <!-- pencil tucked behind the ear: reads as a small diagonal at icon size,
       but says "takes notes" up close -->
  <g transform="rotate(24 455 210)">
    <rect x="437" y="118" width="36" height="150" rx="8" fill="${C.pencil}"/>
    <rect x="437" y="238" width="36" height="30" rx="4" fill="${C.blush}"/>
    <polygon points="437,118 473,118 455,72" fill="${C.furShade}"/>
    <polygon points="447,95 463,95 455,72" fill="${C.ink}"/>
  </g>

  <!-- ears -->
  <polygon points="168,272 236,150 296,246" fill="${C.fur}"/>
  <polygon points="472,272 404,150 344,246" fill="${C.fur}"/>
  <polygon points="192,264 238,182 272,250" fill="${C.blush}"/>
  <polygon points="448,264 402,182 368,250" fill="${C.blush}"/>

  <!-- head -->
  <ellipse cx="${cx}" cy="362" rx="206" ry="180" fill="${C.fur}"/>

  <!-- eyes -->
  <ellipse cx="246" cy="350" rx="30" ry="34" fill="${C.ink}"/>
  <ellipse cx="394" cy="350" rx="30" ry="34" fill="${C.ink}"/>
  <circle cx="257" cy="338" r="10" fill="#ffffff"/>
  <circle cx="405" cy="338" r="10" fill="#ffffff"/>

  <!-- nose and mouth -->
  <polygon points="${cx - 17},414 ${cx + 17},414 ${cx},432" fill="${C.blush}"/>
  <path d="M${cx} 432 v14" stroke="${C.ink}" stroke-width="7" stroke-linecap="round" fill="none"/>
  <path d="M${cx} 446 q-22 20 -40 2 M${cx} 446 q22 20 40 2"
        stroke="${C.ink}" stroke-width="7" stroke-linecap="round" fill="none"/>

  <!-- whiskers -->
  <g stroke="${C.furShade}" stroke-width="6" stroke-linecap="round" fill="none">
    <path d="M150 386 h66"/>
    <path d="M156 420 h60"/>
    <path d="M490 386 h-66"/>
    <path d="M484 420 h-60"/>
  </g>
</svg>`;

writeFileSync(path.join(OUT, "kyarilog-icon.svg"), svg);
await sharp(Buffer.from(svg)).png().toFile(path.join(OUT, "kyarilog-icon.png"));

// Small renders plus a circular crop, to check exactly what LINE will show.
// Resize first, then mask at the same size — compositing a full-size mask
// onto a shrunk image fails.
async function circlePreview(size, file) {
  const mask = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">` +
      `<circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="#fff"/></svg>`
  );
  await sharp(Buffer.from(svg))
    .resize(size, size)
    .composite([{ input: mask, blend: "dest-in" }])
    .png()
    .toFile(path.join(OUT, file));
}

await circlePreview(160, "preview-circle-160.png");
await circlePreview(64, "preview-circle-64.png");

console.log(`Wrote ${OUT}/kyarilog-icon.{svg,png} and circular previews`);
