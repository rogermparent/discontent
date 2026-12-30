/**
 * A recipe as a set of them is compared (`compareSet.ts`): `/compare`'s own
 * reading (`compareSide.ts`), and with it what the batch weighs, the pan, what
 * the steps do, and the lines themselves, so every difference can be shown
 * with where it is written. Apart from that module, as weighing brings the
 * nutrition table with it.
 */
import type { Recipe } from "../controller/types";
import { flatSteps } from "../components/Form/Instructions/stepChecks";
import { compareMoves } from "./compareMoves";
import {
  ingredientLineId,
  stepLineId,
  weighedEnough,
  type SetFact,
  type SetSide,
} from "./compareSet";
import { compareSide, type CompareTables } from "./compareSide";
import { isAsNeeded } from "./ingredientAmount";
import { recipePans } from "./pans";
import {
  formatBake,
  formatChill,
  formatSpan,
  readPlanTimes,
  type PlanFact,
} from "./planTimes";
import { recipeOnPath } from "./readChoices";
import { stepPlainText } from "./stepPlainText";

const OVERNIGHT = 8 * 60;

const middle = ({ min, max }: { min?: number; max?: number }) =>
  min === undefined ? undefined : max === undefined ? min : (min + max) / 2;

function factOf<T>(
  fact: PlanFact<T> | undefined,
  value: (value: T) => number | undefined,
  text: (value: T) => string,
): SetFact | undefined {
  const read = fact && value(fact.value);
  return fact && read
    ? { value: read, text: text(fact.value), step: fact.step }
    : undefined;
}

export function compareSetSide(
  slug: string,
  stored: Recipe,
  tables: CompareTables,
): SetSide {
  const side = compareSide(slug, stored, tables);
  const recipe = recipeOnPath(stored);
  const steps = flatSteps(recipe.instructions ?? []).map(({ text }, index) => ({
    step: index + 1,
    text: stepPlainText(text),
  }));
  const read = readPlanTimes(recipe);
  const texts = steps.map(({ text }) => text);
  const { pan } = recipePans(texts, stepPlainText(recipe.recipeYield));
  const measuredLines = side.items.filter(
    ({ amount }) => amount && !isAsNeeded(amount),
  );
  const weighed = measuredLines.filter(({ grams }) => grams !== undefined);
  const weight = side.items.reduce((sum, { grams }) => sum + (grams ?? 0), 0);
  const bake = factOf(read.bake, middle, formatBake);
  const chill = factOf(
    read.chill,
    (value) => middle(value) ?? OVERNIGHT,
    formatChill,
  );
  const rest = factOf(
    read.rest,
    (value) => middle(value) ?? OVERNIGHT,
    ({ min, max }) =>
      min === undefined ? "overnight" : formatSpan({ min, max }),
  );
  const panStep = pan
    ? steps.find(({ text }) => recipePans([text]).pan?.label === pan.label)
        ?.step
    : undefined;
  return {
    ...side,
    ...(weighedEnough(weighed.length, measuredLines.length) && weight > 0
      ? { weight }
      : {}),
    unweighed: measuredLines
      .filter(({ grams }) => grams === undefined)
      .map(({ text }) => text),
    ...(pan
      ? {
          pan: {
            text: pan.label,
            room: pan.room,
            ...(panStep !== undefined ? { step: panStep } : {}),
          },
        }
      : {}),
    ...(bake ? { bake } : {}),
    ...(chill ? { chill } : {}),
    ...(rest ? { rest } : {}),
    ...(read.oven ? { ovenStep: read.oven.step } : {}),
    moves: compareMoves(recipe, steps),
    lines: [
      ...side.items.flatMap(({ line, text }) =>
        line === undefined || line < 0
          ? []
          : [{ id: ingredientLineId(line), text }],
      ),
      ...steps
        .filter(({ text }) => text)
        .map(({ step, text }) => ({ id: stepLineId(step), text })),
    ],
  };
}
