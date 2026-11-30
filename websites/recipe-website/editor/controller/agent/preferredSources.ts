/**
 * The preferred recipe sources (51g, b03): the sites the online plan asks
 * first, in this order, before the open web (Roger 2026-10-13: Sally's
 * Baking Addiction; 2026-11-28: "this should be configurable"). An ordered
 * list of registrable domains in this editor's `settings.json`
 * (`preferredSources`), never in the content repository. Absent means the
 * default, today's one site; an empty list is allowed and means no
 * preferred site. The shape and check are `preferredSourcesCheck.ts`.
 */
import { readSettings, updateSettings } from "../../src/settings";
import { ValidationError } from "../curation/errors";
import {
  DEFAULT_PREFERRED_SOURCES,
  PreferredSourcesError,
  parsePreferredSources,
} from "./preferredSourcesCheck";

export {
  DEFAULT_PREFERRED_SOURCES,
  PREFERRED_SOURCES_MAX,
  parsePreferredSources,
  preferredSourceKey,
} from "./preferredSourcesCheck";

/** The saved list, or the default when none is saved (or it is unreadable). */
export async function readPreferredSources(): Promise<string[]> {
  try {
    const { preferredSources } = await readSettings();
    if (Array.isArray(preferredSources)) {
      return parsePreferredSources(preferredSources);
    }
  } catch {
    /* an unreadable setting reads as unset */
  }
  return [...DEFAULT_PREFERRED_SOURCES];
}

/**
 * 53b (w02): whether the curator imports from the preferred sources without
 * asking (Settings › Preferred sources, "Import from these without asking").
 * On unless it is saved as off; an unreadable setting reads as on, as the
 * list reads as its default.
 */
export async function readPreferredSourcesAutoImport(): Promise<boolean> {
  try {
    const { preferredSourcesAutoImport } = await readSettings();
    return preferredSourcesAutoImport !== false;
  } catch {
    return true;
  }
}

/** Save the switch under the settings lock; answers what was saved. */
export async function writePreferredSourcesAutoImport(
  value: unknown,
): Promise<boolean> {
  if (typeof value !== "boolean") {
    throw new ValidationError(
      "Import from these without asking is on or off (true or false).",
    );
  }
  await updateSettings((current) => ({
    ...current,
    preferredSourcesAutoImport: value,
  }));
  return value;
}

/** Save the list (checked) under the settings lock; answers what was saved. */
export async function writePreferredSources(value: unknown): Promise<string[]> {
  let sites: string[];
  try {
    sites = parsePreferredSources(value);
  } catch (error) {
    if (error instanceof PreferredSourcesError) {
      throw new ValidationError(error.message);
    }
    throw error;
  }
  await updateSettings((current) => ({ ...current, preferredSources: sites }));
  return sites;
}
