import type { Recipe } from "../controller/types";
import { addAmounts, millilitres, parseAmount } from "./ingredientAmount";
import { nameKey, stripMarkup, stripOrLabel, toName } from "./ingredientNames";
import { liquidKind, pouredAmount } from "./liquids";
import { menuDrinkName, menuIngredientName } from "./menuIngredients";
import {
  ML_PER_FL_OZ,
  type PartyDrink,
  type PartyMade,
  type PartyNeed,
} from "./partyAmounts";
import { parseYield } from "./planTimes";
import type { Citrus } from "./round";
import { makesOf } from "./roundDrink";
import { recipeLines, subRecipeLink, type RecipeLine } from "./shoppingLines";
import { shoppingNameOf } from "./shoppingView";

/**
 * A drink's recipe as the party page counts it: read once on the server, so
 * the browser only multiplies and adds (`partyAmounts.ts`).
 */

/** Wedges, wheels or twists cut from one fruit. */
const PIECES_IN_ONE = 8;

const FRUIT = "(lemon|lime|orange|grapefruit)";
const PIECE = "(?:wedge|wheel|slice|twist|peel|zest|round|strip|half moon)";
const CUT_FRUIT = new RegExp(
  `^(?:\\w+ )?(?:${FRUIT} ${PIECE}|${PIECE} (?:of )?${FRUIT}(?: ${PIECE})?)s?$`,
);
const JUICE = new RegExp(`^${FRUIT} juice$`);
const WHOLE = new RegExp(`^${FRUIT}$`);

/** The party page counts ice itself, and water comes from the tap. */
const FREE = /^(?:(?:crushed |cracked )?ice(?: cube)?|(?:\w+ )?water)$/;
const BOUGHT_WATER = /^(?:soda|tonic|coconut|sparkling|mineral|rose) water$/;

const TO_TOP =
  /\b(?:to|for) (?:top|topping|fill|finish)|\btop (?:up |off )?with\b/i;
const FIZZY =
  /\b(?:soda|tonic|seltzer|cola|ginger (?:beer|ale)|sparkling|champagne|prosecco|cava|beer)\b/;

const ounces = (ml: number) => ml / ML_PER_FL_OZ;

/** A line as something to buy, for the recipe as written. */
function needOf({ text, markdown }: RecipeLine): PartyNeed | null {
  if (stripOrLabel(text) !== null) return null;
  const { key, label } = shoppingNameOf(text);
  if (FREE.test(key) && !BOUGHT_WATER.test(key)) return null;
  const amount = pouredAmount(parseAmount(text) ?? { parts: [] }, key);
  const name = menuIngredientName(text) || label;

  const made = subRecipeLink(markdown);
  if (made) {
    return {
      kind: "made",
      key: made.slug,
      name,
      amount,
      ...(made.batches ? { batches: made.factor.valueOf() } : {}),
    };
  }

  const whole = amount.parts.reduce(
    (sum, part) => sum + (part.family === "count" ? part.qty : 0),
    0,
  );
  const cut = CUT_FRUIT.exec(key);
  if (cut) {
    const fruit = (cut[1] ?? cut[2]) as Citrus;
    return { kind: "fruit", key: fruit, pieces: (whole || 1) / PIECES_IN_ONE };
  }
  const squeezed = JUICE.exec(key);
  if (squeezed) {
    const juice = amount.parts.reduce(
      (sum, part) => sum + (millilitres(part) ?? 0),
      0,
    );
    /* "Juice of 1 lime"; with no amount at all, a squeeze: a piece. */
    return {
      kind: "fruit",
      key: squeezed[1] as Citrus,
      ...(juice > 0
        ? { juice: ounces(juice) }
        : { pieces: whole || 1 / PIECES_IN_ONE }),
    };
  }
  const fruit = WHOLE.exec(key);
  if (fruit) {
    return { kind: "fruit", key: fruit[1] as Citrus, pieces: whole || 1 };
  }

  const poured = liquidKind(key);
  const fizzy = FIZZY.test(key);
  return {
    kind: poured === "bottle" ? "bottle" : fizzy ? "fizz" : "other",
    key,
    name,
    amount,
    ...(amount.parts.length === 0 &&
    poured &&
    (fizzy || TO_TOP.test(text)) &&
    !/\b(?:splash|dash|drops?)\b/i.test(text)
      ? { topUp: true as const }
      : {}),
  };
}

function needsOf(recipe: Recipe): PartyNeed[] {
  return recipeLines(recipe).flatMap((line) => needOf(line) ?? []);
}

/** The ounces in a yield: "about 1 1/2 cups", "1 liter"; else undefined. */
function yieldOunces(recipeYield: string | undefined): number | undefined {
  const text = stripMarkup(recipeYield ?? "")
    .replace(/^\s*(?:makes|yields?)\s*:?\s*/i, "")
    .replace(/^(?:about|around|approximately|roughly)\s+/i, "");
  const amount = parseAmount(`${text} syrup`);
  if (!amount || amount.parts.length === 0) return undefined;
  const [part] = pouredAmount(amount, nameKey(toName("syrup"))).parts;
  const ml = millilitres(part);
  return ml ? ounces(ml) : undefined;
}

/** What a glass from a pitcher or a punch bowl holds, ice aside. */
const PUNCH_OUNCES = 5;

/** Glasses a recipe pours, and whether that had to be worked out. */
function glassesOf(
  recipe: Recipe,
  needs: readonly PartyNeed[],
): Pick<PartyDrink, "glasses" | "guessed"> {
  const makes = makesOf(recipe.recipeYield);
  if (makes !== null) return { glasses: makes };
  const read = parseYield(recipe.recipeYield);
  if (
    read &&
    /^(?:drinks?|servings?|cocktails?|glasses|people)\b/i.test(read.unit)
  ) {
    return { glasses: read.min, guessed: true };
  }
  const poured =
    yieldOunces(recipe.recipeYield) ??
    needs.reduce(
      (sum, need) =>
        sum +
        ("juice" in need ? (need.juice ?? 0) : 0) +
        ("amount" in need
          ? ounces(
              addAmounts(need.amount).parts.reduce(
                (ml, part) => ml + (millilitres(part) ?? 0),
                0,
              ),
            )
          : 0),
      0,
    );
  return {
    glasses: Math.max(1, Math.round(poured / PUNCH_OUNCES)),
    guessed: true,
  };
}

/** A drink as the party page needs it. */
export function partyDrink(
  slug: string,
  recipe: Recipe,
  zeroProof: boolean,
): PartyDrink {
  const needs = needsOf(recipe);
  return {
    id: slug,
    name: menuDrinkName(recipe),
    zeroProof,
    ...glassesOf(recipe, needs),
    needs,
  };
}

/** A syrup or infusion a drink's recipe links, to be made for the party. */
export function partyMade(slug: string, recipe: Recipe): PartyMade {
  const makes = yieldOunces(recipe.recipeYield);
  return {
    slug,
    name: recipe.name,
    ...(makes ? { ounces: makes } : {}),
    /* One deep: what a syrup's own linked recipe needs is named, not opened. */
    needs: needsOf(recipe).map((need) =>
      need.kind === "made"
        ? { kind: "other", key: need.key, name: need.name, amount: need.amount }
        : need,
    ),
  };
}
