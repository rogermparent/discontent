// @vitest-environment node
//
// Epic 60, 60c: a plain name's kind can carry its own weights (Roger's
// a03: "It's fine to keep that by default but we should probably allow for
// overriding weights with variants").
// - The bank file's `weights` ("chicken breast/with skin" → {each, cup}),
//   checked (`checkKindWeights`, `readKindWeights`) and laid over the
//   plain name's weights when that kind is counted — chosen, named on the
//   line, or a kind's own key ("skim milk") — with eggs' sizes scaled for
//   a yolk or white (`nutritionTableOf`).
// - None set is today's table (59a Da2 stays the default).
// - `setNutritionKindWeights`' one commit in a scratch git repository
//   (the write lock, the file's entries and choices kept), and Settings'
//   action.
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
  checkKindWeights,
  kindKeysOf,
  kindPieceWords,
  nutritionTableOf,
  nutritionTableOfBank,
  readKindWeights,
  readNutritionBankText,
} from "recipe-website-common/util/nutritionBank";
import {
  PLAIN_NAMES,
  plainNameById,
  plainOptionOf,
} from "recipe-website-common/util/nutritionPlainNames";
import { recipeNutrition } from "recipe-website-common/util/nutrition";
import { nutritionPanelOf } from "recipe-website-common/util/nutritionPanel";
import { readNutritionBankData } from "recipe-website-common/controller/data/readNutritionBank";
import { recipeContentTypes } from "../websites/recipe-website/editor/controller/contentTypes";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import {
  NUTRITION_FILE,
  nutritionDefaultRows,
  readNutritionBankChecked,
  setNutrition,
  setNutritionDefault,
  setNutritionKindWeights,
} from "../websites/recipe-website/editor/controller/curation/conversions";
import { builtInNutritionOf } from "recipe-website-common/util/nutritionBank";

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

const stored = (text: string) => createIngredient(text)!.ingredient;
const grams = gramsTableOf();
const seed = nutritionTableOf();

/** Each line of `lines`, counted with `nutrition`: its grams, why, and whether the weight was yours. */
function counted(
  nutrition: ReturnType<typeof nutritionTableOf>,
  lines: string[],
) {
  return recipeNutrition(
    {
      recipeYield: "1 serving",
      ingredients: lines.map((line) => ({ ingredient: stored(line) })),
    },
    { grams, nutrition },
  ).lines.map((line) => ({
    grams: line.grams,
    why: line.why,
    yourWeight: line.yourWeight ?? false,
  }));
}

const SKIN_ON = { "chicken breast/with skin": { each: { breast: 200 } } };

describe("a kind's own weights in the table (a03)", () => {
  it("changes nothing with none set: Da2 stays the default", () => {
    expect(nutritionTableOf([], {}, {})).toEqual(seed);
    expect(nutritionTableOf([], { milk: "skim" }, {})).toEqual(
      nutritionTableOf([], { milk: "skim" }),
    );
    /* A kind's weights touch only its plain name's keys and its own. */
    const table = nutritionTableOf([], {}, SKIN_ON);
    for (const [key, facts] of seed) {
      if (key === "chicken breast" || key === "chicken breast half") continue;
      expect(table.get(key)).toEqual(facts);
    }
  });

  it("weighs a line that names the kind by its own weight, and the label moves", () => {
    const table = nutritionTableOf([], {}, SKIN_ON);
    expect(
      counted(table, [
        "2 skin-on chicken breasts",
        "2 chicken breasts",
        "2 skinless chicken breasts",
      ]),
    ).toEqual([
      {
        grams: 400,
        why: "2 × breast, 200 g each (your weight)",
        yourWeight: true,
      },
      /* Plain is the built-in skinless, which has no weight of yours. */
      { grams: 348, why: "2 × breast, 174 g each", yourWeight: false },
      { grams: 348, why: "2 × breast, 174 g each", yourWeight: false },
    ]);
    const recipe = {
      recipeYield: "2 servings",
      ingredients: [{ ingredient: stored("2 skin-on chicken breasts") }],
    };
    const before = recipeNutrition(recipe, { grams, nutrition: seed });
    const after = recipeNutrition(recipe, { grams, nutrition: table });
    expect(after.total.kcal).toBeGreaterThan(before.total.kcal);
    /* Before: USDA's skin-on half breast, 145 g each (65d), not 174 g. */
    expect(after.total.protein / before.total.protein).toBeCloseTo(
      400 / 290,
      1,
    );
  });

  it("weighs a chosen kind's plain line by its own weight; another kind named keeps its own", () => {
    const table = nutritionTableOf(
      [],
      { "chicken breast": "with skin" },
      SKIN_ON,
    );
    expect(table.get("chicken breast")).toMatchObject({
      from: "usda:171474",
      each: { breast: 200, piece: 272, package: 926 },
      yourWeights: { each: ["breast"] },
    });
    expect(
      counted(table, ["2 chicken breasts", "2 skinless chicken breasts"]),
    ).toEqual([
      {
        grams: 400,
        why: "2 × breast, 200 g each (your weight)",
        yourWeight: true,
      },
      /* Skinless has no weight of yours: the plain name's 174 g, never with skin's. */
      { grams: 348, why: "2 × breast, 174 g each", yourWeight: false },
    ]);
    /* The built-in kind's own weight applies to plain lines too. */
    const skinless = nutritionTableOf(
      [],
      {},
      {
        "chicken breast/skinless": { each: { breast: 180 } },
      },
    );
    expect(counted(skinless, ["2 chicken breasts"])[0]).toMatchObject({
      grams: 360,
      yourWeight: true,
    });
  });

  it("puts a kind's own cup over the grams bank's, and reaches the kind's own keys", () => {
    const table = nutritionTableOf(
      [],
      {},
      {
        "milk/whole": { cup: 244 },
        "milk/skim": { cup: 250 },
      },
    );
    expect(
      kindKeysOf(
        plainNameById("milk")!,
        plainOptionOf(plainNameById("milk")!, "skim")!,
      ),
    ).toEqual(["fat free milk", "nonfat milk", "skim milk"]);
    expect(
      counted(table, [
        "1 cup milk",
        "1 cup whole milk",
        "1 cup skim milk",
        "1 cup 2% milk",
      ]),
    ).toEqual([
      {
        grams: 244,
        why: "244 g a cup × 1 cup (your weight)",
        yourWeight: true,
      },
      {
        grams: 244,
        why: "244 g a cup × 1 cup (your weight)",
        yourWeight: true,
      },
      {
        grams: 250,
        why: "250 g a cup × 1 cup (your weight)",
        yourWeight: true,
      },
      /* 2% has none of yours: the grams bank's milk, as today. */
      { grams: 227, why: "227 g a cup × 1 cup (built in)", yourWeight: false },
    ]);
    expect(counted(seed, ["1 cup milk"])[0].grams).toBe(227);
    /* A stand-in on a kind's row names no kind: heavy cream's weights leave crème fraîche alone. */
    const cream = nutritionTableOf([], {}, { "cream/heavy": { cup: 250 } });
    expect(cream.get("heavy cream")).toMatchObject({ cup: 250 });
    expect(cream.get("creme fraiche")).toEqual(seed.get("creme fraiche"));
    expect(cream.get("whipping cream")).toEqual(seed.get("whipping cream"));
  });

  it("gives eggs' sizes their own weight, scaling a yolk's or white's, that size only", () => {
    const table = nutritionTableOf(
      [],
      { egg: "medium" },
      {
        "egg/medium": { each: { medium: 46 } },
        "egg/large": { each: { large: 57 } },
      },
    );
    expect(table.get("egg")?.each).toEqual({
      large: 57,
      "extra large": 56,
      jumbo: 63,
      medium: 46,
      small: 38,
    });
    /* USDA's large yolk (17 g) and white (33 g), by yours over its 50 g egg. */
    expect(table.get("egg yolk")?.each).toEqual({ large: 19.4, medium: 15.6 });
    expect(table.get("egg white")?.each).toEqual({ large: 37.6, medium: 30.4 });
    expect(
      counted(table, [
        "2 eggs",
        "2 large eggs",
        "3 egg yolks",
        "2 extra-large eggs",
      ]),
    ).toEqual([
      {
        grams: 92,
        why: "2 × medium, 46 g each (your weight)",
        yourWeight: true,
      },
      {
        grams: 114,
        why: "2 × large, 57 g each (your weight)",
        yourWeight: true,
      },
      {
        grams: 47,
        why: "3 × medium, 16 g each (your weight)",
        yourWeight: true,
      },
      { grams: 112, why: "2 × extra large, 56 g each", yourWeight: false },
    ]);
    /* Without a weight of yours for medium, Da3's scaled yolk stands. */
    const da3 = nutritionTableOf(
      [],
      { egg: "medium" },
      {
        "egg/large": { each: { large: 57 } },
      },
    );
    expect(da3.get("egg yolk")?.each).toEqual({ large: 19.4, medium: 15 });
  });

  it("says a weight of yours in the line's details, never as the house's estimate", () => {
    const panel = nutritionPanelOf(
      {
        recipeYield: "2 servings",
        ingredients: [{ ingredient: stored("2 skin-on chicken breasts") }],
      },
      { grams, nutrition: nutritionTableOf([], {}, SKIN_ON) },
    )!;
    expect(panel.lines[0]).toMatchObject({
      grams: 400,
      how: "each",
      why: "2 × breast, 200 g each (your weight)",
      plain: "with skin chicken breast, as the line says",
    });
    expect(panel.lines[0].house).toBeUndefined();
  });

  it("leaves a person's own entry for the key alone", () => {
    const own = nutritionTableOf(
      [
        {
          key: "chicken breast",
          name: "chicken breast",
          per100g: builtInNutritionOf("chicken breast")!.per100g,
          each: { breast: 150 },
          from: "you",
        },
      ],
      { "chicken breast": "with skin" },
      SKIN_ON,
    );
    expect(counted(own, ["2 chicken breasts"])[0]).toMatchObject({
      grams: 300,
      yourWeight: false,
    });
  });
});

describe("checking a kind's weights", () => {
  const kind = (name: string, option: string) => {
    const plain = plainNameById(name)!;
    return [plain, plainOptionOf(plain, option)!] as const;
  };

  it("takes the words a kind is weighed by, within the bank's bounds", () => {
    expect(
      checkKindWeights(...kind("chicken breast", "with skin"), {
        each: { breast: 200.04 },
        cup: 140,
      }),
    ).toEqual({ each: { breast: 200 }, cup: 140 });
    expect(
      checkKindWeights(...kind("egg", "medium"), { each: { medium: 46 } }),
    ).toEqual({
      each: { medium: 46 },
    });
    expect(checkKindWeights(...kind("milk", "skim"), {})).toEqual({});
    expect(kindPieceWords(...kind("bell pepper", "yellow"))).toEqual([
      "large",
      "medium",
      "small",
      "ring",
    ]);
    /* Every kind is weighed by something or takes a cup. */
    for (const name of PLAIN_NAMES) {
      for (const option of name.options) {
        expect(kindPieceWords(name, option).length > 0 || !option.size).toBe(
          true,
        );
      }
    }
  });

  it("refuses a word it isn't weighed by, a weight out of bounds, a cup on a size", () => {
    const refusals: [string, string, unknown, RegExp][] = [
      [
        "chicken breast",
        "with skin",
        { each: { thigh: 150 } },
        /weighed by the breast, piece or package, not “thigh”/,
      ],
      [
        "milk",
        "skim",
        { each: { glass: 250 } },
        /has no piece weight to change/,
      ],
      [
        "butter",
        "unsalted",
        { each: { stick: 20_000 } },
        /between 0 and 10 kg/,
      ],
      ["butter", "unsalted", { each: { stick: 0 } }, /between 0 and 10 kg/],
      ["milk", "skim", { cup: 0 }, /must weigh 1–1,000 g/],
      ["milk", "skim", { cup: 1001 }, /must weigh 1–1,000 g/],
      ["milk", "skim", { cup: "250" }, /must weigh 1–1,000 g/],
      ["egg", "medium", { cup: 240 }, /is a size/],
      [
        "egg",
        "medium",
        { each: { large: 50 } },
        /weighed by the medium, not “large”/,
      ],
      [
        "butter",
        "salted",
        { each: { stick: 113 }, per100g: {} },
        /nothing else/,
      ],
      ["butter", "salted", [1], /not a piece and a cup/],
    ];
    for (const [name, option, raw, message] of refusals) {
      expect(() => checkKindWeights(...kind(name, option), raw)).toThrow(
        message,
      );
    }
  });

  it("reads stored weights: good ones kept, empty ones dropped, bad ones counted", () => {
    expect(
      readKindWeights({
        "chicken breast/with skin": { each: { breast: 200 } },
        "ground beef/85/15": { cup: 225 },
        "butter/unsalted": {},
        "lard/leaf": { cup: 200 },
        "milk/3%": { cup: 244 },
        "milk/skim": { cup: 5000 },
        nonsense: {},
      }),
    ).toEqual({
      weights: {
        "chicken breast/with skin": { each: { breast: 200 } },
        "ground beef/85/15": { cup: 225 },
      },
      bad: 4,
    });
    expect(readKindWeights(undefined)).toEqual({ weights: {}, bad: 0 });
    expect(readKindWeights([])).toEqual({ weights: {}, bad: 1 });
  });

  it("reads an old file, with no weights, as today's", () => {
    const old = readNutritionBankText(
      JSON.stringify({ entries: [], defaults: { butter: "unsalted" } }),
    );
    expect(old).toEqual({ entries: [], defaults: { butter: "unsalted" } });
    expect(nutritionTableOfBank(old)).toEqual(
      nutritionTableOf([], { butter: "unsalted" }),
    );
    const bad = readNutritionBankText(
      JSON.stringify({
        entries: [],
        weights: { "milk/skim": { cup: 250 }, "milk/3%": { cup: 250 } },
      }),
    );
    expect(bad.weights).toEqual({ "milk/skim": { cup: 250 } });
    expect(bad.problem).toMatch(
      /1 of the kinds' weights in conversions\/nutrition\.json isn't a known name and kind/,
    );
  });
});

let git: SimpleGit;
const messages = async () =>
  (await git.log()).all.map((entry) => entry.message);
const bankFile = async () =>
  JSON.parse(
    await readFile(join(ctx.contentDirectory, NUTRITION_FILE), "utf8"),
  );

describe("setNutritionKindWeights (a03's writes)", () => {
  beforeEach(async () => {
    const contentDirectory = await mkdtemp(join(tmpdir(), "kind-weights-"));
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

  it("lists each kind's weights today, and reading creates nothing (F30)", async () => {
    const read = await readNutritionBankChecked(ctx);
    expect(read).toEqual({ entries: [], defaults: {} });
    expect(await readNutritionBankData(ctx.contentDirectory)).toEqual({
      entries: [],
      defaults: {},
    });
    expect(existsSync(join(ctx.contentDirectory, "conversions"))).toBe(false);
    const rows = nutritionDefaultRows(read.defaults, read.weights, grams);
    const chicken = rows.find((row) => row.name === "chicken breast")!;
    expect(chicken.kinds.find((kind) => kind.id === "with skin")).toEqual({
      id: "with skin",
      label: "With skin",
      /* 65d: USDA's own skin-on half breast, marked as built in from it. */
      pieces: [
        { word: "breast", today: 145, usda: true },
        { word: "piece", today: 272 },
        { word: "package", today: 926 },
      ],
      cup: {},
      usda: "SR Legacy 171474, ½ breast, bone removed",
    });
    const eggs = rows.find((row) => row.name === "egg")!;
    expect(eggs.kinds.find((kind) => kind.id === "medium")).toEqual({
      id: "medium",
      label: "Medium",
      pieces: [{ word: "medium", today: 44 }],
    });
    /* A plain line's cup is weighed by the grams bank first. */
    const milk = rows.find((row) => row.name === "milk")!;
    expect(milk.kinds[0]).toEqual({
      id: "whole",
      label: "Whole",
      pieces: [],
      cup: { today: 227 },
    });
    expect(
      nutritionDefaultRows().find((row) => row.name === "milk")!.kinds[0].cup,
    ).toEqual({ today: 244 });
    /* 60c review: a kind with keys of its own shows the cup its own line
     * counts — "1 cup skim milk" is skim's 245 g (USDA), not plain milk's
     * grams-bank 227 g. */
    expect(milk.kinds.find((kind) => kind.id === "skim")!.cup).toEqual({
      today: 245,
      usda: 245,
    });
    expect(counted(seed, ["1 cup skim milk"])[0].grams).toBe(245);
    const cheese = rows.find((row) => row.name === "cream cheese")!;
    expect(cheese.kinds.find((kind) => kind.id === "fat free")!.cup).toEqual({
      today: 288,
      usda: 288,
    });
  });

  it("sets a kind's weights in one commit, keeps the entries and choices, and clears", async () => {
    await setNutrition(ctx, {
      name: "tahini",
      per100g: { ...builtInNutritionOf("tahini")!.per100g, kcal: 600 },
    });
    await setNutritionDefault(ctx, { name: "butter", option: "unsalted" });
    const result = await setNutritionKindWeights(ctx, {
      name: "chicken breast",
      option: "with skin",
      each: { breast: 200 },
    });
    expect(result).toEqual({
      weights: { "chicken breast/with skin": { each: { breast: 200 } } },
      key: "chicken breast/with skin",
      changed: true,
    });
    expect((await messages())[0]).toBe(
      "Nutrition: with skin chicken breast weighs 200 g a breast (yours)",
    );
    const file = await bankFile();
    expect(file.weights).toEqual({
      "chicken breast/with skin": { each: { breast: 200 } },
    });
    expect(file.defaults).toEqual({ butter: "unsalted" });
    expect(file.entries.map((entry: { key: string }) => entry.key)).toEqual([
      "tahini",
    ]);
    /* The page's reader lays it over the seed. */
    const bank = await readNutritionBankData(ctx.contentDirectory);
    expect(bank.weights).toEqual(file.weights);
    expect(nutritionTableOfBank(bank).get("chicken breast")?.kinds).toEqual({
      "with skin": { each: { breast: 200 } },
    });
    /* An entry's write and a choice's keep the weights. */
    await setNutrition(ctx, {
      name: "tahini",
      per100g: { ...builtInNutritionOf("tahini")!.per100g, kcal: 605 },
    });
    await setNutritionDefault(ctx, { name: "butter", option: "salted" });
    expect((await bankFile()).weights).toEqual(file.weights);
    /* An egg's size, and the same again is no commit. */
    await setNutritionKindWeights(ctx, {
      name: "egg",
      option: "medium",
      each: { medium: 46 },
    });
    expect((await messages())[0]).toBe(
      "Nutrition: medium egg weighs 46 g each (yours)",
    );
    const before = await messages();
    expect(
      (
        await setNutritionKindWeights(ctx, {
          name: "egg",
          option: "medium",
          each: { medium: 46 },
        })
      ).changed,
    ).toBe(false);
    expect(await messages()).toEqual(before);
    /* Nothing given clears: out of the file, and clearing none is no commit. */
    await setNutritionKindWeights(ctx, {
      name: "chicken breast",
      option: "with skin",
    });
    expect((await messages())[0]).toBe(
      "Nutrition: with skin chicken breast weighs as built in again",
    );
    await setNutritionKindWeights(ctx, { name: "egg", option: "medium" });
    expect((await bankFile()).weights).toBeUndefined();
    const cleared = await messages();
    expect(
      (await setNutritionKindWeights(ctx, { name: "egg", option: "medium" }))
        .changed,
    ).toBe(false);
    expect(await messages()).toEqual(cleared);
  });

  it("refuses a name, kind or weight it doesn't take, and a hand edit gone wrong, writing nothing", async () => {
    const refusals: [unknown, RegExp][] = [
      [{ name: "lard", option: "leaf", cup: 200 }, /isn't a plain name/],
      [
        { name: "milk", option: "3%", cup: 244 },
        /has the kinds whole, 2%, 1%, skim/,
      ],
      [
        { name: "chicken breast", option: "with skin", each: { thigh: 150 } },
        /not “thigh”/,
      ],
      [{ name: "milk", option: "skim", cup: 5000 }, /1–1,000 g/],
      [{ name: "egg", option: "medium", cup: 240 }, /is a size/],
    ];
    for (const [raw, message] of refusals) {
      await expect(setNutritionKindWeights(ctx, raw)).rejects.toMatchObject({
        code: "validation",
        message: expect.stringMatching(message),
      });
    }
    expect(await messages()).toEqual(["Initial commit"]);
    await mkdir(join(ctx.contentDirectory, "conversions"));
    const file = join(ctx.contentDirectory, NUTRITION_FILE);
    const hand = '{"entries": [], "weights": {"milk/3%": {"cup": 244}}}';
    await writeFile(file, hand);
    await expect(
      setNutritionKindWeights(ctx, { name: "milk", option: "skim", cup: 250 }),
    ).rejects.toMatchObject({
      code: "validation",
      message: expect.stringMatching(/Fix it by hand/),
    });
    expect(await readFile(file, "utf8")).toBe(hand);
  });

  it("answers Settings' Weights with the rows as they now are, signed in only", async () => {
    const answer = await settings.setNutritionKindWeightsAction({
      name: "chicken breast",
      option: "with skin",
      each: { breast: 200 },
    });
    expect(answer.changed).toBe(true);
    expect(
      answer.rows
        ?.find((row) => row.name === "chicken breast")
        ?.kinds.find((kind) => kind.id === "with skin")?.pieces[0],
    ).toEqual({ word: "breast", today: 145, usda: true, yours: 200 });
    expect(
      (
        await settings.setNutritionKindWeightsAction({
          name: "chicken breast",
          option: "with skin",
          each: { breast: 20_000 },
        })
      ).message,
    ).toMatch(
      /one breast must weigh between 0 and 10 kg\. Nothing was written\./,
    );
    /* A choice's answer carries the weights too. */
    const chosen = await settings.setNutritionDefaultAction("milk", "skim");
    expect(
      chosen.rows
        ?.find((row) => row.name === "chicken breast")
        ?.kinds.find((kind) => kind.id === "with skin")?.pieces[0].yours,
    ).toBe(200);
    signedIn = null;
    expect(
      await settings.setNutritionKindWeightsAction({
        name: "milk",
        option: "skim",
        cup: 250,
      }),
    ).toEqual({ message: "Sign in to change the bank." });
  });
});
