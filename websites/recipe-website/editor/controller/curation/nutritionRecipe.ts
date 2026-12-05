/**
 * `recipes nutrition <slug> [--model]` and `POST /api/recipe/<slug>/nutrition`
 * (58b): a stored recipe's nutrition label, worked out as the recipe page
 * works it (58a's `recipeNutrition` over the grams bank and the nutrition
 * bank), with its coverage, and what the bank lacks for the rest.
 *
 * **Nothing is written here, ever.** With `model` the model is asked about
 * the missing ingredients (the `nutrition` job, one ingredient at a time),
 * and its checked answers come back as `suggested`, with the label as it
 * would read with them laid in (≈). Keeping one is the edit page's "Add
 * nutrition": Keep, then "Save to the bank" (D12: no bank write without a
 * click). The HTTP route asks for a write token for `model` all the same:
 * it spends a model's time, or Claude's money. No MCP tool calls this
 * (59 / 45 stay).
 */
import { recipeNutrition } from "recipe-website-common/util/nutrition";
import {
  missingNutritionOf,
  panelOf,
  withModelValues,
  type NutritionAsk,
  type NutritionLeft,
} from "recipe-website-common/util/nutritionPanel";
import type { NutritionPanelData } from "recipe-website-common/util/nutritionLabel";
import { nutritionTableOfBank } from "recipe-website-common/util/nutritionBank";
import { gramsTableOf } from "recipe-website-common/util/gramsBank";
import type {
  NutritionModelAnswer,
  NutritionModelAsk,
  NutritionModelResult,
} from "../llm/nutritionModel";
import type { ModelUsed } from "recipe-website-common/util/modelUsed";
import type { ModelChoice } from "../llm/modelChoice";
import type { CurationContext } from "./context";
import { readGramsBankChecked, readNutritionBankChecked } from "./conversions";
import { getRecipe } from "./recipes";

export interface NutritionRecipeOptions {
  /**
   * Ask the model about what the bank lacks: suggested, never written.
   * 61b: `auto`, `local` or `claude` asks with that choice (the CLI's
   * `--with`, the route's `model`); `true`, Settings' default.
   */
  model?: boolean | ModelChoice;
}

/** Who the model step asks, and its job (tests: a stand-in, never a real model). */
export type NutritionModelAskFn = (
  asks: NutritionModelAsk[],
) => Promise<NutritionModelResult & { job?: string }>;

export interface NutritionRecipeSeams {
  /** In place of the `nutrition` job on `editModelFor`'s model. */
  askModel?: NutritionModelAskFn;
}

export interface NutritionRecipeResult {
  slug: string;
  name: string;
  /** The label from the bank as it is. */
  label: NutritionPanelData;
  /** What the model could be asked for: a key's nutrients, a piece's weight. */
  missing: NutritionAsk[];
  /** Lines nothing here can count, and why. */
  left: NutritionLeft[];
  /** The model's checked answers (`model`): suggestions only, never written. */
  suggested: NutritionModelAnswer[];
  /** The label with the suggestions laid in, marked ≈ (`model`, when any landed). */
  withSuggested?: NutritionPanelData;
  /** Always false: this seat never writes. */
  written: false;
  /** Who the model step asked. */
  model?: string;
  /** 61b: which model the job chose, and why. */
  modelUsed?: ModelUsed;
  /** The model step's job. */
  job?: string;
  warnings: string[];
}

export async function nutritionForRecipe(
  ctx: CurationContext,
  slug: string,
  options: NutritionRecipeOptions = {},
  seams: NutritionRecipeSeams = {},
): Promise<NutritionRecipeResult> {
  const { recipe } = await getRecipe(ctx, slug);
  const grams = await readGramsBankChecked(ctx);
  const bank = await readNutritionBankChecked(ctx);
  const warnings: string[] = [];
  if (grams.problem) {
    warnings.push(`The gram bank: ${grams.problem}; the rest of it was read.`);
  }
  if (bank.problem) {
    warnings.push(
      `The nutrition bank: ${bank.problem}; the rest of it was read.`,
    );
  }
  const gramsTable = gramsTableOf(grams.entries);
  const result = recipeNutrition(recipe, {
    grams: gramsTable,
    nutrition: nutritionTableOfBank(bank),
  });
  const missing = missingNutritionOf(recipe, result);
  const base = {
    slug,
    name: recipe.name,
    label: panelOf(recipe, result),
    missing: missing.asks,
    left: missing.left,
    written: false as const,
  };
  if (!options.model || missing.asks.length === 0) {
    if (options.model) warnings.push("Nothing to ask: the bank has it all.");
    return { ...base, suggested: [], warnings };
  }
  const asks: NutritionModelAsk[] = missing.asks.map((ask) => ({
    key: ask.key,
    text: ask.text,
    need: ask.need,
    ...(ask.word ? { word: ask.word } : {}),
  }));
  const answer = seams.askModel
    ? await seams.askModel(asks)
    : await askTheModel(
        ctx,
        slug,
        asks,
        typeof options.model === "string" ? options.model : undefined,
      );
  if ("problem" in answer) {
    warnings.push(`The model wasn't asked: ${answer.problem}.`);
    return { ...base, suggested: [], warnings };
  }
  warnings.push(...answer.warnings);
  const landed = answer.answers.filter((each) => each.per100g || each.each);
  let withSuggested: NutritionPanelData | undefined;
  if (landed.length) {
    const laid = withModelValues(bank, landed);
    withSuggested = panelOf(
      recipe,
      recipeNutrition(recipe, {
        grams: gramsTable,
        nutrition: laid.nutrition,
        pending: laid.pending,
      }),
    );
    warnings.push(
      `The model's values for ${landed.length} ingredient${landed.length === 1 ? " are" : "s are"} suggestions only: nothing is written here. Keep them on the edit page (Add nutrition), then Save to the bank.`,
    );
  }
  return {
    ...base,
    suggested: answer.answers,
    ...(withSuggested ? { withSuggested } : {}),
    ...(answer.model ? { model: answer.model } : {}),
    ...(answer.modelUsed ? { modelUsed: answer.modelUsed } : {}),
    ...(answer.job ? { job: answer.job } : {}),
    warnings,
  };
}

/**
 * The `nutrition` job on `choice` (61b: unset, Settings' "AI model for
 * other tasks"), the edit model the local one (47i's), or why nobody is
 * asked.
 */
async function askTheModel(
  ctx: CurationContext,
  slug: string,
  asks: NutritionModelAsk[],
  choice: ModelChoice | undefined,
): Promise<(NutritionModelResult & { job?: string }) | { problem: string }> {
  const { corpusOf, runSpec } = await import("../jobs/kinds");
  const { taskModelProblem } = await import("../llm/taskModel");
  const problem = taskModelProblem("nutrition", choice);
  if (problem) return { problem };
  const answer = await runSpec(
    {
      kind: "nutrition",
      ...corpusOf(ctx),
      slug,
      asks,
      ...(choice ? { model: choice } : {}),
    },
    { ctx },
  );
  return {
    answers: answer.answers,
    ...(answer.model ? { model: answer.model } : {}),
    ...(answer.modelUsed ? { modelUsed: answer.modelUsed } : {}),
    warnings: answer.warnings,
    ...(answer.job ? { job: answer.job } : {}),
  };
}
