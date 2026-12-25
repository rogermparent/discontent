// "Less salt next time" read as changes to a recipe's lines, before and after.

import { describe, expect, it } from "vitest";
import { createIngredient } from "recipe-website-common/util/parseIngredients";
import { readNoteChanges } from "recipe-website-common/util/noteChanges";
import type { Recipe } from "recipe-website-common/controller/types";

const line = (text: string) => createIngredient(text)!;
const recipe = {
  ingredients: [
    line("1 tsp kosher salt"),
    line("2 cups (240 g) flour"),
    line("1 cup granulated sugar"),
    line("3 cloves garlic, minced"),
    line("1 egg"),
    line("1 (14 oz) can tomatoes"),
    line("1/4 tsp black pepper"),
    line("1/2 tsp cayenne pepper"),
    line("1 tsp celery salt"),
    line("2-3 carrots"),
    { ingredient: "For the glaze", type: "heading" as const },
    line("1/2 cup powdered sugar"),
    line("salt, to taste"),
  ],
  instructions: [
    { text: "Preheat the oven to 350°F (175°C)." },
    { text: "Mix, adding 1/2 tsp of the garlic." },
    {
      name: "Bake",
      instructions: [
        { text: "Bake at 350°F for 45 to 50 minutes. Cool 10 minutes." },
        { text: "Simmer the sauce 1 hour 10 minutes." },
      ],
    },
  ],
} as unknown as Pick<Recipe, "ingredients" | "instructions">;

/** Each wish: the lines it would write, "?" before one it isn't sure of. */
const read = (note: string) =>
  readNoteChanges(note, recipe).map(({ edits }) =>
    edits.map(
      ({ sure, options, start }) => `${sure ? "" : "?"}${options[start].text}`,
    ),
  );
const one = (note: string) => read(note).flat();

describe("amounts", () => {
  it("cuts by a quarter, and offers less still", () => {
    const [{ said, edits }] = readNoteChanges("Less salt next time", recipe);
    expect(said).toBe("Less salt next time");
    /* Not the celery salt, nor the salt that has no amount. */
    expect(edits).toHaveLength(1);
    expect(edits[0]).toMatchObject({
      place: { part: "ingredient", index: 0 },
      plain: "1 tsp kosher salt",
      sure: true,
      start: 0,
      options: [
        { label: "3/4 tsp", text: "3/4 tsp kosher salt" },
        { label: "1/2 tsp", text: "1/2 tsp kosher salt" },
      ],
    });
  });

  it.each([
    ["half the salt", "1/2 tsp kosher salt"],
    ["way less salt", "1/2 tsp kosher salt"],
    ["too salty", "3/4 tsp kosher salt"],
    ["not salty enough", "1 1/4 tsp kosher salt"],
    ["It needs a bit more garlic", "4 cloves garlic, minced"],
    ["go easy on the salt", "3/4 tsp kosher salt"],
    ["double the garlic", "6 cloves garlic, minced"],
    ["cut the flour by half", "1 cup (120 g) flour"],
    ["more egg", "2 eggs"],
    ["2 eggs", "2 eggs"],
    ["fewer carrots", "1-2 carrots"],
    ["1/2 tsp salt is plenty", "1/2 tsp kosher salt"],
    ["less cayenne", "1/4 tsp cayenne pepper"],
    ["less sugar in the glaze", "1/3 cup powdered sugar"],
    ["more tomatoes", "2 (14 oz) can tomatoes"],
  ])("%s", (note, after) => expect(one(note)).toEqual([after]));

  it("ticks the plain one of several, and shows the rest", () => {
    expect(one("Less sugar")).toEqual([
      "3/4 cup granulated sugar",
      "?1/3 cup powdered sugar",
    ]);
    expect(one("less pepper")).toEqual([
      "1/8 tsp black pepper",
      "?1/4 tsp cayenne pepper",
    ]);
  });

  it("says which steps give an amount themselves", () => {
    expect(readNoteChanges("less garlic", recipe)[0].aside).toBe(
      "Step 2 says an amount of it too. That stays as it is.",
    );
  });
});

describe("times and heat", () => {
  it.each([
    [
      "Bake 5 minutes longer",
      "Bake at 350°F for 50 to 55 minutes. Cool 10 minutes.",
    ],
    [
      "10 min less in the oven",
      "Bake at 350°F for 35 to 40 minutes. Cool 10 minutes.",
    ],
    ["simmer 20 minutes less", "Simmer the sauce 50 minutes."],
  ])("%s", (note, after) => expect(one(note)).toEqual([after]));

  it("moves the oven everywhere the steps say it, both scales", () => {
    const after = [
      "Preheat the oven to 375°F (190°C).",
      "Bake at 375°F for 45 to 50 minutes. Cool 10 minutes.",
    ];
    expect(one("bake at 375")).toEqual(after);
    expect(one("25 degrees hotter")).toEqual(after);
  });

  it("asks which step when it could be several", () => {
    expect(one("cook 5 more minutes")).toEqual([
      "?Bake at 350°F for 50 to 55 minutes. Cool 10 minutes.",
      "?Simmer the sauce 1 hour 15 minutes.",
    ]);
  });
});

describe("a note of several wishes", () => {
  it("reads each on its own", () => {
    expect(read("Less salt, and more garlic. Bake 5 min less")).toEqual([
      ["3/4 tsp kosher salt"],
      ["4 cloves garlic, minced"],
      ["Bake at 350°F for 40 to 45 minutes. Cool 10 minutes."],
    ]);
  });

  it("makes one change of two about one step", () => {
    const wishes = readNoteChanges("bake at 375 and 5 minutes less", recipe);
    expect(wishes[0].edits[1].options[0].text).toBe(
      "Bake at 375°F for 40 to 45 minutes. Cool 10 minutes.",
    );
    expect(wishes[1]).toEqual({
      said: "5 minutes less",
      edits: [],
      aside: "It’s in the change above.",
      covered: true,
    });
  });

  it("keeps what it can't place, and says why", () => {
    expect(
      readNoteChanges("More tang. Use the big pan!", recipe).map(
        ({ said, edits, aside }) => [said, edits.length, aside],
      ),
    ).toEqual([
      ["More tang", 0, "The recipe has no line for tang."],
      ["Use the big pan", 0, "I can’t tell which line this changes."],
    ]);
  });

  it("has nothing to say of a recipe with no lines", () => {
    expect(readNoteChanges("Less salt", {})[0].edits).toEqual([]);
  });
});
