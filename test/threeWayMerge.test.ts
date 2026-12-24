// A form's edits merged with a newer version of what it was opened on
// (`common/util/threeWayMerge.ts`), over the recipe form's and the group
// form's own fields.

import { describe, expect, it } from "vitest";

import { recipeToFormValues } from "recipe-website-common/components/Form/formContext";
import {
  changedPictures,
  RECIPE_MERGE_FIELDS,
} from "recipe-website-common/components/Form/recipeMerge";
import {
  GROUP_MERGE_FIELDS,
  groupMergeValues,
} from "recipe-website-common/components/Form/Group/groupMerge";
import type { Group, Recipe } from "recipe-website-common/controller/types";
import {
  mergedValues,
  openClashes,
  planMerge,
} from "recipe-website-common/util/threeWayMerge";

const lines = (...text: string[]) => text.map((ingredient) => ({ ingredient }));

const base: Recipe = {
  name: "Stew",
  date: 1000,
  description: "Warm.",
  prepTime: 10,
  tags: ["dinner", "beef"],
  ingredients: lines("1 lb beef", "2 carrots", "1 onion"),
  instructions: [{ text: "Brown the beef." }, { text: "Simmer." }],
  source: { url: "https://a.example/stew", name: "A" },
};

function plan(mine: Partial<Recipe>, theirs: Partial<Recipe>, slug = "stew") {
  const [b, m, t] = [
    recipeToFormValues(base, "stew"),
    recipeToFormValues({ ...base, ...mine }, "stew"),
    recipeToFormValues({ ...base, ...theirs }, slug),
  ];
  const { rows, mineOnly } = planMerge(RECIPE_MERGE_FIELDS, b, m, t);
  return {
    rows,
    kinds: Object.fromEntries(rows.map((row) => [row.field.key, row.kind])),
    mineOnly: mineOnly.map((field) => field.key),
    merged: (picks = {}) => mergedValues(m, rows, picks),
  };
}

describe("a recipe form's edits and a newer version", () => {
  it("keeps both when they changed different fields", () => {
    const { kinds, mineOnly, merged } = plan(
      { description: "Warm and slow." },
      { prepTime: 20, notes: ["Freezes well."] },
    );
    expect(kinds).toEqual({ prepTime: "theirs", notes: "theirs" });
    expect(mineOnly).toEqual(["description"]);
    expect(merged()).toMatchObject({
      description: "Warm and slow.",
      prepTime: 20,
      notes: ["Freezes well."],
    });
  });

  it("has nothing to say when both hold the same change, or nothing moved", () => {
    expect(plan({ prepTime: 20 }, { prepTime: 20 }).rows).toEqual([]);
    expect(plan({}, {}).rows).toEqual([]);
    /* 0 minutes, no minutes and blank text are the same nothing. */
    expect(plan({}, { cookTime: 0, recipeYield: "" }).rows).toEqual([]);
  });

  it("joins edits to different lines, one added and one taken out", () => {
    const { kinds, merged } = plan(
      { ingredients: lines("2 lb beef", "2 carrots", "1 onion") },
      { ingredients: lines("1 lb beef", "2 carrots", "1 cup stock") },
    );
    expect(kinds).toEqual({ ingredients: "joined" });
    expect(merged().ingredients).toEqual(
      lines("2 lb beef", "2 carrots", "1 cup stock"),
    );
    expect(
      plan(
        { ingredients: lines("1 lb beef", "1 onion") },
        {
          ingredients: lines("1 lb beef", "2 carrots", "1 onion", "1 bay leaf"),
        },
      ).merged().ingredients,
    ).toEqual(lines("1 lb beef", "1 onion", "1 bay leaf"));
  });

  it("joins two changes to different parts of one step", () => {
    const { kinds, merged } = plan(
      { instructions: [{ text: "Brown the beef well." }, { text: "Simmer." }] },
      {
        instructions: [
          { text: "Brown the beef.", uses: ["beef"] },
          { text: "Simmer." },
        ],
      },
    );
    expect(kinds).toEqual({ instructions: "joined" });
    expect(merged().instructions).toEqual([
      { text: "Brown the beef well.", uses: ["beef"] },
      { text: "Simmer." },
    ]);
  });

  it("asks about one line both changed, and takes the side picked", () => {
    const { rows, kinds, merged } = plan(
      { ingredients: lines("2 lb beef", "2 carrots", "1 onion") },
      { ingredients: lines("3 lb beef", "2 carrots", "1 onion") },
    );
    expect(kinds).toEqual({ ingredients: "clash" });
    expect(openClashes(rows, {})).toHaveLength(1);
    expect(openClashes(rows, { ingredients: "theirs" })).toHaveLength(0);
    expect(merged({ ingredients: "theirs" }).ingredients?.[0]).toEqual({
      ingredient: "3 lb beef",
    });
    expect(merged({ ingredients: "mine" }).ingredients?.[0]).toEqual({
      ingredient: "2 lb beef",
    });
  });

  it("asks when both added a line in the same place", () => {
    const { kinds } = plan(
      { ingredients: [...base.ingredients!, ...lines("1 cup wine")] },
      { ingredients: [...base.ingredients!, ...lines("1 cup stock")] },
    );
    expect(kinds).toEqual({ ingredients: "clash" });
  });

  it("joins tags as a set, and never half of a citation", () => {
    const { kinds, merged } = plan(
      {
        tags: ["dinner", "beef", "slow"],
        source: { url: "https://a.example/stew", name: "A", author: "Ann" },
      },
      {
        tags: ["beef", "winter"],
        source: { url: "https://b.example/stew", name: "B" },
      },
    );
    expect(kinds).toEqual({ tags: "joined", source: "clash" });
    expect(merged({ source: "mine" }).tags).toEqual(["beef", "slow", "winter"]);
  });

  it("follows a rename the form had no part in", () => {
    const { kinds, merged } = plan({ description: "Mine." }, {}, "beef-stew");
    expect(kinds).toEqual({ slug: "theirs" });
    expect(merged()).toMatchObject({ slug: "beef-stew", description: "Mine." });
  });

  it("says which files the newer version has others of", () => {
    expect(
      changedPictures({ image: "a.jpg" }, { image: "b.jpg", video: "v.mp4" }),
    ).toEqual(["picture", "video"]);
    expect(changedPictures({ image: "a.jpg" }, { image: "a.jpg" })).toEqual([]);
  });

  it("shows every kind of value as lines", () => {
    for (const field of RECIPE_MERGE_FIELDS) {
      expect(Array.isArray(field.lines(undefined))).toBe(true);
    }
    const line = (key: string, value: unknown) =>
      RECIPE_MERGE_FIELDS.find((field) => field.key === key)!.lines(value);
    expect(line("date", Date.UTC(2026, 11, 3, 14, 5))).toEqual([
      "3 Dec 2026, 14:05 UTC",
    ]);
    expect(
      line("timelines", [
        { events: [{ name: "Rise", activeTime: false, defaultLength: 60 }] },
      ]),
    ).toEqual(["Timeline 1: Rise 60 min"]);
  });
});

describe("a plan's rows and a newer version", () => {
  const stored: Group = {
    name: "Week",
    date: 1,
    kind: "meal-plan",
    items: [
      { recipe: "stew", label: "Mon" },
      { recipe: "pie" },
      { recipe: "soup" },
    ],
  };
  const values = (items: Group["items"]) =>
    groupMergeValues({ ...stored, items }, "week");

  it("holds a dish added here and one taken off elsewhere", () => {
    const [b, m, t] = [
      values(stored.items),
      values([
        { recipe: "stew", label: "Mon", scale: "2" },
        { recipe: "pie" },
        { recipe: "soup" },
      ]),
      values([{ recipe: "stew", label: "Mon" }, { recipe: "soup" }]),
    ];
    const { rows } = planMerge(GROUP_MERGE_FIELDS, b, m, t);
    /* Doubled here, and the dish under it taken off there. */
    expect(rows).toHaveLength(1);
    expect(rows[0].kind).toBe("joined");
    expect(rows[0].merged).toEqual([
      { recipe: "stew", label: "Mon", scale: "2" },
      { recipe: "soup" },
    ]);
    /* But not doubled here and taken off there. */
    expect(
      planMerge(GROUP_MERGE_FIELDS, b, m, values([{ recipe: "pie" }])).rows[0]
        .kind,
    ).toBe("clash");
    const apart = planMerge(
      GROUP_MERGE_FIELDS,
      b,
      values([...stored.items!, { recipe: "bread" }]),
      t,
    ).rows;
    expect(apart[0].kind).toBe("joined");
    expect(apart[0].merged).toEqual([
      { recipe: "stew", label: "Mon" },
      { recipe: "soup" },
      { recipe: "bread" },
    ]);
  });

  it("shows a row the way a person reads it", () => {
    const items = GROUP_MERGE_FIELDS.find((field) => field.key === "items")!;
    expect(
      items.lines([
        { recipe: "stew", label: "Mon · Dinner", scale: "2", note: "early" },
        { group: "thanksgiving" },
        { recipe: "cookies", variation: { picks: { nut: "pistachio" } } },
      ]),
    ).toEqual([
      "Mon · Dinner: stew ×2 (early)",
      "group thanksgiving",
      "cookies [nut:pistachio]",
    ]);
  });
});
