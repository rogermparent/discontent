// @vitest-environment node
//
// Epic 59, 59a: nutrition choices.
// - "Plain names mean" (Roger's a01: "make sure it's configurable"): the
//   plain names and their kinds (`nutritionPlainNames.ts`) against the seed,
//   a person's choices read from `conversions/nutrition.json`'s `defaults`
//   and laid over the seed (`nutritionTableOf`), a line that names its kind
//   ("2% milk"), and `setNutritionDefault`'s one commit in a scratch git
//   repository (the write lock, the file's other entries kept).
// - The label follows the reader's pick (Roger's b02): `recipeNutrition`
//   on a chosen path, the panel's `choices` (each path's label and each
//   option's share, worked out on the server) and `panelForPicks`, the
//   seed-free swap the browser makes.
// No model; readers create nothing (F30).

import { mkdir, mkdtemp, readFile, rm, writeFile } from "fs-extra";
import { existsSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { simpleGit, type SimpleGit } from "simple-git";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { derivedContentPaths } from "@discontent/cms/content/derivedPaths";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import { createIngredient } from "recipe-website-common/util/parseIngredients";
import { gramsTableOf } from "recipe-website-common/util/gramsBank";
import {
  NUTRITION_SEED,
  builtInNutritionOf,
  nutritionOf,
  nutritionTableOf,
  nutritionTableOfBank,
  readNutritionBankText,
} from "recipe-website-common/util/nutritionBank";
import {
  PLAIN_NAMES,
  chosenOption,
  namedOption,
  plainNameById,
  readNutritionDefaults,
} from "recipe-website-common/util/nutritionPlainNames";
import { recipeNutrition } from "recipe-website-common/util/nutrition";
import { nutritionPanelOf } from "recipe-website-common/util/nutritionPanel";
import {
  NUTRITION_PATHS_MAX,
  comparePathOf,
  nutritionPathKey,
  panelForPicks,
} from "recipe-website-common/util/nutritionLabel";
import { readNutritionBankData } from "recipe-website-common/controller/data/readNutritionBank";
import { recipeContentTypes } from "../websites/recipe-website/editor/controller/contentTypes";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import {
  NUTRITION_FILE,
  nutritionDefaultRows,
  readNutritionBankChecked,
  setNutrition,
  setNutritionDefault,
} from "../websites/recipe-website/editor/controller/curation/conversions";

let ctx: CurationContext;
let signedIn: string | null = "cook@test.local";
vi.mock("recipe-editor/controller/actions/shared", () => ({
  authenticateUser: async () => signedIn,
}));
vi.mock("recipe-editor/controller/apiContext", () => ({
  curationContextFor: () => ctx,
}));

const settings =
  await import("../websites/recipe-website/editor/src/app/(editor)/(settings)/settings/conversions/conversionsActions");
const edit =
  await import("../websites/recipe-website/editor/src/app/(recipes)/recipe/[slug]/edit/nutritionActions");

const stored = (text: string) => createIngredient(text)!.ingredient;
const grams = gramsTableOf();
const seed = nutritionTableOf();

describe("plain names mean (a01)", () => {
  it("offers the brief's kinds, each a row of the seed, the built-in one the seed's own", () => {
    const kinds = Object.fromEntries(
      PLAIN_NAMES.map((name) => [
        name.id,
        name.options.map((option) => option.id),
      ]),
    );
    expect(kinds).toMatchObject({
      butter: ["salted", "unsalted"],
      milk: ["whole", "2%", "1%", "skim"],
      "ground beef": ["80/20", "85/15", "90/10", "93/7"],
      cream: ["heavy", "light", "half-and-half"],
      "bell pepper": ["red", "green", "yellow"],
      chocolate: ["semisweet", "bittersweet", "milk", "dark"],
      "chicken breast": ["skinless", "with skin"],
      egg: ["large", "medium", "extra large"],
    });
    for (const name of PLAIN_NAMES) {
      const builtIn = name.options.find((option) => option.id === name.builtIn);
      expect(builtIn, name.id).toBeDefined();
      for (const key of name.keys) {
        const food = builtInNutritionOf(key);
        expect(food, key).toBeDefined();
        /* The built-in kind is what 58a mapped the plain name to. */
        if (builtIn?.fdcId) expect(food?.fdcId, key).toBe(builtIn.fdcId);
      }
      for (const option of name.options) {
        if (option.size) {
          expect(builtInNutritionOf(name.keys[0])?.each?.[option.size]).toBe(
            option.size === "large" ? 50 : option.size === "medium" ? 44 : 56,
          );
        } else {
          expect(
            NUTRITION_SEED.foods[String(option.fdcId)],
            `${name.id}: ${option.id}`,
          ).toBeDefined();
        }
      }
    }
  });

  it("reads the stored choices: good ones kept, built-in ones dropped, bad ones counted", () => {
    expect(
      readNutritionDefaults({
        butter: "unsalted",
        milk: "whole",
        egg: "jumbo",
        nope: "x",
      }),
    ).toEqual({ defaults: { butter: "unsalted" }, bad: 2 });
    expect(readNutritionDefaults(undefined)).toEqual({ defaults: {}, bad: 0 });
    expect(readNutritionDefaults(["butter"])).toEqual({ defaults: {}, bad: 1 });
    const read = readNutritionBankText(
      JSON.stringify({ entries: [], defaults: { milk: "2%", egg: "jumbo" } }),
    );
    expect(read.defaults).toEqual({ milk: "2%" });
    expect(read.problem).toMatch(
      /^1 of the plain-name choices in conversions\/nutrition.json isn't a known name and kind/,
    );
    expect(chosenOption(plainNameById("milk")!, read.defaults)).toMatchObject({
      option: { id: "2%" },
      yours: true,
    });
    expect(chosenOption(plainNameById("butter")!)).toMatchObject({
      option: { id: "salted" },
      yours: false,
    });
  });

  it("lays a choice over the seed: unsalted butter has no salt, a stick still weighs 113 g", () => {
    const table = nutritionTableOf([], { butter: "unsalted" });
    expect(seed.get("butter")).toMatchObject({
      per100g: expect.objectContaining({ sodium: 643 }),
      plain: { name: "butter", option: "Salted", yours: false },
    });
    expect(table.get("butter")).toMatchObject({
      name: "Butter, without salt",
      from: "usda:173430",
      origin: "built-in",
      per100g: expect.objectContaining({ sodium: 11 }),
      each: expect.objectContaining({ stick: 113 }),
      plain: { name: "butter", option: "Unsalted", yours: true },
    });
    /* A line that says salted is salted whatever the choice. */
    expect(table.get("salted butter")?.per100g.sodium).toBe(643);
    /* The label moves with it. */
    const recipe = {
      recipeYield: "4 servings",
      ingredients: [{ ingredient: stored("1/2 cup butter") }],
    };
    const salted = recipeNutrition(recipe, { grams, nutrition: seed });
    const unsalted = recipeNutrition(recipe, { grams, nutrition: table });
    expect(salted.total.sodium).toBeGreaterThan(700);
    expect(unsalted.total.sodium).toBeLessThan(50);
    expect(unsalted.total.kcal).toBe(salted.total.kcal);
    expect(unsalted.lines[0].plain).toMatchObject({ option: "Unsalted" });
  });

  it("keeps a plain name's piece weights; a size choice changes what a count means", () => {
    const table = nutritionTableOf([], {
      "chicken breast": "with skin",
      egg: "medium",
    });
    /* 65d: USDA's own skin-on half breast (145 g) over the plain name's
     * 174 g; its other piece words stay the plain name's. */
    expect(table.get("chicken breast")).toMatchObject({
      from: "usda:171474",
      each: expect.objectContaining({ breast: 145, piece: 272 }),
    });
    expect(table.get("egg")).toMatchObject({ usual: "medium" });
    /* A yolk has only USDA's large: scaled by the whole egg's 44 / 50. */
    expect(table.get("egg yolk")).toMatchObject({
      usual: "medium",
      each: { large: 17, medium: 15 },
    });
    const eggs = recipeNutrition(
      {
        recipeYield: "1 serving",
        ingredients: [{ ingredient: stored("2 eggs") }],
      },
      { grams, nutrition: table },
    );
    expect(eggs.lines[0]).toMatchObject({ grams: 88, how: "each" });
  });

  it("counts a line that names its kind as that kind, and a line naming two as the choice", () => {
    const skim = nutritionTableOf([], { milk: "skim" });
    expect(nutritionOf(seed, stored("1 cup 2% milk"))).toMatchObject({
      key: "milk",
      from: "usda:171267",
      plain: { option: "2%", named: true },
    });
    expect(nutritionOf(skim, stored("1 cup whole milk"))).toMatchObject({
      from: "usda:171265",
      plain: { option: "Whole", named: true },
    });
    expect(nutritionOf(skim, stored("1 cup whole or 2% milk"))).toMatchObject({
      from: "usda:171269",
      plain: { option: "Skim", yours: true },
    });
    expect(nutritionOf(seed, stored("1 lb 85/15 ground beef"))).toMatchObject({
      from: "usda:171796",
    });
    expect(
      nutritionOf(seed, stored("2 skin-on chicken breasts")),
    ).toMatchObject({ from: "usda:171474" });
    expect(
      nutritionOf(seed, stored("1 lb 85% lean ground turkey")),
    ).toMatchObject({ key: "lean ground turkey", from: "usda:174493" });
    expect(
      namedOption(plainNameById("butter")!, "1/2 cup butter, unsalted"),
    ).toMatchObject({ id: "unsalted" });
    expect(namedOption(plainNameById("butter")!, "1/2 cup butter")).toBe(
      undefined,
    );
    /* A person's own entry for the key wins over the line's words. */
    const own = nutritionTableOf([
      {
        key: "milk",
        name: "milk",
        per100g: builtInNutritionOf("skim milk")!.per100g,
        from: "you",
      },
    ]);
    expect(nutritionOf(own, stored("1 cup 2% milk"))).toMatchObject({
      origin: "changed",
      from: "you",
    });
  });
});

/** Alternatives (45e): bagels or rolls, and a filling of two kinds. */
const CHOICES = {
  recipeYield: "4 servings",
  tags: ["main"],
  instructions: [
    { text: "Mix." },
    { name: "Bagels", choice: "Then make", instructions: [{ text: "Boil." }] },
    { name: "Rolls", choice: "Then make", instructions: [{ text: "Bake." }] },
  ],
  ingredients: [
    { ingredient: stored("2 cups all-purpose flour") },
    { ingredient: stored("1 cup granulated sugar") },
    {
      ingredient: "For the bagels",
      type: "heading" as const,
      choice: "Then make",
    },
    { ingredient: stored("1 tbsp honey") },
    {
      ingredient: "For the rolls",
      type: "heading" as const,
      choice: "Then make",
    },
    { ingredient: stored("4 tbsp butter") },
    { ingredient: stored("1 cup gochujang") },
  ],
};

describe("the label follows the pick (b02)", () => {
  const tables = { grams, nutrition: seed };

  it("counts the picked option's lines, the first for none, All or an unknown pick", () => {
    const first = recipeNutrition(CHOICES, tables);
    const rolls = recipeNutrition(CHOICES, tables, { "then-make": "rolls" });
    const status = (result: typeof first) =>
      result.lines.map((line) => [line.index, line.status]);
    expect(status(first)).toEqual([
      [0, "counted"],
      [1, "counted"],
      [2, "heading"],
      [3, "counted"],
      [4, "heading"],
      [5, "choice-skipped"],
      [6, "choice-skipped"],
    ]);
    expect(status(rolls)).toEqual([
      [0, "counted"],
      [1, "counted"],
      [2, "heading"],
      [3, "choice-skipped"],
      [4, "heading"],
      [5, "counted"],
      [6, "no-grams"],
    ]);
    expect(rolls.total.kcal).toBeGreaterThan(first.total.kcal);
    for (const picks of [{ "then-make": "all" }, { "then-make": "nope" }, {}]) {
      expect(recipeNutrition(CHOICES, tables, picks).total).toEqual(
        first.total,
      );
    }
    /* A counted line carries its own share. */
    expect(rolls.lines[5].amounts?.fat).toBeGreaterThan(40);
  });

  it("carries each path's label and each option's share, and swaps them without the seed", () => {
    const panel = nutritionPanelOf(CHOICES, tables)!;
    const choices = panel.choices!;
    expect(choices.every).toBe(true);
    expect(choices.sets).toEqual([
      {
        key: "then-make",
        label: "Then make",
        options: [
          { slug: "bagels", label: "Bagels" },
          { slug: "rolls", label: "Rolls" },
        ],
      },
    ]);
    expect(Object.keys(choices.paths)).toEqual([
      "then-make=bagels",
      "then-make=rolls",
    ]);
    /* Rolls' own lines are the details' extra lines. */
    expect(choices.lines.map((line) => line.line)).toEqual([6, 7]);
    const bagels = choices.paths["then-make=bagels"];
    const rollsPath = choices.paths["then-make=rolls"];
    expect(bagels.perServing.kcal).toBe(panel.rows[0].perServing);
    expect(bagels.options["then-make"]).toMatchObject({ counted: 1, of: 1 });
    expect(rollsPath.options["then-make"]).toMatchObject({ counted: 1, of: 2 });
    expect(rollsPath.options["then-make"].perServing.fat).toBeGreaterThan(
      bagels.options["then-make"].perServing.fat,
    );

    const rolls = panelForPicks(panel, { "then-make": "rolls" })!;
    expect(rolls.rows[0].perServing).toBe(rollsPath.perServing.kcal);
    expect(rolls.rows[0].perServing).toBeGreaterThan(panel.rows[0].perServing);
    expect(rolls.coverage.text).toBe("From 3 of 4 lines.");
    expect(rolls.coverage.notCounted).toEqual([
      { text: "1 cup gochujang", why: "not in the bank" },
    ]);
    expect(rolls.lines.map((line) => [line.line, line.status])).toEqual([
      [1, "counted"],
      [2, "counted"],
      [6, "counted"],
      [7, "no-grams"],
    ]);
    expect(rolls.lines[2].plain).toBe("plain “butter” is salted (built in)");
    expect(rolls.addedFrom).toEqual(["granulated sugar"]);
    expect(rolls.firstOptions).toBe(false);
    /* The default, "All" and an unknown pick are the panel as it is. */
    for (const picks of [undefined, {}, { "then-make": "all" }]) {
      expect(panelForPicks(panel, picks)).toBe(panel);
    }
    expect(nutritionPathKey(choices.sets, { "then-make": "x" })).toBe(
      "then-make=bagels",
    );
  });

  it("works out one set at a time past the cap, and says a combination isn't there", () => {
    /* Three sets of four options: 64 combinations, over the cap. */
    const sets = ["Base", "Filling", "Top"];
    const recipe = {
      recipeYield: "4 servings",
      instructions: sets.flatMap((set) =>
        ["A", "B", "C", "D"].map((name) => ({
          name: `${set} ${name}`,
          choice: set,
          instructions: [{ text: "Make." }],
        })),
      ),
      ingredients: [
        { ingredient: stored("2 cups all-purpose flour") },
        ...sets.flatMap((set) =>
          ["A", "B", "C", "D"].flatMap((name) => [
            {
              ingredient: `${set} ${name}`,
              type: "heading" as const,
              choice: set,
            },
            { ingredient: stored("1 tbsp butter") },
          ]),
        ),
      ],
    };
    expect(4 ** 3).toBeGreaterThan(NUTRITION_PATHS_MAX);
    const panel = nutritionPanelOf(recipe, tables)!;
    expect(panel.choices?.every).toBe(false);
    expect(Object.keys(panel.choices!.paths)).toHaveLength(1 + 3 * 3);
    expect(panelForPicks(panel, { base: "base-b" })).toBeDefined();
    expect(
      panelForPicks(panel, { base: "base-b", filling: "filling-c" }),
    ).toBeUndefined();
  });

  it("compares an option with the other sets as picked, and says when it fell back", () => {
    const sets = ["Base", "Filling", "Top"];
    const recipe = {
      recipeYield: "4 servings",
      instructions: sets.flatMap((set) =>
        ["A", "B", "C", "D"].map((name) => ({
          name: `${set} ${name}`,
          choice: set,
          instructions: [{ text: "Make." }],
        })),
      ),
      ingredients: [
        { ingredient: stored("2 cups all-purpose flour") },
        ...sets.flatMap((set) =>
          ["A", "B", "C", "D"].flatMap((name) => [
            {
              ingredient: `${set} ${name}`,
              type: "heading" as const,
              choice: set,
            },
            { ingredient: stored("1 tbsp butter") },
          ]),
        ),
      ],
    };
    const choices = nutritionPanelOf(recipe, tables)!.choices!;
    /* Nothing else picked: the option's own path, no fall back. */
    const plain = comparePathOf(choices, undefined, "base", "base-b");
    expect(plain.path).toBeDefined();
    expect(plain.onFirstOptions).toBe(false);
    /* Another set on a non-first pick, past the cap: the path isn't there. */
    const fell = comparePathOf(
      choices,
      { filling: "filling-c" },
      "base",
      "base-b",
    );
    expect(fell.path).toBe(
      choices.paths[nutritionPathKey(choices.sets, { base: "base-b" })],
    );
    expect(fell.onFirstOptions).toBe(true);
    /* The picked set's own pick doesn't count as another set. */
    expect(
      comparePathOf(choices, { base: "base-c" }, "base", "base-b")
        .onFirstOptions,
    ).toBe(false);
  });

  it("makes no choices for a recipe without alternatives", () => {
    const panel = nutritionPanelOf(
      { ingredients: [{ ingredient: stored("1 cup sugar") }] },
      tables,
    )!;
    expect(panel.choices).toBeUndefined();
    expect(panelForPicks(panel, { x: "y" })).toBe(panel);
  });
});

let git: SimpleGit;
const messages = async () =>
  (await git.log()).all.map((entry) => entry.message);
const bankFile = async () =>
  JSON.parse(
    await readFile(join(ctx.contentDirectory, NUTRITION_FILE), "utf8"),
  );

describe("setNutritionDefault (a01's writes)", () => {
  beforeEach(async () => {
    const contentDirectory = await mkdtemp(join(tmpdir(), "nutrition-pick-"));
    git = simpleGit({ baseDir: contentDirectory });
    await git.init();
    await git.addConfig("user.email", "curator@test.local");
    await git.addConfig("user.name", "Test Curator");
    await git.addConfig("commit.gpgsign", "false");
    await writeFile(
      join(contentDirectory, ".gitignore"),
      derivedContentPaths(recipeContentTypes),
    );
    await git.add(".");
    await git.commit("Initial commit");
    ctx = {
      contentDirectory,
      author: { name: "Test Curator", email: "curator@test.local" },
    };
    signedIn = "cook@test.local";
  });

  afterEach(async () => {
    await closeCachedEnvironments();
    await rm(ctx.contentDirectory, { recursive: true, force: true });
  });

  it("lists every plain name on the built-in kind, and reading creates nothing (F30)", async () => {
    const read = await readNutritionBankChecked(ctx);
    expect(read).toEqual({ entries: [], defaults: {} });
    expect(await readNutritionBankData(ctx.contentDirectory)).toEqual({
      entries: [],
      defaults: {},
    });
    expect(existsSync(join(ctx.contentDirectory, "conversions"))).toBe(false);
    const rows = nutritionDefaultRows(read.defaults);
    expect(rows.map((row) => [row.name, row.chosen])).toContainEqual([
      "butter",
      "salted",
    ]);
    expect(rows.find((row) => row.name === "butter")?.options).toEqual([
      { id: "salted", label: "Salted", source: "USDA: Butter, salted" },
      {
        id: "unsalted",
        label: "Unsalted",
        source: "USDA: Butter, without salt",
      },
    ]);
  });

  it("chooses a kind in one commit, keeps the entries, and the built-in one takes it out", async () => {
    await setNutrition(ctx, {
      name: "tahini",
      per100g: { ...builtInNutritionOf("tahini")!.per100g, kcal: 600 },
    });
    const result = await setNutritionDefault(ctx, {
      name: "butter",
      option: "unsalted",
    });
    expect(result).toEqual({
      defaults: { butter: "unsalted" },
      name: "butter",
      changed: true,
    });
    expect((await messages())[0]).toBe(
      "Nutrition: plain “butter” is unsalted (built in: salted)",
    );
    const file = await bankFile();
    expect(file.defaults).toEqual({ butter: "unsalted" });
    expect(file.entries.map((entry: { key: string }) => entry.key)).toEqual([
      "tahini",
    ]);
    /* The page's reader lays it over the seed. */
    const bank = await readNutritionBankData(ctx.contentDirectory);
    expect(nutritionTableOfBank(bank).get("butter")?.per100g.sodium).toBe(11);
    /* An entry's write keeps the choice. */
    await setNutrition(ctx, {
      name: "tahini",
      per100g: { ...builtInNutritionOf("tahini")!.per100g, kcal: 605 },
    });
    expect((await bankFile()).defaults).toEqual({ butter: "unsalted" });
    /* The same again is no commit. */
    const before = await messages();
    expect(
      (await setNutritionDefault(ctx, { name: "butter", option: "unsalted" }))
        .changed,
    ).toBe(false);
    expect(await messages()).toEqual(before);
    /* Back to the built-in: out of the file. */
    await setNutritionDefault(ctx, { name: "butter", option: "salted" });
    expect((await messages())[0]).toBe(
      "Nutrition: plain “butter” is salted again (built in)",
    );
    expect((await bankFile()).defaults).toBeUndefined();
  });

  it("refuses a name or kind it doesn't know, and a hand edit gone wrong, writing nothing", async () => {
    await expect(
      setNutritionDefault(ctx, { name: "lard", option: "leaf" }),
    ).rejects.toMatchObject({ code: "validation" });
    await expect(
      setNutritionDefault(ctx, { name: "milk", option: "3%" }),
    ).rejects.toMatchObject({
      code: "validation",
      message: expect.stringMatching(/can mean whole, 2%, 1%, skim/),
    });
    expect(await messages()).toEqual(["Initial commit"]);
    await mkdir(join(ctx.contentDirectory, "conversions"));
    const file = join(ctx.contentDirectory, NUTRITION_FILE);
    await writeFile(file, '{"entries": [], "defaults": {"milk": "3%"}}');
    await expect(
      setNutritionDefault(ctx, { name: "milk", option: "skim" }),
    ).rejects.toMatchObject({
      code: "validation",
      message: expect.stringMatching(/Fix it by hand/),
    });
    expect(await readFile(file, "utf8")).toBe(
      '{"entries": [], "defaults": {"milk": "3%"}}',
    );
  });

  it("answers Settings' select with the rows as they now are, signed in only", async () => {
    const answer = await settings.setNutritionDefaultAction("milk", "2%");
    expect(answer.changed).toBe(true);
    expect(answer.rows?.find((row) => row.name === "milk")?.chosen).toBe("2%");
    expect(
      (await settings.setNutritionDefaultAction("milk", "nope")).message,
    ).toMatch(/can mean/);
    signedIn = null;
    expect(await settings.setNutritionDefaultAction("milk", "skim")).toEqual({
      message: "Sign in to change the bank.",
    });
  });

  it("gives the edit page's label every option, read with the headings' choice", async () => {
    const preview = await edit.nutritionPreviewAction(
      {
        ingredients: CHOICES.ingredients,
        instructions: CHOICES.instructions,
        recipeYield: "4 servings",
        tags: ["main"],
        drink: false,
      },
      [],
    );
    expect(preview.message).toBeUndefined();
    expect(preview.label?.coverage.counted).toBe(3);
    expect(Object.keys(preview.label?.choices?.paths ?? {})).toEqual([
      "then-make=bagels",
      "then-make=rolls",
    ]);
    /* A plain-name choice reaches the edit page's label too. */
    const before = preview.label!.choices!.paths["then-make=rolls"].perServing;
    await setNutritionDefault(ctx, { name: "butter", option: "unsalted" });
    const after = (
      await edit.nutritionPreviewAction(
        {
          ingredients: CHOICES.ingredients,
          instructions: CHOICES.instructions,
          recipeYield: "4 servings",
          tags: ["main"],
          drink: false,
        },
        [],
      )
    ).label!.choices!.paths["then-make=rolls"].perServing;
    expect(after.sodium).toBeLessThan(before.sodium);
  });
});
