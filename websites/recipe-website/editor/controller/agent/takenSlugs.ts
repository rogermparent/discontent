/**
 * 54a (Roger on 53b's b08, 2026-11-30: "Yes for the explicit offer, but
 * doing so proactively should be an advanced option"): what the curator
 * does with an import whose slug another recipe holds — yours, or an
 * earlier pick of the same run.
 *
 * - **By default** the import is held under its own slug, and its card says
 *   the slug is taken, by which recipe, and offers "Import as
 *   <slug>-<site>" (e06's rule, `placeLinkedSlug`). A plain Import of it
 *   fails as the conflict it is, and then offers the same; nothing is
 *   renamed without that choice.
 * - **"Rename taken slugs automatically"** (Settings › Tools › Advanced,
 *   `curatorRenameTakenSlugs`) restores 53b's Db12/Db13: held, and applied,
 *   at `<slug>-<site>` without asking. Only an explicit `true` is on — a
 *   missing key, `false`, any other value, or a settings file that cannot be
 *   read or parsed is off (fails closed, as 53b's switch does).
 *
 * 50e's linked recipes (e06) are not curator imports and keep their suffix.
 */
import { readSettingsChecked, updateSettings } from "../../src/settings";
import { ValidationError } from "../curation/errors";

/** Whether the curator renames a taken slug without asking (off unless `true`). */
export async function readRenameTakenSlugs(): Promise<boolean> {
  try {
    const { curatorRenameTakenSlugs } = await readSettingsChecked();
    return curatorRenameTakenSlugs === true;
  } catch {
    return false;
  }
}

/** Save the switch under the settings lock; answers what was saved. */
export async function writeRenameTakenSlugs(value: unknown): Promise<boolean> {
  if (typeof value !== "boolean") {
    throw new ValidationError(
      "Rename taken slugs automatically is on or off (true or false).",
    );
  }
  await updateSettings((current) => ({
    ...current,
    curatorRenameTakenSlugs: value,
  }));
  return value;
}
