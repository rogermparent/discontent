// @vitest-environment node
//
// Epic 58, 58a: the nutrition bank — its file read and checked
// (`readNutritionBankText`, `checkNutrients`: D7's ranges and the energy
// against the macros), and its writes (`conversions/nutrition.json`, one
// commit each, under the write lock) in a real scratch git repository, as
// the gram bank's are. Readers never create anything (F30). No model.

import { mkdir, mkdtemp, readFile, rm, writeFile } from "fs-extra";
import { existsSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import simpleGit, { type SimpleGit } from "simple-git";
import { derivedContentPaths } from "@discontent/cms/content/derivedPaths";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";

import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import { recipeContentTypes } from "../websites/recipe-website/editor/controller/contentTypes";
import {
  NUTRITION_FILE,
  readNutritionBank,
  readNutritionBankChecked,
  resetNutrition,
  setNutrition,
} from "../websites/recipe-website/editor/controller/curation/conversions";
import { readNutritionBankEntries } from "recipe-website-common/controller/data/readNutritionBank";
import {
  NUTRITION_BANK_FILE,
  checkEach,
  checkNutrients,
  energyAgrees,
  nutritionTableOf,
  readNutritionBankText,
  type Per100g,
} from "recipe-website-common/util/nutritionBank";

/** Tahini, USDA's roasted-kernel row. */
const TAHINI: Per100g = {
  kcal: 595,
  fat: 53.8,
  satFat: 7.5,
  cholesterol: 0,
  sodium: 115,
  carbs: 21.2,
  fiber: 9.3,
  sugars: 0.5,
  protein: 17,
  potassium: 414,
  calcium: 426,
  iron: 9,
};

/** Gochujang, roughly as its jar says: not in the seed. */
const GOCHUJANG: Per100g = {
  kcal: 195,
  fat: 1.5,
  satFat: 0.2,
  cholesterol: 0,
  sodium: 2500,
  carbs: 43,
  fiber: 2,
  sugars: 20,
  protein: 4,
  potassium: 300,
  calcium: 30,
  iron: 2,
};

describe("the checks (D7)", () => {
  it("passes real values, rounded", () => {
    expect(checkNutrients({ ...TAHINI, iron: 8.95 })).toEqual({
      ok: true,
      per100g: { ...TAHINI, iron: 9 },
    });
    expect(energyAgrees(GOCHUJANG)).toBe(true);
    /* Next to nothing: water, salt, black coffee. */
    expect(
      checkNutrients({
        ...TAHINI,
        kcal: 2,
        fat: 0,
        satFat: 0,
        carbs: 0.3,
        fiber: 0,
        sugars: 0,
        protein: 0.1,
      }).ok,
    ).toBe(true);
  });

  it("refuses what isn't food", () => {
    const problems = (value: unknown) => {
      const checked = checkNutrients(value);
      return checked.ok ? [] : checked.problems;
    };
    expect(problems({ ...TAHINI, kcal: 950 })).toEqual([
      "calories over 900 kcal a 100 g",
    ]);
    expect(problems({ ...TAHINI, sodium: -1 })).toEqual(["sodium is negative"]);
    const { protein: _protein, ...noProtein } = TAHINI;
    expect(problems(noProtein)).toEqual(["protein is missing"]);
    expect(problems({ ...TAHINI, satFat: 60 })).toEqual([
      "saturated fat is more than the fat",
    ]);
    expect(problems({ ...TAHINI, kcal: 300 })).toEqual([
      "300 kcal is not within 20% of the 618 kcal its fat, carbohydrate and protein give",
    ]);
    expect(problems({ ...TAHINI, fat: 90, carbs: 30 })).toContain(
      "fat, carbohydrate and protein come to more than 100 g",
    );
    expect(problems("lots")).toEqual(["no nutrients given"]);
  });

  it("counts alcohol's energy", () => {
    const vodka: Per100g = {
      ...GOCHUJANG,
      kcal: 231,
      fat: 0,
      satFat: 0,
      carbs: 0,
      fiber: 0,
      sugars: 0,
      protein: 0,
      sodium: 1,
      alcohol: 33.4,
    };
    expect(checkNutrients(vodka).ok).toBe(true);
    expect(checkNutrients({ ...vodka, alcohol: undefined }).ok).toBe(false);
  });

  it("checks per-piece weights", () => {
    expect(checkEach({ Large: 50, medium: 44 })).toEqual({
      large: 50,
      medium: 44,
    });
    expect(checkEach(undefined)).toBeUndefined();
    expect(() => checkEach({ large: 0 })).toThrow(/between 0 and 10 kg/);
    expect(() => checkEach({ "2 large": 50 })).toThrow(/not a size word/);
    expect(() => checkEach([50])).toThrow(/not a list of sizes/);
  });
});

describe("the file read", () => {
  it("reads good entries, and says what it left out", () => {
    const text = JSON.stringify({
      entries: [
        { key: "tahini", name: "tahini", per100g: TAHINI, from: "you" },
        {
          key: "gochujang",
          name: "gochujang",
          per100g: { ...GOCHUJANG, kcal: 2000 },
          from: "model",
        },
        { key: "honey", name: "honey", per100g: TAHINI, from: "a friend" },
      ],
    });
    const read = readNutritionBankText(text);
    expect(read.entries.map((entry) => entry.key)).toEqual(["tahini"]);
    expect(read.problem).toMatch(
      /^2 entries in conversions\/nutrition.json aren't a name with sane nutrients/,
    );
  });

  it("names a file that isn't JSON, or has no entries list", () => {
    expect(readNutritionBankText("{")).toEqual({
      entries: [],
      defaults: {},
      problem: `${NUTRITION_BANK_FILE} isn't valid JSON`,
    });
    expect(readNutritionBankText("{}").problem).toBe(
      `${NUTRITION_BANK_FILE} has no "entries" list`,
    );
    expect(readNutritionBankText('{"entries": []}')).toEqual({
      entries: [],
      defaults: {},
    });
  });
});

let contentDirectory: string;
let git: SimpleGit;
let ctx: CurationContext;
let previousContentDirectory: string | undefined;

async function initTestRepo(directory: string): Promise<SimpleGit> {
  const repo = simpleGit({ baseDir: directory });
  await repo.init();
  await repo.addConfig("user.email", "curator@test.local");
  await repo.addConfig("user.name", "Test Curator");
  await repo.addConfig("commit.gpgsign", "false");
  await writeFile(
    join(directory, ".gitignore"),
    derivedContentPaths(recipeContentTypes),
  );
  await repo.add(".");
  await repo.commit("Initial commit");
  return repo;
}

const messages = async () =>
  (await git.log()).all.map((entry) => entry.message);

describe("the bank's writes", () => {
  beforeEach(async () => {
    contentDirectory = await mkdtemp(join(tmpdir(), "nutrition-"));
    git = await initTestRepo(contentDirectory);
    ctx = {
      contentDirectory,
      author: { name: "Test Curator", email: "curator@test.local" },
    };
    previousContentDirectory = process.env.CONTENT_DIRECTORY;
    process.env.CONTENT_DIRECTORY = contentDirectory;
  });

  afterEach(async () => {
    await closeCachedEnvironments();
    if (previousContentDirectory === undefined) {
      delete process.env.CONTENT_DIRECTORY;
    } else {
      process.env.CONTENT_DIRECTORY = previousContentDirectory;
    }
    await rm(contentDirectory, { recursive: true, force: true });
  });

  it("starts empty, the seed alone, and reading creates nothing (F30)", async () => {
    expect(await readNutritionBank(ctx)).toEqual([]);
    expect(await readNutritionBankEntries(contentDirectory)).toEqual([]);
    expect(existsSync(join(contentDirectory, "conversions"))).toBe(false);
    expect(nutritionTableOf([]).get("tahini")).toMatchObject({
      origin: "built-in",
      per100g: expect.objectContaining({ kcal: 595 }),
    });
  });

  it("adds a name the seed lacks, one commit, keyed as a line is", async () => {
    const result = await setNutrition(ctx, {
      name: "Gochujang",
      per100g: GOCHUJANG,
      from: "model",
    });
    expect(result).toMatchObject({ key: "gochujang", changed: true });
    expect((await messages())[0]).toBe(
      "Add nutrition: gochujang, 195 kcal per 100 g",
    );
    const file = JSON.parse(
      await readFile(join(contentDirectory, NUTRITION_FILE), "utf8"),
    );
    expect(file.entries).toEqual([
      expect.objectContaining({
        key: "gochujang",
        name: "Gochujang",
        per100g: GOCHUJANG,
        from: "model",
      }),
    ]);
    /* The page's reader sees the same. */
    expect(
      (await readNutritionBankEntries(contentDirectory)).map(
        (entry) => entry.key,
      ),
    ).toEqual(["gochujang"]);
  });

  it("changes a built-in value, and the same again is no commit", async () => {
    await setNutrition(ctx, {
      name: "tahini",
      per100g: { ...TAHINI, kcal: 600 },
      each: { tbsp: 15 },
    });
    const before = await messages();
    expect(before[0]).toBe(
      "Update nutrition: tahini, 595 → 600 kcal per 100 g",
    );
    const again = await setNutrition(ctx, {
      name: "tahini",
      per100g: { ...TAHINI, kcal: 600 },
      each: { tbsp: 15 },
    });
    expect(again.changed).toBe(false);
    expect(await messages()).toEqual(before);
    expect(
      nutritionTableOf(await readNutritionBank(ctx)).get("tahini"),
    ).toMatchObject({
      origin: "changed",
      from: "you",
      each: { tbsp: 15 },
      builtIn: expect.objectContaining({ kcal: 595 }),
    });
  });

  it("resets to the built-in value, or removes one of the person's own", async () => {
    await setNutrition(ctx, {
      name: "tahini",
      per100g: { ...TAHINI, kcal: 600 },
    });
    await setNutrition(ctx, { name: "gochujang", per100g: GOCHUJANG });
    await resetNutrition(ctx, "tahini");
    expect((await messages())[0]).toBe(
      "Reset nutrition: tahini, back to the built-in 595 kcal per 100 g",
    );
    await resetNutrition(ctx, "gochujang");
    expect((await messages())[0]).toBe("Remove nutrition: gochujang");
    expect(await readNutritionBank(ctx)).toEqual([]);
    await expect(resetNutrition(ctx, "tahini")).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("refuses values that don't add up, and writes nothing", async () => {
    const before = await messages();
    await expect(
      setNutrition(ctx, { name: "tahini", per100g: { ...TAHINI, kcal: 950 } }),
    ).rejects.toMatchObject({
      code: "validation",
      message: expect.stringMatching(/over 900 kcal/),
    });
    await expect(
      setNutrition(ctx, { name: "tahini", per100g: { ...TAHINI, kcal: 300 } }),
    ).rejects.toMatchObject({
      code: "validation",
      message: expect.stringMatching(/not within 20%/),
    });
    await expect(
      setNutrition(ctx, { name: "", per100g: TAHINI }),
    ).rejects.toMatchObject({ code: "validation" });
    await expect(
      setNutrition(ctx, {
        name: "tahini",
        per100g: TAHINI,
        each: { tbsp: -1 },
      }),
    ).rejects.toMatchObject({ code: "validation" });
    await expect(
      setNutrition(ctx, { name: "tahini", per100g: TAHINI, from: "a friend" }),
    ).rejects.toMatchObject({ code: "validation" });
    expect(await messages()).toEqual(before);
    expect(existsSync(join(contentDirectory, NUTRITION_FILE))).toBe(false);
  });

  /* As the gram bank (51f review finding 7): read around, never written over. */
  it("reads around a hand edit gone wrong, and refuses to write over it", async () => {
    await mkdir(join(contentDirectory, "conversions"));
    const file = join(contentDirectory, NUTRITION_FILE);
    await writeFile(file, '{"entries": [');
    expect(await readNutritionBank(ctx)).toEqual([]);
    expect(await readNutritionBankEntries(contentDirectory)).toEqual([]);
    expect((await readNutritionBankChecked(ctx)).problem).toBe(
      "conversions/nutrition.json isn't valid JSON",
    );
    await expect(
      setNutrition(ctx, { name: "gochujang", per100g: GOCHUJANG }),
    ).rejects.toMatchObject({
      code: "validation",
      message: expect.stringMatching(/Fix it by hand/),
    });
    expect(await readFile(file, "utf8")).toBe('{"entries": [');
  });

  it("throws any other read error rather than read an empty bank", async () => {
    await mkdir(join(contentDirectory, NUTRITION_FILE), { recursive: true });
    await expect(readNutritionBank(ctx)).rejects.toMatchObject({
      code: "EISDIR",
    });
    await expect(
      readNutritionBankEntries(contentDirectory),
    ).rejects.toMatchObject({ code: "EISDIR" });
  });
});
