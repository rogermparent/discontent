import { join } from "node:path";
import { cache } from "react";
import { writeJsonAtomic } from "@discontent/cms/fs/atomicWrite";
import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import {
  commitContentChanges,
  directoryIsGitRepo,
} from "@discontent/cms/git/commit";
import { OUTSIDE_CHANGES } from "@discontent/cms/git/keepHistory";
import { withWriteLock } from "@discontent/cms/git/writeLock";
import {
  getSettingsDirectory,
  readSettings as readSettingsGeneric,
  writeSettings as writeSettingsGeneric,
} from "@discontent/cms/settings";
import type {
  NamedPreset,
  ThemedSettings,
} from "@discontent/component-library/theming";
import type {
  ContactLink,
  Posture,
} from "portfolio-website-common/config/site";

/**
 * Portfolio's owner settings.
 *
 * The store lives in `@discontent/cms/settings`; this is just portfolio's shape
 * bound to it. Note what is *not* here: `ytdlpPath`, which was the only
 * recipe-specific field in the module this was promoted from.
 *
 * `posture` is the one addition. Until now `SITE_LAYOUT` was read-only, so the
 * owner could not change posture without editing the environment — which made
 * the three postures a developer feature rather than a site feature.
 *
 * `theme` and `presets` come from `ThemedSettings` — the theming engine's
 * contract with the settings store, shared with recipe, which both sites used
 * to declare independently.
 */
export interface Settings extends ThemedSettings {
  /** Which layout posture the site renders in. Baked into the export. */
  posture?: Posture;
  /** The statement above the index — two lines at most. */
  statement?: string;
  /** Who the owner is, in Markdown. The History posture opens with it. */
  intro?: string;
  /** The wordmark. */
  title?: string;
  description?: string;
  /**
   * Owner contact links, rendered in the footer.
   *
   * This is where `homepage.json`'s `contactLinks` landed — deliberately without
   * its `icon`/`iconType` fields. Those were the whole vulnerability: the icon
   * name was a form-supplied value that `ContactSection` passed to
   * `readFile(join(contentDirectory, "icons", icon))` and then injected with
   * `dangerouslySetInnerHTML`. That is an arbitrary file read *and* a stored-XSS
   * sink in one expression (an SVG can carry a `<script>`), so the field does not
   * come back.
   */
  contactLinks?: ContactLink[];
  /** Where visitors open the published site. Baked into the export. */
  siteAddress?: string;
}

// `ContactLink` was declared here *and* in `common/config/site.ts`,
// byte-identical, while this file already imported `Posture` from that module
// on the same line. Re-exported rather than redeclared so both import paths
// keep resolving.
export type { ContactLink, NamedPreset };

export { getSettingsDirectory };

/**
 * Read the owner's settings, bypassing the per-request cache.
 *
 * This is the one server actions want. An action that reads, mutates and writes
 * shares a request scope with the re-render Next runs afterwards, so a cached
 * read taken *before* the write would hand that render the pre-write value.
 */
export async function readSettingsFresh(): Promise<Settings> {
  return readSettingsGeneric<Settings>();
}

/**
 * Read the owner's settings, once per request.
 *
 * `cache()` is not a nicety here: `(portfolio)/layout.tsx` and
 * `(portfolio)/page.tsx` both call this while rendering the same homepage, and
 * the settings store opens and closes its file on every call. React dedupes
 * them for the lifetime of one request; the next request gets a fresh cache.
 */
export const readSettings = cache(readSettingsFresh);

export async function writeSettings(
  settings: Settings,
  copy: SettingsCopyOptions = {},
): Promise<void> {
  await recordSettings(async () => {
    await writeSettingsGeneric(settings);
    return settings;
  }, copy);
}

/**
 * Run a write of the settings, and record both what it replaced and what it
 * left. What it replaces may never have been recorded: the file edited by
 * hand. A copy that isn't made is no failed save.
 */
export async function recordSettings(
  write: () => Promise<Settings>,
  copy: SettingsCopyOptions = {},
): Promise<Settings> {
  const failed = (error: unknown) =>
    console.error("[history] site details weren't copied:", error);
  await readSettingsFresh()
    .then((before) =>
      copySettings(before, { ...copy, commitMessage: OUTSIDE_CHANGES }),
    )
    .catch(failed);
  const next = await write();
  await copySettings(next, copy).catch(failed);
  return next;
}

/** Where the content keeps its copy of the site details. */
export const SETTINGS_COPY = {
  directory: "site",
  filename: "details.json",
} as const;

interface SettingsCopyOptions {
  author?: { name: string; email: string };
  commitMessage?: string;
  /** Another content folder than the app's own. */
  contentDirectory?: string;
}

/**
 * The settings live beside the content, not in it, so its history and its
 * backup would miss them. When there is a history, each save leaves a copy
 * there. Nothing reads it but the history page. Whatever else writes the
 * settings does it through `recordSettings`.
 */
export async function copySettings(
  settings: Settings,
  {
    author,
    commitMessage = "Update site details",
    contentDirectory = getContentDirectory(),
  }: SettingsCopyOptions = {},
): Promise<void> {
  if (Object.keys(settings).length === 0) return;
  if (!(await directoryIsGitRepo(contentDirectory))) return;
  const file = `${SETTINGS_COPY.directory}/${SETTINGS_COPY.filename}`;
  await withWriteLock(contentDirectory, "copy site details", async () => {
    await writeJsonAtomic(
      join(/*turbopackIgnore: true*/ contentDirectory, file),
      settings,
      { spaces: 2 },
    );
    await commitContentChanges(commitMessage, author, [file], contentDirectory);
  });
}
