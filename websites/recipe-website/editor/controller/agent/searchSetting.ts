/**
 * 63g (F15; Roger, 2026-12-09: "Use Claude where possible for recipe AI
 * curation/searching"): which web search an intent's plan uses on a Claude
 * run — Settings › Tools › Advanced, "Search with Claude on Claude runs"
 * (`curatorClaudeSearch`).
 *
 * - **On (the default)**: a plan that runs on the Claude API — picked, or
 *   Auto's choice — searches through Anthropic's web search
 *   (`tools/claudeSearch.ts`), counted in the run's cost and its cap, with
 *   SearXNG as the fallback.
 * - **Off**: every plan searches through SearXNG (`RECIPE_SEARCH_URL`), as
 *   before 63g.
 *
 * A run on the local model searches through SearXNG either way. Only an
 * explicit `false` is off: a missing key, any other value, or a settings
 * file that cannot be read is on — the default, and no surprise cost: the
 * run is on Claude already, and its cap holds.
 */
import { readSettingsChecked, updateSettings } from "../../src/settings";
import { ValidationError } from "../curation/errors";

/** Whether a Claude run's plan searches with Claude (on unless `false`). */
export async function readClaudeSearch(): Promise<boolean> {
  try {
    const { curatorClaudeSearch } = await readSettingsChecked();
    return curatorClaudeSearch !== false;
  } catch {
    return true;
  }
}

/** Save the switch under the settings lock; answers what was saved. */
export async function writeClaudeSearch(value: unknown): Promise<boolean> {
  if (typeof value !== "boolean") {
    throw new ValidationError(
      "Search with Claude on Claude runs is on or off (true or false).",
    );
  }
  await updateSettings((current) => ({
    ...current,
    curatorClaudeSearch: value,
  }));
  return value;
}
