import {
  WORKING_BENCH,
  type ColorMode,
  type Theme,
} from "@discontent/component-library/theming";

/**
 * 69x (Roger's ruling Dd-R2, 2026-12-16, first built in PR #42): the editor
 * is **dark by default**. A theme saved with no colour mode — or no theme at
 * all — is dark: the page's first paint, the manifest's colours (the
 * installed app's splash and title bar), the status bar and the offline
 * page. A mode the owner saved wins (Light, Dark or System in Settings ›
 * Appearance), and a reader's own Light/Dark toggle wins over that. The
 * export's rule is the same (67b, `export/src/pwa/exportTheme.ts`).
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

/** The owner's theme as the editor applies it: the saved one, its mode settled. */
export function editorTheme(theme: Theme | undefined): Theme {
  return {
    ...(theme ?? WORKING_BENCH),
    defaultMode: editorDefaultMode(theme),
  };
}
