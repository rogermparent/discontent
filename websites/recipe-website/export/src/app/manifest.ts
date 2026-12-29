import type { MetadataRoute } from "next";
import { getSiteConfig, getSiteTheme } from "recipe-website-common/config/site";
import { appColors } from "../pwa/themeColor";
import { exportTheme } from "../pwa/exportTheme";
import { appNames } from "../pwa/identity";

/**
 * The reader site's web app manifest (66d): `/manifest.webmanifest`, linked
 * by Next from every page, so a phone installs the static export as its own
 * app that opens in a window of its own (`standalone`).
 *
 * - `id`, `start_url` and `scope` are `/`: the whole site is the app, on the
 *   host it is served from. The export lives on its own origin, so this is a
 *   different app from the editor's (whose `id` is also `/`). **Never change
 *   `id`**, or installed copies become a different app.
 * - Baked at build (`force-static`, as `output: "export"` requires): the
 *   colours follow the site theme the editor's Build bakes in (`SITE_THEME`),
 *   dark unless it saved another mode (67b, `exportTheme`).
 * - The icons are the editor's "Ledger card" logo (64a2), the same files
 *   (`editor/scripts/generate-pwa-icons.ts` writes both apps' copies).
 * - The shortcuts are a long press on the installed icon: three pages the
 *   worker keeps for every visitor, so each opens with no signal. An iPhone
 *   shows none. No share target: the reader site imports nothing.
 * - `launch_handler` (70f), as the editor's: the icon or a captured link
 *   comes to the window that is already open, which opens it itself.
 */
export const dynamic = "force-static";

const SHORTCUTS = [
  {
    name: "Search",
    description: "Search the recipes",
    url: "/search",
    icon: "search",
  },
  {
    name: "Saved recipes",
    short_name: "Saved",
    description: "The recipes you saved",
    url: "/bookmarks",
    icon: "saved",
  },
  {
    name: "Shopping lists",
    short_name: "Shopping",
    description: "Your shopping lists",
    url: "/shopping",
    icon: "shopping",
  },
].map(({ icon, ...shortcut }) => ({
  ...shortcut,
  /* `editor/scripts/generate-pwa-icons.ts` writes them. */
  icons: [
    {
      src: `/icons/shortcut-${icon}-96.png`,
      sizes: "96x96",
      type: "image/png",
      purpose: "any" as const,
    },
    {
      src: `/icons/shortcut-${icon}-maskable-96.png`,
      sizes: "96x96",
      type: "image/png",
      purpose: "maskable" as const,
    },
  ],
}));

export default function manifest(): MetadataRoute.Manifest {
  const { description } = getSiteConfig();
  const { name, shortName } = appNames();
  const colors = appColors(exportTheme(getSiteTheme()));
  const mode = colors[colors.manifestMode];
  return {
    id: "/",
    name,
    short_name: shortName,
    description,
    start_url: "/",
    scope: "/",
    display: "standalone",
    /* The tabs in the title bar, on a computer (`docs/title-bar.md`). */
    display_override: ["window-controls-overlay"],
    launch_handler: { client_mode: ["focus-existing", "auto"] },
    theme_color: mode.chrome,
    background_color: mode.background,
    categories: ["food", "lifestyle"],
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
    shortcuts: SHORTCUTS,
  };
}
