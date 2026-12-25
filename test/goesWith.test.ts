import { describe, expect, it } from "vitest";
import type { TermNode } from "recipe-website-common/controller/tagExpansion";
import {
  goesWithPicks,
  goesWithShortlist,
  readStepFacts,
  type StepFacts,
} from "recipe-website-common/util/goesWith";
import {
  readBook,
  type SuggestRecipe,
} from "recipe-website-common/util/suggestPicker";

const r = (
  slug: string,
  name: string,
  tags: string[],
  ingredients: string[] = [],
  totalTime?: number,
): SuggestRecipe => ({
  slug,
  name,
  tags,
  ingredients,
  ...(totalTime ? { totalTime } : {}),
});

const TERMS: TermNode[] = [
  { slug: "cuisine", label: "Cuisine", record: true },
  { slug: "caribbean", label: "Caribbean", parent: "cuisine", record: true },
  {
    slug: "puerto-rican",
    label: "Puerto Rican",
    parent: "caribbean",
    record: true,
  },
  { slug: "holidays", label: "Holidays", record: true },
  { slug: "christmas", label: "Christmas", parent: "holidays", record: true },
  { slug: "drink", label: "Drinks", record: true },
];

const BOOK = readBook(
  [
    r(
      "pernil",
      "Pernil",
      ["main", "pork", "puerto-rican", "christmas"],
      ["1 pork shoulder", "2 limes", "6 cloves garlic"],
      360,
    ),
    r(
      "rice-and-beans",
      "Rice and Beans",
      ["side", "beans"],
      ["2 cups rice"],
      40,
    ),
    r("roast-potatoes", "Roast Potatoes", ["side", "potatoes"], [], 60),
    r(
      "cucumber-salad",
      "Cucumber Salad",
      ["salad", "vegetables"],
      ["2 cucumbers"],
      10,
    ),
    r(
      "collards",
      "Collards with Bacon",
      ["side", "vegetables"],
      ["4 slices bacon"],
      90,
    ),
    r(
      "chicken-salad",
      "Chicken Salad",
      ["salad", "chicken"],
      ["2 cups chicken"],
      15,
    ),
    r(
      "lime-rickey",
      "Lime Rickey",
      ["drink", "zero-proof"],
      ["1 lime", "soda"],
    ),
    r(
      "coquito",
      "Coquito",
      ["drink", "puerto-rican", "christmas"],
      ["1 can coconut milk"],
      15,
    ),
    r("negroni", "Negroni", ["drink"], ["1 oz gin"]),
    r("garnished", "Gin Fizz", ["drink"], ["1 lime wheel, for garnish"]),
    r("lime-syrup", "Lime Syrup", ["drink"], ["2 limes"]),
    r("lime-pie", "Lime Pie", ["dessert"], ["4 limes"]),
    r(
      "mushroom-pot-pie",
      "Mushroom Pie",
      ["main", "vegetarian"],
      ["1 lb mushrooms"],
    ),
    r("scampi", "Shrimp Scampi", ["main", "pasta"], ["1 lb shrimp"]),
    r("tomato-soup", "Tomato Soup", ["soup", "side"], ["6 tomatoes"]),
  ],
  TERMS,
);

const OVEN: StepFacts = { oven: true, noOven: false, cold: false };

function goesWith(
  slug: string,
  {
    main = undefined as StepFacts | undefined,
    facts = {} as Record<string, StepFacts>,
    ...rest
  }: Partial<Parameters<typeof goesWithShortlist>[2]> & {
    main?: StepFacts;
    facts?: Record<string, StepFacts>;
  } = {},
) {
  return Object.fromEntries(
    goesWithPicks(
      goesWithShortlist(BOOK, slug, { terms: TERMS, ...rest }),
      main,
      (each) => facts[each],
    ).map(({ slot, picks }) => [
      slot,
      Object.fromEntries(picks.map((pick) => [pick.slug, pick])),
    ]),
  );
}

describe("what goes with a main dish", () => {
  it("says why each was picked, by what the book says", () => {
    const { side, vegetable, drink } = goesWith("pernil", {
      yours: true,
      plans: new Map([
        ["rice-and-beans", 2],
        ["negroni", 1],
      ]),
      main: OVEN,
      facts: { "cucumber-salad": { oven: false, noOven: true, cold: true } },
    });
    expect(side["rice-and-beans"]).toEqual({
      slug: "rice-and-beans",
      name: "Rice and Beans",
      detail: "40 min",
      why: "On two of your plans with this",
    });
    expect(vegetable["cucumber-salad"].why).toBe("Cold, and needs no oven");
    expect(drink["lime-rickey"]).toMatchObject({
      detail: "zero-proof",
      why: "Lime is in both",
    });
    /* The nearest cuisine, over the holiday. */
    expect(drink.coquito.why).toBe("Both are Puerto Rican");
    expect(drink.negroni.why).toBe("On one of your plans with this");
  });

  it("offers nothing without a reason", () => {
    const { side, drink } = goesWith("pernil");
    /* An hour of potatoes, and nothing says they go with it. */
    expect(side).toBeUndefined();
    expect(Object.keys(drink).sort()).toEqual(["coquito", "lime-rickey"]);
  });

  it("claims a free oven only where the main uses one and the side's steps say so", () => {
    const cold = { oven: false, noOven: true, cold: true };
    const unread = goesWith("pernil", { main: OVEN });
    expect(unread.vegetable["cucumber-salad"].why).toBe("Ready in 10 minutes");
    const noOven = goesWith("pernil", {
      main: { oven: false, noOven: true, cold: false },
      facts: { "cucumber-salad": cold },
    });
    expect(noOven.vegetable["cucumber-salad"].why).toBe("Ready in 10 minutes");
  });

  it("puts what was cooked together first", () => {
    const [first] = goesWithShortlist(BOOK, "pernil", {
      terms: TERMS,
      plans: new Map([["roast-potatoes", 1]]),
    }).filter(({ slot }) => slot === "side");
    expect(first.candidates[0]).toMatchObject({ why: "On a plan with this" });
    expect(first.candidates[0].entry.recipe.slug).toBe("roast-potatoes");
  });

  it("leaves out sweets, other mains, meat salads, syrups and its own parts", () => {
    const every = goesWithShortlist(BOOK, "pernil", {
      terms: TERMS,
      plans: new Map(BOOK.map(({ recipe }) => [recipe.slug, 1])),
      leaveOut: new Set(["rice-and-beans"]),
    }).flatMap(({ candidates }) =>
      candidates.map(({ entry }) => entry.recipe.slug),
    );
    expect(every.sort()).toEqual([
      "collards",
      "coquito",
      "cucumber-salad",
      "garnished",
      "lime-rickey",
      "negroni",
      "roast-potatoes",
    ]);
  });

  it("puts no meat beside a vegetarian main, and no starch beside pasta", () => {
    const plans = new Map(BOOK.map(({ recipe }) => [recipe.slug, 1]));
    expect(
      Object.keys(goesWith("mushroom-pot-pie", { plans }).vegetable),
    ).toEqual(["cucumber-salad"]);
    expect(goesWith("scampi", { plans }).side).toBeUndefined();
    expect(goesWith("scampi", { plans }).vegetable).toBeDefined();
  });

  it("is for a main dish only", () => {
    for (const slug of [
      "rice-and-beans",
      "tomato-soup",
      "lime-pie",
      "negroni",
    ]) {
      expect(goesWithShortlist(BOOK, slug)).toEqual([]);
    }
    expect(goesWithShortlist(BOOK, "gone")).toEqual([]);
  });
});

describe("what a recipe's steps say of the stove", () => {
  const facts = (text: string, cookTime?: number) =>
    readStepFacts([{ text } as never], cookTime);

  it("reads the oven, and not a Dutch one", () => {
    expect(facts("Preheat the oven to 325°F.")).toMatchObject({ oven: true });
    expect(facts("Brown the pork in a Dutch oven.")).toMatchObject({
      oven: false,
      cold: false,
    });
  });

  it("calls a dish cold only when nothing in it is heated", () => {
    expect(facts("Slice the cucumbers. Toss with the dressing.")).toEqual({
      oven: false,
      noOven: true,
      cold: true,
    });
    expect(facts("Toss with the hot dressing.")?.cold).toBe(false);
    expect(facts("Toss.", 5)?.cold).toBe(false);
    expect(facts("Add the roasted peppers.")?.noOven).toBe(false);
  });

  it("says nothing of a recipe with no steps", () => {
    expect(readStepFacts([])).toBeUndefined();
    expect(readStepFacts(undefined)).toBeUndefined();
  });
});
