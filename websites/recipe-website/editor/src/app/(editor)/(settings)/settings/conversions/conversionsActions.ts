"use server";

/**
 * Settings › Conversions (51f, Roger's answer 7): change, add or reset a
 * gram bank entry — one commit each, `conversions/grams.json`. Signed in,
 * as every editor action. Each answers the bank's rows as they now are.
 */
import { authenticateUser } from "recipe-editor/controller/actions/shared";
import { curationContextFor } from "recipe-editor/controller/apiContext";
import {
  gramsBankRows,
  nutritionBankRows,
  readNutritionDefaultRows,
  resetGrams,
  resetNutrition,
  setGrams,
  setNutrition,
  setNutritionDefault,
  setNutritionKindWeights,
  type GramsBankRow,
  type NutritionBankRow,
  type NutritionDefaultRow,
} from "recipe-editor/controller/curation/conversions";
import { CurationError } from "recipe-editor/controller/curation/errors";

export interface ConversionsAnswer {
  rows?: GramsBankRow[];
  /** The key written or reset. */
  key?: string;
  message?: string;
}

function failure(error: unknown): { message: string } {
  if (error instanceof CurationError) {
    const issue = error.details.issues?.[0];
    return {
      message: issue ? `${issue.path}: ${issue.message}` : error.message,
    };
  }
  return { message: error instanceof Error ? error.message : String(error) };
}

export async function setGramsAction(
  name: string,
  gramsPerCup: number,
): Promise<ConversionsAnswer> {
  const email = await authenticateUser();
  if (!email) return { message: "Sign in to change the bank." };
  try {
    const result = await setGrams(curationContextFor(email), {
      name,
      gramsPerCup,
    });
    return { rows: gramsBankRows(result.entries), key: result.key };
  } catch (error) {
    return failure(error);
  }
}

export interface NutritionAnswer {
  rows?: NutritionBankRow[];
  /** The key written or reset. */
  key?: string;
  message?: string;
}

/**
 * 58b, Settings › Conversions › Nutrition: add (or change) a name's
 * nutrients per 100 g — checked on the server by `setNutrition` (D7: in
 * range, adding up to their calories) — one commit, as yours.
 */
export async function setNutritionAction(input: {
  name: string;
  per100g: Record<string, number>;
  each?: Record<string, number>;
}): Promise<NutritionAnswer> {
  const email = await authenticateUser();
  if (!email) return { message: "Sign in to change the bank." };
  try {
    const result = await setNutrition(curationContextFor(email), {
      name: input?.name,
      per100g: input?.per100g,
      ...(input?.each ? { each: input.each } : {}),
      from: "you",
    });
    return { rows: nutritionBankRows(result.entries), key: result.key };
  } catch (error) {
    return failure(error);
  }
}

/** Reset a changed built-in, or remove a name of yours: one commit. */
export async function resetNutritionAction(
  key: string,
): Promise<NutritionAnswer> {
  const email = await authenticateUser();
  if (!email) return { message: "Sign in to change the bank." };
  try {
    const result = await resetNutrition(curationContextFor(email), key);
    return { rows: nutritionBankRows(result.entries), key: result.key };
  } catch (error) {
    return failure(error);
  }
}

export interface NutritionDefaultAnswer {
  rows?: NutritionDefaultRow[];
  /** The plain name set. */
  name?: string;
  /** False when it already meant that: nothing was committed. */
  changed?: boolean;
  message?: string;
}

/**
 * 59a, Settings › Conversions › Nutrition › Plain names mean: what a line
 * that names only "butter" (or milk, ground beef…) counts as — checked on
 * the server by `setNutritionDefault`, one commit.
 */
export async function setNutritionDefaultAction(
  name: string,
  option: string,
): Promise<NutritionDefaultAnswer> {
  const email = await authenticateUser();
  if (!email) return { message: "Sign in to change the bank." };
  try {
    const ctx = curationContextFor(email);
    const result = await setNutritionDefault(ctx, { name, option });
    return {
      rows: await readNutritionDefaultRows(ctx),
      name: result.name,
      changed: result.changed,
    };
  } catch (error) {
    return failure(error);
  }
}

/**
 * 60c, Settings › Conversions › Nutrition › Plain names mean › Weights:
 * what one piece of a kind (or a cup of it) weighs, yours — checked on the
 * server by `setNutritionKindWeights`, one commit. No weights clears them.
 */
export async function setNutritionKindWeightsAction(input: {
  name: string;
  option: string;
  each?: Record<string, number>;
  cup?: number;
}): Promise<NutritionDefaultAnswer> {
  const email = await authenticateUser();
  if (!email) return { message: "Sign in to change the bank." };
  try {
    const ctx = curationContextFor(email);
    const result = await setNutritionKindWeights(ctx, {
      name: input?.name,
      option: input?.option,
      ...(input?.each ? { each: input.each } : {}),
      ...(input?.cup !== undefined ? { cup: input.cup } : {}),
    });
    return {
      rows: await readNutritionDefaultRows(ctx),
      name: input.name,
      changed: result.changed,
    };
  } catch (error) {
    return failure(error);
  }
}

export async function resetGramsAction(
  key: string,
): Promise<ConversionsAnswer> {
  const email = await authenticateUser();
  if (!email) return { message: "Sign in to change the bank." };
  try {
    const result = await resetGrams(curationContextFor(email), key);
    return { rows: gramsBankRows(result.entries), key: result.key };
  } catch (error) {
    return failure(error);
  }
}
