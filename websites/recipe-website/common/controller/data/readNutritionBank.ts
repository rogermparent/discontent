/**
 * The nutrition bank's entries (58a, D6), `<content>/conversions/nutrition.json`:
 * what the recipe page's Nutrition panel works its label out from, laid
 * over the built-in USDA seed, in the editor and — read at build time —
 * the static export. Like the gram bank it is reference data, not anything
 * personal, so the export may read it as it reads the recipes.
 *
 * The editor writes it through `controller/curation/conversions.ts`; this
 * module only reads. A missing file is an empty bank: the seed alone. A
 * hand edit gone wrong (not JSON, bad entries) is its good entries over
 * the seed, the problem logged; any other read error (EISDIR, EACCES) is
 * thrown, for the page to decide.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import {
  NUTRITION_BANK_FILE,
  readNutritionBankText,
  type NutritionBankEntry,
} from "../../util/nutritionBank";

export function nutritionBankPath(contentDirectory: string): string {
  /* A runtime content-repo path, never a build input (#269). */
  return path.join(
    /*turbopackIgnore: true*/ contentDirectory,
    NUTRITION_BANK_FILE,
  );
}

/** The person's entries, or none. */
export async function readNutritionBankEntries(
  contentDirectory: string = getContentDirectory(),
): Promise<NutritionBankEntry[]> {
  try {
    const raw = await readFile(
      /*turbopackIgnore: true*/ nutritionBankPath(contentDirectory),
      "utf8",
    );
    const read = readNutritionBankText(raw);
    if (read.problem) {
      console.warn(`The nutrition bank: ${read.problem}; the rest is read.`);
    }
    return read.entries;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

/** For a page: the entries, or none (the seed alone) when the file can't be read, said in the log. */
export function nutritionBankOrSeed(error: unknown): NutritionBankEntry[] {
  console.error(
    "The nutrition bank could not be read; the built-in seed stands in.",
    error,
  );
  return [];
}
