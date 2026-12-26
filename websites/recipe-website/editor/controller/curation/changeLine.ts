/**
 * One line of a recipe changed on its own (`common/util/changeLine.ts` has
 * the rules): read, checked and written under one write lock, so a change
 * never lands on a line that another save has since replaced. One commit
 * each, with nothing else in it, so the recipe's history can put it back.
 */
import { readContentFileOrNull } from "@discontent/cms/content/readContentFile";
import { updateContent } from "@discontent/cms/content/updateContent";
import { withWriteLock } from "@discontent/cms/git/writeLock";
import { recipeContentConfig } from "recipe-website-common/controller/recipeContentConfig";
import type {
  Recipe,
  RecipeEntryKey,
  RecipeEntryValue,
} from "recipe-website-common/controller/types";
import {
  changeLine,
  LINE_TEXT_MAX,
  type LineProblem,
} from "recipe-website-common/util/changeLine";
import { z } from "zod";
import { batchOptions, collectBatch, type CurationContext } from "./context";
import { NotFoundError, ValidationError } from "./errors";
import { IngredientFillSchema, parseInput } from "./schema";

const Place = z.number().int().min(0).max(10_000);

export const LineChangeSchema = z.strictObject({
  place: z.discriminatedUnion("part", [
    z.strictObject({ part: z.literal("ingredient"), index: Place }),
    z.strictObject({ part: z.literal("step"), entry: Place, step: Place }),
  ]),
  was: z.string().max(20_000),
  text: z.string().max(20_000),
  exact: z.boolean().optional(),
  fills: z.array(IngredientFillSchema).max(20).optional(),
});

/** What was written; `was` and `wasFills`, sent back `exact`, undo it. */
export interface LineWritten {
  slug: string;
  place: z.infer<typeof LineChangeSchema>["place"];
  was: string;
  text: string;
  wasFills?: { name: string; words: string }[];
  lostFills: string[];
  lostSteps: number[];
  /** The words were the same: no commit. */
  same: boolean;
}

const PROBLEMS: Record<Exclude<LineProblem, "changed">, string> = {
  empty: "Type something first. To take a line out, use Edit.",
  long: `That's too long for one line (${LINE_TEXT_MAX.ingredient} characters, or ${LINE_TEXT_MAX.step} for a step).`,
  heading: "That reads as a heading, not an ingredient. To add one, use Edit.",
};

export const LINE_CHANGED =
  "This line was changed since the page was opened, so nothing was saved. Reload to see it as it is now.";

/** Write one line's change; `"changed"` when the line is another by now. */
export async function writeLineChange(
  ctx: CurationContext,
  slug: string,
  rawChange: unknown,
): Promise<LineWritten | "changed"> {
  const change = parseInput(LineChangeSchema, rawChange);
  return withWriteLock(ctx.contentDirectory, `change a line ${slug}`, () =>
    writeLocked(ctx, slug, change),
  );
}

async function writeLocked(
  ctx: CurationContext,
  slug: string,
  change: z.infer<typeof LineChangeSchema>,
): Promise<LineWritten | "changed"> {
  const current = await readContentFileOrNull<
    Recipe,
    RecipeEntryValue,
    RecipeEntryKey
  >({
    config: recipeContentConfig,
    slug,
    contentDirectory: ctx.contentDirectory,
  });
  if (!current) throw new NotFoundError(`No recipe at slug "${slug}"`, slug);
  const answer = changeLine(current, change);
  if (!answer.ok) {
    if (answer.problem === "changed") return "changed";
    throw new ValidationError(PROBLEMS[answer.problem]);
  }
  const { ok: _ok, recipe, ...written } = answer;
  void _ok;
  if (answer.same) return { slug, ...written };
  const result = await updateContent<Recipe, RecipeEntryValue, RecipeEntryKey>({
    config: recipeContentConfig,
    slug,
    currentSlug: slug,
    currentIndexKey: [current.date, slug],
    data: recipe,
    contentDirectory: ctx.contentDirectory,
    author: ctx.author,
    commitMessage: `Change ${change.place.part === "step" ? "a step" : "an ingredient"}: ${slug}`,
    ...batchOptions(ctx),
  });
  collectBatch(ctx, result);
  ctx.onWrite?.({
    contentType: recipeContentConfig.contentType,
    kind: "update",
    result,
    slug,
  });
  return { slug, ...written };
}
