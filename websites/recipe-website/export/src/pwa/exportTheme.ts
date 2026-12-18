import {
  WORKING_BENCH,
  type ColorMode,
  type Theme,
} from "@discontent/component-library/theming";

/**
 * 67b (Roger's d03, "Dark by default like the main site"): the reader site is
 * **dark by default**, by the editor's rule (64d, `editor/src/pwa/editorTheme.ts`).
 * A site theme baked with no colour mode — or no theme at all, which is what
 * the editor's Build bakes when the owner never saved one — is dark: the
 * page's first paint, the manifest's colours (the installed app's splash and
 * title bar), and the status bar. A mode the owner saved wins (Light, Dark or
 * System in Settings › Appearance), and a reader's own Light/Dark toggle wins
 * over that.
 */
export function exportDefaultMode(theme: Theme | undefined): ColorMode {
  return theme?.defaultMode ?? "dark";
}

/** The site theme as the export applies it: the baked one, its mode settled. */
export function exportTheme(theme: Theme | undefined): Theme {
  return {
    ...(theme ?? WORKING_BENCH),
    defaultMode: exportDefaultMode(theme),
  };
}
