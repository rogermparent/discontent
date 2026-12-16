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
 *   dark variant under `prefers-color-scheme: dark`.
 *
 * Next links the three under `src/app/` from every page by file convention;
 * the manifest (`src/app/manifest.ts`) names the three under `public/icons/`.
 *
 * At 32 px and below the mark's stroke is 2.4 (its own 24-unit grid) instead
 * of 2, so the lines stay legible.
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { oklchToHex } from "@discontent/component-library/theming/contrast";

const EDITOR = path.resolve(__dirname, "..");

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

function markGroup(layout: Layout, stroke: number, markAttrs: string): string {
  // The grid's centre (12, 12) on the tile's centre (12, 12): scale about it.
  const s = layout.markShare;
  return `<g ${markAttrs} fill="none" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" transform="translate(12 12) scale(${s}) translate(-12 -12)">${MARK_PATHS}</g>`;
}

/** One icon at `px`, drawn in a 24-unit viewBox so the stroke is the mark's own. */
export function iconSvg(
  px: number,
  layout: Layout,
  colors = LEDGER_COLORS.light,
): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 24 24">
  <rect width="24" height="24" rx="${Number((24 * layout.radius).toFixed(2))}" fill="${colors.tile}"/>
  ${markGroup(layout, strokeFor(px), `stroke="${colors.mark}"`)}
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

async function write(file: string, data: Buffer | string) {
  const out = path.join(EDITOR, file);
  await mkdir(path.dirname(out), { recursive: true });
  await writeFile(out, data);
  console.log(file);
}

async function main() {
  await write("public/icons/icon-192.png", await png(iconSvg(192, ANY)));
  await write("public/icons/icon-512.png", await png(iconSvg(512, ANY)));
  await write(
    "public/icons/icon-maskable-512.png",
    await png(iconSvg(512, MASKABLE)),
  );
  await write("src/app/apple-icon.png", await png(iconSvg(180, APPLE)));
  const favicons = await Promise.all(
    [16, 32, 48].map(async (px) => ({
      px,
      data: await png(iconSvg(px, FAVICON)),
    })),
  );
  await write("src/app/favicon.ico", ico(favicons));
  await write("src/app/icon.svg", faviconSvg());
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
