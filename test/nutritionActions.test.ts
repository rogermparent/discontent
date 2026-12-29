// @vitest-environment node
//
// Epic 58, 58b: the server actions behind Settings › Conversions ›
// Nutrition (add, reset, remove — validated on the server, one commit
// each) and the edit page's Add nutrition (the label worked out from the
// form with the model's marked values laid in, and "Save to the bank", the
// one write, a click's). A scratch git repository; the session mocked; no
// model (the job's start and result are `nutritionModel.test.ts`'s).

import { mkdtemp, readFile, rm, writeFile } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { simpleGit, type SimpleGit } from "simple-git";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { derivedContentPaths } from "@discontent/cms/content/derivedPaths";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import { createIngredient } from "recipe-website-common/util/parseIngredients";
import { builtInNutritionOf } from "recipe-website-common/util/nutritionBank";
import { recipeContentTypes } from "../websites/recipe-website/editor/controller/contentTypes";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";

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

const GOCHUJANG = {
  kcal: 195,
  fat: 1.6,
  satFat: 0.3,
  cholesterol: 0,
  sodium: 2400,
  carbs: 43,
  fiber: 2,
  sugars: 21,
  protein: 4.4,
  potassium: 300,
  calcium: 30,
  iron: 2,
};

let git: SimpleGit;
const messages = async () =>
  (await git.log()).all.map((entry) => entry.message);
const bankFile = () =>
  readFile(join(ctx.contentDirectory, "conversions", "nutrition.json"), "utf8");

beforeEach(async () => {
  const contentDirectory = await mkdtemp(join(tmpdir(), "nutrition-actions-"));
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

describe("Settings › Conversions › Nutrition", () => {
  it("adds a name's nutrients, one commit, and lists it as yours", async () => {
    const answer = await settings.setNutritionAction({
      name: "Gochujang",
      per100g: GOCHUJANG,
      each: { tub: 500 },
    });
    expect(answer.message).toBeUndefined();
    expect(answer.key).toBe("gochujang");
    expect(answer.rows).toEqual([
      {
        key: "gochujang",
        name: "Gochujang",
        per100g: GOCHUJANG,
        each: { tub: 500 },
        from: "you",
        origin: "yours",
      },
    ]);
    expect((await messages())[0]).toBe(
      "Add nutrition: gochujang, 195 kcal per 100 g",
    );
  });

  it("refuses values that don't add up, out of range, or with no name, and writes nothing", async () => {
    const before = await messages();
    const energy = await settings.setNutritionAction({
      name: "gochujang",
      per100g: { ...GOCHUJANG, kcal: 500 },
    });
    expect(energy.rows).toBeUndefined();
    expect(energy.message).toMatch(
      /Those nutrients don't add up: 500 kcal is not within 20%/,
    );
    const range = await settings.setNutritionAction({
      name: "gochujang",
      per100g: { ...GOCHUJANG, sodium: 90_000 },
    });
    expect(range.message).toMatch(/sodium over 40000 mg a 100 g/);
    const missing = await settings.setNutritionAction({
      name: "gochujang",
      per100g: { kcal: 195 },
    });
    expect(missing.message).toMatch(/fat is missing/);
    const unnamed = await settings.setNutritionAction({
      name: "",
      per100g: GOCHUJANG,
    });
    expect(unnamed.message).toMatch(/^name: /);
    const piece = await settings.setNutritionAction({
      name: "gochujang",
      per100g: GOCHUJANG,
      each: { tub: -1 },
    });
    expect(piece.message).toMatch(/between 0 and 10 kg/);
    expect(await messages()).toEqual(before);
  });

  it("changes a built-in and resets it; removes a name of yours", async () => {
    const tahini = builtInNutritionOf("tahini")!.per100g;
    const changed = await settings.setNutritionAction({
      name: "tahini",
      per100g: { ...tahini, kcal: tahini.kcal + 5 },
    });
    expect(changed.rows?.[0]).toMatchObject({
      key: "tahini",
      origin: "changed",
      builtInKcal: tahini.kcal,
    });
    const reset = await settings.resetNutritionAction("tahini");
    expect(reset.rows).toEqual([]);
    expect((await messages())[0]).toMatch(/^Reset nutrition: tahini, back to/);
    await settings.setNutritionAction({
      name: "gochujang",
      per100g: GOCHUJANG,
    });
    const removed = await settings.resetNutritionAction("gochujang");
    expect(removed.rows).toEqual([]);
    expect((await messages())[0]).toBe("Remove nutrition: gochujang");
    expect((await settings.resetNutritionAction("gochujang")).message).toMatch(
      /No nutrition of yours/,
    );
  });

  it("asks to sign in first", async () => {
    signedIn = null;
    expect(
      await settings.setNutritionAction({ name: "x", per100g: GOCHUJANG }),
    ).toEqual({ message: "Sign in to change the bank." });
  });
});

const stored = (text: string) => createIngredient(text)!.ingredient;

const FORM = {
  ingredients: [
    { ingredient: stored("4 eggs") },
    { ingredient: stored("30 g gochujang") },
    { ingredient: stored("salt to taste") },
  ],
  instructions: [],
  recipeYield: "",
  tags: ["breakfast"],
  drink: false,
};

describe("Add nutrition on the edit page", () => {
  it("works the label out from the form, and says what the bank lacks", async () => {
    const preview = await edit.nutritionPreviewAction(FORM, []);
    expect(preview.message).toBeUndefined();
    expect(preview.label?.coverage.counted).toBe(1);
    expect(preview.label?.servings.estimate).toBe(true);
    expect(preview.label?.servings.how).toMatch(/at ~400 a breakfast$/);
    expect(preview.missing?.asks).toEqual([
      expect.objectContaining({ key: "gochujang", need: "nutrients" }),
    ]);
  });

  it("lays the model's marked values in as ≈, and drops one that doesn't add up", async () => {
    const bad = await edit.nutritionPreviewAction(FORM, [
      { key: "gochujang", per100g: { ...GOCHUJANG, kcal: 900 } },
    ]);
    /* The bad set is dropped: the counted line stays uncounted, nothing laid. */
    expect(bad.label?.coverage.counted).toBe(1);
    expect(bad.label?.modelEstimate).toBeFalsy();
    const dropped = bad.label?.lines.find((each) => each.line === 2);
    expect(dropped?.status).not.toBe("counted");
    expect(dropped?.estimate).toBeUndefined();
    const preview = await edit.nutritionPreviewAction(FORM, [
      { key: "gochujang", per100g: GOCHUJANG },
    ]);
    expect(preview.label?.coverage.counted).toBe(2);
    expect(preview.label?.modelEstimate).toBe(true);
    const line = preview.label?.lines.find((each) => each.line === 2);
    expect(line).toMatchObject({ status: "counted", estimate: true });
    /* "salt to taste" is as-needed: never counted, with or without values. */
    const salt = preview.label?.lines.find((each) => each.line === 3);
    expect(salt?.estimate).toBeUndefined();
    /* Nothing written: a preview never touches the bank. */
    expect(await messages()).toEqual(["Initial commit"]);
  });

  it("counts the servings by the source page's own, and drops a label that isn't one", async () => {
    const form = { ...FORM, ingredients: [FORM.ingredients[0]] };
    const paged = await edit.nutritionPreviewAction(
      {
        ...form,
        nutrition: { source: "page", perServing: { kcal: 150 }, readAt: 1 },
      },
      [],
    );
    expect(paged.label?.servings).toMatchObject({ count: 2, fromPage: true });
    const bad = await edit.nutritionPreviewAction(
      { ...form, nutrition: { perServing: { kcal: "150" } } },
      [],
    );
    expect(bad.label?.servings.fromPage).toBeUndefined();
    expect(bad.label?.page).toBeUndefined();
  });

  it("refuses values it can't read", async () => {
    expect(
      await edit.nutritionPreviewAction({ ingredients: "no" }, []),
    ).toEqual({ message: "The form's values can't be read." });
  });

  it("saves a kept value to the bank in one commit, only when asked", async () => {
    const saved = await edit.saveNutritionToBankAction({
      key: "gochujang",
      per100g: GOCHUJANG,
    });
    expect(saved).toEqual({
      key: "gochujang",
      said: "gochujang, 195 kcal per 100 g",
    });
    expect((await messages())[0]).toBe(
      "Add nutrition: gochujang, 195 kcal per 100 g",
    );
    expect(JSON.parse(await bankFile()).entries[0]).toMatchObject({
      key: "gochujang",
      from: "model",
    });
    /* A piece's weight alone keeps the bank's nutrients and its other pieces. */
    const piece = await edit.saveNutritionToBankAction({
      key: "egg",
      each: { jumbo: 70 },
    });
    expect(piece.said).toMatch(/^egg, 143 kcal per 100 g; one jumbo 70 g$/);
    const egg = JSON.parse(await bankFile()).entries.find(
      (entry: { key: string }) => entry.key === "egg",
    );
    expect(egg.from).toMatch(/^usda:/);
    expect(egg.each).toMatchObject({ large: 50, jumbo: 70 });
    /* A piece's weight alone for a seed row that fails the energy check by nature (lime). */
    const lime = await edit.saveNutritionToBankAction({
      key: "lime",
      each: { medium: 67 },
    });
    expect(lime.message).toBeUndefined();
    expect(lime.key).toBe("lime");
    expect(lime.said).toMatch(/one medium 67 g$/);
    const limeEntry = JSON.parse(await bankFile()).entries.find(
      (entry: { key: string }) => entry.key === "lime",
    );
    expect(limeEntry.per100g).toEqual(builtInNutritionOf("lime")!.per100g);
    expect(limeEntry.each).toMatchObject({ medium: 67 });
    /* Changed nutrients on that row are still checked. */
    const limeKcal = builtInNutritionOf("lime")!.per100g;
    const changedBad = await edit.saveNutritionToBankAction({
      key: "lime",
      per100g: { ...limeKcal, kcal: limeKcal.kcal + 400 },
    });
    expect(changedBad.message).toMatch(/don't add up/);
    /* Refused by the bank's checks: nothing written. */
    const before = await messages();
    const refused = await edit.saveNutritionToBankAction({
      key: "sambal",
      per100g: { ...GOCHUJANG, kcal: 500 },
    });
    expect(refused.message).toMatch(/don't add up/);
    expect(await messages()).toEqual(before);
    /* A piece's weight with nothing to weigh it by. */
    expect(
      (
        await edit.saveNutritionToBankAction({
          key: "dragonfruit",
          each: { medium: 350 },
        })
      ).message,
    ).toMatch(/keep its nutrients first/);
  });
});
