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
  type NutritionBank,
  type NutritionBankEntry,
  type NutritionBankRead,
} from "../../util/nutritionBank";

export function nutritionBankPath(contentDirectory: string): string {
  /* A runtime content-repo path, never a build input (#269). */
  return path.join(
    /*turbopackIgnore: true*/ contentDirectory,
    NUTRITION_BANK_FILE,
  );
}

async function readBank(contentDirectory: string): Promise<NutritionBankRead> {
  try {
    const raw = await readFile(
      /*turbopackIgnore: true*/ nutritionBankPath(contentDirectory),
      "utf8",
    );
    const read = readNutritionBankText(raw);
    if (read.problem) {
      console.warn(`The nutrition bank: ${read.problem}; the rest is read.`);
    }
    return read;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { entries: [], defaults: {} };
    }
    throw error;
  }
}

/**
 * The person's entries, plain-name choices (59a) and kinds' weights
 * (60c), or none: what `nutritionTableOfBank(bank)` lays over the seed. A
 * label reads this, never the entries alone, or a choice in Settings ›
 * Conversions › Nutrition would be missed.
 */
export async function readNutritionBankData(
  contentDirectory: string = getContentDirectory(),
): Promise<NutritionBank> {
  const read = await readBank(contentDirectory);
  return {
    entries: read.entries,
    defaults: read.defaults,
    ...(read.weights ? { weights: read.weights } : {}),
  };
}

/** The person's entries alone, or none (Settings' list; a label reads `readNutritionBankData`). */
export async function readNutritionBankEntries(
  contentDirectory: string = getContentDirectory(),
): Promise<NutritionBankEntry[]> {
  return (await readBank(contentDirectory)).entries;
}

/** For a page: an empty bank (the seed alone) when the file can't be read, said in the log. */
export function nutritionBankOrSeed(error: unknown): NutritionBank {
  console.error(
    "The nutrition bank could not be read; the built-in seed stands in.",
    error,
  );
  return { entries: [], defaults: {} };
}
