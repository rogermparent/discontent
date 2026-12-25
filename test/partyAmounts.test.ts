import { describe, expect, it } from "vitest";
import type { Recipe } from "../websites/recipe-website/common/controller/types";
import {
  drinksEach,
  makeParty,
  NEW_PARTY,
  PARTY_RULES,
  type PartyDrink,
  type PartyMade,
  type PartyPlan,
} from "../websites/recipe-website/common/util/partyAmounts";
import {
  partyDrink,
  partyMade,
} from "../websites/recipe-website/common/util/partyDrink";
import { shoppingNameOf } from "../websites/recipe-website/common/util/shoppingView";

const recipe = (
  name: string,
  lines: string[],
  recipeYield = "1 drink",
): Recipe =>
  ({
    name,
    date: 1,
    recipeYield,
    ingredients: lines.map((ingredient) => ({ ingredient })),
  }) as Recipe;
const x = (amount: string) => `<Multiplyable baseNumber="${amount}" />`;

const DAIQUIRI = partyDrink(
  "daiquiri",
  recipe("Daiquiri", [
    `${x("2")} oz white rum`,
    `${x("3/4")} oz fresh lime juice`,
    `${x("1/2")} oz [lavender syrup](/recipe/lavender-syrup)`,
    "1 lime wheel, for garnish",
    "Ice",
  ]),
  false,
);
const GT = partyDrink(
  "gin-and-tonic",
  recipe("Gin and Tonic", [
    `${x("2")} oz gin`,
    "Tonic water, to top",
    "Lime wedge, for garnish",
  ]),
  false,
);
const COOLER = partyDrink(
  "cooler",
  recipe("Cooler", [`${x("4")} oz ginger beer`, "3 mint leaves"]),
  true,
);
const SYRUP = partyMade(
  "lavender-syrup",
  recipe(
    "Lavender Syrup",
    [`${x("1")} cup sugar`, `${x("1")} cup water`],
    "about 1 cup",
  ),
);

const plan = (over: Partial<PartyPlan>): PartyPlan => ({
  ...NEW_PARTY,
  ...over,
});
const party = (
  over: Partial<PartyPlan>,
  drinks: PartyDrink[] = [DAIQUIRI, GT, COOLER],
  made: Record<string, PartyMade> = { "lavender-syrup": SYRUP },
) => makeParty(plan(over), new Map(drinks.map((d) => [d.id, d])), made);
const texts = ({ buy }: ReturnType<typeof makeParty>) =>
  buy.map(({ text }) => text);

describe("drinks a person", () => {
  it("is two in the first hour and one each hour after", () => {
    expect(drinksEach(1, PARTY_RULES)).toBe(2);
    expect(drinksEach(4, PARTY_RULES)).toBe(5);
    expect(drinksEach(4, { ...PARTY_RULES, laterHours: 0.5 })).toBe(3.5);
  });
});

describe("a party's amounts", () => {
  it("answers 12 people and 4 hours with nothing else said", () => {
    const made = party({});
    expect(made.alcohol).toEqual({ wanted: 60, planned: 60 });
    expect(made.zeroProof).toEqual({ wanted: 0, planned: 0 });
    expect(made.rows.map(({ count }) => count)).toEqual([20, 20, 20, 0]);
    expect(texts(made)).toEqual([
      "4 bottles wine",
      "2 bottles spirits",
      "3 liters mixers",
      "3 limes",
      "20 bottles beer",
      "24 lb ice",
    ]);
  });

  it("counts the people not drinking alcohol apart", () => {
    const made = party({ sober: 3 });
    expect(made.alcohol.wanted).toBe(45);
    expect(made.zeroProof.wanted).toBe(15);
    expect(texts(made)).toContain("15 cans soft drinks");
    /* Never more of them than there are people. */
    expect(party({ people: 2, sober: 9 }).alcohol.wanted).toBe(0);
  });

  it("lets a typed count stand and shares out the rest", () => {
    const items = [
      { id: "house:wine", count: 10 },
      { id: "house:beer" },
      { id: "house:sparkling" },
    ];
    expect(party({ items }).rows.map(({ count }) => count)).toEqual([
      10, 25, 25,
    ]);
    const short = party({ items: [{ id: "house:wine", count: 10 }] });
    expect(short.alcohol).toEqual({ wanted: 60, planned: 10 });
  });

  it("turns recipes into bottles, limes and syrup by the batch", () => {
    /* 10 people an hour: 20 drinks, 10 of each. */
    const made = party({
      people: 10,
      hours: 1,
      items: [{ id: "daiquiri" }, { id: "gin-and-tonic" }],
    });
    expect(made.buy).toEqual([
      { key: "white rum", text: "1 bottle white rum", note: "for 20 oz" },
      { key: "gin", text: "1 bottle gin", note: "for 20 oz" },
      { key: "tonic water", text: "2 liters tonic water", note: "for 40 oz" },
      {
        key: "lime",
        /* 7 1/2 oz of juice, 10 wheels and 10 wedges. */
        text: "10 limes",
        note: "for 7.5 oz of juice and cutting up",
      },
      { key: "granulated sugar", text: "1 cup sugar" },
      { key: "ice", text: "20 lb ice", note: "2 bags of 10 lb" },
    ]);
    expect(made.make).toEqual([
      {
        slug: "lavender-syrup",
        name: "Lavender Syrup",
        text: "1 batch, for 5 oz",
      },
    ]);
  });

  it("names a syrup whose yield can't be read, rather than guess", () => {
    const odd = partyMade("lavender-syrup", recipe("Lavender Syrup", [], "1"));
    const made = party(
      { people: 10, hours: 1, items: [{ id: "daiquiri" }] },
      [DAIQUIRI],
      { "lavender-syrup": odd },
    );
    expect(texts(made)).toContain("10 fl oz lavender syrup");
    expect(made.make[0].text).toBe("10 fl oz");
  });

  it("adds a toast for everyone, without alcohol for those who want none", () => {
    const made = texts(party({ sober: 2, toast: true }));
    expect(made).toContain("2 bottles sparkling wine");
    expect(made).toContain("1 bottle sparkling cider");
  });

  it("follows changed rules", () => {
    const made = party({ rules: { firstHour: 1, ice: 1 } });
    expect(made.alcohol.wanted).toBe(48);
    expect(texts(made)).toContain("12 lb ice");
  });

  it("drops a drink that is gone, and buys nothing for a count of none", () => {
    const made = party({ items: [{ id: "deleted" }, { id: "cooler" }] });
    expect(made.rows.map(({ drink }) => drink.id)).toEqual(["cooler"]);
    expect(texts(made)).toEqual(["24 lb ice"]);
  });
});

describe("a recipe as the party counts it", () => {
  const needs = (...lines: string[]) =>
    partyDrink("d", recipe("D", lines), false).needs;

  it("reads fruit however the line puts it", () => {
    for (const [line, need] of [
      ["Juice of 1 lime", { pieces: 1 }],
      ["1/2 lemon, juiced", { pieces: 0.5 }],
      ["1 strip orange peel", { pieces: 1 / 8 }],
      ["Orange twist, for garnish", { pieces: 1 / 8 }],
      ["2 tbsp lemon juice", { juice: expect.closeTo(1, 2) }],
    ] as const) {
      expect(needs(line), line).toEqual([
        {
          kind: "fruit",
          key: /lime|lemon|orange/i.exec(line)![0].toLowerCase(),
          ...need,
        },
      ]);
    }
  });

  it("leaves out ice, water and the other way to make a line", () => {
    expect(
      needs("Ice", "1 cup ice cubes", "1 oz water", "OR: 2 oz rye"),
    ).toEqual([]);
    expect(needs("Soda water, to top")).toMatchObject([
      { kind: "fizz", topUp: true },
    ]);
    expect(needs("Splash of soda water")[0]).not.toHaveProperty("topUp");
  });

  it("works out a pitcher's glasses, and says it did", () => {
    const pitcher = (recipeYield: string) =>
      partyDrink(
        "punch",
        recipe("Punch", ["1 bottle prosecco", "4 cups juice"], recipeYield),
        false,
      );
    expect(pitcher("Serves 8")).toMatchObject({ glasses: 8 });
    expect(pitcher("Serves 8")).not.toHaveProperty("guessed");
    expect(pitcher("6 to 8 servings")).toMatchObject({
      glasses: 6,
      guessed: true,
    });
    expect(pitcher("about 10 cups")).toMatchObject({
      glasses: 16,
      guessed: true,
    });
    const made = makeParty(
      plan({ people: 8, hours: 1, items: [{ id: "punch" }] }),
      new Map([["punch", pitcher("Serves 8")]]),
      {},
    );
    expect(texts(made)[0]).toBe("2 bottles prosecco");
  });

  it("writes lines the shopping list merges with a recipe's own", () => {
    for (const [line, same] of [
      ["2 bottles white rum", "2 oz white rum"],
      ["10 limes", "1 lime"],
      ["2 liters tonic water", "4 oz tonic water"],
    ]) {
      expect(shoppingNameOf(line).key).toBe(shoppingNameOf(same).key);
    }
  });
});
