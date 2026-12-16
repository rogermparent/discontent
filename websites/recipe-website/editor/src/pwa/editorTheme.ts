import {
  WORKING_BENCH,
  type ColorMode,
  type Theme,
} from "@discontent/component-library/theming";

/**
 * 64d (Roger, 2026-12-16): the editor is **dark by default**. A theme saved
 * with no colour mode — or no theme at all — is dark: the page, the
 * manifest's colours (the installed app's splash and title bar), the status
 * bar and the offline page. A saved choice wins: Light, Dark or System in
 * Settings › Appearance, and a reader's own Light/Dark toggle over that.
 *
 * `RECIPE_DEFAULT_COLOR_MODE` (`light` | `dark` | `system`) overrides the
 * default — the Playwright servers set `system`, so their light-scheme
 * screenshots stay what they were.
 */
export function editorDefaultMode(theme: Theme | undefined): ColorMode {
  if (theme?.defaultMode) return theme.defaultMode;
  const forced = process.env.RECIPE_DEFAULT_COLOR_MODE;
  return forced === "light" || forced === "system" || forced === "dark"
    ? forced
    : "dark";
}

/** The theme as the editor applies it: the saved one, with its mode settled. */
export function editorTheme(theme: Theme | undefined): Theme {
  return {
    ...(theme ?? WORKING_BENCH),
    defaultMode: editorDefaultMode(theme),
  };
}
