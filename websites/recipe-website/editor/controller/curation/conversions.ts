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
 * click (D12). What plain names mean (59a, `setNutritionDefault`) and a
 * kind's own weights (60c, `setNutritionKindWeights`) are the same file,
 * one commit each.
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
  densityOf,
  gramsKeyOf,
  gramsTableOf,
  readGramsBankText,
  type GramsBankEntry,
  type GramsBankRead,
  type GramsDensity,
  type GramsTable,
} from "recipe-website-common/util/gramsBank";
import {
  NUTRITION_BANK_FILE,
  NUTRITION_NAME_MAX,
  builtInNutritionOf,
  checkEach,
  checkKindWeights,
  checkNutrients,
  isBuiltInPer100g,
  kindKeysOf,
  kindPieceWords,
  kindTakesCup,
  kindText,
  kindWeightKey,
  kindWeightsBuiltIn,
  usdaKindWeights,
  readNutritionBankText,
  type KindWeights,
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
  type PlainName,
  type PlainNameOption,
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
 * Called under the write lock. The plain-name choices (59a) and the kinds'
 * weights (60c) go with every write, so an entry's write keeps them and a
 * choice's or a weight's keeps the rest; no `defaults` or `weights` is
 * written when there are none (an old file stays as it was shaped).
 */
async function writeNutritionBank(
  ctx: CurationContext,
  bank: {
    entries: readonly NutritionBankEntry[];
    defaults: Readonly<Record<string, string>>;
    weights?: Readonly<Record<string, KindWeights>>;
  },
  message: string,
): Promise<void> {
  const byKey = <T>(record: Readonly<Record<string, T>>) =>
    Object.fromEntries(
      Object.entries(record).sort(([a], [b]) => a.localeCompare(b)),
    );
  const sorted = [...bank.entries].sort((a, b) => a.key.localeCompare(b.key));
  const choices = byKey(bank.defaults);
  const weights = byKey(bank.weights ?? {});
  await writeFileAtomic(
    nutritionBankPath(ctx.contentDirectory),
    `${JSON.stringify(
      {
        entries: sorted,
        ...(Object.keys(choices).length ? { defaults: choices } : {}),
        ...(Object.keys(weights).length ? { weights } : {}),
      },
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
      const read = await readNutritionBankToWrite(ctx);
      const entries = read.entries;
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
        { ...read, entries: written },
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
      const read = await readNutritionBankToWrite(ctx);
      const old = read.entries.find((entry) => entry.key === key);
      if (!old) throw new NotFoundError(`No nutrition of yours for "${key}".`);
      const written = read.entries.filter((entry) => entry.key !== key);
      const builtIn = builtInNutritionOf(key);
      await writeNutritionBank(
        ctx,
        { ...read, entries: written },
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
  /** 60c: each kind's weights — today's and the person's — for the Weights disclosure. */
  kinds: NutritionKindRow[];
}

/** 60c: one kind's weights as Settings lists them. */
export interface NutritionKindRow {
  /** The kind's id: "with skin". */
  id: string;
  label: string;
  /** One piece by word ("breast"; a size for eggs): today's weight (59a Da2) and the person's, if set. */
  pieces: { word: string; today?: number; yours?: number; usda?: true }[];
  /** A cup: what a plain line's cup weighs today and the person's, if set; absent for a size (eggs). */
  cup?: { today?: number; yours?: number; usda?: number };
  /**
   * 65d: where USDA's own weights for this kind come from, when it has
   * some (`KIND_WEIGHTS_USDA`) — the pieces marked `usda` and the cup's
   * `usda` grams are built in from it, and a weight of yours overrides
   * them.
   */
  usda?: string;
}

/**
 * What a cup of a kind weighs today, as a line is weighed: a kind with
 * keys of its own (`kindKeysOf`: "skim milk") by its own key — the grams
 * bank's cup first, else its USDA row's ("1 cup skim milk" is 245 g, not
 * plain milk's 227 g) — preferring the key that says the kind as a
 * sentence does, then the shortest; else the plain name's grams-bank cup,
 * else the kind's built-in one. The 60c review's fix.
 */
function kindCupToday(
  name: PlainName,
  option: PlainNameOption,
  grams: GramsTable | undefined,
  plainCup: number | undefined,
  builtInCup: number | undefined,
): number | undefined {
  const said = kindText(name, option);
  const keys = [...kindKeysOf(name, option)].sort(
    (a, b) =>
      Number(b === said) - Number(a === said) ||
      a.length - b.length ||
      a.localeCompare(b),
  );
  for (const key of keys) {
    const cup =
      (grams ? densityOf(grams, key)?.gramsPerCup : undefined) ??
      builtInNutritionOf(key)?.cup;
    if (cup !== undefined) return cup;
  }
  return plainCup ?? builtInCup;
}

/**
 * Every plain name, with the person's choice (`defaults`) over the built-in
 * one, and each kind's weights (60c) — today's from the seed (a cup as a
 * line of the kind is weighed: `kindCupToday`) and the person's from
 * `weights`.
 */
export function nutritionDefaultRows(
  defaults: Readonly<Record<string, string>> = {},
  weights: Readonly<Record<string, KindWeights>> = {},
  grams?: GramsTable,
): NutritionDefaultRow[] {
  return PLAIN_NAMES.map((name) => {
    const density = grams ? densityOf(grams, name.id) : undefined;
    return {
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
      kinds: name.options.map((option) => {
        const today = kindWeightsBuiltIn(name, option);
        const usda = usdaKindWeights(name.id, option.id);
        const yours = Object.hasOwn(weights, kindWeightKey(name.id, option.id))
          ? weights[kindWeightKey(name.id, option.id)]
          : undefined;
        const cupToday = kindCupToday(
          name,
          option,
          grams,
          density?.gramsPerCup,
          today.cup,
        );
        return {
          id: option.id,
          label: option.label,
          pieces: kindPieceWords(name, option).map((word) => ({
            word,
            ...(today.each?.[word] !== undefined
              ? { today: today.each[word] }
              : {}),
            ...(yours?.each?.[word] !== undefined
              ? { yours: yours.each[word] }
              : {}),
            ...(usda?.each?.[word] !== undefined
              ? { usda: true as const }
              : {}),
          })),
          ...(kindTakesCup(option)
            ? {
                cup: {
                  ...(cupToday !== undefined ? { today: cupToday } : {}),
                  ...(yours?.cup !== undefined ? { yours: yours.cup } : {}),
                  ...(usda?.cup !== undefined ? { usda: usda.cup } : {}),
                },
              }
            : {}),
          ...(usda ? { usda: usda.usda } : {}),
        };
      }),
    };
  });
}

/**
 * Settings' plain-name rows as the bank now is: its choices and kinds'
 * weights, a cup's weight today from the grams bank (yours over King
 * Arthur's). A hand edit gone wrong reads as its good parts.
 */
export async function readNutritionDefaultRows(
  ctx: CurationContext,
): Promise<NutritionDefaultRow[]> {
  const [bank, grams] = await Promise.all([
    readNutritionBankChecked(ctx),
    readGramsBankChecked(ctx),
  ]);
  return nutritionDefaultRows(
    bank.defaults,
    bank.weights,
    gramsTableOf(grams.entries),
  );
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
      const read = await readNutritionBankToWrite(ctx);
      const defaults = read.defaults;
      if (chosenOption(name, defaults).option.id === option.id) {
        return { defaults, name: name.id, changed: false };
      }
      const next = { ...defaults };
      if (option.id === name.builtIn) delete next[name.id];
      else next[name.id] = option.id;
      const builtIn = plainOptionOf(name, name.builtIn)!;
      await writeNutritionBank(
        ctx,
        { ...read, defaults: next },
        option.id === name.builtIn
          ? `Nutrition: plain “${name.id}” is ${option.label.toLowerCase()} again (built in)`
          : `Nutrition: plain “${name.id}” is ${option.label.toLowerCase()} (built in: ${builtIn.label.toLowerCase()})`,
      );
      return { defaults: next, name: name.id, changed: true };
    },
  );
}

// --- a kind's own weights (60c) ----------------------------------------------

export const NutritionKindWeightsSchema = z.strictObject({
  name: z.string().trim().min(1).max(NUTRITION_NAME_MAX),
  option: z.string().trim().min(1).max(NUTRITION_NAME_MAX),
  /* Shape only here: the words and bounds are checked by `checkKindWeights`. */
  each: z.record(z.string(), z.unknown()).optional(),
  cup: z.unknown().optional(),
});

export interface NutritionKindWeightsResult {
  /** Every kind's weights the person set, after the write. */
  weights: Record<string, KindWeights>;
  /** The kind set: "chicken breast/with skin". */
  key: string;
  /** False when it already weighed that: nothing written or committed. */
  changed: boolean;
}

/** Equal weights, whatever order their words came in. */
const sameWeights = (a: KindWeights | undefined, b: KindWeights) => {
  const text = (weights: KindWeights | undefined) =>
    JSON.stringify([
      Object.entries(weights?.each ?? {}).sort(([x], [y]) =>
        x.localeCompare(y),
      ),
      weights?.cup ?? null,
    ]);
  return text(a) === text(b);
};

/** "200 g a breast, 250 g a cup"; a size's "46 g each". */
function weightsText(option: { size?: string }, weights: KindWeights): string {
  return [
    ...Object.entries(weights.each ?? {}).map(([word, grams]) =>
      option.size ? `${grams} g each` : `${grams} g a ${word}`,
    ),
    ...(weights.cup !== undefined ? [`${weights.cup} g a cup`] : []),
  ].join(", ");
}

/**
 * Set what one of a plain name's kinds weighs (60c, Roger's a03: "we
 * should probably allow for overriding weights with variants"): `{name:
 * "chicken breast", option: "with skin", each: {breast: 200}, cup?}`.
 * What is given replaces the kind's weights; nothing given clears them
 * (the built-in weights again, 59a Da2). Checked on the server against
 * `PLAIN_NAMES` and the bank's bounds (`checkKindWeights`): a piece by a
 * word the kind is weighed by, 0–10 kg; a cup 1–1,000 g; no cup on a size.
 * One commit — "Nutrition: with skin chicken breast weighs 200 g a breast
 * (yours)" — or none when nothing moved. Under the write lock, and refused
 * on a bank file with a hand edit gone wrong.
 */
export async function setNutritionKindWeights(
  ctx: CurationContext,
  raw: unknown,
): Promise<NutritionKindWeightsResult> {
  const input = parseInput(NutritionKindWeightsSchema, raw);
  const name = plainNameById(input.name);
  if (!name) {
    throw new ValidationError(
      `"${input.name}" isn't a plain name the bank knows (${PLAIN_NAMES.map((each) => each.id).join(", ")}). Nothing was written.`,
    );
  }
  const option = plainOptionOf(name, input.option);
  if (!option) {
    throw new ValidationError(
      `Plain “${name.id}” has the kinds ${name.options.map((each) => each.id).join(", ")}, not "${input.option}". Nothing was written.`,
    );
  }
  let checked: KindWeights;
  try {
    checked = checkKindWeights(name, option, {
      ...(input.each !== undefined ? { each: input.each } : {}),
      ...(input.cup !== undefined ? { cup: input.cup } : {}),
    });
  } catch (error) {
    throw new ValidationError(
      `${(error as Error).message}. Nothing was written.`,
    );
  }
  const key = kindWeightKey(name.id, option.id);
  const clear = !checked.each && checked.cup === undefined;
  return withWriteLock(
    ctx.contentDirectory,
    "conversions: nutrition weights",
    async () => {
      await assertNoMergeInProgress(ctx.contentDirectory);
      const read = await readNutritionBankToWrite(ctx);
      const weights = { ...(read.weights ?? {}) };
      const old = Object.hasOwn(weights, key) ? weights[key] : undefined;
      if (clear ? !old : sameWeights(old, checked)) {
        return { weights, key, changed: false };
      }
      if (clear) delete weights[key];
      else weights[key] = checked;
      await writeNutritionBank(
        ctx,
        { ...read, weights },
        clear
          ? `Nutrition: ${kindText(name, option)} weighs as built in again`
          : `Nutrition: ${kindText(name, option)} weighs ${weightsText(option, checked)} (yours)`,
      );
      return { weights, key, changed: true };
    },
  );
}
