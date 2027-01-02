/**
 * The recipe editor's icons (epic 64a2): Roger's "Ledger card" mark — a card
 * with two ruled lines and a tick — on the accent tile, rendered with sharp.
 *
 *   pnpm --filter recipe-editor exec tsx scripts/generate-pwa-icons.ts
 *
 * Writes, under `editor/`:
 * - `public/icons/icon-192.png`, `icon-512.png` — the manifest's "any"
 *   icons: a rounded tile, the mark large;
 * - `public/icons/icon-maskable-512.png` — "maskable": full bleed, the mark
 *   well inside the centre 80% circle Android may crop to;
 * - `src/app/apple-icon.png` — 180 px, full bleed (iOS rounds it itself);
 * - `src/app/favicon.ico` — 16, 32 and 48 px (PNG entries);
 * - `src/app/icon.svg` — the tab icon for browsers that take SVG, with the
 *   dark variant under `prefers-color-scheme: dark`;
 * - `public/icons/shortcut-<name>-96.png` and `…-maskable-96.png` (65f) —
 *   the manifest's app shortcuts (a long press on the installed icon): the
 *   same tile with the destination's own glyph instead of the mark, lucide's
 *   as the editor draws it (`Bot` for the curator, `Link` for an import,
 *   and since 69b `ShoppingCart` for the shopping list).
 * - `public/icons/badge-96.png` — the mark alone, white on nothing: what
 *   Android puts in the status bar for a notification, where it keeps only
 *   the shape and draws a full-colour icon as a plain square.
 *
 * Next links the three under `src/app/` from every page by file convention;
 * the manifest (`src/app/manifest.ts`) names the three under `public/icons/`.
 *
 * 66d: the static export is installable too, with the same mark. Every file
 * above but the owner's shortcuts is also written at the same path under
 * `export/` (`EXPORT_SHARED`), byte for byte — `test/exportPwa.test.ts` checks
 * they match. Its own two shortcuts, Search and Saved, are written there alone.
 *
 * At 32 px and below the mark's stroke is 2.4 (its own 24-unit grid) instead
 * of 2, so the lines stay legible.
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { oklchToHex } from "@discontent/component-library/theming/contrast";
import { EXPORT_SHARED } from "./pwaIconsShared";

const EDITOR = path.resolve(__dirname, "..");
const EXPORT = path.resolve(EDITOR, "..", "export");

/** 66d: the files the static export carries too, at the same paths. */
export { EXPORT_SHARED };

/** Roger's colours for the mark (accent hue 50). */
export const LEDGER_COLORS = {
  light: {
    tile: oklchToHex("oklch(0.53 0.16 50)"),
    mark: oklchToHex("oklch(0.99 0.01 85)"),
  },
  dark: {
    tile: oklchToHex("oklch(0.7 0.16 55)"),
    mark: oklchToHex("oklch(0.2 0.03 55)"),
  },
};

/** The mark, a 24×24 stroke icon: its ink spans x 3–21, y 2–22 at stroke 2. */
const MARK_PATHS = `<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8"/><path d="M8 12h6"/><path d="m8 16.5 1.6 1.6 3.2-3.2"/>`;

/**
 * 65f: the app shortcuts' glyphs, lucide's 24-unit stroke icons as
 * `lucide-react` draws them in the editor — the masthead's curator link and
 * ⌘K's Curator row (`Bot`), an import from a link (`Link`), and (69b) the
 * site nav's Shopping (`ShoppingCart`). Each one's ink stays inside x 2–22,
 * y 2–22 (the cart's handle and wheels reach 23 with their stroke), so the
 * maskable layout keeps it well within the safe zone as it does the mark.
 *
 * The cart is lucide-react 1.94's `ShoppingCart` (moved from 0.563's on
 * Roger's pick, 2026-12-20), taken from the installed package's icon node.
 */
export const SHORTCUT_GLYPHS = {
  shopping: `<path d="m2.05 2.05 1.099-.028a1 1 0 0 1 1.008.815l2.69 14.347A1 1 0 0 0 7.83 18H18"/><path d="M4.563 5h16.435a1 1 0 0 1 .981 1.204l-1.026 6.226A2 2 0 0 1 18.962 14H6.25"/><circle cx="18" cy="20" r="2"/><circle cx="8" cy="20" r="2"/>`,
  curator: `<path d="M12 8V4H8"/><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2"/><path d="M20 14h2"/><path d="M15 13v2"/><path d="M9 13v2"/>`,
  import: `<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>`,
} as const;

/** The public site's own shortcuts: its nav's `Search` and `Bookmark`. */
export const EXPORT_SHORTCUT_GLYPHS = {
  search: `<path d="m21 21-4.34-4.34"/><circle cx="11" cy="11" r="8"/>`,
  saved: `<path d="M17 3a2 2 0 0 1 2 2v15a1 1 0 0 1-1.496.868l-4.512-2.578a2 2 0 0 0-1.984 0l-4.512 2.578A1 1 0 0 1 5 20V5a2 2 0 0 1 2-2z"/>`,
} as const;

/** The shortcut icons' side: the size Chrome asks a shortcut icon for. */
export const SHORTCUT_PX = 96;

const SMALL_PX = 32;
const strokeFor = (px: number) => (px <= SMALL_PX ? 2.4 : 2);

interface Layout {
  /** The tile's corner radius as a share of its side; 0 for full bleed. */
  radius: number;
  /** The mark's 24-unit grid as a share of the tile's side. */
  markShare: number;
}

/*
 * "any": the grid at 58% of the tile puts the ink (18×20 of 24) at 44% × 48%.
 * maskable: at 50% the ink is 37.5% × 41.7%, its corners 28% of the side
 * from the centre, inside the 40% (80% circle) safe zone with room to spare.
 * apple-touch: full bleed, iOS rounds the corners only, so the "any" size.
 * favicon: a small tile needs the mark big, at 88% (80% blurred the ruled
 * lines together at 16 px).
 */
const ANY: Layout = { radius: 0.22, markShare: 0.58 };
const MASKABLE: Layout = { radius: 0, markShare: 0.5 };
const APPLE: Layout = { radius: 0, markShare: 0.58 };
const FAVICON: Layout = { radius: 0.2, markShare: 0.88 };

function markGroup(
  layout: Layout,
  stroke: number,
  markAttrs: string,
  paths: string = MARK_PATHS,
): string {
  // The grid's centre (12, 12) on the tile's centre (12, 12): scale about it.
  const s = layout.markShare;
  return `<g ${markAttrs} fill="none" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" transform="translate(12 12) scale(${s}) translate(-12 -12)">${paths}</g>`;
}

/**
 * One icon at `px`, drawn in a 24-unit viewBox so the stroke is the mark's
 * own; `paths` another glyph on the same tile (65f's shortcuts).
 */
export function iconSvg(
  px: number,
  layout: Layout,
  colors = LEDGER_COLORS.light,
  paths: string = MARK_PATHS,
): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 24 24">
  <rect width="24" height="24" rx="${Number((24 * layout.radius).toFixed(2))}" fill="${colors.tile}"/>
  ${markGroup(layout, strokeFor(px), `stroke="${colors.mark}"`, paths)}
</svg>`;
}

/**
 * The mark alone, white on nothing, near the edges: 24 dp of status bar has no
 * room for a margin. The small stroke, for the same reason.
 */
export function badgeSvg(px: number): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 24 24">
  ${markGroup({ radius: 0, markShare: 1 }, strokeFor(SMALL_PX), `stroke="#fff"`)}
</svg>`;
}

/**
 * The tab icon as SVG: the light colours, the dark ones by media query. It
 * is drawn at tab sizes, so it takes the small stroke.
 */
export function faviconSvg(): string {
  const { light, dark } = LEDGER_COLORS;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
  <style>.tile{fill:${light.tile}}.mark{stroke:${light.mark}}@media (prefers-color-scheme:dark){.tile{fill:${dark.tile}}.mark{stroke:${dark.mark}}}</style>
  <rect class="tile" width="24" height="24" rx="${Number((24 * FAVICON.radius).toFixed(2))}"/>
  ${markGroup(FAVICON, strokeFor(SMALL_PX), `class="mark"`)}
</svg>
`;
}

async function png(svgText: string): Promise<Buffer> {
  return sharp(Buffer.from(svgText)).png({ compressionLevel: 9 }).toBuffer();
}

/** An ICO of PNG entries (every browser since IE 9 reads them). */
function ico(entries: { px: number; data: Buffer }[]): Buffer {
  const header = Buffer.alloc(6 + 16 * entries.length);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(entries.length, 4);
  let offset = header.length;
  entries.forEach(({ px, data }, i) => {
    const at = 6 + 16 * i;
    header.writeUInt8(px >= 256 ? 0 : px, at); // width
    header.writeUInt8(px >= 256 ? 0 : px, at + 1); // height
    header.writeUInt8(0, at + 2); // palette size
    header.writeUInt8(0, at + 3); // reserved
    header.writeUInt16LE(1, at + 4); // colour planes
    header.writeUInt16LE(32, at + 6); // bits per pixel
    header.writeUInt32LE(data.length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...entries.map((e) => e.data)]);
}

async function write(
  file: string,
  data: Buffer | string,
  roots = (EXPORT_SHARED as readonly string[]).includes(file)
    ? [EDITOR, EXPORT]
    : [EDITOR],
) {
  for (const root of roots) {
    const out = path.join(root, file);
    await mkdir(path.dirname(out), { recursive: true });
    await writeFile(out, data);
    console.log(path.relative(path.dirname(EDITOR), out));
  }
}

async function main() {
  await write("public/icons/icon-192.png", await png(iconSvg(192, ANY)));
  await write("public/icons/icon-512.png", await png(iconSvg(512, ANY)));
  await write(
    "public/icons/icon-maskable-512.png",
    await png(iconSvg(512, MASKABLE)),
  );
  await write("public/icons/badge-96.png", await png(badgeSvg(96)));
  await write("src/app/apple-icon.png", await png(iconSvg(180, APPLE)));
  const favicons = await Promise.all(
    [16, 32, 48].map(async (px) => ({
      px,
      data: await png(iconSvg(px, FAVICON)),
    })),
  );
  await write("src/app/favicon.ico", ico(favicons));
  await write("src/app/icon.svg", faviconSvg());
  for (const [glyphs, roots] of [
    [SHORTCUT_GLYPHS, undefined],
    [EXPORT_SHORTCUT_GLYPHS, [EXPORT]],
  ] as const) {
    for (const [name, paths] of Object.entries(glyphs)) {
      const colors = LEDGER_COLORS.light;
      await write(
        `public/icons/shortcut-${name}-${SHORTCUT_PX}.png`,
        await png(iconSvg(SHORTCUT_PX, ANY, colors, paths)),
        roots && [...roots],
      );
      await write(
        `public/icons/shortcut-${name}-maskable-${SHORTCUT_PX}.png`,
        await png(iconSvg(SHORTCUT_PX, MASKABLE, colors, paths)),
        roots && [...roots],
      );
    }
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
