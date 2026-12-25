/**
 * 66d: the icon files the static export carries too, at the same paths under
 * `export/` as under `editor/` — written by `generate-pwa-icons.ts`, checked
 * byte for byte by `test/exportPwa.test.ts`. A module of its own so the test
 * reads the list without loading the generator (and sharp).
 */
export const EXPORT_SHARED = [
  "public/icons/icon-192.png",
  "public/icons/icon-512.png",
  "public/icons/icon-maskable-512.png",
  "public/icons/shortcut-shopping-96.png",
  "public/icons/shortcut-shopping-maskable-96.png",
  "src/app/apple-icon.png",
  "src/app/favicon.ico",
  "src/app/icon.svg",
] as const;
