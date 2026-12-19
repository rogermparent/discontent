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
import { simpleGit } from "simple-git";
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
  carryFills,
  cleanFillValue,
  cleanLineFills,
  escapeFillMarkdown,
  fillWordsProblem,
  findWords,
  ingredientPatchLine,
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
import { flattenMarkdown } from "recipe-website-common/controller/buildIndexValue";
import { linesFromText } from "recipe-website-common/components/Form/Ingredients/ingredientRows";
import parseRecipeFormData from "../websites/recipe-website/editor/controller/parseFormData";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import { recipeContentTypes } from "../websites/recipe-website/editor/controller/contentTypes";
import { toErrorObject } from "../websites/recipe-website/editor/controller/curation/errors";
import {
  createGroup,
  getGroup,
  setItems,
} from "../websites/recipe-website/editor/controller/curation/groups";
import {
  createRecipe,
  getRecipe,
  updateRecipe,
} from "../websites/recipe-website/editor/controller/curation/recipes";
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
    /* A link's words are markup too (65k2 review): a fill can't change
     * what a link says. Words after the link are the line's. */
    expect(
      findWords("1 cup [raspberry jam](/recipe/raspberry)", "raspberry"),
    ).toBe(-1);
    expect(
      findWords("1 cup [jam](/recipe/raspberry-jam) raspberry", "raspberry"),
    ).toBe(35);
  });

  it("says why words can't be a fill-in: a link's words, a tag's number, not there", () => {
    expect(
      fillWordsProblem("1 cup [raspberry jam](/recipe/raspberry)", "raspberry"),
    ).toBe(
      "“raspberry” is a link's words here, and a fill-in can't change a link.",
    );
    expect(fillWordsProblem(LINZER_JAM_LINE, "150")).toContain(
      "inside the line's markup",
    );
    expect(fillWordsProblem(LINZER_JAM_LINE, "apricot")).toBe(
      "“apricot” isn't in this line as words of their own.",
    );
    expect(fillWordsProblem(LINZER_JAM_LINE, "raspberry")).toBeUndefined();
  });

  it("is read off the lines that have it; words no longer there make none", () => {
    const fills = readFills(fillRecipe().ingredients!);
    expect(fills).toEqual([
      {
        key: "jam",
        name: "jam",
        default: "raspberry",
        lines: [{ line: 3, words: "raspberry", text: LINZER_JAM_LINE }],
        /* The line's own head noun: a step is filled before "jam" only. */
        head: "jam",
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
    /* The default not before the line's head noun: as written. */
    expect(
      applyStepFills("raspberry, then raspberry", defs, { jam: "fig" }),
    ).toBe("raspberry, then raspberry");
  });
});

describe("filling in (65k2 review)", () => {
  const nutDefs = () =>
    readFills([
      {
        ingredient: "2/3 cup almonds, toasted",
        fills: [{ name: "nut", words: "almonds" }],
      },
      { ingredient: "1/2 teaspoon almond extract" },
      {
        ingredient: "1 cup raspberries",
        fills: [{ name: "berry", words: "raspberries" }],
      },
    ]);

  it("a whole-name default is filled in a step, but never inside another ingredient's name", () => {
    const defs = nutDefs();
    expect(defs[0]).toMatchObject({ key: "nut", blocked: ["extract"] });
    expect(defs[0].head).toBeUndefined();
    expect(
      applyStepFills("Toast the almonds. Beat in the almond extract.", defs, {
        nut: "pecans",
      }),
    ).toBe("Toast the pecans. Beat in the almond extract.");
    /* "almond flour" names another ingredient though no line has it. */
    expect(
      applyStepFills("Whisk the almond flour.", defs, { nut: "pecans" }),
    ).toBe("Whisk the almond flour.");
  });

  it("matches any case and keeps the step's capitals; a simple plural is the same word", () => {
    const defs = nutDefs();
    expect(
      applyStepFills("Almonds first. Then the ALMONDS.", defs, {
        nut: "pecans",
      }),
    ).toBe("Pecans first. Then the PECANS.");
    expect(
      applyStepFills("Top with a raspberry, or two raspberries.", defs, {
        berry: "blueberries",
      }),
    ).toBe("Top with a blueberries, or two blueberries.");
    const jam = readFills(fillRecipe().ingredients!);
    expect(
      applyStepFills("Raspberry jam first; more raspberry jams after.", jam, {
        jam: "apricot",
      }),
    ).toBe("Apricot jam first; more apricot jams after.");
  });

  it("fills every place on a line, all fills in one pass — a value is never filled again", () => {
    const defs = readFills([
      {
        ingredient: "1 cup raspberry jam or raspberry preserves",
        fills: [
          { name: "jam", words: "raspberry" },
          { name: "spread", words: "preserves" },
        ],
      },
    ]);
    expect(
      applyLineFills("1 cup raspberry jam or raspberry preserves", 0, defs, {
        jam: "apricot",
        spread: "raspberry jelly",
      }),
    ).toBe("1 cup apricot jam or apricot raspberry jelly");
  });

  it("puts a value in as words, never markdown: no link, no bold, no heading", () => {
    const defs = readFills(fillRecipe().ingredients!);
    const filled = (value: string) =>
      applyLineFills(LINZER_JAM_LINE, 3, defs, { jam: value });
    expect(filled("**fig**")).toContain("seedless \\*\\*fig\\*\\* jam");
    expect(flattenMarkdown(filled("**fig**"))).toContain(
      "seedless **fig** jam",
    );
    expect(flattenMarkdown(filled("`fig` _x_"))).toContain("`fig` _x_");
    expect(
      applyStepFills("Raspberry jam, then bake.", defs, { jam: "# fig" }),
    ).toBe("\\# fig jam, then bake.");
    expect(escapeFillMarkdown("1. fig")).toBe("1\\. fig");
    expect(escapeFillMarkdown("- fig")).toBe("\\- fig");
    expect(escapeFillMarkdown("fig (or plum)")).toBe("fig \\(or plum\\)");
    /* A link is no jam: refused from a link, the group form, the seats. */
    expect(cleanFillValue("https://evil.example")).toBe("");
    expect(cleanFillValue("see www.evil.example")).toBe("");
    expect(parseFillParams(["jam:https://evil.example"], defs)).toEqual({});
    expect(parseFillParams(["jam:javascript://x"], defs)).toEqual({});
    /* A link's own characters are words: "](" reads as text, no link. */
    const tricky = filled("x](/evil)");
    expect(tricky).not.toMatch(/\]\(/);
    expect(flattenMarkdown(tricky)).toContain("seedless x](/evil) jam");
    /* From a link, the brackets go first. */
    expect(parseFillParams(["jam:x](/evil)"], defs)).toEqual({
      jam: "x(/evil)",
    });
  });
});

describe("a line's fill-ins as sent (65k2 review)", () => {
  it("keeps well-formed fill-ins within the caps whose words stand; drops the rest", () => {
    const line = "1/2 cup seedless raspberry jam";
    expect(
      cleanLineFills(
        [
          { name: "jam", words: "raspberry" },
          { name: "jam", words: "seedless" },
          { name: "x".repeat(41), words: "jam" },
          { name: "gone", words: "apricot" },
          { name: "", words: "jam" },
          "nonsense",
        ],
        line,
      ),
    ).toEqual({
      kept: [{ name: "jam", words: "raspberry" }],
      dropped: [
        { name: "jam", words: "seedless" },
        { name: "x".repeat(41), words: "jam" },
        { name: "gone", words: "apricot" },
      ],
    });
    expect(
      cleanLineFills([{ name: "jam", words: "raspberry" }], line, true).kept,
    ).toEqual([]);
  });

  it("an edited line keeps the fill-ins whose words it still has", () => {
    const was = {
      ingredient: "1/2 cup raspberry jam",
      fills: [
        { name: "jam", words: "raspberry" },
        { name: "size", words: "1/2 cup" },
      ],
    };
    expect(carryFills({ ingredient: "3/4 cup raspberry jam" }, was)).toEqual({
      ingredient: "3/4 cup raspberry jam",
      fills: [{ name: "jam", words: "raspberry" }],
    });
    /* The edit form keeps the stale one too, to say it. */
    expect(
      carryFills({ ingredient: "3/4 cup raspberry jam" }, was, true).fills,
    ).toHaveLength(2);
    expect(carryFills({ ingredient: "1 cup fig jam" }, was)).toEqual({
      ingredient: "1 cup fig jam",
    });
    /* A line's own fills, even none, are its own. */
    expect(
      carryFills({ ingredient: "1/2 cup raspberry jam", fills: [] }, was),
    ).toEqual({ ingredient: "1/2 cup raspberry jam", fills: [] });
    expect(
      ingredientPatchLine({
        ingredient: "1/2 cup raspberry jam",
        fills: [{ name: "jam", words: "raspberry" }],
      }),
    ).toEqual({
      ingredient: "1/2 cup raspberry jam",
      fills: [{ name: "jam", words: "raspberry" }],
    });
  });

  it("Edit as text keeps a fill on a line still saying its words, and shows a stale one", () => {
    const previous = [
      {
        ingredient: LINZER_JAM_LINE,
        fills: [{ name: "jam", words: "raspberry" }],
      },
    ];
    const [kept] = linesFromText(
      "1/2 cup (about 150g) seedless raspberry jam, warmed",
      previous,
    );
    expect(kept.fills).toEqual([{ name: "jam", words: "raspberry" }]);
    expect(findWords(kept.ingredient, "raspberry")).toBeGreaterThan(0);
    const [stale] = linesFromText(
      "1/2 cup (about 150g) seedless apricot jam",
      previous,
    );
    /* Carried to say it's stale; Save drops it (`cleanLineFills`). */
    expect(stale.fills).toEqual([{ name: "jam", words: "raspberry" }]);
    expect(cleanLineFills(stale.fills, stale.ingredient).kept).toEqual([]);
  });

  it("the edit form's post: the caps and the word check, a stale fill-in dropped", () => {
    const form = new FormData();
    form.set("name", "Classic Linzer Cookies");
    form.set("ingredients[0].ingredient", "1/2 cup seedless apricot jam");
    form.set(
      "ingredients[0].fills",
      JSON.stringify([
        { name: "jam", words: "raspberry" },
        { name: "kind", words: "seedless" },
        { name: "x".repeat(41), words: "jam" },
      ]),
    );
    const parsed = parseRecipeFormData(form);
    expect(parsed.success).toBe(true);
    expect(parsed.data?.ingredients?.[0]).toEqual({
      ingredient: "1/2 cup seedless apricot jam",
      fills: [{ name: "kind", words: "seedless" }],
    });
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
  it("stores a line's fill-in beside its text; one whose words the line hasn't got is dropped, said", async () => {
    await linzer();
    const made = await createRecipe(ctx, {
      name: "Apricot",
      ingredients: [
        {
          ingredient: "1 cup apricot jam",
          fills: [
            { name: "jam", words: "raspberry" },
            { name: "kind", words: "apricot" },
          ],
        },
      ],
    });
    expect(made.warnings).toEqual([
      "Ingredient 1: the fill-in “jam” (raspberry) isn't in the line any more, so it was dropped.",
    ]);
    expect((await getRecipe(ctx, made.slug)).recipe.ingredients).toEqual([
      {
        ingredient: "1 cup apricot jam",
        fills: [{ name: "kind", words: "apricot" }],
      },
    ]);
    const linzerStored = (await getRecipe(ctx, "classic-linzer-cookies"))
      .recipe;
    expect(linzerStored.ingredients?.[3]).toEqual({
      ingredient: LINZER_JAM_LINE,
      fills: [{ name: "jam", words: "raspberry" }],
    });
  });

  it("resending the lines as prose keeps a line's fill-ins while its words stand; a reword drops them, said", async () => {
    await linzer();
    const stored = (await getRecipe(ctx, "classic-linzer-cookies")).recipe;
    const prose = stored.ingredients!.map((line) => line.ingredient);
    /* An amount changed, the jam's words kept: the fill-in stays. */
    prose[3] = prose[3].replace('baseNumber="1/2"', 'baseNumber="3/4"');
    const kept = await updateRecipe(ctx, "classic-linzer-cookies", {
      ingredients: prose,
    });
    expect(kept.warnings).toBeUndefined();
    expect(
      (await getRecipe(ctx, "classic-linzer-cookies")).recipe.ingredients?.[3]
        .fills,
    ).toEqual([{ name: "jam", words: "raspberry" }]);
    /* Reworded: the line saves, its fill-in dropped and said. */
    prose[3] = "1/2 cup seedless strawberry jam";
    const reworded = await updateRecipe(ctx, "classic-linzer-cookies", {
      ingredients: prose,
    });
    expect(reworded.warnings).toEqual([
      "Ingredient 4: the fill-in “jam” (raspberry) isn't in the line any more, so it was dropped.",
    ]);
    const after = (await getRecipe(ctx, "classic-linzer-cookies")).recipe
      .ingredients?.[3];
    expect(after?.ingredient).toContain("seedless strawberry jam");
    expect(after?.fills).toBeUndefined();
  });

  it("refuses a link as a row's fill value", async () => {
    await linzer();
    const refused = await createGroup(ctx, {
      name: "Cookie swap",
      slug: "cookie-swap",
      items: [
        {
          recipe: "classic-linzer-cookies",
          variation: { fills: { jam: "https://evil.example" } },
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
