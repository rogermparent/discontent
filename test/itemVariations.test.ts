// @vitest-environment node
//
// 65k: a plan row's variation — Roger's Classic Linzer Cookies twice in one
// plan, a batch of almonds and a batch of pistachios. The "X or Y" line
// reader, the picks (`?pick=` with a line's side), the shown path, the
// row's view and its stale fallback, "Split by variation", the write
// seats' check, the plan walk and the shopping list from the plan.
//
// The recipe's lines are copied into `fixtures/linzer.ts`; nothing here
// reads the content repository.

import { mkdtemp, rm, writeFile } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { simpleGit } from "simple-git";
import { derivedContentPaths } from "@discontent/cms/content/derivedPaths";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";

import type { GroupItem } from "recipe-website-common/controller/types";
import {
  formatPickParam,
  parsePickParam,
  pathIngredients,
  resolvePicks,
  shownPath,
  unknownPickParts,
} from "recipe-website-common/util/alternatives";
import { readOrLine } from "recipe-website-common/util/orLines";
import {
  readChoices,
  readVariations,
} from "recipe-website-common/util/readChoices";
import {
  checkPicks,
  formatItemPicks,
  itemVariationView,
  parseItemPicks,
  splitByVariation,
  variationsOf,
} from "recipe-website-common/util/itemVariation";
import { recipeLines } from "recipe-website-common/util/shoppingLines";
import { walkGroupRecipes } from "recipe-website-common/util/groupShoppingWalk";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import { recipeContentTypes } from "../websites/recipe-website/editor/controller/contentTypes";
import { toErrorObject } from "../websites/recipe-website/editor/controller/curation/errors";
import {
  addItem,
  createGroup,
  getGroup,
  removeItem,
  setItems,
} from "../websites/recipe-website/editor/controller/curation/groups";
import { createRecipe } from "../websites/recipe-website/editor/controller/curation/recipes";
import {
  addToShopping,
  readShoppingView,
  refreshShopping,
} from "../websites/recipe-website/editor/controller/curation/shopping";
import { tickKeys } from "recipe-website-common/util/planPage";
import { dishKey } from "recipe-website-common/util/planDayView";
import { ItemVariationSchema } from "../websites/recipe-website/editor/controller/curation/schema";
import { LINZER_INGREDIENTS, linzerRecipe } from "./fixtures/linzer";

const NUTS = "almonds-or-pistachios";

describe('readOrLine: an "X or Y" line, each side alone', () => {
  it("the nuts: the amount, the tags and the mark kept on each side", () => {
    const read = readOrLine(LINZER_INGREDIENTS[0]);
    expect(read).toEqual({
      key: NUTS,
      label: "almonds or pistachios",
      sides: [
        {
          slug: "almonds",
          label: "almonds",
          text: '<Multiplyable baseNumber="2/3" /> cup (<Multiplyable baseNumber="65" />g) almonds*',
        },
        {
          slug: "pistachios",
          label: "pistachios",
          text: '<Multiplyable baseNumber="2/3" /> cup (<Multiplyable baseNumber="65" />g) pistachios*',
        },
      ],
    });
  });

  it("a one-word side borrows the other's noun, as the parser does", () => {
    expect(
      readOrLine("1 cup lemon or lime juice")?.sides.map((s) => s.text),
    ).toEqual(["1 cup lemon juice", "1 cup lime juice"]);
    /* 65k review: the noun after the right side, and its modifier before. */
    expect(
      readOrLine("1 cup shredded mozzarella or provolone cheese")?.sides.map(
        (s) => s.text,
      ),
    ).toEqual([
      "1 cup shredded mozzarella cheese",
      "1 cup shredded provolone cheese",
    ]);
    expect(
      readOrLine("1 lb ground beef or turkey")?.sides.map((s) => s.text),
    ).toEqual(["1 lb ground beef", "1 lb ground turkey"]);
    expect(
      readOrLine("1/2 cup sour cream or plain yogurt")?.sides.map(
        (s) => s.text,
      ),
    ).toEqual(["1/2 cup sour cream", "1/2 cup plain yogurt"]);
  });

  it("a two-word side stays whole, and a remark after it stays on both", () => {
    expect(
      readOrLine("2 tbsp olive oil or butter")?.sides.map((s) => s.text),
    ).toEqual(["2 tbsp olive oil", "2 tbsp butter"]);
    expect(
      readOrLine("1 cup chopped walnuts or pecans, toasted")?.sides.map(
        (s) => s.text,
      ),
    ).toEqual([
      "1 cup chopped walnuts, toasted",
      "1 cup chopped pecans, toasted",
    ]);
    /* 65k review: a further "(or hazelnuts)" is neither side's. */
    expect(
      readOrLine(
        "2/3 cup almonds or pistachios, toasted (or hazelnuts)",
      )?.sides.map((s) => s.text),
    ).toEqual(["2/3 cup almonds, toasted", "2/3 cup pistachios, toasted"]);
    /* The jam line: "such as raspberry or apricot" is the remark's. */
    expect(readOrLine(LINZER_INGREDIENTS[10])?.key).toBe("jam-or-preserves");
  });

  it("no choice: a single thing, an amount, 'or more', a remark, an OR: line", () => {
    for (const line of [
      LINZER_INGREDIENTS[2],
      "1 cup flour or more",
      "salt, or to taste",
      "1 tsp kosher salt or 1/2 tsp table salt",
      "1 cup heavy cream (or half and half)",
      "OR: 1 cup milk plus 1 tbsp vinegar",
      "1 cup or can of tomatoes",
      /* 65k review: one food, only how it comes differs. */
      LINZER_INGREDIENTS[1],
      "1 cup sweetened or unsweetened coconut",
      "2 cups cooked or canned chickpeas",
    ]) {
      expect(readOrLine(line), line).toBeUndefined();
    }
  });

  it("readVariations adds the lines; readChoices (the index's) does not", () => {
    const recipe = linzerRecipe();
    expect(readChoices(recipe).lines).toBeUndefined();
    const lines = readVariations(recipe).lines ?? [];
    expect(lines.map((line) => line.key)).toEqual([NUTS, "jam-or-preserves"]);
    expect(lines[0].lines).toEqual([{ line: 0, texts: expect.any(Array) }]);
  });
});

describe("picks with a line's side (`?pick=`)", () => {
  const choices = readVariations(linzerRecipe());

  it("a bare side, a qualified side, and back", () => {
    expect(parsePickParam("pistachios", choices)).toEqual({
      [NUTS]: "pistachios",
    });
    expect(parsePickParam(`${NUTS}:almonds`, choices)).toEqual({
      [NUTS]: "almonds",
    });
    expect(formatPickParam(choices, { [NUTS]: "pistachios" })).toBe(
      "pistachios",
    );
    /* No pick: the plain address. */
    expect(formatPickParam(choices, {})).toBeUndefined();
    expect(unknownPickParts("pistachios,cashews,all", choices)).toEqual([
      "cashews",
      "all",
    ]);
  });

  it("the path shows the picked side alone; unpicked lines read as written", () => {
    const path = shownPath(choices, { [NUTS]: "pistachios" });
    expect(resolvePicks(choices, { [NUTS]: "pistachios" })).toEqual({
      [NUTS]: "pistachios",
    });
    const lines = pathIngredients(linzerRecipe().ingredients!, path);
    expect(lines[0].ingredient).toContain("g) pistachios*");
    expect(lines[0].ingredient).not.toContain("almonds");
    expect(lines[1].ingredient).toBe(LINZER_INGREDIENTS[1]);
    expect(shownPath(choices).texts).toBeUndefined();
  });
});

describe("a plan row's variation", () => {
  const choices = readVariations(linzerRecipe());
  const variations = variationsOf(choices);

  it("its label and link", () => {
    expect(
      itemVariationView(choices, {
        variation: { picks: { [NUTS]: "pistachios" } },
      }),
    ).toEqual({
      label: "pistachios",
      param: "pistachios",
      query: "pick=pistachios",
    });
  });

  it("a pick the recipe no longer has: as written, and said", () => {
    expect(
      itemVariationView(choices, {
        variation: { picks: { "walnuts-or-pecans": "pecans" } },
      }),
    ).toEqual({ stale: ["pecans"] });
    expect(
      checkPicks(variations, { [NUTS]: "cashews", "jam-or-preserves": "jam" }),
    ).toEqual({
      known: { "jam-or-preserves": "jam" },
      stale: [`${NUTS}:cashews`],
    });
    /* The shopping list reads it as written too. */
    expect(
      recipeLines(linzerRecipe(), { [NUTS]: "cashews" })[0].text,
    ).toContain("almonds or pistachios");
  });

  it("Split by variation: one row per option, scale and label kept, a cook id once", () => {
    const row: GroupItem = {
      recipe: "classic-linzer-cookies",
      label: "Cookie swap",
      scale: "2",
      cook: "linzer",
    };
    const split = splitByVariation(row, variations[0]);
    expect(split).toEqual([
      {
        recipe: "classic-linzer-cookies",
        label: "Cookie swap",
        scale: "2",
        cook: "linzer",
        variation: { picks: { [NUTS]: "almonds" } },
      },
      {
        recipe: "classic-linzer-cookies",
        label: "Cookie swap",
        scale: "2",
        variation: { picks: { [NUTS]: "pistachios" } },
      },
    ]);
  });

  it("the form's value round-trips", () => {
    const picks = { [NUTS]: "almonds", "then-make": "bagels" };
    expect(parseItemPicks(formatItemPicks(picks))).toEqual(picks);
    expect(parseItemPicks("junk,:x,y:")).toEqual({});
  });

  it("the walk carries each row's picks, the same recipe twice", async () => {
    const walk = await walkGroupRecipes("plan", async () => ({
      name: "Plan",
      date: 0,
      kind: "meal-plan",
      items: [
        {
          recipe: "classic-linzer-cookies",
          variation: { picks: { [NUTS]: "almonds" } },
        },
        {
          recipe: "classic-linzer-cookies",
          variation: { picks: { [NUTS]: "pistachios" } },
        },
      ],
    }));
    expect(walk.recipes.map((row) => row.picks)).toEqual([
      { [NUTS]: "almonds" },
      { [NUTS]: "pistachios" },
    ]);
  });
});

/* ------------------------------------------------------------------------ */
/* The seats, in a real git repository                                       */
/* ------------------------------------------------------------------------ */

vi.setConfig({ testTimeout: 30_000 });

const AUTHOR = { name: "Test Curator", email: "curator@test.local" };
let contentDirectory: string;
let ctx: CurationContext;
let previousContentDirectory: string | undefined;

beforeEach(async () => {
  contentDirectory = await mkdtemp(join(tmpdir(), "variations-"));
  const repo = simpleGit({ baseDir: contentDirectory });
  await repo.init();
  await repo.addConfig("user.email", AUTHOR.email);
  await repo.addConfig("user.name", AUTHOR.name);
  await repo.addConfig("commit.gpgsign", "false");
  await writeFile(
    join(contentDirectory, ".gitignore"),
    derivedContentPaths(recipeContentTypes),
  );
  await repo.add(".");
  await repo.commit("Initial commit");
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

async function linzer() {
  const recipe = linzerRecipe();
  await createRecipe(ctx, {
    name: recipe.name,
    slug: "classic-linzer-cookies",
    ingredients: LINZER_INGREDIENTS,
    instructions: recipe.instructions,
  });
}

describe("the write seats", () => {
  it("the same recipe twice, each with its own pick; the ?pick= text is stored as the object", async () => {
    await linzer();
    await createGroup(ctx, {
      name: "Cookie swap",
      slug: "cookie-swap",
      items: [
        {
          recipe: "classic-linzer-cookies",
          variation: { picks: { [NUTS]: "almonds" } },
        },
        {
          recipe: "classic-linzer-cookies",
          variation: { picks: "pistachios" },
        },
      ],
    });
    const { group } = await getGroup(ctx, "cookie-swap");
    expect(group.items).toEqual([
      {
        recipe: "classic-linzer-cookies",
        variation: { picks: { [NUTS]: "almonds" } },
      },
      {
        recipe: "classic-linzer-cookies",
        variation: { picks: { [NUTS]: "pistachios" } },
      },
    ]);
    /* And appended once more, by the add seat. */
    await addItem(
      ctx,
      "cookie-swap",
      { recipe: "classic-linzer-cookies" },
      { variation: { picks: "jam-or-preserves:preserves" } },
    );
    const after = await getGroup(ctx, "cookie-swap");
    expect(after.group.items.at(-1)).toEqual({
      recipe: "classic-linzer-cookies",
      variation: { picks: { "jam-or-preserves": "preserves" } },
    });
  });

  it("refuses a pick the recipe does not have, naming what it has; force keeps it, said", async () => {
    await linzer();
    await createGroup(ctx, { name: "Swap", slug: "swap", items: [] });
    const refused = await setItems(ctx, "swap", [
      {
        recipe: "classic-linzer-cookies",
        variation: { picks: { [NUTS]: "cashews" } },
      },
    ]).catch((error) => toErrorObject(error).error);
    expect(refused).toMatchObject({ code: "validation" });
    expect(refused.message).toContain('"almonds-or-pistachios:cashews"');
    expect(refused.message).toContain("almonds, pistachios");

    const forced = await setItems(
      ctx,
      "swap",
      [
        {
          recipe: "classic-linzer-cookies",
          variation: { picks: { [NUTS]: "cashews" } },
        },
      ],
      { force: true },
    );
    expect(forced.warnings?.join(" ")).toContain("Kept as given");
    const { group } = await getGroup(ctx, "swap");
    expect(group.items[0].variation).toEqual({ picks: { [NUTS]: "cashews" } });

    /* 65k review: `?pick=` text, forced, keeps the parts it can't place. */
    const text = await setItems(
      ctx,
      "swap",
      [
        {
          recipe: "classic-linzer-cookies",
          variation: { picks: "pistachios,cashews,jam-or-preserves:honey" },
        },
      ],
      { force: true },
    );
    expect(text.warnings?.join(" ")).toContain("Kept as given");
    const kept = await getGroup(ctx, "swap");
    expect(kept.group.items[0].variation).toEqual({
      picks: {
        [NUTS]: "pistachios",
        unknown: "cashews",
        "jam-or-preserves": "honey",
      },
    });
  });

  it("caps a row's picks at 20", () => {
    const many = Object.fromEntries(
      Array.from({ length: 21 }, (_, i) => [`key-${i}`, "x"]),
    );
    expect(ItemVariationSchema.safeParse({ picks: many }).success).toBe(false);
    delete many["key-20"];
    expect(ItemVariationSchema.safeParse({ picks: many }).success).toBe(true);
  });

  it("removes one batch by its pick, every batch without one, and names the batches when none matches", async () => {
    await linzer();
    const swap = (slug: string) =>
      createGroup(ctx, {
        name: slug,
        slug,
        items: [
          {
            recipe: "classic-linzer-cookies",
            variation: { picks: { [NUTS]: "almonds" } },
          },
          {
            recipe: "classic-linzer-cookies",
            variation: { picks: { [NUTS]: "pistachios" } },
          },
        ],
      });
    await swap("one");
    await removeItem(
      ctx,
      "one",
      { recipe: "classic-linzer-cookies" },
      { variation: { picks: "pistachios" } },
    );
    expect((await getGroup(ctx, "one")).group.items).toEqual([
      {
        recipe: "classic-linzer-cookies",
        variation: { picks: { [NUTS]: "almonds" } },
      },
    ]);
    const missing = await removeItem(
      ctx,
      "one",
      { recipe: "classic-linzer-cookies" },
      { variation: { picks: { [NUTS]: "pistachios" } } },
    ).catch((error) => toErrorObject(error).error);
    expect(missing).toMatchObject({ code: "not_found" });
    expect(missing.message).toContain(`${NUTS}:almonds`);

    await swap("two");
    await removeItem(ctx, "two", { recipe: "classic-linzer-cookies" });
    expect((await getGroup(ctx, "two")).group.items).toEqual([]);
  });

  it("a refresh from the recipe keeps each batch's side", async () => {
    await linzer();
    await createGroup(ctx, {
      name: "Cookie swap",
      slug: "cookie-swap",
      items: [
        {
          recipe: "classic-linzer-cookies",
          variation: { picks: { [NUTS]: "almonds" } },
        },
        {
          recipe: "classic-linzer-cookies",
          variation: { picks: { [NUTS]: "pistachios" } },
        },
      ],
    });
    const added = await addToShopping(ctx, { group: "cookie-swap" });
    const nuts = added.added.filter((item) => item.pick);
    expect(nuts.map((item) => [item.text, item.pick])).toEqual([
      ["2/3 cup (65g) almonds*", `${NUTS}:almonds`],
      ["2/3 cup (65g) pistachios*", `${NUTS}:pistachios`],
    ]);
    const refreshed = await refreshShopping(ctx);
    expect(refreshed.removed).toEqual([]);
    expect(refreshed.updated).toEqual([]);
    expect(
      refreshed.items
        .filter((item) => /almonds|pistachios/.test(item.text))
        .map((item) => item.text)
        .sort(),
    ).toEqual(["2/3 cup (65g) almonds*", "2/3 cup (65g) pistachios*"]);
  });

  it("the recipe page's Add with a picked side keeps it through a refresh", async () => {
    await linzer();
    await addToShopping(ctx, {
      recipe: "classic-linzer-cookies",
      picks: { [NUTS]: "pistachios" },
    });
    const refreshed = await refreshShopping(ctx);
    expect(refreshed.removed).toEqual([]);
    expect(
      refreshed.items.filter((item) => /pistachios/.test(item.text)),
    ).toHaveLength(1);
  });

  it("a group row may not carry one", async () => {
    await createGroup(ctx, { name: "Inner", slug: "inner", items: [] });
    const refused = await createGroup(ctx, {
      name: "Outer",
      items: [{ group: "inner", variation: { picks: "pistachios" } }],
    }).catch((error) => toErrorObject(error).error);
    expect(refused).toMatchObject({ code: "validation" });
  });

  it("the shopping list from the plan: almonds and pistachios each once, the flour summed", async () => {
    await linzer();
    await createGroup(ctx, {
      name: "Cookie swap",
      slug: "cookie-swap",
      items: [
        {
          recipe: "classic-linzer-cookies",
          variation: { picks: { [NUTS]: "almonds" } },
        },
        {
          recipe: "classic-linzer-cookies",
          variation: { picks: { [NUTS]: "pistachios" } },
        },
      ],
    });
    const added = await addToShopping(ctx, { group: "cookie-swap" });
    const texts = added.added.map((item) => item.text);
    expect(texts.filter((text) => /almonds|pistachios/.test(text))).toEqual([
      "2/3 cup (65g) almonds*",
      "2/3 cup (65g) pistachios*",
    ]);
    const { view } = await readShoppingView(ctx);
    const labels = view.stores.flatMap((list) =>
      list.sections.flatMap((section) => section.rows.map((row) => row.label)),
    );
    expect(labels.some((label) => /almonds/.test(label))).toBe(true);
    expect(labels.some((label) => /pistachios/.test(label))).toBe(true);
    expect(labels.some((label) => /almonds or pistachios/.test(label))).toBe(
      false,
    );
    /* Two batches' flour on one row. */
    expect(labels.find((label) => /flour/.test(label))).toMatch(/^5 cups/);
  });
});

describe("a batch's keys (65k review)", () => {
  const almonds: GroupItem = {
    recipe: "classic-linzer-cookies",
    variation: { picks: { [NUTS]: "almonds" } },
  };
  const pistachios: GroupItem = {
    recipe: "classic-linzer-cookies",
    variation: { picks: { [NUTS]: "pistachios" } },
  };

  it("a tick follows its batch when the batches swap places", () => {
    const [a, p] = tickKeys([almonds, pistachios]);
    const [p2, a2] = tickKeys([pistachios, almonds]);
    expect(a).toBe(a2);
    expect(p).toBe(p2);
    expect(a).not.toBe(p);
    /* A row with no picks keys as before. */
    expect(tickKeys([{ recipe: "classic-linzer-cookies" }])).toEqual([
      "recipe:classic-linzer-cookies",
    ]);
  });

  it("each batch's nutrition is its own dish", () => {
    expect(dishKey(almonds)).not.toBe(dishKey(pistachios));
    expect(dishKey({ recipe: "classic-linzer-cookies" })).toBe(
      "classic-linzer-cookies",
    );
  });
});
