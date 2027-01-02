// @vitest-environment node
//
// 72a: the library — every recipe, plan and term as one document — and the
// pages worked out from it in the browser (`library/views.ts`), against the
// server's own readers over the same content: what a reader sees with the
// editor out of reach is what the editor would have shown.

import { rm } from "fs-extra";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";

/* The cached readers take the content directory as they load. */
const { contentDirectory, previous } = await vi.hoisted(async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const had = process.env.CONTENT_DIRECTORY;
  process.env.CONTENT_DIRECTORY = mkdtempSync(join(tmpdir(), "library-"));
  return { contentDirectory: process.env.CONTENT_DIRECTORY, previous: had };
});

/* No Next render here: the cached readers read. */
vi.mock("next/cache", async (original) => ({
  ...(await original<object>()),
  unstable_cache: (read: unknown) => read,
}));

import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import { createGroup } from "../websites/recipe-website/editor/controller/curation/groups";
import {
  createRecipe,
  updateRecipe,
} from "../websites/recipe-website/editor/controller/curation/recipes";
import {
  createTerm,
  updateTerm,
} from "../websites/recipe-website/editor/controller/curation/terms";
import { groupItems } from "../websites/recipe-website/common/controller/data/readGroupItem";
import { groupsByGroupReads } from "../websites/recipe-website/common/controller/data/readGroupsByGroup";
import { groupsByRecipeReads } from "../websites/recipe-website/common/controller/data/readGroupsByRecipe";
import { readDrinksPage } from "../websites/recipe-website/common/controller/data/readDrinksPage";
import {
  readHolidayAlmanac,
  readHolidayMenu,
} from "../websites/recipe-website/common/controller/data/readHolidays";
import {
  libraryAbout,
  readLibrary,
} from "../websites/recipe-website/common/controller/data/readLibrary";
import { readCompareSides } from "../websites/recipe-website/common/controller/data/readCompareSides";
import { readDrinkMenu } from "../websites/recipe-website/common/controller/data/readDrinkMenu";
import { readDrinkParty } from "../websites/recipe-website/common/controller/data/readDrinkParty";
import { readDrinkRound } from "../websites/recipe-website/common/controller/data/readDrinkRound";
import { readInSeason } from "../websites/recipe-website/common/controller/data/readInSeason";
import {
  readCurrentReviewYear,
  readYearReview,
} from "../websites/recipe-website/common/controller/data/readYearReview";
import { readPlanPage } from "../websites/recipe-website/common/controller/data/readPlanPage";
import { recipeItems } from "../websites/recipe-website/common/controller/data/readRecipeItem";
import {
  readTagBoardPage,
  readTagOptions,
  resolveTermPage,
} from "../websites/recipe-website/common/controller/data/readTermPage";
import { resolveGroupItems } from "../websites/recipe-website/common/controller/data/resolveGroupItems";
import type { Recipe } from "../websites/recipe-website/common/controller/types";
import {
  libraryRecipe,
  parseLibrary,
  recipeVersion,
  type Library,
} from "../websites/recipe-website/common/library/library";
import {
  libraryCompareSides,
  libraryCurrentYear,
  libraryDrinkChoices,
  libraryDrinkParty,
  libraryDrinkRound,
  libraryInSeason,
  libraryTagOptions,
  libraryYear,
} from "../websites/recipe-website/common/library/book";
import {
  findGroup,
  findRecipe,
  groupAppearsIn,
  libraryAlmanac,
  libraryDrinks,
  libraryGroups,
  libraryHoliday,
  libraryPlan,
  libraryRecipes,
  libraryTagBoard,
  libraryTerm,
  recipeAppearsIn,
} from "../websites/recipe-website/common/library/views";

let library: Library;
/** Through JSON, as the browser gets it. */
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value ?? null));

beforeAll(async () => {
  const ctx: CurationContext = { contentDirectory };
  for (const term of [
    { label: "Holidays", slug: "holidays" },
    { label: "Christmas", parent: "holidays", aliases: ["Xmas"] },
    { label: "Easter", parent: "holidays", description: "Spring." },
    { label: "Course", slug: "course" },
    { label: "Dessert", parent: "course", aliases: ["Sweets"] },
    { label: "Main", parent: "course" },
    { label: "Drink", slug: "drink" },
    { label: "Sour", parent: "drink" },
  ]) {
    await createTerm(ctx, term);
  }
  for (const recipe of [
    {
      name: "Sugar Cookies",
      tags: ["Christmas", "dessert"],
      date: 1_000,
      prepTime: 20,
      cookTime: 12,
      ingredients: ["1 cup butter", "2 cups flour"],
      instructions: ["Mix the butter and flour.", "Bake 12 minutes."],
    },
    { name: "Roast Ham", tags: ["Christmas", "main"], date: 2_000 },
    {
      name: "Eggnog Sour",
      tags: ["christmas", "drink", "sour"],
      date: 3_000,
      ingredients: [
        "2 oz bourbon",
        "1 oz lemon juice",
        "1/2 oz [clove syrup](/recipe/clove-syrup)",
      ],
      instructions: ["Shake with ice."],
      source: { url: "https://www.example.com/eggnog" },
    },
    {
      name: "Clove Syrup",
      date: 3_500,
      ingredients: ["1 cup sugar", "1 cup water"],
      recipeYield: "1 cup",
    },
    {
      name: "Carrot Cake",
      tags: ["easter", "dessert"],
      date: 4_000,
      cookTime: 50,
      ingredients: ["3 cups grated carrots", "2 cups flour", "6 apples"],
    },
    { name: "Weeknight Pasta", tags: ["main"], date: 5_000 },
  ]) {
    await createRecipe(ctx, recipe);
  }
  await updateTerm(ctx, "christmas", { pinned: ["roast-ham"] });
  await createGroup(ctx, {
    name: "Cookie Box",
    tags: ["dessert"],
    date: 6_000,
    items: [{ recipe: "sugar-cookies", scale: "2" }],
  });
  await createGroup(ctx, {
    name: "Christmas Dinner",
    kind: "meal-plan",
    tags: ["christmas"],
    date: 7_000,
    items: [
      { recipe: "roast-ham", label: "Dinner" },
      { recipe: "sugar-cookies", label: "Dessert", note: "Ahead" },
      { group: "cookie-box" },
    ],
  });
  await updateRecipe(ctx, "weeknight-pasta", { slug: "easy-pasta" });
  library = parseLibrary(plain(await readLibrary({ asOf: 9_000 })))!;
}, 60_000);

afterAll(async () => {
  await closeCachedEnvironments();
  if (previous === undefined) delete process.env.CONTENT_DIRECTORY;
  else process.env.CONTENT_DIRECTORY = previous;
  await rm(contentDirectory, { recursive: true, force: true });
});

describe("the library", () => {
  it("holds everything, as of when it was read", () => {
    expect(library.asOf).toBe(9_000);
    expect(Object.keys(library.recipes).sort()).toEqual([
      "carrot-cake",
      "clove-syrup",
      "easy-pasta",
      "eggnog-sour",
      "roast-ham",
      "sugar-cookies",
    ]);
    expect(Object.keys(library.groups).sort()).toEqual([
      "christmas-dinner",
      "cookie-box",
    ]);
    expect(libraryAbout(library, [640])).toEqual({
      format: 1,
      asOf: 9_000,
      recipes: 6,
      photoWidths: [640],
    });
  });

  it("carries the fields the pages draw, and no field added later", () => {
    const recipe = {
      name: "Soup",
      date: 1,
      ingredients: [{ ingredient: "1 onion" }],
      secret: "x",
    } as unknown as Recipe;
    expect(libraryRecipe(recipe)).toEqual({
      name: "Soup",
      date: 1,
      ingredients: [{ ingredient: "1 onion" }],
    });
  });

  it("stamps a recipe by what it carries: the same everywhere, moved by a change", () => {
    const recipe = library.recipes["sugar-cookies"];
    expect(library.versions["sugar-cookies"]).toBe(recipeVersion(recipe));
    expect(recipeVersion({ ...recipe, name: "Other" })).not.toBe(
      recipeVersion(recipe),
    );
    expect(recipeVersion(recipe)).toMatch(/^[0-9a-z]+$/);
  });

  it("is refused in another shape", () => {
    for (const value of [
      null,
      [],
      "x",
      { ...library, format: 2 },
      { ...library, asOf: "now" },
      { ...library, recipes: [] },
      { ...library, tree: undefined },
    ]) {
      expect(parseLibrary(value)).toBeUndefined();
    }
  });
});

describe("the pages worked out from it match the server's", () => {
  it("the lists, newest first", () => {
    expect(libraryRecipes(library).map(({ slug }) => slug)).toEqual([
      "easy-pasta",
      "carrot-cake",
      "clove-syrup",
      "eggnog-sour",
      "roast-ham",
      "sugar-cookies",
    ]);
    expect(libraryGroups(library).map(({ slug }) => slug)).toEqual([
      "christmas-dinner",
      "cookie-box",
    ]);
  });

  it("a recipe, by the slug it was renamed from too", async () => {
    expect(findRecipe(library, "weeknight-pasta")?.slug).toBe("easy-pasta");
    expect(findRecipe(library, "constructor")).toBeUndefined();
    const read = await recipeItems.read("sugar-cookies");
    expect(findRecipe(library, "sugar-cookies")?.recipe).toEqual(
      plain(libraryRecipe(read!)),
    );
  });

  it("the plans a recipe or a plan is in", async () => {
    const byRecipe = (await groupsByRecipeReads.read())!;
    const byGroup = (await groupsByGroupReads.read())!;
    expect(plain(recipeAppearsIn(library, "sugar-cookies"))).toEqual(
      plain(byRecipe["sugar-cookies"]),
    );
    expect(recipeAppearsIn(library, "sugar-cookies")).toHaveLength(2);
    expect(plain(groupAppearsIn(library, "cookie-box"))).toEqual(
      plain(byGroup["cookie-box"]),
    );
  });

  it("a plan's page", async () => {
    const group = (await groupItems.read("christmas-dinner"))!;
    const server = await readPlanPage(
      group,
      "christmas-dinner",
      await resolveGroupItems(group),
    );
    expect(findGroup(library, "christmas-dinner")).toBeDefined();
    expect(plain(await libraryPlan(library, "christmas-dinner"))).toEqual(
      plain(server),
    );
    expect(server.rows).toHaveLength(3);
  });

  it("the tags: the board, a term, an alias, one that is gone", async () => {
    expect(plain(libraryTagBoard(library))).toEqual(
      plain(await readTagBoardPage()),
    );
    for (const slug of ["dessert", "course", "christmas", "sour"]) {
      const ours = libraryTerm(library, slug);
      expect(plain(ours), slug).toEqual({
        term: plain(await resolveTermPage(slug)),
      });
    }
    expect(libraryTerm(library, "sweets")).toEqual({ alias: "dessert" });
    expect(libraryTerm(library, "nothing")).toBeUndefined();
  });

  it("the holidays and drinks", async () => {
    expect(plain(libraryAlmanac(library))).toEqual(
      plain(await readHolidayAlmanac()),
    );
    for (const slug of ["christmas", "easter"]) {
      const server = await readHolidayMenu(slug);
      expect(plain(libraryHoliday(library, slug)), slug).toEqual(
        plain({ menu: server && "menu" in server ? server.menu : null }),
      );
    }
    expect(libraryHoliday(library, "xmas")).toEqual({ alias: "christmas" });
    expect(plain(libraryDrinks(library))).toEqual(
      plain(await readDrinksPage()),
    );
  });

  it("what can be made, by the tags it is picked by", async () => {
    expect(plain(libraryTagOptions(library))).toEqual(
      plain(await readTagOptions()),
    );
  });

  it("what is in season, where the owner lives", async () => {
    for (const region of ["new-england", "united-states"] as const) {
      const ours = libraryInSeason(library, region);
      expect(plain(ours), region).toEqual(plain(await readInSeason(region)));
      expect(
        ours.find(({ key }) => key === "apples")?.recipes.map((r) => r.slug),
      ).toEqual(["carrot-cake"]);
    }
  });

  it("recipes side by side, one by a slug it was renamed from", async () => {
    const slugs = ["sugar-cookies", "weeknight-pasta", "nothing"];
    const ours = libraryCompareSides(library, slugs);
    expect(plain(ours)).toEqual(plain(await readCompareSides(slugs)));
    expect(ours["weeknight-pasta"]?.slug).toBe("easy-pasta");
    expect(ours.nothing).toBeNull();
  });

  it("a year, and the one that opens first", async () => {
    const now = Date.now();
    for (const timeZone of ["America/New_York", "Asia/Tokyo"]) {
      const year = libraryCurrentYear(library, now, timeZone);
      expect(year).toBe(await readCurrentReviewYear(timeZone));
      const ours = libraryYear(library, year!, now, timeZone);
      expect(plain(ours)).toEqual(plain(await readYearReview(year!, timeZone)));
      expect(ours?.review.recipes).toBe(6);
    }
    expect(libraryYear(library, 1999, now)).toBeNull();
  });

  it("the drinks for a round and a party", async () => {
    const choices = libraryDrinkChoices(library);
    expect(plain(choices)).toEqual(plain((await readDrinkMenu()).drinks));
    expect(choices.map(({ slug }) => slug)).toEqual(["eggnog-sour"]);
    expect(plain(libraryDrinkRound(library))).toEqual(
      plain(await readDrinkRound()),
    );
    const party = libraryDrinkParty(library);
    expect(plain(party)).toEqual(plain(await readDrinkParty()));
    expect(Object.keys(party.made)).toEqual(["clove-syrup"]);
  });
});
