"use server";

/**
 * The edit page's "Add nutrition" (58b):
 *
 * - `nutritionPreviewAction` works the label out **on the server** from the
 *   form as it is, with the model's marked values laid over the bank (≈),
 *   so the USDA seed never ships to the browser; it also says what the
 *   bank lacks (step 1).
 * - "Ask the model for the missing" starts a `nutrition` job and hands its
 *   answers back through the bounded long-poll (`waitUnstored`); nothing is
 *   written — the panel marks each answer "≈ Model" until it is kept.
 * - "Save to the bank" is the one write: a kept answer into
 *   `conversions/nutrition.json`, one commit, only on that click (D12).
 */
import { z } from "zod";
import { authenticateUser } from "recipe-editor/controller/actions/shared";
import { corpusOf, startSpec } from "recipe-editor/controller/jobs/kinds";
import {
  keepUnstored,
  waitUnstored,
} from "recipe-editor/controller/jobs/unstored";
import { curationContextFor } from "recipe-editor/controller/apiContext";
import {
  readGramsBank,
  readNutritionBankChecked,
  setNutrition,
} from "recipe-editor/controller/curation/conversions";
import {
  taskModelLabelNow,
  taskModelProblem,
} from "recipe-editor/controller/llm/taskModel";
import { modelUsedWords } from "recipe-website-common/util/modelUsed";
import {
  NUTRITION_MAX_ASKS,
  NUTRITION_TEXT_MAX,
  type NutritionModelResult,
} from "recipe-editor/controller/llm/nutritionModel";
import { CurationError } from "recipe-editor/controller/curation/errors";
import { gramsTableOf } from "recipe-website-common/util/gramsBank";
import {
  checkEach,
  checkNutrients,
  nutritionTableOfBank,
} from "recipe-website-common/util/nutritionBank";
import { recipeNutrition } from "recipe-website-common/util/nutrition";
import { checkPageNutrition } from "recipe-website-common/util/pageNutrition";
import {
  missingNutritionOf,
  modelEntryOf,
  panelOf,
  withChoices,
  withModelValues,
  type ModelValues,
} from "recipe-website-common/util/nutritionPanel";
import type { Recipe } from "recipe-website-common/controller/types";
import type {
  NutritionAskOutcome,
  NutritionAskStart,
  NutritionPreview,
  NutritionSaved,
} from "recipe-website-common/components/Form/Ingredients/nutritionContext";

const LINE_MAX = 2000;

const ValuesSchema = z.object({
  ingredients: z
    .array(
      z.object({
        ingredient: z.string().max(LINE_MAX),
        type: z.string().max(40).optional(),
        /* 59a: a heading's set of alternatives (45e), so its lines are an option's. */
        choice: z.string().max(LINE_MAX).optional(),
      }),
    )
    .max(500),
  instructions: z.array(z.unknown()).max(500),
  recipeYield: z.string().max(LINE_MAX),
  tags: z.array(z.string().max(200)).max(200),
  drink: z.boolean(),
  /* The source page's label, checked by `checkPageNutrition`. */
  nutrition: z.unknown().optional(),
});

/* Shapes only: the values are checked by `checkNutrients` / `checkEach` when laid or saved. */
const ValuesOfSchema = z.object({
  key: z.string().min(1).max(NUTRITION_TEXT_MAX),
  per100g: z.record(z.string(), z.number()).optional(),
  each: z.record(z.string(), z.number()).optional(),
});

const PendingSchema = z.array(ValuesOfSchema).max(NUTRITION_MAX_ASKS * 2);

const AsksSchema = z
  .array(
    z.strictObject({
      key: z.string().min(1).max(NUTRITION_TEXT_MAX),
      /* Cut, not refused: the model reads at most NUTRITION_TEXT_MAX of it anyway. */
      text: z
        .string()
        .transform((text) => text.slice(0, NUTRITION_TEXT_MAX * 4)),
      lines: z.array(z.number().int().min(1).max(500)).max(500).optional(),
      need: z.enum(["nutrients", "each", "both"]),
      word: z.string().max(40).optional(),
      why: z.string().max(200).optional(),
    }),
  )
  .min(1)
  .max(NUTRITION_MAX_ASKS);

/** Marked values, checked again as the bank checks them: a bad one is dropped, never laid. */
function checkedValues(values: z.infer<typeof PendingSchema>): ModelValues[] {
  return values.flatMap((value) => {
    const per100g = value.per100g ? checkNutrients(value.per100g) : undefined;
    if (per100g && !per100g.ok) return [];
    let each: ModelValues["each"];
    try {
      each = checkEach(value.each);
    } catch {
      return [];
    }
    if (!per100g && !each) return [];
    return [
      {
        key: value.key,
        ...(per100g?.ok ? { per100g: per100g.per100g } : {}),
        ...(each ? { each } : {}),
      },
    ];
  });
}

function failure(error: unknown): string {
  return error instanceof CurationError || error instanceof Error
    ? error.message
    : String(error);
}

/** The label from the form's values, with marked values laid over the bank. */
export async function nutritionPreviewAction(
  values: unknown,
  pending: unknown,
): Promise<NutritionPreview> {
  const email = await authenticateUser();
  if (!email) return { message: "Sign in to work the label out." };
  const read = ValuesSchema.safeParse(values);
  const laid = PendingSchema.safeParse(pending ?? []);
  if (!read.success || !laid.success) {
    return { message: "The form's values can't be read." };
  }
  try {
    const ctx = curationContextFor(email);
    const [grams, bank] = await Promise.all([
      readGramsBank(ctx),
      readNutritionBankChecked(ctx),
    ]);
    const pageLabel = checkPageNutrition(read.data.nutrition);
    const recipe = {
      ingredients: read.data.ingredients.map((line) => ({
        ingredient: line.ingredient,
        ...(line.type === "heading" ? { type: "heading" as const } : {}),
        ...(line.type === "heading" && line.choice?.trim()
          ? { choice: line.choice.trim() }
          : {}),
      })),
      instructions: read.data.instructions as Recipe["instructions"],
      recipeYield: read.data.recipeYield.trim() || undefined,
      tags: read.data.tags,
      ...(read.data.drink ? { drink: {} } : {}),
      ...(pageLabel ? { nutrition: pageLabel } : {}),
    } as Pick<
      Recipe,
      | "ingredients"
      | "instructions"
      | "recipeYield"
      | "tags"
      | "drink"
      | "nutrition"
    >;
    const model = withModelValues(bank, checkedValues(laid.data));
    const tables = {
      grams: gramsTableOf(grams),
      nutrition: model.nutrition,
      pending: model.pending,
    };
    const result = recipeNutrition(recipe, tables);
    return {
      /* 59a: with each option's label, for Compare options. */
      ...(result.coverage.of > 0
        ? {
            label: withChoices(panelOf(recipe, result), recipe, tables, result),
          }
        : {}),
      missing: missingNutritionOf(recipe, result),
    };
  } catch (error) {
    return { message: failure(error) };
  }
}

/** Start asking; answers the job's id and who is asked, or why none started. */
export async function nutritionStartAction(
  slug: string,
  asks: unknown,
  claude?: boolean,
): Promise<NutritionAskStart> {
  const email = await authenticateUser();
  if (!email) return { message: "Sign in to ask the model." };
  if (typeof slug !== "string" || !slug) return { message: "No recipe." };
  const parsed = AsksSchema.safeParse(asks);
  if (!parsed.success) return { message: "Those ingredients can't be read." };
  /* 61b: Claude when asked for, else Settings' "AI model for other tasks"
   * — the job decides Auto at its start (`model.choose`). */
  const choice = claude ? ("claude" as const) : undefined;
  const problem = taskModelProblem("nutrition", choice);
  if (problem) return { message: `Nothing was asked: ${problem}.` };
  try {
    const { job, done } = await startSpec({
      kind: "nutrition",
      ...corpusOf(curationContextFor(email)),
      slug,
      asks: parsed.data.map((ask) => ({
        key: ask.key,
        text: ask.text,
        need: ask.need,
        ...(ask.word ? { word: ask.word } : {}),
      })),
      ...(choice ? { model: choice } : {}),
    });
    keepUnstored(job, done);
    return { job, model: await taskModelLabelNow("nutrition", choice) };
  } catch (error) {
    return { message: failure(error) };
  }
}

/** One wait for the answers (at most `UNSTORED_WAIT_MS`). */
export async function nutritionResultAction(
  job: string,
): Promise<NutritionAskOutcome> {
  if (!(await authenticateUser())) {
    return { message: "Sign in to ask the model." };
  }
  const answer =
    typeof job === "string"
      ? await waitUnstored<NutritionModelResult & { job: string }>(job)
      : ({ status: "missing" } as const);
  switch (answer.status) {
    case "missing":
      return {
        message: "That ask is not running in this editor any more — ask again.",
      };
    case "pending":
      return { pending: true };
    case "done": {
      const { answers, model, warnings, modelUsed } = answer.value;
      return {
        answers,
        warnings,
        ...(model ? { model } : {}),
        ...(modelUsed ? { readWith: modelUsedWords(modelUsed) } : {}),
      };
    }
    default:
      return { message: failure(answer.error) };
  }
}

/**
 * "Save to the bank": one kept answer, one commit. A piece's weight alone
 * is saved with the bank's own nutrients under it, and the bank's other
 * piece weights kept.
 */
export async function saveNutritionToBankAction(
  input: unknown,
): Promise<NutritionSaved> {
  const email = await authenticateUser();
  if (!email) return { message: "Sign in to change the bank." };
  const parsed = ValuesOfSchema.safeParse(input);
  if (!parsed.success) return { message: "That entry can't be read." };
  try {
    const ctx = curationContextFor(email);
    const table = nutritionTableOfBank(await readNutritionBankChecked(ctx));
    const entry = modelEntryOf(table, parsed.data as unknown as ModelValues);
    if (!entry) {
      return {
        message: `The bank has no nutrients for ${parsed.data.key} to weigh a piece of: keep its nutrients first.`,
      };
    }
    const result = await setNutrition(ctx, {
      name: entry.name,
      per100g: entry.per100g,
      ...(entry.each ? { each: entry.each } : {}),
      from: entry.from,
    });
    const saved = result.entries.find((each) => each.key === result.key);
    const pieces = Object.entries(parsed.data.each ?? {})
      .map(([word, grams]) => `one ${word} ${grams} g`)
      .join(", ");
    return {
      key: result.key,
      said: `${result.key}, ${saved?.per100g.kcal ?? entry.per100g.kcal} kcal per 100 g${pieces ? `; ${pieces}` : ""}`,
    };
  } catch (error) {
    return { message: failure(error) };
  }
}
