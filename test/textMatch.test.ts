// @vitest-environment node
//
// 71a: what `/search`'s "Also look in steps and notes" finds — only recipes
// the index's own fields don't answer, by the curator's rules (51c).

import { describe, expect, it } from "vitest";
import { recipeTextDocument } from "../websites/recipe-website/common/controller/data/readRecipeTexts";
import {
  findInText,
  freeTextWords,
  textEntry,
} from "../websites/recipe-website/common/util/textMatch";

const recipes = [
  {
    slug: "carnitas",
    name: "Pork Carnitas",
    ingredients: ["3 lb pork shoulder"],
  },
  { slug: "cake", name: "Dutch Cocoa Cake", ingredients: ["cocoa"] },
  { slug: "stew", name: "Dutch Oven Stew", ingredients: ["beef"] },
  { slug: "creme", name: "Crème Fraîche", description: "Cultured cream" },
  { slug: "bare", name: "Bare" },
];
const entries = new Map(
  Object.entries({
    carnitas: {
      steps: ["Season the pork.", "Heat oil in a large Dutch oven."],
      notes: [],
    },
    cake: { steps: ["Preheat the oven."], notes: ["Keeps for 3 days."] },
    stew: { steps: ["Brown the beef in the Dutch oven."], notes: [] },
    creme: { steps: ["Stir."], notes: ["Use a clean jar for the purée."] },
  }).map(([slug, text]) => [slug, textEntry(text)]),
);
const find = (query: string) =>
  Object.fromEntries(findInText(recipes, entries, freeTextWords(query)));

describe("findInText", () => {
  it("finds a phrase in a step, and says which", () => {
    expect(find("dutch oven")).toEqual({
      carnitas: {
        field: "steps",
        number: 2,
        text: "Heat oil in a large Dutch oven.",
        phrase: true,
      },
      /* "Dutch" from its name and "oven" from a step: every word is there. */
      cake: {
        field: "steps",
        number: 1,
        text: "Preheat the oven.",
        phrase: false,
      },
    });
  });

  it("leaves out a recipe its own fields answer whole", () => {
    expect(find("dutch oven")).not.toHaveProperty("stew");
    expect(find("beef")).toEqual({});
  });

  it("needs every word the fields miss", () => {
    expect(find("cake jar")).toEqual({});
    expect(Object.keys(find("pork oven"))).toEqual(["carnitas"]);
  });

  it("reads notes, folds accents, and matches as a word is typed", () => {
    expect(find("puree").creme).toMatchObject({ field: "notes", number: 1 });
    expect(Object.keys(find("ja"))).toEqual(["creme"]);
    /* Inside a word is no match. */
    expect(find("ven")).toEqual({});
  });

  it("finds nothing for no words", () => {
    expect(find("  ")).toEqual({});
  });
});

describe("recipeTextDocument", () => {
  it("leaves out recipes with neither steps nor notes", () => {
    expect(
      recipeTextDocument(
        new Map([
          ["a", { steps: ["Mix."], notes: [] }],
          ["b", { steps: [], notes: [] }],
        ]),
      ),
    ).toEqual({ a: { steps: ["Mix."], notes: [] } });
  });
});
