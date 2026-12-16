import type { MetadataRoute } from "next";
import { getSiteConfig } from "recipe-website-common/config/site";
import { readSettings } from "@/settings";
import { appColors } from "@/pwa/themeColor";
import { editorTheme } from "@/pwa/editorTheme";
import { APP_NAME, APP_SHORT_NAME } from "@/pwa/identity";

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
 * Changing `id` would make installed copies a different app: never change it.
 */
export const dynamic = "force-dynamic";

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const { description } = getSiteConfig();
  const { theme } = await readSettings();
  /* Dark unless a saved choice says otherwise (`editorTheme`). */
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
  };
}
