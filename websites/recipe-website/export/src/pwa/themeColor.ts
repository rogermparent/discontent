import {
  deriveTheme,
  WORKING_BENCH,
  type Theme,
} from "@discontent/component-library/theming";
import { oklchToHex } from "@discontent/component-library/theming/contrast";

/**
 * The installed reader app's colours (66d), from the site's baked theme
 * (`SITE_THEME`, `getSiteTheme`) — the one the layout injects — as sRGB hex,
 * which a manifest and the `theme-color` meta take everywhere.
 *
 * The editor's `editor/src/pwa/themeColor.ts` (64a) does the same for the
 * owner's theme; the export cannot import the editor, so this is its own
 * copy of the rule. 67b: the export is dark by default as the editor is
 * (64d) — callers pass `exportTheme(…)`, whose mode is settled — and a
 * theme that follows the system gives the manifest dark.
 *
 * - `chrome`: the status bar, matched to the masthead (`bg-card`).
 * - `background`: the splash screen while the app starts (`bg-background`).
 */
export interface ModeColors {
  chrome: string;
  background: string;
}

export interface AppColors {
  light: ModeColors;
  dark: ModeColors;
  /** The mode a manifest's single `theme_color` follows ("system" → dark, 67b). */
  manifestMode: "light" | "dark";
}

export function appColors(theme: Theme | undefined): AppColors {
  const base = theme ?? WORKING_BENCH;
  const derived = deriveTheme(base);
  const mode = (tokens: Record<string, string>): ModeColors => ({
    chrome: oklchToHex(tokens["--card"]),
    background: oklchToHex(tokens["--background"]),
  });
  return {
    light: mode(derived.light),
    dark: mode(derived.dark),
    manifestMode: base.defaultMode === "light" ? "light" : "dark",
  };
}

/**
 * The `theme-color` the viewport declares: both modes by media query when
 * the theme follows the system, else the one mode it forces.
 */
export function themeColorMeta(
  theme: Theme | undefined,
): { media?: string; color: string }[] {
  const colors = appColors(theme);
  const forced = (theme ?? WORKING_BENCH).defaultMode;
  if (forced === "light" || forced === "dark") {
    return [{ color: colors[forced].chrome }];
  }
  return [
    { media: "(prefers-color-scheme: light)", color: colors.light.chrome },
    { media: "(prefers-color-scheme: dark)", color: colors.dark.chrome },
  ];
}
