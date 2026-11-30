// @vitest-environment node
//
// 52d: "Refresh from the recipes" — the matcher on its own, then the seat
// in a real git repository: a recipe fixed after its line went on the list
// ("butterm" → "buttermilk") reaches the list under the same item id, so
// ticks and layers by id stay; a line gone drops its item; a recipe gone
// keeps its items; one commit.

import { mkdtemp, readFile, rm, writeFile } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import simpleGit, { type SimpleGit } from "simple-git";
import { derivedContentPaths } from "@discontent/cms/content/derivedPaths";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";

import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import { recipeContentTypes } from "../websites/recipe-website/editor/controller/contentTypes";
import {
  createRecipe,
  deleteRecipe,
  updateRecipe,
} from "../websites/recipe-website/editor/controller/curation/recipes";
import {
  addShoppingLayer,
  addToShopping,
  createShoppingList,
  patchShopping,
  readShopping,
  readShoppingLayers,
  readShoppingView,
  refreshShopping,
} from "../websites/recipe-website/editor/controller/curation/shopping";
import {
  matchStoredLines,
  planShoppingRefresh,
  refreshSummary,
  sameIngredient,
  type RefreshRecipe,
} from "recipe-website-common/util/shoppingRefresh";
import { recipeLines } from "recipe-website-common/util/shoppingLines";
import type { ShoppingItem } from "recipe-website-common/util/shoppingTypes";

vi.setConfig({ testTimeout: 30_000 });

/** A recipe's lines as `recipeLines` reads them, from plain strings. */
function linesOf(texts: string[]) {
  return recipeLines({
    ingredients: texts.map((ingredient) => ({ ingredient })),
  });
}

describe("matchStoredLines (Dd1)", () => {
  it("keeps a line in place, follows one that moved, and takes an edit where it should be", () => {
    const lines = linesOf([
      "1 tsp vanilla", // inserted above: every old line moved down one
      "2 cups flour",
      "1 cup buttermilk",
      "2 eggs",
    ]);
    const found = matchStoredLines(
      [
        { line: 0, text: "2 cups flour" },
        { line: 1, text: "1 cup butterm" },
        { line: 2, text: "2 eggs" },
      ],
      lines,
    );
    expect(found.map((line) => line?.line)).toEqual([1, 2, 3]);
    expect(found[1]?.text).toBe("1 cup buttermilk");
  });

  it("never moves a line onto another ingredient by position alone", () => {
    /* "2 eggs" became applesauce: a different line, so the egg line is gone. */
    const found = matchStoredLines(
      [
        { line: 0, text: "2 cups flour" },
        { line: 1, text: "2 eggs" },
      ],
      linesOf(["2 cups flour", "1/2 cup applesauce"]),
    );
    expect(found.map((line) => line?.text ?? null)).toEqual([
      "2 cups flour",
      null,
    ]);
  });

  it("reads an amount change as the same line, and lets two lots of one position share it", () => {
    const found = matchStoredLines(
      [
        { line: 0, text: "1 cup sugar" },
        /* A second lot, added after the recipe's first fix. */
        { line: 0, text: "3/4 cup sugar" },
      ],
      linesOf(["2/3 cup sugar"]),
    );
    expect(found.map((line) => line?.text)).toEqual([
      "2/3 cup sugar",
      "2/3 cup sugar",
    ]);
  });

  it("matches an item with no stored position by its words", () => {
    const found = matchStoredLines(
      [{ text: "1 cup butterm" }],
      linesOf(["2 cups flour", "1 cup buttermilk"]),
    );
    expect(found[0]?.line).toBe(1);
  });

  it("sameIngredient: the same name, a word put in front, or a name mostly the same", () => {
    expect(sameIngredient("1 cup sugar", "3/4 cup sugar")).toBe(true);
    expect(sameIngredient("1 cup butterm", "1 cup buttermilk")).toBe(true);
    expect(sameIngredient("1 cup syrup", "1 cup maple syrup")).toBe(true);
    expect(sameIngredient("1/2 cup water", "1/2 cup hot water")).toBe(true);
    expect(
      sameIngredient(
        "1 cup chocolate chips",
        "1 cup semi-sweet chocolate chips",
      ),
    ).toBe(true);
    expect(
      sameIngredient(
        "2 tablespoons olive oil",
        "2 tablespoons extra-virgin olive oil",
      ),
    ).toBe(true);
    expect(sameIngredient("4 cups chicken broth", "4 cups chicken stock")).toBe(
      true,
    );
    /* The cost (Roger to confirm 1): a transposed typo reads as gone. */
    expect(sameIngredient("1 cup mlik", "1 cup milk")).toBe(false);
    expect(sameIngredient("1 tsp salt", "1 tsp pepper")).toBe(false);
    expect(sameIngredient("2 eggs", "1/2 cup applesauce")).toBe(false);
  });

  it("sameIngredient compares names, never a shared amount (spelled-out units)", () => {
    /* Whole-line Dice: 0.71, 0.77, 0.73 — the amount alone cleared 0.6. */
    expect(sameIngredient("1/2 teaspoon salt", "1/2 teaspoon pepper")).toBe(
      false,
    );
    expect(
      sameIngredient("2 cups chicken broth", "2 cups chicken thighs"),
    ).toBe(false);
    expect(
      sameIngredient(
        "1/2 teaspoon ground cinnamon",
        "1/2 teaspoon ground nutmeg",
      ),
    ).toBe(false);
    expect(sameIngredient("2 tablespoons sugar", "3 tablespoons sugar")).toBe(
      true,
    );
  });

  it("reports a deleted line gone, not rewritten into the line that slid into its place", () => {
    /* The list holds flour, cinnamon and salt (the nutmeg never went on
     * it); the author deletes the cinnamon, and the nutmeg slides up. */
    const found = matchStoredLines(
      [
        { line: 0, text: "2 cups all-purpose flour" },
        { line: 1, text: "1/2 teaspoon ground cinnamon" },
        { line: 3, text: "1 teaspoon salt" },
      ],
      linesOf([
        "2 cups all-purpose flour",
        "1/2 teaspoon ground nutmeg",
        "1 teaspoon salt",
      ]),
    );
    expect(found.map((line) => line?.text ?? null)).toEqual([
      "2 cups all-purpose flour",
      null,
      "1 teaspoon salt",
    ]);
  });

  it("reports a line gone when another ingredient took its place with the same amount", () => {
    expect(
      matchStoredLines(
        [{ line: 0, text: "2 cups chicken broth" }],
        linesOf(["2 cups chicken thighs"]),
      ),
    ).toEqual([null]);
    expect(
      matchStoredLines(
        [{ line: 0, text: "1/2 teaspoon salt" }],
        linesOf(["1/2 teaspoon pepper"]),
      ),
    ).toEqual([null]);
    /* With no stored position, too: no line names it. */
    expect(
      matchStoredLines(
        [{ text: "1/2 teaspoon ground cinnamon" }],
        linesOf(["2 cups flour", "1/2 teaspoon ground nutmeg"]),
      ),
    ).toEqual([null]);
  });
});

describe("planShoppingRefresh", () => {
  const recipes: Record<string, RefreshRecipe> = {
    pancakes: {
      name: "Buttermilk Pancakes",
      ingredients: [
        { ingredient: "2 cups flour" },
        { ingredient: "2 cups buttermilk" },
        { ingredient: "1 batch [Syrup](/recipe/syrup)" },
      ],
    },
    syrup: {
      name: "Maple Syrup",
      ingredients: [{ ingredient: "1 cup maple syrup" }],
    },
  };
  const read = async (slug: string) => recipes[slug] ?? null;

  it("rewrites words and names, keeps ids, scale and ticks, and leaves typed lines alone", async () => {
    const items: ShoppingItem[] = [
      {
        id: "a",
        text: "2 cups flour",
        recipe: "pancakes",
        recipeName: "Pancakes",
        line: 0,
        scale: "2",
        checked: true,
      },
      {
        id: "b",
        text: "2 cups butterm",
        recipe: "pancakes",
        recipeName: "Pancakes",
        line: 1,
        scale: "2",
      },
      {
        id: "c",
        text: "1 cup syrup",
        recipe: "pancakes",
        recipeName: "Pancakes",
        line: 0,
        scale: "2",
        for: [{ slug: "syrup", name: "Syrup", called: "2 batches" }],
      },
      { id: "d", text: "paper towels", manual: true },
      { id: "e", text: "1 lb bacon", recipe: "bacon", line: 0 },
    ];
    const plan = await planShoppingRefresh(items, read);
    expect(plan.sourced).toBe(4);
    expect(plan.updated).toEqual([
      {
        id: "b",
        recipe: "pancakes",
        from: "2 cups butterm",
        to: "2 cups buttermilk",
      },
      {
        id: "c",
        recipe: "syrup",
        from: "1 cup syrup",
        to: "1 cup maple syrup",
      },
    ]);
    expect(plan.removed).toEqual([]);
    expect(plan.missing).toEqual([{ recipe: "bacon", ids: ["e"] }]);
    const byId = new Map(plan.rewrite.map((item) => [item.id, item]));
    /* The name follows too: every pancake line is rewritten. */
    expect(byId.get("a")).toEqual({
      ...items[0],
      recipeName: "Buttermilk Pancakes",
    });
    expect(byId.get("b")).toMatchObject({
      scale: "2",
      text: "2 cups buttermilk",
    });
    expect(byId.get("c")?.for).toEqual([
      { slug: "syrup", name: "Maple Syrup", called: "2 batches" },
    ]);
    expect(byId.has("d")).toBe(false);
    expect(byId.has("e")).toBe(false);
    expect(refreshSummary(plan)).toBe(
      "2 lines updated, 0 gone, 1 recipe missing",
    );
  });

  it("drops a sub-recipe's lines when the recipe no longer links it", async () => {
    const plan = await planShoppingRefresh(
      [
        {
          id: "c",
          text: "1 cup maple syrup",
          recipe: "pancakes",
          line: 0,
          for: [{ slug: "syrup", name: "Maple Syrup" }],
        },
      ],
      async (slug) =>
        slug === "pancakes"
          ? { name: "Pancakes", ingredients: [{ ingredient: "2 cups flour" }] }
          : read(slug),
    );
    expect(plan.removed).toEqual([
      { id: "c", recipe: "syrup", text: "1 cup maple syrup" },
    ]);
  });
});

/* --- the seat, in a real repository ------------------------------------ */

const AUTHOR = { name: "Test Curator", email: "curator@test.local" };

let contentDirectory: string;
let git: SimpleGit;
let ctx: CurationContext;
let previousContentDirectory: string | undefined;

beforeEach(async () => {
  contentDirectory = await mkdtemp(join(tmpdir(), "shopping-refresh-"));
  git = simpleGit({ baseDir: contentDirectory });
  await git.init();
  await git.addConfig("user.email", AUTHOR.email);
  await git.addConfig("user.name", AUTHOR.name);
  await git.addConfig("commit.gpgsign", "false");
  await writeFile(
    join(contentDirectory, ".gitignore"),
    derivedContentPaths(recipeContentTypes),
  );
  await git.add(".");
  await git.commit("Initial commit");
  ctx = { contentDirectory, author: AUTHOR };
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

async function filesIn(commit: string): Promise<string[]> {
  return (await git.raw(["show", "--name-only", "--format=", commit]))
    .split("\n")
    .filter(Boolean);
}

describe("refreshShopping", () => {
  async function pancakes() {
    await createRecipe(ctx, {
      name: "Syrup",
      ingredients: ["1/2 cup sugar", "1/2 cup water"],
    });
    await createRecipe(ctx, {
      name: "Pancakes",
      ingredients: [
        "2 cups flour",
        "1 cup butterm",
        "2 eggs",
        "1 batch [Syrup](/recipe/syrup)",
      ],
    });
  }

  it("rewrites a fixed line under the same id with its tick, scale and layer; drops a gone line; one commit", async () => {
    await pancakes();
    const { added } = await addToShopping(ctx, {
      recipe: "pancakes",
      scale: "2",
    });
    await addToShopping(ctx, { items: ["paper towels"] });
    const byText = (text: string) => added.find((item) => item.text === text)!;
    const milk = byText("1 cup butterm");
    const eggs = byText("2 eggs");
    const water = byText("1/2 cup water");
    await patchShopping(ctx, { check: [milk.id] });
    const note = await addShoppingLayer(ctx, {
      ops: [{ op: "note", ids: [milk.id], text: "the quart" }],
    });
    const eggNote = await addShoppingLayer(ctx, {
      ops: [{ op: "note", ids: [eggs.id], text: "a dozen" }],
    });

    /* The recipes change after the lines went on the list. */
    await updateRecipe(ctx, "pancakes", {
      ingredients: [
        "1 tsp vanilla",
        "2 cups flour",
        "1 cup buttermilk",
        "1 batch [Syrup](/recipe/syrup)",
      ],
    });
    await updateRecipe(ctx, "syrup", {
      ingredients: ["1/2 cup sugar", "1/2 cup hot water"],
    });

    const dry = await refreshShopping(ctx, { dryRun: true });
    expect(dry).toMatchObject({ dryRun: true, changed: false });
    expect(dry.summary).toBe("2 lines updated, 1 gone");
    const before = (await git.log()).total;

    const result = await refreshShopping(ctx);
    expect(result.changed).toBe(true);
    expect(result.summary).toBe("2 lines updated, 1 gone");
    expect(result.updated).toEqual(
      [
        {
          id: milk.id,
          recipe: "pancakes",
          from: "1 cup butterm",
          to: "1 cup buttermilk",
        },
        {
          id: water.id,
          recipe: "syrup",
          from: "1/2 cup water",
          to: "1/2 cup hot water",
        },
      ].sort((a, b) => (a.id < b.id ? -1 : 1)),
    );
    expect(result.removed).toEqual([
      { id: eggs.id, recipe: "pancakes", text: "2 eggs" },
    ]);
    expect(result.removedLayers).toEqual([eggNote.layer!.id]);

    /* One commit, of exactly the files it touched. */
    const log = await git.log();
    expect(log.total).toBe(before + 1);
    expect(log.latest?.message).toBe(
      "Refresh shopping list: 2 lines updated, 1 gone",
    );
    const files = await filesIn(log.latest!.hash);
    expect(files).toContain(`shopping/items/${milk.id}.json`);
    expect(files).toContain(`shopping/items/${eggs.id}.json`);
    expect(files).toContain(`shopping/layers/${eggNote.layer!.id}.json`);
    expect((await git.status()).isClean()).toBe(true);

    const { items } = await readShopping(ctx);
    const milkNow = items.find((item) => item.id === milk.id)!;
    expect(milkNow).toMatchObject({
      text: "1 cup buttermilk",
      line: 2,
      scale: "2",
      checked: true,
      recipe: "pancakes",
    });
    expect(items.find((item) => item.id === water.id)).toMatchObject({
      text: "1/2 cup hot water",
      scale: "2",
      for: [{ slug: "syrup", name: "Syrup" }],
    });
    expect(items.some((item) => item.id === eggs.id)).toBe(false);
    /* The typed line is as it was; the vanilla is not added. */
    expect(
      items.filter((item) => item.manual).map((item) => item.text),
    ).toEqual(["paper towels"]);
    expect(items.some((item) => item.text.includes("vanilla"))).toBe(false);
    /* The note layer, by id, still applies to the fixed line. */
    expect((await readShoppingLayers(ctx)).map((layer) => layer.id)).toEqual([
      note.layer!.id,
    ]);
    const { view } = await readShoppingView(ctx);
    const row = view.checked.find((each) => each.ids.includes(milk.id));
    expect(row?.label).toContain("buttermilk");

    /* A second refresh has nothing to do, and commits nothing. */
    const again = await refreshShopping(ctx);
    expect(again).toMatchObject({
      changed: false,
      summary: "0 lines updated, 0 gone",
    });
    expect((await git.log()).total).toBe(before + 1);
  });

  it("keeps a deleted recipe's items and reports them", async () => {
    await pancakes();
    const { added } = await addToShopping(ctx, { recipe: "pancakes" });
    await deleteRecipe(ctx, "pancakes");
    const result = await refreshShopping(ctx);
    expect(result.changed).toBe(false);
    /* Its sub-recipe's lines too: their path starts at the recipe. */
    expect(result.missing).toEqual([
      {
        recipe: "pancakes",
        name: "Pancakes",
        ids: added.map((item) => item.id).sort(),
      },
    ]);
    expect(result.summary).toBe("0 lines updated, 0 gone, 1 recipe missing");
    expect((await readShopping(ctx)).items).toHaveLength(added.length);
  });

  it("refreshes the list it is given: a saved list, not the main one", async () => {
    await pancakes();
    const { list } = await createShoppingList(ctx, { name: "Brunch" });
    const brunch = { ...ctx, shoppingList: list.id };
    await addToShopping(brunch, { recipe: "pancakes" });
    await addToShopping(ctx, { recipe: "pancakes" });
    await updateRecipe(ctx, "pancakes", {
      ingredients: [
        "2 cups flour",
        "1 cup buttermilk",
        "2 eggs",
        "1 batch [Syrup](/recipe/syrup)",
      ],
    });
    const result = await refreshShopping(ctx, { list: "Brunch" });
    expect(result.summary).toBe("1 line updated, 0 gone");
    expect((await git.log()).latest?.message).toBe(
      'Refresh shopping list "Brunch": 1 line updated, 0 gone',
    );
    const main = await readShopping(ctx);
    expect(main.items.some((item) => item.text === "1 cup butterm")).toBe(true);
    const saved = await readShopping(brunch);
    expect(saved.items.some((item) => item.text === "1 cup buttermilk")).toBe(
      true,
    );
    /* Raw file check: the id and its file name agree. */
    const fixed = saved.items.find((item) => item.text === "1 cup buttermilk")!;
    const raw = JSON.parse(
      await readFile(
        join(
          contentDirectory,
          "shopping/lists",
          list.id,
          "items",
          `${fixed.id}.json`,
        ),
        "utf8",
      ),
    ) as ShoppingItem;
    expect(raw.id).toBe(fixed.id);
  });
});
