// @vitest-environment node
//
// Recipes for one dish compared, in code alone: brought to one size, what each
// has more or less of, and every difference with the line it comes from. On
// made-up millionaire shortbreads under six different names.

import { describe, expect, it } from "vitest";

import {
  compareSheet,
  mostUsual,
  oddOneOut,
  setsApart,
} from "@discontent/cms/compare/sheet";
import {
  differenceWords,
  lineAnchor,
  setScales,
  setSheet,
  setSizeNote,
  setSizes,
  usualWords,
  type SetSide,
  type SetSize,
} from "../websites/recipe-website/common/util/compareSet";
import {
  compareSetFrom,
  compareSetHref,
} from "../websites/recipe-website/common/util/compareSetLink";
import { compareSetSide } from "../websites/recipe-website/common/util/compareSetSide";
import { compareTables } from "../websites/recipe-website/common/util/compareSide";
import {
  compareAsk,
  findVersions,
  whyWords,
} from "../websites/recipe-website/common/util/compareFind";
import { flattenMarkdown } from "../websites/recipe-website/common/controller/buildIndexValue";
import { readGramsBankEntries } from "../websites/recipe-website/common/controller/data/readGramsBank";
import { readNutritionBankData } from "../websites/recipe-website/common/controller/data/readNutritionBank";
import type { Recipe } from "../websites/recipe-website/common/controller/types";
import { NOT_SHORTBREADS, SHORTBREADS, line } from "./support/shortbreads";

const tables = compareTables(
  await readGramsBankEntries("/no/content/here"),
  await readNutritionBankData("/no/content/here"),
);
const sidesOf = (recipes: Readonly<Record<string, Recipe>>) =>
  Object.entries(recipes).map(([slug, recipe]) =>
    compareSetSide(slug, recipe, tables),
  );
const SIDES = sidesOf(SHORTBREADS);
const at = (slug: string) => SIDES.findIndex((side) => side.slug === slug);
const FIELDS = compareSheet(setSheet(SIDES));
const said = (slug: string) => setsApart(FIELDS, at(slug)).map(differenceWords);

describe("a set brought to one size", () => {
  it("goes by what the batch weighs, and offers the others that all have", () => {
    expect(setSizes(SIDES)).toEqual([
      "weight",
      "flour",
      "pan",
      "servings",
      "written",
    ]);
    expect(setSizeNote(SIDES, "weight")).toBe(
      "Each is brought to the same batch weight, 1.4 kg, the middle of the 6.",
    );
    const scales = setScales(SIDES, "weight");
    const weights = SIDES.map(({ weight }, index) => weight! * scales[index]);
    for (const weight of weights) expect(weight).toBeCloseTo(weights[0], 6);
    expect(setScales(SIDES, "written")).toEqual([1, 1, 1, 1, 1, 1]);
  });

  it("leaves amounts as the recipes have them when asked", () => {
    const butter = compareSheet(setSheet(SIDES, "written")).find(
      ({ key }) => key === "butter",
    );
    expect(butter?.cells[at("easy-millionaire-shortbread")]?.text).toMatch(
      /cup/,
    );
  });

  it("works the same at every size a set has", () => {
    for (const size of setSizes(SIDES) as SetSize[]) {
      const fields = compareSheet(setSheet(SIDES, size));
      expect(fields.length, size).toBeGreaterThan(10);
      for (const { cells } of fields) expect(cells).toHaveLength(6);
    }
  });
});

describe("what sets each apart", () => {
  it("finds the one whose caramel is another thing", () => {
    expect(SIDES[oddOneOut(FIELDS, 6)!].slug).toBe(
      "salted-caramel-millionaire-bars",
    );
    expect(said("salted-caramel-millionaire-bars").slice(0, 3)).toEqual([
      "no sweetened condensed milk",
      "3.7× the sugar",
      "the only one with heavy cream",
    ]);
    expect(SIDES[mostUsual(FIELDS, 6)].slug).toBe("millionaires-shortbread");
  });

  it("says amounts, oven, times and what the steps do", () => {
    const brown = said("brown-butter-millionaires-shortbread");
    expect(brown).toContain("35% more butter");
    expect(brown).toContain("oven 25°F cooler (325°F)");
    expect(brown).toContain("the only one that browns the butter");
    expect(brown).toContain("chills 1 h");
    expect(said("easy-millionaire-shortbread")).toContain(
      "total time 1 h 40 min shorter (1 h 20 min)",
    );
    expect(said("caramel-slice")).toContain(
      "the only one with desiccated coconut",
    );
  });

  it("says when an amount isn't given, and guesses none", () => {
    expect(said("easy-millionaire-shortbread")).toContain(
      "doesn't say how much salt",
    );
    const salt = FIELDS.find(({ key }) => key === "salt");
    const cell = salt?.cells[at("easy-millionaire-shortbread")];
    expect(cell).toMatchObject({ text: "flaky salt", unsaid: true });
    expect(cell?.value).toBeUndefined();
    /* And what couldn't be weighed is named. */
    expect(SIDES[at("caramel-slice")].unweighed).toContain(
      "1 cup desiccated coconut",
    );
  });

  it("ties every difference to lines the recipe has", () => {
    for (const [index, side] of SIDES.entries()) {
      const own = new Set(side.lines.map(({ id }) => id));
      for (const { field, cell } of setsApart(FIELDS, index)) {
        for (const each of cell?.lines ?? []) {
          expect(own, `${side.slug} ${field.key}`).toContain(each);
        }
        if (cell && field.group === "Ingredients") {
          expect(cell.lines.length, field.key).toBeGreaterThan(0);
        }
      }
    }
  });

  it("numbers lines as the recipe page does, headings counted", () => {
    const side = SIDES[at("millionaires-shortbread")];
    const stored = SHORTBREADS["millionaires-shortbread"].ingredients!;
    for (const { id, text } of side.lines) {
      if (!id.startsWith("i")) continue;
      const own = stored[Number(id.slice(1)) - 1];
      expect(own.type).not.toBe("heading");
      expect(flattenMarkdown(own.ingredient)).toBe(text);
    }
    expect(lineAnchor("i3")).toBe("ingredient-3");
    expect(lineAnchor("s4")).toBe("step-4");
  });

  it("says what is usual, and of how many", () => {
    const usual = usualWords(FIELDS);
    expect(usual).toContain("sweetened condensed milk about 405 g (5 of 6)");
    expect(usual).toContain("oven 350°F");
    expect(usual).toContain("pan 9 × 13");
  });
});

describe("a set that can't be brought to one size", () => {
  const bare = (name: string, ingredients: string[]): Recipe =>
    ({
      name,
      date: 1,
      ingredients: ingredients.map(line),
      instructions: [{ text: "Mix." }],
    }) as Recipe;

  it("is compared as written, and compares two", () => {
    const sides: SetSide[] = sidesOf({
      one: bare("One", ["a handful of oats", "some honey"]),
      two: bare("Two", ["1 cup oats", "raisins"]),
    });
    expect(setSizes(sides)).toEqual(["written"]);
    const fields = compareSheet(setSheet(sides));
    expect(oddOneOut(fields, 2)).toBeUndefined();
    expect(setsApart(fields, 1).map(differenceWords)).toContain(
      "the only one with raisins",
    );
  });
});

describe("finding the versions of a dish", () => {
  const rows = Object.entries({ ...SHORTBREADS, ...NOT_SHORTBREADS }).map(
    ([slug, { name, ingredients }]) => ({
      slug,
      name,
      ingredients: ingredients!
        .filter(({ type }) => type !== "heading")
        .map(({ ingredient }) => flattenMarkdown(ingredient)),
    }),
  );
  const DISH = "millionaire shortbread";

  it("reads the dish out of the ask", () => {
    const cases: [string, string, string[]][] = [
      [
        "I'd like to compare all millionaire shortbread recipes we have and highlight the differences",
        DISH,
        [],
      ],
      [
        "comparing all millionaire shortbread recipes we have and highlighting the differences",
        DISH,
        [],
      ],
      ["compare my 4 pumpkin pie recipes", "pumpkin pie", []],
      ["how do my brownies differ?", "brownies", []],
      ["Compare these 4 recipes", "", []],
      ["compare my recipes", "", []],
      [
        "what's the difference between the pernil and the pulled pork",
        "pernil and the pulled pork",
        ["pernil", "pulled pork"],
      ],
      ["compare Sally's brownies vs. fudge brownies", "", []],
    ];
    for (const [ask, subject, named] of cases) {
      const read = compareAsk(ask);
      if (subject || !/ vs/.test(ask)) expect(read.subject, ask).toBe(subject);
      if (/ vs/.test(ask)) expect(read.named).toHaveLength(2);
      else expect(read.named, ask).toEqual(named);
    }
  });

  it("finds them by name, by other names, and by what they're made of", () => {
    const found = findVersions(rows, DISH, [
      "caramel shortbread",
      "caramel slice",
    ]);
    expect(
      found.map(({ slug, sure }) => [slug, sure]).filter(([, sure]) => sure),
    ).toEqual([
      ["millionaires-shortbread", true],
      ["easy-millionaire-shortbread", true],
      ["brown-butter-millionaires-shortbread", true],
    ]);
    const whys = new Map(
      found.map(({ slug, why }) => [slug, whyWords(why, DISH)]),
    );
    expect(whys.get("caramel-slice")).toBe(
      "“Caramel slice” is another name for it.",
    );
    expect(whys.get("salted-caramel-millionaire-bars")).toBe(
      "Its name says “millionaire”.",
    );
    expect(whys.has("chicken-soup")).toBe(false);
  });

  it("finds one with quite another name by its ingredients", () => {
    const twin = {
      ...rows.find(({ slug }) => slug === "millionaires-shortbread")!,
      slug: "grannys-tray-bake",
      name: "Granny's Tray Bake",
    };
    const found = findVersions([...rows, twin], DISH);
    const own = found.find(({ slug }) => slug === "grannys-tray-bake");
    expect(own).toMatchObject({ sure: false, why: { how: "alike" } });
    expect(whyWords(own!.why, DISH)).toMatch(
      /^It's made of the same things: .*condensed milk/,
    );
  });
});

describe("the link to a set", () => {
  it("carries the recipes and the dish, and nothing that isn't a slug", () => {
    const href = compareSetHref(["a", "b-c"], "millionaire shortbread");
    expect(href).toBe(
      "/curator?job=compare&r=a,b-c&of=millionaire%20shortbread",
    );
    const read = (query: string) => compareSetFrom(new URLSearchParams(query));
    expect(read(href.split("?")[1])).toEqual({
      slugs: ["a", "b-c"],
      subject: "millionaire shortbread",
    });
    expect(read("r=a,a,../b,%2Fc,,d").slugs).toEqual(["a", "d"]);
    expect(read("").slugs).toEqual([]);
    const many = Array.from({ length: 40 }, (_, each) => `r${each}`);
    expect(read(`r=${many.join(",")}`).slugs).toHaveLength(24);
  });
});
