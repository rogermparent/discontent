import {
  deriveTheme,
  WORKING_BENCH,
  type Theme,
} from "@discontent/component-library/theming";
import { oklchToHex } from "@discontent/component-library/theming/contrast";

/**
 * The installed app's colours (epic 64a), from the owner's theme — the same
 * one the layout injects — as sRGB hex, which a manifest and the
 * `theme-color` meta take everywhere.
 *
 * - `chrome`: the status bar (and Chrome's toolbar in a tab), matched to the
 *   masthead, which is `bg-card`.
 * - `background`: the splash screen behind the icon while the app starts,
 *   matched to the page's `bg-background`.
 *
 * No theme saved: the built-in default (`WORKING_BENCH`), which is what
 * `styles/theme.css` paints then.
 */
export interface ModeColors {
  chrome: string;
  background: string;
}

export interface AppColors {
  light: ModeColors;
  dark: ModeColors;
  /**
   * The mode a manifest's single `theme_color` / `background_color` follows:
   * the theme's default, with "system" reading as dark (69x: dark by
   * default; the manifest has no media queries; the `theme-color` meta does,
   * and uses both). Callers pass `editorTheme(…)`, whose mode is settled.
   */
  manifestMode: "light" | "dark";
}

export function appColors(theme: Theme | undefined): AppColors {
  const derived = deriveTheme(theme ?? WORKING_BENCH);
  const mode = (tokens: Record<string, string>): ModeColors => ({
    chrome: oklchToHex(tokens["--card"]),
    background: oklchToHex(tokens["--background"]),
  });
  return {
    light: mode(derived.light),
    dark: mode(derived.dark),
    manifestMode:
      (theme ?? WORKING_BENCH).defaultMode === "light" ? "light" : "dark",
  };
}

/**
 * The `theme-color` the viewport declares: both modes by media query when
 * the theme follows the system, else the one mode it forces.
 *
 * That is the server's first word. Once the page hydrates, `ThemeColorSync`
 * (in the layout since 69x, as the export's 67b) sets every such meta to
 * the mode the page shows — a reader's own Light/Dark pick, or the
 * system's — and drops the media queries.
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
