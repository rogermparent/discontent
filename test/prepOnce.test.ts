import { describe, expect, it } from "vitest";
import type {
  Group,
  GroupItem,
  Recipe,
} from "recipe-website-common/controller/types";
import { formatAmount } from "recipe-website-common/util/ingredientAmount";
import type { NutritionBank } from "recipe-website-common/util/nutritionBank";
import { buildPlanPage } from "recipe-website-common/util/planPageBuild";
import {
  KEEPS_SOURCES,
  keepsLine,
  prepOnce,
  readCut,
  readCuts,
  sharesLine,
  type CutRow,
} from "recipe-website-common/util/prepOnce";

/* A Monday. */
const WEEK = { date: Date.UTC(2026, 11, 28) };
const recipe = (lines: string[]) =>
  ({
    ingredients: lines.map((ingredient) => ({ ingredient })),
  }) as Pick<Recipe, "ingredients" | "instructions">;
const row = (
  slug: string,
  label: string,
  lines: string[],
  rest: Partial<GroupItem> = {},
): CutRow => ({
  item: { recipe: slug, label, ...rest } as GroupItem,
  recipe: {
    slug,
    name: slug.charAt(0).toUpperCase() + slug.slice(1),
    cuts: readCuts(recipe(lines)),
  },
});
const said = (rows: CutRow[], when = WEEK) =>
  prepOnce(when, rows).map(
    (job) =>
      `${job.dayName ?? "-"}: ${job.title}: ${sharesLine(job)} (${keepsLine(job) ?? "-"})`,
  );

describe("the cut a line asks for", () => {
  it.each([
    ["2 onions, diced", "chop"],
    ["1 cup chopped onion", "chop"],
    ["1 onion (finely chopped)", "finely chop"],
    ["1 onion, peeled and finely diced", "finely chop"],
    ["2 cloves garlic, finely minced", "mince"],
    ["2 carrots, coarsely chopped", "roughly chop"],
    ["1 red onion, sliced thin", "thinly slice"],
    ["85 g freshly grated Parmesan", "grate"],
  ])("%s", (line, cut) => {
    expect(readCut(line)).toBe(cut);
  });

  it.each([
    ["a size", "2 carrots, sliced into 1/2-inch rounds"],
    ["a shape", "1 onion, cut into wedges and chopped"],
    ["two cuts", "1 cup sliced or diced carrots"],
    ["bought that way", "1 (14 oz) can diced tomatoes"],
    ["a can, unsaid", "28 oz diced tomatoes, drained"],
    ["cut once it is cooked", "2 cups cooked chicken, chopped"],
    ["none", "1 onion"],
  ])("leaves out %s", (_, line) => {
    expect(readCut(line)).toBeUndefined();
  });
});

describe("a recipe's lines to cut", () => {
  it("reads cloves and ribs however they are written", () => {
    const cuts = readCuts(
      recipe([
        "3 garlic cloves, minced",
        "2 cloves garlic, minced",
        "2 celery ribs, chopped",
        "1 stalk celery, chopped",
      ]),
    );
    expect(
      cuts.map(({ name, amount }) => [name, amount && formatAmount(amount)]),
    ).toEqual([
      ["garlic", "3 cloves"],
      ["garlic", "2 cloves"],
      ["celery", "2 stalks"],
      ["celery", "1 stalk"],
    ]);
  });

  it("leaves out what is optional, and keeps the line's place", () => {
    expect(
      readCuts(
        recipe([
          "1 lb beef",
          "1 onion, chopped",
          "1 carrot, chopped, optional",
        ]),
      ).map(({ line }) => line),
    ).toEqual([1]);
  });
});

describe("chop once for the week", () => {
  it("adds up what two dinners want cut the same way", () => {
    expect(
      said([
        row("chili", "Mon · dinner", ["1 onion, diced"]),
        row("tacos", "Tue · dinner", ["1 onion, sliced"]),
        row("soup", "Wed · dinner", ["1 1/2 onions, diced"], { scale: "2" }),
      ]),
    ).toEqual([
      "Monday: Dice 4 onions: 1 for Monday, 3 for Wednesday (Keeps 5 days in the fridge)",
    ]);
  });

  it("says chop when either line does", () => {
    expect(
      said([
        row("chili", "Mon", ["1 onion, diced"]),
        row("soup", "Tue", ["1 cup chopped onion"]),
      ]),
    ).toEqual([
      "Monday: Chop 1 onion + 1 cup: 1 for Monday, 1 cup for Tuesday (Keeps 5 days in the fridge)",
    ]);
  });

  it("keeps minced, sliced and finely chopped apart, and red from yellow", () => {
    expect(
      said([
        row("chili", "Mon", ["1 onion, minced"]),
        row("soup", "Tue", ["1 onion, finely chopped"]),
        row("tacos", "Wed", ["1 red onion, chopped"]),
        row("stew", "Thu", ["1 yellow onion, chopped"]),
      ]),
    ).toEqual([]);
  });

  it("cuts ahead only as far as it keeps", () => {
    const peppers = ["Mon", "Tue", "Wed", "Fri"].map((day, n) =>
      row(`dish${n}`, day, ["1 red bell pepper, sliced"]),
    );
    expect(said(peppers)).toEqual([
      "Monday: Slice 3 red bell peppers: 1 for Monday, 1 for Tuesday, 1 for Wednesday (Keeps 2 days in the fridge)",
    ]);
  });

  it("keeps what browns or wilts, and what no source times, to one day", () => {
    const lines = ["1 avocado, diced", "2 cloves garlic, minced"];
    expect(
      said([row("chili", "Mon", lines), row("tacos", "Tue", lines)]),
    ).toEqual([]);
    expect(
      said([row("chili", "Mon", lines), row("tacos", "Mon", lines)]),
    ).toEqual([
      "Monday: Dice 2 avocados: 1 for Chili, 1 for Tacos (-)",
      "Monday: Mince 4 cloves garlic: 2 cloves for Chili, 2 cloves for Tacos (-)",
    ]);
  });

  it("lists an amount it can't read, and never sums it", () => {
    const rows = [
      row("chili", "Mon", ["2 onions, chopped"]),
      row("soup", "Tue", ["Chopped onion"]),
    ];
    expect(said(rows)).toEqual([
      "Monday: Chop 2 onions: 2 for Monday, some for Tuesday (Keeps 5 days in the fridge)",
    ]);
    expect(prepOnce(WEEK, rows)[0].uses[1].text).toBe("Chopped onion");
  });

  it("needs two dishes, and leftovers are cooked already", () => {
    expect(
      said([
        row("chili", "", ["1 onion, diced", "1/2 onion, diced"], {
          day: 1,
          cook: "c1",
        }),
        row("chili", "", ["1 onion, diced", "1/2 onion, diced"], {
          day: 2,
          from: "c1",
        }),
      ]),
    ).toEqual([]);
  });

  it("counts a week from its first day, however the rows are listed", () => {
    expect(
      said([
        row("soup", "Wed", ["1 onion, diced"]),
        row("chili", "Mon", ["2 onions, diced"]),
      ]),
    ).toEqual([
      "Monday: Dice 3 onions: 2 for Monday, 1 for Wednesday (Keeps 5 days in the fridge)",
    ]);
  });

  it("goes by dish where the plan says no days, and only for what keeps", () => {
    const lines = ["1 onion, diced", "1 avocado, diced"];
    expect(
      said([row("chili", "", lines), row("soup", "", lines)], {
        date: Date.UTC(2026, 11, 28, 15, 4),
      }),
    ).toEqual([
      "-: Dice 2 onions: 1 for Chili, 1 for Soup (Keeps 5 days in the fridge)",
    ]);
  });

  it("is all for one day on a dinner with a date", () => {
    expect(
      said([
        row("chili", "Main", ["1 avocado, diced"]),
        row("salad", "Side", ["1 avocado, diced"]),
      ]),
    ).toEqual(["-: Dice 2 avocados: 1 for Chili, 1 for Salad (-)"]);
  });

  it("gives each share its row's tick and its line's", () => {
    const [job] = prepOnce(WEEK, [
      row("chili", "Mon", ["1 lb beef", "1 onion, diced"]),
      row("chili", "Thu", ["1 onion, diced"]),
    ]);
    expect(job.uses.map(({ rowKey, line }) => [rowKey, line])).toEqual([
      ["recipe:chili", 1],
      ["recipe:chili#1", 0],
    ]);
  });
});

describe("the plan page's list", () => {
  const read = (kind: "meal-plan" | "collection") => {
    const recipe = (name: string, line: string) =>
      ({ name, date: 0, ingredients: [{ ingredient: line }] }) as Recipe;
    const items = [
      { recipe: "chili", label: "Mon", scale: "2" },
      { recipe: "soup", label: "Wed" },
    ] as GroupItem[];
    const recipes = [
      recipe("Chili", "1 onion, chopped"),
      recipe("Soup", "2 onions, diced"),
    ];
    const none = () => null;
    return buildPlanPage(
      { name: "Week", kind, date: Date.UTC(2026, 11, 7), items } as Group,
      "week",
      items.map((item, at) => ({ item, recipe: recipes[at], group: null })),
      {
        group: none,
        recipe: none,
        tree: none,
        banks: () => ({ grams: [], nutrition: {} as NutritionBank }),
      },
    );
  };

  it("adds up a plan's dishes at their scales, in words", async () => {
    expect((await read("meal-plan")).chop).toEqual([
      {
        key: expect.stringContaining("chop|onion|"),
        title: "Chop 4 onions",
        shares: "2 for Monday, 2 for Wednesday",
        dayName: "Monday",
        keeps: "Keeps 5 days in the fridge",
        source: KEEPS_SOURCES.prep,
      },
    ]);
  });

  it("has none on a collection", async () => {
    expect(await read("collection")).not.toHaveProperty("chop");
  });
});
