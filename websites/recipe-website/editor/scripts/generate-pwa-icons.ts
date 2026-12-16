/**
 * The installed app's placeholder icons (epic 64a): a pot with steam, in the
 * default theme's accent (`WORKING_BENCH`'s light `--primary` and its
 * foreground), rendered to PNG with sharp.
 *
 *   pnpm --filter recipe-editor exec tsx scripts/generate-pwa-icons.ts
 *
 * Writes, under `editor/`:
 * - `public/icons/icon-192.png`, `icon-512.png` — purpose "any": a rounded
 *   tile, the mark large;
 * - `public/icons/icon-maskable-512.png` — purpose "maskable": full bleed,
 *   the mark inside the centre 80% circle Android may crop to;
 * - `src/app/apple-icon.png` — 180 px, full bleed (iOS rounds it itself);
 *   Next links it as the apple-touch-icon.
 *
 * Real art replaces these by replacing the files (same names and sizes); the
 * manifest (`src/app/manifest.ts`) does not change.
 */
import { mkdir } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import {
  deriveTheme,
  WORKING_BENCH,
} from "@discontent/component-library/theming";
import { oklchToHex } from "@discontent/component-library/theming/contrast";

const EDITOR = path.resolve(__dirname, "..");
const light = deriveTheme(WORKING_BENCH).light;
const TILE = oklchToHex(light["--primary"]);
const MARK = oklchToHex(light["--primary-foreground"]);

/** The mark in a 100×100 box, its ink spanning about x 6–94, y 8–88. */
const GLYPH = `
  <g fill="${MARK}">
    <rect x="44" y="32" width="12" height="7" rx="3"/>
    <rect x="14" y="38" width="72" height="8" rx="4"/>
    <rect x="20" y="50" width="60" height="38" rx="9"/>
    <rect x="6" y="55" width="18" height="8" rx="4"/>
    <rect x="76" y="55" width="18" height="8" rx="4"/>
  </g>
  <g fill="none" stroke="${MARK}" stroke-width="4.5" stroke-linecap="round">
    <path d="M36 28 c-5 -5 5 -9 0 -14 c-3 -3 1 -5 0 -6"/>
    <path d="M50 28 c-5 -5 5 -9 0 -14 c-3 -3 1 -5 0 -6"/>
    <path d="M64 28 c-5 -5 5 -9 0 -14 c-3 -3 1 -5 0 -6"/>
  </g>`;

/** A 512 canvas: the tile (rounded or full bleed) and the mark at `scale`. */
function svg({ rounded, scale }: { rounded: boolean; scale: number }): string {
  const size = 512;
  const offset = size / 2 - scale * 48; // centre the ink (y 8–88 → 48)
  const offsetX = size / 2 - scale * 50;
  const radius = rounded ? 112 : 0;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <rect width="${size}" height="${size}" rx="${radius}" fill="${TILE}"/>
  <g transform="translate(${offsetX} ${offset}) scale(${scale})">${GLYPH}</g>
</svg>`;
}

async function render(svgText: string, px: number, out: string) {
  await mkdir(path.dirname(out), { recursive: true });
  await sharp(Buffer.from(svgText))
    .resize(px, px)
    .png({ compressionLevel: 9 })
    .toFile(out);
  console.log(`${path.relative(EDITOR, out)} (${px}×${px})`);
}

/*
 * "any": the ink 88×80 at scale 3.6 is 317×288 on 512 — large, with a margin.
 * maskable: at 2.9 the ink is 255×232, its corners 172 px from the centre,
 * inside the 205 px (80%) safe circle.
 */
const anyIcon = svg({ rounded: true, scale: 3.6 });
const maskable = svg({ rounded: false, scale: 2.9 });

async function main() {
  await render(anyIcon, 192, path.join(EDITOR, "public/icons/icon-192.png"));
  await render(anyIcon, 512, path.join(EDITOR, "public/icons/icon-512.png"));
  await render(
    maskable,
    512,
    path.join(EDITOR, "public/icons/icon-maskable-512.png"),
  );
  await render(maskable, 180, path.join(EDITOR, "src/app/apple-icon.png"));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
