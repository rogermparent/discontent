import type { MetadataRoute } from "next";
import { getSiteConfig } from "recipe-website-common/config/site";
import { readSettings } from "@/settings";
import { appColors } from "@/pwa/themeColor";
import { editorTheme } from "@/pwa/editorTheme";
import { APP_NAME, APP_SHORT_NAME } from "@/pwa/identity";
import { SHARE_TARGET_PATH } from "@/pwa/shareTarget";

/**
 * The web app manifest (epic 64a): `/manifest.webmanifest`, which Next links
 * from every page. With it Chrome installs the editor as an app that opens in
 * its own window (`standalone`, no browser bar) instead of adding a shortcut
 * to a tab.
 *
 * - `id`, `start_url` and `scope` are `/`: the whole editor is the app, on
 *   whatever host and port it was installed from (relative URLs resolve
 *   against the manifest's own). A signed-out start lands on `/login` inside
 *   the app window.
 * - Read per request, not at build: the colours follow the owner's theme in
 *   Settings, and a build must not read the settings directory.
 * - No sign-in needed (Chrome fetches it without cookies); it says nothing
 *   the login page does not.
 * - The icons are Roger's "Ledger card" logo (64a2,
 *   `scripts/generate-pwa-icons.ts`): 192 and 512 for "any", and a 512
 *   maskable one whose mark stays inside the centre 80% Android may crop to
 *   a circle. The tab icons (`favicon.ico`, `icon.svg`) and the
 *   apple-touch icon are Next's file conventions in this directory.
 *
 * - The shortcuts (65f) are a long press on the installed icon, in order
 *   of everyday use (69b): the shopping list, the curator, then an import
 *   (`/new-recipe` opens on Start from's "A link"). Chrome on Android shows
 *   only the first three, and since Chrome 92 its own "Site settings"
 *   entry can take one of those places, so the order matters. Each has a
 *   96 px icon, "any" and "maskable" (`scripts/generate-pwa-icons.ts`). A
 *   signed-out shortcut lands on `/login`, which comes back to it.
 * - The share target (65h): sharing a link from another app (Chrome,
 *   YouTube, Instagram…) or a photo lists the editor, and posts the share to
 *   `/share`. The service worker answers (`public/sw-share.js`): a link opens
 *   the import with it filled in, a photo the import with the photo
 *   (`docs/share-target.md`). An installed copy picks up a change here when
 *   Chrome next updates its manifest, and until then opens `/share` as a GET.
 *
 * - `launch_handler` (70b, Da1): the icon, a shortcut or a shared link
 *   comes to the window that is already open (desktop Chromium), which keeps
 *   its page and opens the link itself (`common/shell/launch.ts`). Never
 *   `navigate-existing`: it loads over the live page. `auto` is for a
 *   browser that has the member but not the mode.
 *
 * - `display_override`: on a computer the browser offers the window's title
 *   bar to the app, for its tabs (`docs/title-bar.md`). A phone, and a browser
 *   without it, use `display`.
 *
 * Changing `id` would make installed copies a different app: never change it.
 * `start_url` stays `/`: installed copies keep the one they were installed
 * with, so the shortcuts, not it, are the way to open on the curator.
 */
export const dynamic = "force-dynamic";

/** A shortcut's 96 px icons, "any" then "maskable" (65f). */
function shortcutIcons(name: string): MetadataRoute.Manifest["icons"] {
  return [
    {
      src: `/icons/shortcut-${name}-96.png`,
      sizes: "96x96",
      type: "image/png",
      purpose: "any",
    },
    {
      src: `/icons/shortcut-${name}-maskable-96.png`,
      sizes: "96x96",
      type: "image/png",
      purpose: "maskable",
    },
  ];
}

/**
 * The app's shortcuts (65f, 69b), in the order Android lists them. Real
 * pages for a signed-in owner; the curator's needs a model set up, as the
 * editor's every install does (the workstation's and the Pi's).
 */
const SHORTCUTS: MetadataRoute.Manifest["shortcuts"] = [
  {
    name: "Shopping list",
    short_name: "Shopping",
    description: "Open the shopping list",
    url: "/shopping",
    icons: shortcutIcons("shopping"),
  },
  {
    name: "Curator",
    short_name: "Curator",
    description: "Ask the curator something new",
    url: "/curator",
    icons: shortcutIcons("curator"),
  },
  {
    name: "Import a recipe",
    short_name: "Import",
    description: "Import a recipe from a link, text or a photo",
    url: "/new-recipe",
    icons: shortcutIcons("import"),
  },
];

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const { description } = getSiteConfig();
  const { theme } = await readSettings();
  /* 69x: dark unless a saved choice says otherwise (`editorTheme`). */
  const colors = appColors(editorTheme(theme));
  const mode = colors[colors.manifestMode];
  return {
    id: "/",
    name: APP_NAME,
    short_name: APP_SHORT_NAME,
    description,
    start_url: "/",
    scope: "/",
    display: "standalone",
    display_override: ["window-controls-overlay"],
    launch_handler: { client_mode: ["focus-existing", "auto"] },
    theme_color: mode.chrome,
    background_color: mode.background,
    categories: ["food", "lifestyle"],
    share_target: {
      action: SHARE_TARGET_PATH,
      method: "POST",
      enctype: "multipart/form-data",
      params: {
        title: "title",
        text: "text",
        url: "url",
        files: [{ name: "photos", accept: ["image/*"] }],
      },
    },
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
