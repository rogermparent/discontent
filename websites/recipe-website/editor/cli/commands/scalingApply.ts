/**
 * `recipes scaling-apply <corrections.json> [--apply] [--slug s …]` (scale
 * tags): store a reviewed list of scaling-tag corrections, a recipe at a time,
 * through the same write `recipes update` makes.
 *
 * The file is `{recipes: [{slug, changes: [{field, index, sub?, now,
 * proposed}]}]}`: each change names one stored line by where it is and what
 * it says now (`now`, the stored text with its `<Multiplyable … />` tags), and
 * the text to store instead (`proposed`). Lines it can find:
 *
 * - `field: "ingredients"`, `index`: an ingredient line's text;
 * - `field: "recipeYield"`: the recipe's yield;
 * - `field: "instructions"`, `index`, `sub: "step group yield"`: a step
 *   group's own yield (an option's "8 bagels").
 *
 * A line is changed only while it still reads `now`; one that reads
 * `proposed` already is left alone, and one that reads anything else was
 * edited since the review and is skipped and listed. Nothing else in a
 * recipe changes: the patch carries the recipe's own lines back with only
 * those replaced.
 *
 * Without `--apply` it is a dry run: every recipe's patch is checked as
 * `update --dry-run` checks one, and nothing is written. With `--apply`, one
 * update (one commit) per recipe that has a line to change.
 */
import { UsageError } from "../../controller/curation/errors";
import type { CuratorBackend } from "../backend/types";
import { readFile } from "node:fs/promises";
import { booleanOption, stringListOption, type CommandDef } from "./types";

export interface ScalingCorrection {
  field: "ingredients" | "recipeYield" | "instructions";
  index?: number;
  sub?: string;
  now: string;
  proposed: string;
}

export interface ScalingCorrectionFile {
  recipes: { slug: string; name?: string; changes: ScalingCorrection[] }[];
}

export interface ScalingApplySkip {
  /** "ingredient 3", "yield", "step group 2 yield". */
  where: string;
  why: string;
}

export interface ScalingApplyRecipe {
  slug: string;
  /** `changed`: written (or, in a dry run, would be); `unchanged`: nothing left to change. */
  outcome: "changed" | "unchanged" | "missing" | "failed";
  /** Lines replaced (or, in a dry run, that would be). */
  lines: number;
  /** Lines that already read as proposed. */
  already: number;
  skipped: ScalingApplySkip[];
  error?: string;
}

export interface ScalingApplyResult {
  applied: boolean;
  recipes: ScalingApplyRecipe[];
  totals: {
    recipes: number;
    changed: number;
    lines: number;
    already: number;
    skipped: number;
    missing: number;
    failed: number;
  };
}

function fail(message: string): never {
  throw new UsageError(`scaling-apply: ${message}`);
}

/** The file, checked for the shape this reads; anything else is refused whole. */
export function parseCorrections(raw: unknown): ScalingCorrectionFile {
  const recipes = (raw as { recipes?: unknown } | null)?.recipes;
  if (!Array.isArray(recipes)) fail("the file has no `recipes` list.");
  const seen = new Set<string>();
  return {
    recipes: recipes.map((entry, i) => {
      const { slug, name, changes } = (entry ?? {}) as Record<string, unknown>;
      if (typeof slug !== "string" || !slug)
        fail(`recipe ${i + 1} has no slug.`);
      if (seen.has(slug)) fail(`"${slug}" is listed twice.`);
      seen.add(slug);
      if (!Array.isArray(changes)) fail(`"${slug}" has no \`changes\` list.`);
      return {
        slug,
        ...(typeof name === "string" ? { name } : {}),
        changes: changes.map((change, j) => {
          const c = (change ?? {}) as Record<string, unknown>;
          const where = `"${slug}" change ${j + 1}`;
          if (
            c.field !== "ingredients" &&
            c.field !== "recipeYield" &&
            c.field !== "instructions"
          ) {
            fail(`${where} names no field this can change.`);
          }
          if (typeof c.now !== "string" || typeof c.proposed !== "string") {
            fail(`${where} needs \`now\` and \`proposed\` text.`);
          }
          if (
            c.field !== "recipeYield" &&
            !(Number.isInteger(c.index) && (c.index as number) >= 0)
          ) {
            fail(`${where} needs a line \`index\`.`);
          }
          if (c.field === "instructions" && c.sub !== "step group yield") {
            fail(
              `${where}: only a step group's yield can be changed in the steps.`,
            );
          }
          return {
            field: c.field,
            ...(c.field !== "recipeYield" ? { index: c.index as number } : {}),
            ...(typeof c.sub === "string" ? { sub: c.sub } : {}),
            now: c.now,
            proposed: c.proposed,
          } as ScalingCorrection;
        }),
      };
    }),
  };
}

function whereOf(change: ScalingCorrection): string {
  if (change.field === "recipeYield") return "yield";
  if (change.field === "ingredients") return `ingredient ${change.index! + 1}`;
  return `step group ${change.index! + 1} yield`;
}

type Line = { get(): unknown; set(text: string): void };

/**
 * The stored line a change names, read from and written to the patch being
 * built (`patch.ingredients` / `patch.instructions` are copies of the
 * recipe's, made on first use).
 */
function lineFor(
  recipe: Record<string, unknown>,
  patch: Record<string, unknown>,
  change: ScalingCorrection,
): Line | undefined {
  if (change.field === "recipeYield") {
    return {
      get: () => patch.recipeYield ?? recipe.recipeYield,
      set: (text) => (patch.recipeYield = text),
    };
  }
  const list = (patch[change.field] ??= structuredClone(
    Array.isArray(recipe[change.field]) ? recipe[change.field] : [],
  )) as unknown[];
  const entry = list[change.index!];
  if (change.field === "ingredients") {
    if (typeof entry === "string") {
      return {
        get: () => list[change.index!],
        set: (text) => (list[change.index!] = { ingredient: text }),
      };
    }
    if (entry && typeof entry === "object" && "ingredient" in entry) {
      const line = entry as { ingredient: unknown };
      return {
        get: () => line.ingredient,
        set: (text) => (line.ingredient = text),
      };
    }
    return undefined;
  }
  if (
    entry &&
    typeof entry === "object" &&
    Array.isArray((entry as { instructions?: unknown }).instructions)
  ) {
    const group = entry as { recipeYield?: unknown };
    return {
      get: () => group.recipeYield,
      set: (text) => (group.recipeYield = text),
    };
  }
  return undefined;
}

/** Stored ingredient lines as a write takes them: objects, so no line is re-read and re-tagged. */
function asWrittenIngredients(lines: unknown[]): unknown[] {
  return lines.map((line) =>
    typeof line === "string" ? { ingredient: line } : line,
  );
}

export async function scalingApply(
  backend: CuratorBackend,
  file: ScalingCorrectionFile,
  { apply = false, slugs }: { apply?: boolean; slugs?: readonly string[] } = {},
): Promise<ScalingApplyResult> {
  const only = slugs?.length ? new Set(slugs) : undefined;
  if (only) {
    const listed = new Set(file.recipes.map((r) => r.slug));
    const absent = [...only].filter((slug) => !listed.has(slug));
    if (absent.length) fail(`not in the file: ${absent.join(", ")}.`);
  }
  const rows: ScalingApplyRecipe[] = [];
  for (const entry of file.recipes) {
    if (only && !only.has(entry.slug)) continue;
    const row: ScalingApplyRecipe = {
      slug: entry.slug,
      outcome: "unchanged",
      lines: 0,
      already: 0,
      skipped: [],
    };
    rows.push(row);
    let recipe: Record<string, unknown>;
    try {
      recipe = (await backend.getRecipe(entry.slug))
        .recipe as unknown as Record<string, unknown>;
    } catch (error) {
      row.outcome = "missing";
      row.error = error instanceof Error ? error.message : String(error);
      continue;
    }
    const patch: Record<string, unknown> = {};
    for (const change of entry.changes) {
      const line = lineFor(recipe, patch, change);
      const where = whereOf(change);
      if (!line) {
        row.skipped.push({ where, why: "no such line now" });
        continue;
      }
      const stored = line.get();
      if (stored === change.proposed) row.already++;
      else if (stored === change.now) {
        line.set(change.proposed);
        row.lines++;
      } else {
        row.skipped.push({
          where,
          why:
            typeof stored === "string"
              ? `edited since the review: now "${stored}"`
              : "no text there now",
        });
      }
    }
    if (row.lines === 0) continue;
    /* Only the fields a line changed in; the copies made to look are dropped. */
    const write: Record<string, unknown> = {};
    for (const change of entry.changes)
      write[change.field] = patch[change.field];
    if (write.ingredients) {
      write.ingredients = asWrittenIngredients(write.ingredients as unknown[]);
    }
    try {
      await backend.updateRecipe(entry.slug, write, { dryRun: !apply });
      row.outcome = "changed";
    } catch (error) {
      row.outcome = "failed";
      row.error = error instanceof Error ? error.message : String(error);
    }
  }
  const sum = (pick: (row: ScalingApplyRecipe) => number) =>
    rows.reduce((total, row) => total + pick(row), 0);
  const count = (outcome: ScalingApplyRecipe["outcome"]) =>
    rows.filter((row) => row.outcome === outcome).length;
  return {
    applied: apply,
    recipes: rows,
    totals: {
      recipes: rows.length,
      changed: count("changed"),
      lines: sum((row) => (row.outcome === "changed" ? row.lines : 0)),
      already: sum((row) => row.already),
      skipped: sum((row) => row.skipped.length),
      missing: count("missing"),
      failed: count("failed"),
    },
  };
}

export const scalingApplyCommand: CommandDef<ScalingApplyResult> = {
  name: "scaling-apply",
  usage:
    "recipes scaling-apply <corrections.json> [--apply] [--slug s …]\n" +
    "  Store reviewed scaling-tag corrections: {recipes: [{slug, changes: [{field,\n" +
    "  index, sub?, now, proposed}]}]}. A line changes only while it still reads\n" +
    "  `now`; one edited since is skipped and listed. Without --apply, a dry run:\n" +
    "  each recipe's write is checked and nothing is stored. With --apply, one\n" +
    "  update (one commit) per recipe. --json: {applied, totals, recipes: [{slug,\n" +
    "  outcome, lines, already, skipped: [{where, why}], error?}]}.",
  options: {
    apply: { type: "boolean" },
    slug: { type: "string", multiple: true },
  },
  write: true,
  async run({ backend, positionals, options }) {
    const path = positionals[0];
    if (!path)
      throw new UsageError("scaling-apply needs the corrections file.");
    let raw: unknown;
    try {
      raw = JSON.parse(await readFile(path, "utf8"));
    } catch (error) {
      throw new UsageError(
        `scaling-apply: can't read ${path}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    return scalingApply(backend, parseCorrections(raw), {
      apply: booleanOption(options, "apply"),
      slugs: stringListOption(options, "slug"),
    });
  },
  format(result) {
    const t = result.totals;
    const lines = [
      result.applied
        ? `Stored ${t.lines} line${t.lines === 1 ? "" : "s"} in ${t.changed} recipe${t.changed === 1 ? "" : "s"}.`
        : `Dry run: ${t.lines} line${t.lines === 1 ? "" : "s"} in ${t.changed} recipe${t.changed === 1 ? "" : "s"} would change. Nothing was stored; add --apply to store them.`,
      `  already as proposed ${t.already}, skipped ${t.skipped}, missing recipes ${t.missing}, failed ${t.failed}`,
    ];
    for (const row of result.recipes) {
      if (row.outcome === "missing" || row.outcome === "failed") {
        lines.push(`${row.slug}: ${row.outcome}: ${row.error}`);
      }
      for (const skip of row.skipped) {
        lines.push(`${row.slug}, ${skip.where}: skipped, ${skip.why}`);
      }
    }
    return lines.join("\n");
  },
  exitCode(result) {
    return result.totals.failed > 0 ? 1 : 0;
  },
};

export default scalingApplyCommand;
