// @vitest-environment node
//
// A round of several drinks: the recipe as a round needs it, and the counting.
import { describe, expect, it } from "vitest";
import { roundDrink } from "../websites/recipe-website/common/util/roundDrink";
import type { Recipe } from "../websites/recipe-website/common/controller/types";
import {
  addToRound,
  glassCount,
  makeRound,
  readOrders,
  ROUND_COUNT_LIMIT,
  type RoundDrink,
} from "../websites/recipe-website/common/util/round";

const x = (amount: string) => `<Multiplyable baseNumber="${amount}" />`;
const drink = (
  slug: string,
  name: string,
  ingredients: string[],
  rest: Partial<Recipe> = {},
): RoundDrink =>
  roundDrink(slug, {
    name,
    recipeYield: `${x("1")} drink`,
    ingredients: ingredients.map((ingredient) => ({ ingredient })),
    ...rest,
  } as Recipe);

const NEGRONI = drink(
  "negroni",
  "Negroni (Example)",
  [`${x("1")} oz gin`, `${x("1")} oz Campari`, `${x("1")} oz sweet vermouth`],
  {
    source: { url: "https://example.com/negroni" },
    drink: { method: "stir", glass: "rocks", ice: "cubes", garnish: "orange" },
  } as Partial<Recipe>,
);
const DAIQUIRI = drink(
  "daiquiri",
  "Daiquiri",
  [
    `${x("2")} oz white rum`,
    `${x("3/4")} oz lime juice`,
    `${x("1/2")} oz simple syrup (${x("1")}:${x("1")})`,
  ],
  {
    drink: { method: "shake", glass: "coupe", ice: "up" },
    instructions: [{ text: `Shake with ${x("3/4")} oz juice.` }],
  },
);
/** Two drinks a recipe, topped with bubbles, with a syrup of its own. */
const SPRITZ = drink(
  "spritz",
  "Lime Spritz",
  [
    `${x("1")} oz fresh lime juice`,
    `${x("1/2")} oz [lavender syrup](/recipe/lavender-syrup)`,
    "Soda water, to top",
  ],
  {
    recipeYield: `${x("2")} drinks (about 2 cups)`,
    drink: { method: "build", ice: "cubes" },
  },
);
const PUNCH = drink(
  "punch",
  "Party Punch",
  [`${x("1")} cup lemon juice`, `${x("1")} bottle rum`],
  { recipeYield: "about 6 cups", drink: { glass: "punch bowl" } },
);
const ALL = [SPRITZ, DAIQUIRI, NEGRONI, PUNCH];
const BY_SLUG = new Map(ALL.map((each) => [each.slug, each]));
const round = (...items: [string, number][]) =>
  makeRound(
    items.map(([slug, count]) => ({ slug, count })),
    BY_SLUG,
  );

describe("a recipe as a round needs it", () => {
  it("knows how many it makes, or that it makes a batch", () => {
    expect([DAIQUIRI.makes, SPRITZ.makes, PUNCH.makes]).toEqual([1, 2, null]);
    const makes = (recipeYield: string) =>
      drink("a", "A", [], { recipeYield }).makes;
    expect(makes("about 1 quart (8 drinks)")).toBe(8);
    expect(makes("about 10 cups")).toBeNull();
  });

  it("finds the juice to squeeze, the bubbles and what to have made", () => {
    expect(SPRITZ.lines[0].juice).toEqual({ fruit: "lime", ounces: 1 });
    expect(PUNCH.lines[0].juice).toEqual({ fruit: "lemon", ounces: 8 });
    expect([SPRITZ.fizzy, DAIQUIRI.fizzy]).toEqual([true, false]);
    expect(SPRITZ.first).toEqual([
      { slug: "lavender-syrup", name: "lavender syrup" },
    ]);
    expect(NEGRONI.name).toBe("Negroni");
  });
});

describe("a round", () => {
  it("is made stirred first, shaken next and fizzy last", () => {
    const { pours } = round(["spritz", 1], ["daiquiri", 1], ["negroni", 2]);
    expect(pours.map(({ drink: { slug } }) => slug)).toEqual([
      "negroni",
      "daiquiri",
      "spritz",
    ]);
  });

  it("pours for every glass, says what one takes, and leaves a ratio alone", () => {
    const [{ pours, steps }] = round(["daiquiri", 3]).pours;
    expect(pours).toEqual([
      { text: "6 oz white rum", each: "2 oz" },
      { text: "2 1/4 oz lime juice", each: "3/4 oz" },
      { text: "1 1/2 oz simple syrup (1:1)", each: "1/2 oz" },
    ]);
    expect(steps).toEqual(["Shake with 2 1/4 oz juice."]);
    expect(round(["daiquiri", 1]).pours[0].pours[0]).toEqual({
      text: "2 oz white rum",
      each: "",
    });
  });

  it("halves a recipe for two when one is asked for", () => {
    expect(round(["spritz", 1]).pours[0].pours[0].text).toBe(
      "1/2 oz fresh lime juice",
    );
    expect(round(["spritz", 3]).pours[0].pours[0]).toEqual({
      text: "1 1/2 oz fresh lime juice",
      each: "1/2 oz",
    });
  });

  it("adds up the glasses, the juice and what to get out", () => {
    const made = round(["negroni", 2], ["daiquiri", 3], ["spritz", 1]);
    expect(made).toMatchObject({
      drinks: 6,
      batches: 0,
      otherGlasses: 1,
      juice: [{ fruit: "lime", ounces: "2 3/4", fruits: 3 }],
      first: [{ slug: "lavender-syrup", name: "lavender syrup" }],
      ice: true,
    });
    expect(made.glasses.map(glassCount)).toEqual([
      "2 rocks glasses",
      "3 coupes",
    ]);
    expect(made.getOut.filter((name) => /gin|rum/.test(name))).toEqual([
      "gin",
      "white rum",
    ]);
    expect(made.getOut.some((name) => /lime juice/.test(name))).toBe(false);
  });

  it("counts a punch by the batch, in its bowl", () => {
    const made = round(["punch", 2]);
    expect(made).toMatchObject({ drinks: 0, batches: 2, otherGlasses: 0 });
    expect(made.glasses.map(glassCount)).toEqual(["2 punch bowls"]);
    expect(made.pours[0].pours[0]).toEqual({
      text: "2 cup lemon juice",
      each: "",
    });
  });

  it("leaves out a drink that is gone", () => {
    expect(round(["gone", 2], ["negroni", 1]).drinks).toBe(1);
  });

  it("adds to a drink already in it, up to the limit", () => {
    expect(
      addToRound(
        [{ slug: "negroni", count: 1 }],
        [
          { slug: "negroni", count: 2 },
          { slug: "daiquiri", count: 99 },
        ],
      ),
    ).toEqual([
      { slug: "negroni", count: 3 },
      { slug: "daiquiri", count: ROUND_COUNT_LIMIT },
    ]);
  });
});

describe("what guests sent", () => {
  const two = { slug: "negroni-other", name: "Negroni" };

  it("is read a line at a time, several guests' at once", () => {
    expect(
      readOrders(
        "Sam would like:\n2 × Negroni\n1 × Lime Spritz\n\nAna would like:\n1 x negroni\n1 × Mai Tai\nthanks!",
        ALL,
      ),
    ).toEqual({
      items: [
        { slug: "negroni", count: 3 },
        { slug: "spritz", count: 1 },
      ],
      unknown: ["Mai Tai"],
    });
  });

  it("means the recipe on the menu, of two with one name", () => {
    expect(
      readOrders("1 × Negroni", [...ALL, two], ["negroni-other"]).items,
    ).toEqual([{ slug: "negroni-other", count: 1 }]);
  });
});
