/**
 * The gram bank's writes (51f): `<content>/conversions/grams.json`, a
 * person's grams-per-cup entries over the built-in seed (King Arthur's
 * chart, `common/util/gramsChart.ts`; the table is `gramsTableOf`).
 *
 * Like the inventory (25d) it is a committed file, not a content type: no
 * index reads it (`conversions` is in `UNINDEXED_DIRECTORIES`, so a commit
 * from the Pi moves the stamp without a rebuild), and every write is one
 * commit through `commitContentChanges`, under the write lock, written
 * atomically — `patchInventory`'s pattern. Only Settings › Conversions and
 * the edit page's "Save to the bank" write it: a model's or a paste's grams
 * are never saved here on their own (Roger's answer 5). No MCP tool reads
 * or writes it (59 / 45 stay).
 *
 * The nutrition bank (58a, D6) sits beside it, `conversions/nutrition.json`,
 * written the same way: `setNutrition` / `resetNutrition`, one commit each,
 * the values checked in code first (D7, `checkNutrients`), and only by a
 * click (D12).
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { writeFileAtomic } from "@discontent/cms/fs/atomicWrite";
import {
  assertNoMergeInProgress,
  commitContentChanges,
} from "@discontent/cms/git/commit";
import { withWriteLock } from "@discontent/cms/git/writeLock";
import { z } from "zod";
import {
  GRAMS_BANK_FILE,
  GRAMS_NAME_MAX,
  GRAMS_PER_CUP_MAX,
  GRAMS_PER_CUP_MIN,
  builtInGramsOf,
  gramsKeyOf,
  gramsTableOf,
  readGramsBankText,
  type GramsBankEntry,
  type GramsBankRead,
  type GramsDensity,
} from "recipe-website-common/util/gramsBank";
import {
  NUTRITION_BANK_FILE,
  NUTRITION_NAME_MAX,
  builtInNutritionOf,
  checkEach,
  checkNutrients,
  isBuiltInPer100g,
  readNutritionBankText,
  type NutritionBankEntry,
  type NutritionBankRead,
  type NutritionFrom,
  NUTRITION_SEED,
} from "recipe-website-common/util/nutritionBank";
import {
  PLAIN_NAMES,
  chosenOption,
  plainNameById,
  plainOptionOf,
} from "recipe-website-common/util/nutritionPlainNames";
import type { CurationContext } from "./context";
import { NotFoundError, ValidationError } from "./errors";
import { parseInput } from "./schema";

/** Relative to the content directory — the path `git add` is given. */
export const CONVERSIONS_FILE = path.join(...GRAMS_BANK_FILE.split("/"));

function gramsBankPath(contentDirectory: string): string {
  /* A runtime content-repo path, never a build input (#269). */
  return path.join(
    /*turbopackIgnore: true*/ contentDirectory,
    CONVERSIONS_FILE,
  );
}

/**
 * The bank file, checked (review finding 7): none for a missing file; the
 * good entries and the problem for a hand edit gone wrong (not JSON, no
 * `entries`, bad entries); any other read error (EISDIR, EACCES) thrown.
 * The recipe pages read the same file through
 * `common/controller/data/readGramsBank`; this seat reads it itself, as
 * `inventory.ts` does (D8).
 */
export async function readGramsBankChecked(
  ctx: CurationContext,
): Promise<GramsBankRead> {
  let raw: string;
  try {
    raw = await readFile(
      /*turbopackIgnore: true*/ gramsBankPath(ctx.contentDirectory),
      "utf8",
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { entries: [] };
    }
    throw error;
  }
  return readGramsBankText(raw);
}

/** The person's good entries (a reader: a bad hand edit's problem is dropped). */
export async function readGramsBank(
  ctx: CurationContext,
): Promise<GramsBankEntry[]> {
  return (await readGramsBankChecked(ctx)).entries;
}

/** For a write: the entries, or a refusal that leaves a bad hand edit alone. */
async function readGramsBankToWrite(
  ctx: CurationContext,
): Promise<GramsBankEntry[]> {
  const read = await readGramsBankChecked(ctx);
  if (read.problem) {
    throw new ValidationError(
      `${read.problem}. Fix it by hand (or restore it from git) before changing the bank here; nothing was written.`,
    );
  }
  return read.entries;
}

/** One row of Settings › Conversions. */
export interface GramsBankRow extends GramsDensity {
  key: string;
}

/**
 * The bank as Settings lists it: every key, A–Z, the person's first when
 * `query` is empty — narrowed to keys (or names) holding every word of it.
 */
export function gramsBankRows(
  entries: readonly GramsBankEntry[],
  query = "",
): GramsBankRow[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return [...gramsTableOf(entries)]
    .map(([key, density]) => ({ key, ...density }))
    .filter((row) =>
      words.every(
        (word) =>
          row.key.includes(word) ||
          (row.name ?? "").toLowerCase().includes(word),
      ),
    )
    .sort((a, b) => a.key.localeCompare(b.key));
}

export const GramsSetSchema = z.strictObject({
  name: z.string().trim().min(1).max(GRAMS_NAME_MAX),
  gramsPerCup: z.number().min(GRAMS_PER_CUP_MIN).max(GRAMS_PER_CUP_MAX),
});

export interface GramsWriteResult {
  entries: GramsBankEntry[];
  /** The key written or reset. */
  key: string;
  /** False when the bank was already so: nothing written or committed. */
  changed: boolean;
}

const gramsText = (grams: number) => `${Math.round(grams * 10) / 10} g a cup`;

/** Called under the write lock. */
async function writeBank(
  ctx: CurationContext,
  entries: GramsBankEntry[],
  message: string,
): Promise<void> {
  const sorted = [...entries].sort((a, b) => a.key.localeCompare(b.key));
  await writeFileAtomic(
    gramsBankPath(ctx.contentDirectory),
    `${JSON.stringify({ entries: sorted }, null, 2)}\n`,
  );
  await commitContentChanges(
    message,
    ctx.author,
    [CONVERSIONS_FILE],
    ctx.contentDirectory,
  );
}

/**
 * Set a name's grams in a cup: add it, or change it (over the built-in
 * value too). Keyed as a recipe line is (`gramsKeyOf`), so "packed light
 * brown sugar" is `light brown sugar`. One commit, or none when nothing
 * moved.
 */
export async function setGrams(
  ctx: CurationContext,
  raw: unknown,
): Promise<GramsWriteResult> {
  const input = parseInput(GramsSetSchema, raw);
  const key = gramsKeyOf(input.name);
  if (!key) {
    throw new ValidationError(
      `"${input.name}" doesn't read as an ingredient's name.`,
    );
  }
  const gramsPerCup = Math.round(input.gramsPerCup * 10) / 10;
  return withWriteLock(ctx.contentDirectory, "conversions: set", async () => {
    await assertNoMergeInProgress(ctx.contentDirectory);
    const entries = await readGramsBankToWrite(ctx);
    const old = entries.find((entry) => entry.key === key);
    if (old && old.gramsPerCup === gramsPerCup && old.name === input.name) {
      return { entries, key, changed: false };
    }
    const builtIn = builtInGramsOf(key);
    const next: GramsBankEntry = {
      key,
      name: input.name,
      gramsPerCup,
      updatedAt: new Date().toISOString(),
    };
    const written = [...entries.filter((entry) => entry.key !== key), next];
    const was = old?.gramsPerCup ?? builtIn?.gramsPerCup;
    await writeBank(
      ctx,
      written,
      was === undefined
        ? `Add grams: ${key}, ${gramsText(gramsPerCup)}`
        : `Update grams: ${key}, ${gramsText(was)} → ${gramsText(gramsPerCup)}`,
    );
    return { entries: written, key, changed: true };
  });
}

/**
 * Reset a key: the person's entry goes, and the built-in value (if any)
 * is back. One commit; `not_found` when the key has no entry.
 */
export async function resetGrams(
  ctx: CurationContext,
  key: string,
): Promise<GramsWriteResult> {
  return withWriteLock(ctx.contentDirectory, "conversions: reset", async () => {
    await assertNoMergeInProgress(ctx.contentDirectory);
    const entries = await readGramsBankToWrite(ctx);
    const old = entries.find((entry) => entry.key === key);
    if (!old) throw new NotFoundError(`No entry of yours for "${key}".`);
    const written = entries.filter((entry) => entry.key !== key);
    const builtIn = builtInGramsOf(key);
    await writeBank(
      ctx,
      written,
      builtIn
        ? `Reset grams: ${key}, back to the built-in ${gramsText(builtIn.gramsPerCup)}`
        : `Remove grams: ${key}`,
    );
    return { entries: written, key, changed: true };
  });
}

// --- the nutrition bank (58a) -----------------------------------------------

/** Relative to the content directory — the path `git add` is given. */
export const NUTRITION_FILE = path.join(...NUTRITION_BANK_FILE.split("/"));

function nutritionBankPath(contentDirectory: string): string {
  /* A runtime content-repo path, never a build input (#269). */
  return path.join(/*turbopackIgnore: true*/ contentDirectory, NUTRITION_FILE);
}

/**
 * The nutrition bank file, checked as the gram bank's is: none for a
 * missing file; the good entries and the problem for a hand edit gone
 * wrong; any other read error thrown. The recipe pages read the same file
 * through `common/controller/data/readNutritionBank`.
 */
export async function readNutritionBankChecked(
  ctx: CurationContext,
): Promise<NutritionBankRead> {
  let raw: string;
  try {
    raw = await readFile(
      /*turbopackIgnore: true*/ nutritionBankPath(ctx.contentDirectory),
      "utf8",
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { entries: [], defaults: {} };
    }
    throw error;
  }
  return readNutritionBankText(raw);
}

/** The person's good entries (a reader: a bad hand edit's problem is dropped). */
export async function readNutritionBank(
  ctx: CurationContext,
): Promise<NutritionBankEntry[]> {
  return (await readNutritionBankChecked(ctx)).entries;
}

async function readNutritionBankToWrite(
  ctx: CurationContext,
): Promise<NutritionBankRead> {
  const read = await readNutritionBankChecked(ctx);
  if (read.problem) {
    throw new ValidationError(
      `${read.problem}. Fix it by hand (or restore it from git) before changing the bank here; nothing was written.`,
    );
  }
  return read;
}

/** One of a person's nutrition entries, as Settings › Conversions › Nutrition lists it. */
export interface NutritionBankRow {
  key: string;
  name: string;
  per100g: NutritionBankEntry["per100g"];
  each?: NutritionBankEntry["each"];
  from: string;
  /** "yours": a name the seed lacks; "changed": over a built-in (Reset). */
  origin: "yours" | "changed";
  /** The built-in calories under a change. */
  builtInKcal?: number;
}

/** The person's entries, by key: what Settings lists (the seed's 757 keys stay built in). */
export function nutritionBankRows(
  entries: readonly NutritionBankEntry[],
): NutritionBankRow[] {
  return [...entries]
    .sort((a, b) => a.key.localeCompare(b.key))
    .map((entry) => {
      const builtIn = builtInNutritionOf(entry.key);
      return {
        key: entry.key,
        name: entry.name,
        per100g: entry.per100g,
        ...(entry.each ? { each: entry.each } : {}),
        from: entry.from,
        origin: builtIn ? ("changed" as const) : ("yours" as const),
        ...(builtIn ? { builtInKcal: builtIn.per100g.kcal } : {}),
      };
    });
}

export const NutritionSetSchema = z.strictObject({
  name: z.string().trim().min(1).max(NUTRITION_NAME_MAX),
  /* Shape only here: the values are checked by `checkNutrients` (D7). */
  per100g: z.record(z.string(), z.unknown()),
  each: z.record(z.string(), z.unknown()).optional(),
  from: z
    .string()
    .regex(/^(?:usda:[\w:+.-]{1,40}|you|model)$/)
    .default("you"),
});

export interface NutritionWriteResult {
  entries: NutritionBankEntry[];
  /** The key written or reset. */
  key: string;
  /** False when the bank was already so: nothing written or committed. */
  changed: boolean;
}

const kcalText = (kcal: number) => `${kcal} kcal per 100 g`;

/**
 * Called under the write lock. The plain-name choices (59a) go with every
 * write, so an entry's write keeps them and a choice's keeps the entries;
 * no `defaults` is written when there are none.
 */
async function writeNutritionBank(
  ctx: CurationContext,
  entries: readonly NutritionBankEntry[],
  defaults: Readonly<Record<string, string>>,
  message: string,
): Promise<void> {
  const sorted = [...entries].sort((a, b) => a.key.localeCompare(b.key));
  const choices = Object.fromEntries(
    Object.entries(defaults).sort(([a], [b]) => a.localeCompare(b)),
  );
  await writeFileAtomic(
    nutritionBankPath(ctx.contentDirectory),
    `${JSON.stringify(
      Object.keys(choices).length
        ? { entries: sorted, defaults: choices }
        : { entries: sorted },
      null,
      2,
    )}\n`,
  );
  await commitContentChanges(
    message,
    ctx.author,
    [NUTRITION_FILE],
    ctx.contentDirectory,
  );
}

const sameEntry = (a: NutritionBankEntry, b: NutritionBankEntry) =>
  a.name === b.name &&
  a.from === b.from &&
  JSON.stringify(a.per100g) === JSON.stringify(b.per100g) &&
  JSON.stringify(a.each ?? null) === JSON.stringify(b.each ?? null);

/**
 * Set a name's nutrients per 100 g (and per-piece weights): add it, or
 * change it (over the built-in seed too). Keyed as a recipe line is
 * (`gramsKeyOf`). The values are checked in code (D7): in range, energy
 * within 20% of the macros'. One commit — "Add nutrition: tahini, 595 kcal
 * per 100 g" — or none when nothing moved.
 */
export async function setNutrition(
  ctx: CurationContext,
  raw: unknown,
): Promise<NutritionWriteResult> {
  const input = parseInput(NutritionSetSchema, raw);
  const key = gramsKeyOf(input.name);
  if (!key) {
    throw new ValidationError(
      `"${input.name}" doesn't read as an ingredient's name.`,
    );
  }
  const checked = checkNutrients(input.per100g, {
    skipEnergy: isBuiltInPer100g(key, input.per100g, input.from),
  });
  if (!checked.ok) {
    throw new ValidationError(
      `Those nutrients don't add up: ${checked.problems.join("; ")}. Nothing was written.`,
    );
  }
  const per100g = checked.per100g;
  let each: NutritionBankEntry["each"];
  try {
    each = checkEach(input.each);
  } catch (error) {
    throw new ValidationError(
      `${(error as Error).message}. Nothing was written.`,
    );
  }
  return withWriteLock(
    ctx.contentDirectory,
    "conversions: nutrition set",
    async () => {
      await assertNoMergeInProgress(ctx.contentDirectory);
      const { entries, defaults } = await readNutritionBankToWrite(ctx);
      const old = entries.find((entry) => entry.key === key);
      const next: NutritionBankEntry = {
        key,
        name: input.name,
        per100g,
        ...(each ? { each } : {}),
        from: input.from as NutritionFrom,
        updatedAt: new Date().toISOString(),
      };
      if (old && sameEntry(old, next)) {
        return { entries, key, changed: false };
      }
      const builtIn = builtInNutritionOf(key);
      const written = [...entries.filter((entry) => entry.key !== key), next];
      const was = old?.per100g.kcal ?? builtIn?.per100g.kcal;
      await writeNutritionBank(
        ctx,
        written,
        defaults,
        old || builtIn
          ? `Update nutrition: ${key}, ${was} → ${kcalText(next.per100g.kcal)}`
          : `Add nutrition: ${key}, ${kcalText(next.per100g.kcal)}`,
      );
      return { entries: written, key, changed: true };
    },
  );
}

/**
 * Reset a key: the person's entry goes, and the built-in values (if any)
 * are back. One commit; `not_found` when the key has no entry.
 */
export async function resetNutrition(
  ctx: CurationContext,
  key: string,
): Promise<NutritionWriteResult> {
  return withWriteLock(
    ctx.contentDirectory,
    "conversions: nutrition reset",
    async () => {
      await assertNoMergeInProgress(ctx.contentDirectory);
      const { entries, defaults } = await readNutritionBankToWrite(ctx);
      const old = entries.find((entry) => entry.key === key);
      if (!old) throw new NotFoundError(`No nutrition of yours for "${key}".`);
      const written = entries.filter((entry) => entry.key !== key);
      const builtIn = builtInNutritionOf(key);
      await writeNutritionBank(
        ctx,
        written,
        defaults,
        builtIn
          ? `Reset nutrition: ${key}, back to the built-in ${kcalText(builtIn.per100g.kcal)}`
          : `Remove nutrition: ${key}`,
      );
      return { entries: written, key, changed: true };
    },
  );
}

// --- "plain names mean" (59a) ----------------------------------------------

/** One plain name as Settings › Conversions › Nutrition lists it: its kinds, the built-in one and the chosen one. */
export interface NutritionDefaultRow {
  /** The plain name: "butter". */
  name: string;
  label: string;
  /** The keys that follow the choice ("butter"; "egg", "egg yolk"…). */
  keys: string[];
  builtIn: string;
  /** The chosen option's id: the built-in one unless the person chose another. */
  chosen: string;
  options: { id: string; label: string; source?: string }[];
}

/** Every plain name, with the person's choice (`defaults`) over the built-in one. */
export function nutritionDefaultRows(
  defaults: Readonly<Record<string, string>> = {},
): NutritionDefaultRow[] {
  return PLAIN_NAMES.map((name) => ({
    name: name.id,
    label: name.label,
    keys: [...name.keys],
    builtIn: name.builtIn,
    chosen: chosenOption(name, defaults).option.id,
    options: name.options.map((option) => {
      const food =
        option.fdcId === undefined
          ? undefined
          : NUTRITION_SEED.foods[String(option.fdcId)];
      return {
        id: option.id,
        label: option.label,
        ...(food ? { source: `USDA: ${food.name}` } : {}),
      };
    }),
  }));
}

export const NutritionDefaultSchema = z.strictObject({
  name: z.string().trim().min(1).max(NUTRITION_NAME_MAX),
  option: z.string().trim().min(1).max(NUTRITION_NAME_MAX),
});

export interface NutritionDefaultResult {
  /** The choices that differ from the built-in, after the write. */
  defaults: Record<string, string>;
  /** The plain name set. */
  name: string;
  /** False when it already meant that: nothing written or committed. */
  changed: boolean;
}

/**
 * Choose what a plain name means (59a, Roger's a01): `{name: "butter",
 * option: "unsalted"}`. Checked against `PLAIN_NAMES` on the server; the
 * built-in option takes the choice out of the file. One commit —
 * "Nutrition: plain “butter” is unsalted (built in: salted)" — or none when
 * nothing moved. Under the write lock, as an entry's write is, and refused
 * on a bank file with a hand edit gone wrong.
 */
export async function setNutritionDefault(
  ctx: CurationContext,
  raw: unknown,
): Promise<NutritionDefaultResult> {
  const input = parseInput(NutritionDefaultSchema, raw);
  const name = plainNameById(input.name);
  if (!name) {
    throw new ValidationError(
      `"${input.name}" isn't a plain name the bank knows (${PLAIN_NAMES.map((each) => each.id).join(", ")}). Nothing was written.`,
    );
  }
  const option = plainOptionOf(name, input.option);
  if (!option) {
    throw new ValidationError(
      `Plain “${name.id}” can mean ${name.options.map((each) => each.id).join(", ")}, not "${input.option}". Nothing was written.`,
    );
  }
  return withWriteLock(
    ctx.contentDirectory,
    "conversions: nutrition default",
    async () => {
      await assertNoMergeInProgress(ctx.contentDirectory);
      const { entries, defaults } = await readNutritionBankToWrite(ctx);
      if (chosenOption(name, defaults).option.id === option.id) {
        return { defaults, name: name.id, changed: false };
      }
      const next = { ...defaults };
      if (option.id === name.builtIn) delete next[name.id];
      else next[name.id] = option.id;
      const builtIn = plainOptionOf(name, name.builtIn)!;
      await writeNutritionBank(
        ctx,
        entries,
        next,
        option.id === name.builtIn
          ? `Nutrition: plain “${name.id}” is ${option.label.toLowerCase()} again (built in)`
          : `Nutrition: plain “${name.id}” is ${option.label.toLowerCase()} (built in: ${builtIn.label.toLowerCase()})`,
      );
      return { defaults: next, name: name.id, changed: true };
    },
  );
}
