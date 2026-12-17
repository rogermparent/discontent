// @vitest-environment node
//
// 65k2: a recipe's fill-ins and a plan row that fills them — Roger's
// "almond + raspberry" and "pistachio + apricot" Linzer batches. The words'
// place in a line (never inside markup), the line and the steps filled,
// the `?fill=` link, the row's view and its default name, the write
// seats' check, and the shopping list from the plan (raspberry jam and
// apricot jam, each its own line) through a refresh.
//
// The lines are copied into `fixtures/linzer.ts`; nothing here reads the
// content repository.

import { mkdtemp, rm, writeFile } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import simpleGit from "simple-git";
import { derivedContentPaths } from "@discontent/cms/content/derivedPaths";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";

import type { GroupItem, Recipe } from "recipe-website-common/controller/types";
import {
  pathIngredients,
  shownPath,
} from "recipe-website-common/util/alternatives";
import {
  FILL_VALUE_MAX,
  applyLineFills,
  applyStepFills,
  cleanFillValue,
  findWords,
  formatFillParams,
  knownFills,
  parseFillParams,
  readFills,
} from "recipe-website-common/util/fills";
import { readVariations } from "recipe-website-common/util/readChoices";
import {
  defaultVariationLabel,
  formatItemFills,
  itemVariationView,
  parseItemFills,
  splitByVariation,
  variationsOf,
} from "recipe-website-common/util/itemVariation";
import { recipeLines } from "recipe-website-common/util/shoppingLines";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import { recipeContentTypes } from "../websites/recipe-website/editor/controller/contentTypes";
import { toErrorObject } from "../websites/recipe-website/editor/controller/curation/errors";
import {
  createGroup,
  getGroup,
  setItems,
} from "../websites/recipe-website/editor/controller/curation/groups";
import { createRecipe } from "../websites/recipe-website/editor/controller/curation/recipes";
import {
  addToShopping,
  refreshShopping,
} from "../websites/recipe-website/editor/controller/curation/shopping";
import {
  LINZER_FILL_INGREDIENTS,
  LINZER_FILL_STEPS,
  LINZER_JAM_LINE,
} from "./fixtures/linzer";

const NUTS = "almonds-or-pistachios";

function fillRecipe(): Recipe {
  return {
    name: "Classic Linzer Cookies",
    date: 1_700_000_000_000,
    ingredients: LINZER_FILL_INGREDIENTS.map((line) =>
      typeof line === "string" ? { ingredient: line } : line,
    ),
    instructions: LINZER_FILL_STEPS.map((step) => ({ name: "", ...step })),
  } as Recipe;
}

describe("a fill-in's words in a line", () => {
  it("stands as words of its own, never inside markup or another word", () => {
    expect(findWords(LINZER_JAM_LINE, "raspberry")).toBeGreaterThan(0);
    expect(findWords(LINZER_JAM_LINE, "berry")).toBe(-1);
    /* "150" is the tag's number, not the line's words. */
    expect(findWords(LINZER_JAM_LINE, "150")).toBe(-1);
    expect(
      findWords("1 cup [raspberry jam](/recipe/raspberry)", "raspberry"),
    ).toBe(7);
    expect(
      findWords("1 cup [jam](/recipe/raspberry-jam) raspberry", "raspberry"),
    ).toBe(35);
  });

  it("is read off the lines that have it; words no longer there make none", () => {
    const fills = readFills(fillRecipe().ingredients!);
    expect(fills).toEqual([
      {
        key: "jam",
        name: "jam",
        default: "raspberry",
        lines: [{ line: 3, words: "raspberry", text: LINZER_JAM_LINE }],
      },
    ]);
    expect(
      readFills([
        {
          ingredient: "1/2 cup apricot jam",
          fills: [{ name: "jam", words: "raspberry" }],
        },
      ]),
    ).toEqual([]);
  });

  it("fills the line in place, its markup untouched", () => {
    const defs = readFills(fillRecipe().ingredients!);
    expect(applyLineFills(LINZER_JAM_LINE, 3, defs, { jam: "apricot" })).toBe(
      '<Multiplyable baseNumber="1/2" /> cup (about <Multiplyable baseNumber="150" />g) seedless apricot jam',
    );
    /* Another line, or no value: as written. */
    expect(applyLineFills(LINZER_JAM_LINE, 2, defs, { jam: "apricot" })).toBe(
      LINZER_JAM_LINE,
    );
  });

  it("fills a step only where the default's words stand", () => {
    const defs = readFills(fillRecipe().ingredients!);
    expect(
      applyStepFills(LINZER_FILL_STEPS[1].text, defs, { jam: "apricot" }),
    ).toBe(
      "Spread 1/2 teaspoon of apricot jam on each whole cookie, then top with a donut cookie.",
    );
    expect(
      applyStepFills(LINZER_FILL_STEPS[2].text, defs, { jam: "apricot" }),
    ).toBe(LINZER_FILL_STEPS[2].text);
    expect(
      applyStepFills("raspberry, then raspberry", defs, { jam: "fig" }),
    ).toBe("fig, then fig");
  });
});

describe("the path with a row's fills", () => {
  it("shows the filled line, marked, beside a picked side", () => {
    const recipe = fillRecipe();
    const choices = readVariations(recipe);
    expect(choices.fills?.map((def) => def.key)).toEqual(["jam"]);
    const path = shownPath(
      choices,
      { [NUTS]: "pistachios" },
      { jam: "apricot" },
    );
    expect(path.filled).toEqual([3]);
    const lines = pathIngredients(recipe.ingredients!, path).map(
      (line) => line.ingredient,
    );
    expect(lines[0]).toContain("pistachios*");
    expect(lines[3]).toContain("seedless apricot jam");
    /* No fill: as written, nothing marked. */
    expect(shownPath(choices, {}, {}).filled).toBeUndefined();
  });

  it("reads the link's fills: known keys only, cleaned and capped", () => {
    const defs = readFills(fillRecipe().ingredients!);
    expect(
      parseFillParams(["jam:apricot", "glaze:lemon", "nonsense"], defs),
    ).toEqual({ jam: "apricot" });
    /* The default is no fill. */
    expect(parseFillParams(["jam:raspberry"], defs)).toEqual({});
    expect(cleanFillValue("  <b>fig</b>\n jam ")).toBe("bfig/b jam");
    expect(cleanFillValue("x".repeat(100))).toHaveLength(FILL_VALUE_MAX);
    expect(formatFillParams({ jam: "apricot", none: "  " })).toEqual([
      "jam:apricot",
    ]);
    expect(knownFills(defs, { jam: "raspberry", other: "x" })).toEqual({});
  });
});

describe("a plan row's fills", () => {
  const choices = () => readVariations(fillRecipe());

  it("names the batch by its picks and fills, a typed name first, and links with both", () => {
    const view = itemVariationView(choices(), {
      variation: { picks: { [NUTS]: "pistachios" }, fills: { jam: "apricot" } },
    });
    expect(view).toEqual({
      label: "pistachios + apricot",
      param: "pistachios",
      query: "pick=pistachios&fill=jam%3Aapricot",
    });
    expect(
      itemVariationView(choices(), {
        variation: {
          picks: { [NUTS]: "almonds" },
          fills: { jam: "raspberry" },
          label: "almond + raspberry",
        },
      }),
    ).toEqual({
      label: "almond + raspberry",
      param: "almonds",
      query: "pick=almonds",
    });
    expect(
      defaultVariationLabel(choices(), {
        picks: { [NUTS]: "almonds" },
        fills: { jam: "fig" },
      }),
    ).toBe("almonds + fig");
  });

  it("says a fill the recipe no longer has, and links without it", () => {
    expect(
      itemVariationView(choices(), {
        variation: { fills: { glaze: "lemon" } },
      }),
    ).toEqual({ stale: ["glaze"] });
  });

  it("splits on picks only: fills stay, a typed name goes", () => {
    const nuts = variationsOf(choices()).find((each) => each.key === NUTS)!;
    const rows = splitByVariation(
      {
        recipe: "classic-linzer-cookies",
        variation: { fills: { jam: "apricot" }, label: "apricot batch" },
      } as GroupItem,
      nuts,
    );
    expect(rows.map((row) => row.variation)).toEqual([
      { fills: { jam: "apricot" }, picks: { [NUTS]: "almonds" } },
      { fills: { jam: "apricot" }, picks: { [NUTS]: "pistachios" } },
    ]);
  });

  it("round-trips the form's value", () => {
    expect(parseItemFills(formatItemFills({ jam: "apricot", x: " " }))).toEqual(
      {
        jam: "apricot",
      },
    );
    expect(parseItemFills("not json")).toEqual({});
    expect(formatItemFills({})).toBe("");
  });

  it("the shopping lines: each batch's jam", () => {
    const recipe = fillRecipe();
    const jam = (fills?: Record<string, string>) =>
      recipeLines(recipe, undefined, fills).find((line) =>
        /jam/.test(line.text),
      );
    expect(jam()?.text).toBe("1/2 cup (about 150g) seedless raspberry jam");
    expect(jam()?.fill).toBeUndefined();
    expect(jam({ jam: "apricot" })).toMatchObject({
      text: "1/2 cup (about 150g) seedless apricot jam",
      fill: ["jam:apricot"],
    });
  });
});

/* ------------------------------------------------------------------ */
/* The write seats and the list                                        */
/* ------------------------------------------------------------------ */

const AUTHOR = { name: "Test Curator", email: "curator@test.local" };
let contentDirectory: string;
let ctx: CurationContext;
let previousContentDirectory: string | undefined;

beforeEach(async () => {
  contentDirectory = await mkdtemp(join(tmpdir(), "fills-"));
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
  await createRecipe(ctx, {
    name: "Classic Linzer Cookies",
    slug: "classic-linzer-cookies",
    ingredients: LINZER_FILL_INGREDIENTS,
    instructions: LINZER_FILL_STEPS,
  });
}

/** Roger's two batches. */
const BATCHES: GroupItem[] = [
  {
    recipe: "classic-linzer-cookies",
    variation: {
      picks: { [NUTS]: "almonds" },
      label: "almond + raspberry",
    },
  },
  {
    recipe: "classic-linzer-cookies",
    variation: {
      picks: { [NUTS]: "pistachios" },
      fills: { jam: "apricot" },
      label: "pistachio + apricot",
    },
  },
];

describe("the write seats (65k2)", () => {
  it("stores a line's fill-in beside its text, and refuses words the line hasn't got", async () => {
    await linzer();
    const refused = await createRecipe(ctx, {
      name: "Bad",
      ingredients: [
        {
          ingredient: "1 cup apricot jam",
          fills: [{ name: "jam", words: "raspberry" }],
        },
      ],
    }).catch((error) => toErrorObject(error).error);
    expect(refused).toMatchObject({ code: "validation" });
  });

  it("stores Roger's two batches, and refuses a fill-in the recipe lacks; force keeps it, said", async () => {
    await linzer();
    await createGroup(ctx, {
      name: "Cookie swap",
      slug: "cookie-swap",
      items: BATCHES,
    });
    expect((await getGroup(ctx, "cookie-swap")).group.items).toEqual(BATCHES);

    const refused = await setItems(ctx, "cookie-swap", [
      {
        recipe: "classic-linzer-cookies",
        variation: { fills: { glaze: "lemon" } },
      },
    ]).catch((error) => toErrorObject(error).error);
    expect(refused).toMatchObject({ code: "validation" });
    expect(refused.message).toContain('a fill-in "glaze"');
    expect(refused.message).toContain("`jam` (raspberry)");

    const forced = await setItems(
      ctx,
      "cookie-swap",
      [
        {
          recipe: "classic-linzer-cookies",
          variation: { fills: { glaze: "lemon" } },
        },
      ],
      { force: true },
    );
    expect(forced.warnings?.join(" ")).toContain("Kept as given");
    expect(
      (await getGroup(ctx, "cookie-swap")).group.items[0].variation,
    ).toEqual({
      fills: { glaze: "lemon" },
    });
  });

  it("the shopping list from the plan: raspberry jam and apricot jam, each its own line, through a refresh", async () => {
    await linzer();
    await createGroup(ctx, {
      name: "Cookie swap",
      slug: "cookie-swap",
      items: BATCHES,
    });
    const added = await addToShopping(ctx, { group: "cookie-swap" });
    const jams = added.added.filter((item) => /jam/.test(item.text));
    expect(jams.map((item) => [item.text, item.fills])).toEqual([
      ["1/2 cup (about 150g) seedless raspberry jam", undefined],
      ["1/2 cup (about 150g) seedless apricot jam", ["jam:apricot"]],
    ]);
    const refreshed = await refreshShopping(ctx);
    expect(refreshed.removed).toEqual([]);
    expect(refreshed.updated).toEqual([]);
    expect(
      refreshed.items
        .filter((item) => /jam/.test(item.text))
        .map((item) => item.text)
        .sort(),
    ).toEqual([
      "1/2 cup (about 150g) seedless apricot jam",
      "1/2 cup (about 150g) seedless raspberry jam",
    ]);
  });

  it("the recipe page's Add with the plan's fills", async () => {
    await linzer();
    const added = await addToShopping(ctx, {
      recipe: "classic-linzer-cookies",
      fills: { jam: "apricot" },
    });
    expect(added.added.map((item) => item.text)).toContain(
      "1/2 cup (about 150g) seedless apricot jam",
    );
  });
});
