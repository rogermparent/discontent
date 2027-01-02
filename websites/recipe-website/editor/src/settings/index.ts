import {
  getSettingsDirectory,
  readSettings as readSettingsGeneric,
  readSettingsChecked as readSettingsCheckedGeneric,
  updateSettings as updateSettingsGeneric,
  writeSettings as writeSettingsGeneric,
} from "@discontent/cms/settings";
import type {
  NamedPreset,
  ThemedSettings,
} from "@discontent/component-library/theming";
import type { ContactLinks } from "recipe-website-common/config/site";
import type { AwaySettings } from "recipe-website-common/state/kinds";
import {
  DEFAULT_REGION,
  parseRegion,
  type RegionKey,
} from "recipe-website-common/util/produceSeasons";
import { parseTimeZone } from "recipe-website-common/util/timeZone";

/**
 * Recipe's owner settings.
 *
 * The store itself — where settings.json lives, and reading/writing it — was
 * promoted to `@discontent/cms/settings` when portfolio needed the same thing.
 * This file is now just recipe's *shape* bound to it. The shape stays per-site
 * because it is genuinely per-site: `ytdlpPath` is a recipe tool, and cms
 * cannot name `Theme` at all without a dependency cycle (component-library
 * already depends on cms).
 *
 * `theme` and `presets` are not per-site, though, so they come from
 * `ThemedSettings` — the theming engine's contract with the settings store.
 * Both sites used to declare them independently.
 */
export interface Settings extends ThemedSettings {
  ytdlpPath?: string;
  /**
   * 51g: the sites the curator's online plan asks first, in order, as
   * registrable domains. Absent: the default (Sally's); `[]`: none. Per
   * instance, never sent to a mirror.
   */
  preferredSources?: string[];
  /**
   * 53b (w02): "Import from these without asking" — a held online import
   * from a preferred source that passed "already have" and the model picked
   * is applied by the curator at the end of its run, marked as the
   * curator's approval. Absent: on (Roger, 2026-11-30); `false`: every
   * import stays held for a person.
   */
  preferredSourcesAutoImport?: boolean;
  /**
   * 54a (Roger on 53b's b08): "Rename taken slugs automatically" (Settings ›
   * Tools › Advanced) — a curator import whose slug another recipe holds is
   * held, and applied, at `<slug>-<site>` without asking, as 53b did. Off
   * unless it is exactly `true`: by default such an import is held under its
   * own slug and its card offers "Import as <slug>-<site>".
   */
  curatorRenameTakenSlugs?: boolean;
  /**
   * 63g: "Search with Claude on Claude runs" (Settings › Tools › Advanced)
   * — a curator plan that runs on the Claude API searches the web through
   * Anthropic's search, counted in the run's cost, with SearXNG as the
   * fallback. On unless it is exactly `false`: then every plan searches
   * through SearXNG. Per instance (`searchSetting.ts`).
   */
  curatorClaudeSearch?: boolean;
  /**
   * Settings › Tools › "Who answers the curator": the model `/curator`'s own
   * asks run on (`claude`, `local` or `import`), and Claude's newer web tools
   * unless exactly `false`. Absent: Claude where it is set up, else the
   * editor's own model. Per instance (`curatorModelSetting.ts`).
   */
  curatorModel?: string;
  curatorNewerWebTools?: boolean;
  /**
   * 61a: Settings › Tools › "AI model for imports" — `auto` (the GPU when
   * it is free, Claude when it is busy), `local` or `claude`: what an
   * import reads with when the request doesn't say. Absent: `auto`.
   * Per instance, never sent to a mirror. Checked when read and written
   * (`importModelSetting.ts`).
   */
  importModel?: string;
  /**
   * 61b: Settings › Tools › "AI model for other tasks" — the same three
   * for fill gaps, step uses, Edit with AI, grams, Add nutrition, look for
   * alternatives, the shopping list's Tidy and asks, and Ask, when the
   * request doesn't say. Absent: `auto`. Checked when read and written
   * (`importModelSetting.ts`).
   */
  taskModel?: string;
  /**
   * 65d (Roger on 61's b02): the model last picked explicitly for one of
   * the other AI tasks — a per-run pick (Edit with AI's "Ask with", Tidy's
   * control), `--model` / `--with`, an HTTP `model` — `local` or `claude`,
   * and when. Their Auto reads with it first and falls back to the other
   * (`taskModel.ts`); a Settings value of Auto is no pick. Absent: none
   * yet (Auto is then Claude where a key is set up). Per instance.
   */
  lastTaskModel?: { choice?: string; at?: string };
  /**
   * 58e2: Settings › My days — the slots, people, daily targets, leftovers
   * and cook budget a whole-day plan starts from when its ask doesn't say.
   * Absent: the planner's defaults. Checked when read (`myDaysCheck.ts`).
   */
  myDays?: unknown;
  /**
   * Settings › My days › Your usual week: a line for each weekday ("tacos",
   * "leftovers", "eating out") that every plan's dinners follow. A key of its
   * own, not a field of `myDays`, so an editor from before it still reads My
   * days. Absent: none. Per instance; checked when read (`usualWeek.ts`).
   */
  usualWeek?: unknown;
  /** Optional owner footer note, shown in the footer colophon (PR 13). */
  footerNote?: string;
  /**
   * The owner's time zone (IANA, "America/New_York"): whose calendar the year
   * pages count on. Absent: this machine's. Sent to mirrors, always
   * (`siteSettings.ts`), since a mirror's container may run on UTC.
   */
  timeZone?: string;
  /**
   * Whose seasons `/in-season` shows: a key of `REGIONS`
   * (`common/util/produceSeasons.ts`). Absent: `DEFAULT_REGION`. Sent to
   * mirrors, and baked into the public site's Build.
   */
  region?: string;
  /** Owner social/contact links rendered in the footer brand block (PR 13). */
  contact?: ContactLinks;
  /**
   * The content repository's remotes that are mirrors this workstation syncs
   * (epic 28, D4/D6), e.g. `["uraninite"]`. Empty or absent: no automatic
   * sync. Per instance, like the rest of this file; a mirror ignores it.
   */
  mirrors?: string[];
  /**
   * Where each mirror's editor answers, by remote name, when its remote's ssh
   * host on :3000 is wrong (D7: site settings are sent there after a sync).
   */
  mirrorUrls?: Record<string, string>;
  /**
   * Usability pass, U6: bake a snapshot of the saved inventory into the
   * static export, where visitors see what it adds as "Also makeable from
   * the house inventory". Off (absent) by default: nothing about the list
   * reaches the export. Per instance, like `mirrors` — the workstation is
   * where exports are built — so it is never sent to a mirror.
   */
  shareInventoryOnExport?: boolean;
  /**
   * "Put the year pages on the public site" (the Export page): the next
   * build has `/year/<year>`, a look back at each year. Off (absent) by
   * default, and then only the signed-in editor has them. Per instance, as
   * `shareInventoryOnExport` is.
   */
  shareYearOnExport?: boolean;
  /**
   * The published site's own address (Settings › Export › Site address),
   * baked into the next Build: a shared link's picture, the canonical links
   * and the sitemap need it. Absent: they are left out. Sent to the mirrors
   * (`SITE_KEYS`), whose Share and drinks menu link to it too.
   */
  siteAddress?: string;
  /**
   * Where the owner's other devices open this editor (the Export page), for
   * Share's link to it. Absent: the address it is open at, which on the
   * machine it runs on may be `localhost`. Per instance, and never sent to a mirror.
   */
  editorAddress?: string;
  /**
   * 38a: `/make`'s "Assume I always have" list as the signed-in owner last
   * saved it (`make-settings-v1.staples` in the browser), so a new browser
   * starts from it. Absent: nothing saved, each browser has the default.
   * Per instance, like `mirrors`, and never read by the export.
   */
  makeStaples?: string[];
  /**
   * 47j: the CSS selector a model picked, once, for where a site keeps a
   * recipe's notes (a site with no known card plugin), by registrable
   * domain (`paceKey`'s key) — so later imports from that site read them
   * without a model. Per instance, like `mirrors`; never sent to a mirror
   * and never in the content repository. Settings → Tools lists them, with
   * Forget.
   */
  noteSelectors?: Record<string, LearnedNoteSelector>;
  /**
   * 47j review: a site where learning found no selector, by the same key —
   * when, and why — so its imports do not ask a model again for
   * `NOTE_SELECTOR_RETRY_DAYS`. Forget clears it.
   */
  noteSelectorFailures?: Record<string, { at: string; problem: string }>;
}

/** One site's learned notes selector (47j). */
export interface LearnedNoteSelector {
  selector: string;
  /** When it was learned (ISO 8601), and by which model. */
  learned: string;
  model: string;
  /** The page it was learned on. */
  url: string;
  /** Imports that found notes with it since, and that did not. */
  hits: number;
  misses: number;
  /** When it was last used, and when it last missed (ISO 8601). */
  lastHit?: string;
  lastMiss?: string;
}

export type { NamedPreset };

export { getSettingsDirectory };

export async function readSettings(): Promise<Settings> {
  return readSettingsGeneric<Settings>();
}

/**
 * `readSettings`, but a file that cannot be read or parsed throws (a missing
 * one is `{}`): for a switch that must fail closed (53b review).
 */
export async function readSettingsChecked(): Promise<Settings> {
  return readSettingsCheckedGeneric<Settings>();
}

/** The owner's time zone, or `undefined` for this machine's. */
export async function readTimeZone(): Promise<string | undefined> {
  return parseTimeZone((await readSettings()).timeZone);
}

/** The region `/in-season` is for: the owner's, or the default. */
export async function readRegion(): Promise<RegionKey> {
  return parseRegion((await readSettings()).region) ?? DEFAULT_REGION;
}

/** What the app keeps of these for its pages without the editor (72a). */
export const awaySettingsNow = ({
  region,
  timeZone,
}: Settings): AwaySettings => ({
  at: Date.now(),
  ...(region ? { region } : {}),
  ...(timeZone ? { timeZone } : {}),
});

export async function writeSettings(settings: Settings): Promise<void> {
  return writeSettingsGeneric(settings);
}

/**
 * A read-modify-write of `settings.json` under the engine's settings lock
 * (38a review): `update` answers the new settings, or `undefined` for no
 * change (nothing is written). Use it, not `readSettings` + `writeSettings`,
 * wherever a writer keeps keys it did not set.
 */
export async function updateSettings(
  update: (
    current: Settings,
  ) => Settings | undefined | Promise<Settings | undefined>,
): Promise<Settings> {
  return updateSettingsGeneric<Settings>(update);
}
