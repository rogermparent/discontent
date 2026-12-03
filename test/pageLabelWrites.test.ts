// @vitest-environment node
//
// 59b (Roger's c01, c04; D2): a page label written by anyone but the
// importer is the source page's own — a create, an update or a dry run
// that sends `nutrition` reads the recipe's source page again (stubbed
// `fetch`) and stores what it publishes, or is refused with the reason —
// and the backfill's apply, on a scratch git repository: one commit per
// batch, `nutrition` and nothing else, resumable, cancellable, idempotent.
// No model, no network.

import { mkdtemp, pathExists, readJson, rm, writeFile } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import simpleGit, { type SimpleGit } from "simple-git";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { derivedContentPaths } from "@discontent/cms/content/derivedPaths";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";

import type { Recipe } from "../websites/recipe-website/common/controller/types";
import { recipeContentTypes } from "../websites/recipe-website/editor/controller/contentTypes";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import { importAndCreate } from "../websites/recipe-website/editor/controller/curation/importRecipe";
import {
  BACKFILL_BATCH,
  backfillCommitMessage,
  backfillStatePath,
  nutritionBackfill,
  type BackfillState,
} from "../websites/recipe-website/editor/controller/curation/nutritionBackfill";
import {
  checkedPickLabels,
  labelDifferences,
  labelForWrite,
  pickPageLabel,
} from "../websites/recipe-website/editor/controller/curation/pageLabel";
import {
  forgetPageLabels,
  memoKey,
  recentPageLabels,
  rememberPageLabels,
} from "../websites/recipe-website/editor/controller/curation/pageLabelMemo";
import { createLocalBackend } from "../websites/recipe-website/editor/cli/backend/local";
import { resolveBackendConfig } from "../websites/recipe-website/editor/cli/backend/resolve";
import {
  createRecipe,
  previewCreateRecipe,
  updateRecipe,
} from "../websites/recipe-website/editor/controller/curation/recipes";

let contentDirectory: string;
let ctx: CurationContext;
let git: SimpleGit;
let previousContentDirectory: string | undefined;

/** The pages the stubbed `fetch` serves: HTML, a status, or a throw. */
const pages = new Map<string, string | number | Error>();
/** Every URL asked, in order. */
let asked: string[] = [];
/** Run as each page is served, before it answers (a cancel, an edit). */
let afterServe: ((url: string) => void | Promise<void>) | undefined;

function urlOf(input: string | URL | Request): string {
  return String(input instanceof Request ? input.url : input);
}

beforeEach(async () => {
  contentDirectory = await mkdtemp(join(tmpdir(), "page-label-"));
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
  previousContentDirectory = process.env.CONTENT_DIRECTORY;
  process.env.CONTENT_DIRECTORY = contentDirectory;
  /* No local model: a shell's RECIPE_LLM_URL must not reach a real one. */
  vi.stubEnv("RECIPE_LLM_URL", "");
  pages.clear();
  asked = [];
  afterServe = undefined;
  forgetPageLabels();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request) => {
      const url = urlOf(input);
      asked.push(url);
      const page = pages.get(url);
      try {
        if (page instanceof Error) throw page;
        if (page === undefined) return new Response("gone", { status: 404 });
        if (typeof page === "number") return new Response("", { status: page });
        return new Response(page, {
          status: 200,
          headers: { "content-type": "text/html" },
        });
      } finally {
        await afterServe?.(url);
      }
    }),
  );
});

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  forgetPageLabels();
  await closeCachedEnvironments();
  if (previousContentDirectory === undefined) {
    delete process.env.CONTENT_DIRECTORY;
  } else {
    process.env.CONTENT_DIRECTORY = previousContentDirectory;
  }
  await rm(contentDirectory, { recursive: true, force: true });
});

/** A recipe page: one Recipe node per entry, each with its label or none. */
function pageHtml(
  nodes: { name: string; nutrition?: Record<string, unknown> }[],
): string {
  return [
    "<html><head>",
    ...nodes.map(
      ({ name, nutrition }) =>
        `<script type="application/ld+json">${JSON.stringify({
          "@context": "https://schema.org",
          "@type": "Recipe",
          name,
          recipeYield: ["4"],
          recipeIngredient: [`2 cups ${name.toLowerCase()} base`, "1 egg"],
          recipeInstructions: [{ text: `Make the ${name.toLowerCase()}.` }],
          ...(nutrition ? { nutrition } : {}),
        })}</script>`,
    ),
    "</head><body></body></html>",
  ].join("");
}

const NAAN_URL = "https://www.example.com/recipes/naan";
const NAAN_LABEL = {
  "@type": "NutritionInformation",
  servingSize: "1 piece (70g)",
  calories: "200 calories",
  fatContent: "8g",
  sodiumContent: "300mg",
  sugarContent: "<1 g",
  proteinContent: "5g",
};
const NAAN_PER_SERVING = {
  kcal: 200,
  fat: 8,
  sodium: 300,
  sugars: 0.5,
  protein: 5,
};

function readRecipeFile(slug: string): Promise<Recipe> {
  return readJson(join(contentDirectory, "recipes/data", slug, "recipe.json"));
}

function recipeExists(slug: string): Promise<boolean> {
  return pathExists(join(contentDirectory, "recipes/data", slug));
}

/** The page asked how many times. */
function timesAsked(url: string): number {
  return asked.filter((each) => each === url).length;
}

describe("a page label sent with a write is the page's own (59b, D2)", () => {
  it("stores what the page publishes, not what was sent, read now", async () => {
    pages.set(NAAN_URL, pageHtml([{ name: "Naan", nutrition: NAAN_LABEL }]));
    const before = Date.now();
    await createRecipe(ctx, {
      name: "Naan",
      source: { url: NAAN_URL },
      /* Within the label's rounding: ±5 kcal, ±1 g or mg. */
      nutrition: {
        perServing: { kcal: 204, fat: 7.5, sodium: 301, sugars: 0 },
        servingSize: "a made-up serving",
        readAt: 1,
      },
    });
    const stored = (await readRecipeFile("naan")).nutrition!;
    expect(stored.perServing).toEqual(NAAN_PER_SERVING);
    expect(stored.servingSize).toBe("1 piece (70g)");
    expect(stored.lessThan).toEqual({ sugars: true });
    expect(stored.readAt).toBeGreaterThanOrEqual(before);
    expect(timesAsked(NAAN_URL)).toBe(1);
  });

  it("refuses values the page doesn't publish, naming each, and writes nothing", async () => {
    pages.set(NAAN_URL, pageHtml([{ name: "Naan", nutrition: NAAN_LABEL }]));
    const refused = createRecipe(ctx, {
      name: "Naan",
      source: { url: NAAN_URL },
      nutrition: { perServing: { kcal: 260, protein: 5, iron: 2 } },
    });
    await expect(refused).rejects.toMatchObject({ code: "validation" });
    await expect(refused).rejects.toThrow(
      /calories 260 kcal against the page's 200 kcal; iron 2 mg: the page states none/,
    );
    expect(await recipeExists("naan")).toBe(false);
  });

  it("refuses with no source page to read, and asks nothing", async () => {
    for (const source of [
      undefined,
      { url: "Grandma's card" },
      { url: "https://www.youtube.com/watch?v=abc123" },
    ]) {
      await expect(
        createRecipe(ctx, {
          name: "Naan",
          ...(source ? { source } : {}),
          nutrition: { perServing: { kcal: 200 } },
        }),
      ).rejects.toMatchObject({ code: "validation" });
    }
    expect(asked).toEqual([]);
    expect(await recipeExists("naan")).toBe(false);
  });

  it("refuses when the page publishes no label, or no recipe", async () => {
    pages.set(NAAN_URL, pageHtml([{ name: "Naan" }]));
    await expect(
      createRecipe(ctx, {
        name: "Naan",
        source: { url: NAAN_URL },
        nutrition: { perServing: { kcal: 200 } },
      }),
    ).rejects.toThrow(/publishes no nutrition label/);
    forgetPageLabels();
    pages.set(NAAN_URL, "<html><head><title>Naan</title></head></html>");
    await expect(
      createRecipe(ctx, {
        name: "Naan",
        source: { url: NAAN_URL },
        nutrition: { perServing: { kcal: 200 } },
      }),
    ).rejects.toThrow(/has no recipe on it/);
    expect(await recipeExists("naan")).toBe(false);
  });

  it("says try again when the page can't be read", async () => {
    for (const page of [500, new Error("socket hang up")]) {
      forgetPageLabels();
      pages.set(NAAN_URL, page);
      const refused = createRecipe(ctx, {
        name: "Naan",
        source: { url: NAAN_URL },
        nutrition: { perServing: { kcal: 200 } },
      });
      await expect(refused).rejects.toMatchObject({ code: "import_failed" });
      await expect(refused).rejects.toThrow(/Nothing was written; try again/);
    }
    expect(await recipeExists("naan")).toBe(false);
  });

  it("a dry run checks it as the write would", async () => {
    pages.set(NAAN_URL, pageHtml([{ name: "Naan", nutrition: NAAN_LABEL }]));
    const preview = await previewCreateRecipe(ctx, {
      name: "Naan",
      source: { url: NAAN_URL },
      nutrition: { perServing: { kcal: 200 } },
    });
    expect(preview.recipe.nutrition?.perServing).toEqual(NAAN_PER_SERVING);
    await expect(
      previewCreateRecipe(ctx, {
        name: "Naan",
        source: { url: NAAN_URL },
        nutrition: { perServing: { kcal: 100 } },
      }),
    ).rejects.toMatchObject({ code: "validation" });
    expect(await recipeExists("naan")).toBe(false);
  });

  it("inspect then create from the draft reads the page once (the memo)", async () => {
    pages.set(NAAN_URL, pageHtml([{ name: "Naan", nutrition: NAAN_LABEL }]));
    const dry = await importAndCreate(ctx, NAAN_URL, {
      dryRun: true,
      llm: "off",
    });
    if (!("dryRun" in dry)) throw new Error("expected a dry run");
    await createRecipe(ctx, dry.draft);
    expect((await readRecipeFile("naan")).nutrition?.perServing).toEqual(
      NAAN_PER_SERVING,
    );
    expect(timesAsked(NAAN_URL)).toBe(1);
  });

  it("an update sending the stored label back asks nothing; new values are checked", async () => {
    pages.set(NAAN_URL, pageHtml([{ name: "Naan", nutrition: NAAN_LABEL }]));
    await importAndCreate(ctx, NAAN_URL, { llm: "off" });
    const label = (await readRecipeFile("naan")).nutrition!;
    forgetPageLabels();
    asked = [];
    /* `recipe_get`'s label, sent back with another change. */
    await updateRecipe(ctx, "naan", {
      description: "Soft flatbread.",
      nutrition: label,
    });
    expect(asked).toEqual([]);
    expect((await readRecipeFile("naan")).nutrition).toEqual(label);
    /* Values that differ from the stored one: the page is read again. */
    await expect(
      updateRecipe(ctx, "naan", { nutrition: { perServing: { kcal: 300 } } }),
    ).rejects.toMatchObject({ code: "validation" });
    expect(timesAsked(NAAN_URL)).toBe(1);
    expect((await readRecipeFile("naan")).nutrition).toEqual(label);
  });

  it("a patch that moves the recipe to another page drops the old page's label", async () => {
    pages.set(NAAN_URL, pageHtml([{ name: "Naan", nutrition: NAAN_LABEL }]));
    await importAndCreate(ctx, NAAN_URL, { llm: "off" });
    /* The same page by another spelling keeps it. */
    await updateRecipe(ctx, "naan", {
      source: { url: "http://example.com/recipes/naan/" },
    });
    expect((await readRecipeFile("naan")).nutrition).toBeDefined();
    await updateRecipe(ctx, "naan", {
      source: { url: "https://other.example.com/naan" },
    });
    expect(await readRecipeFile("naan")).not.toHaveProperty("nutrition");
  });

  it("on a page of several recipes, takes this one's by name — never by values alone", () => {
    const nodes = [
      { name: "Katsudon", nutrition: label({ kcal: 855 }) },
      { name: "Katsu Sauce", nutrition: label({ kcal: 40 }) },
      { name: "Pickles" },
    ];
    expect(
      pickPageLabel(nodes, { name: "Katsu sauce recipe", others: [] }),
    ).toEqual({
      status: "label",
      nutrition: nodes[1].nutrition,
    });
    /* 59b review: values that match a node no longer pick it — a crafted
     * write could copy any node's label. */
    expect(
      pickPageLabel(nodes, {
        name: "Pork bowl",
        posted: { perServing: { kcal: 852 } },
        others: [],
      }),
    ).toEqual({
      status: "which",
      names: ["Katsudon", "Katsu Sauce", "Pickles"],
    });
    expect(pickPageLabel(nodes, { name: "Pickles", others: [] })).toEqual({
      status: "no-label",
    });
    expect(pickPageLabel([], { name: "Naan" })).toEqual({
      status: "no-recipe",
    });
    /* Two named alike: the sent values tell which, among those. */
    const twins = [
      { name: "Brownies", nutrition: label({ kcal: 300 }) },
      { name: "Brownies", nutrition: label({ kcal: 180 }) },
    ];
    expect(
      pickPageLabel(twins, {
        name: "Brownies",
        posted: { perServing: { kcal: 182 } },
        others: [],
      }),
    ).toEqual({ status: "label", nutrition: twins[1].nutrition });
    expect(pickPageLabel(twins, { name: "Brownies", others: [] })).toEqual({
      status: "which",
      names: ["Brownies", "Brownies"],
    });
  });

  it("a one-recipe page's label is only for that recipe: by name, or as the page's only citer (59b review)", () => {
    const cake = [{ name: "Lemon Cake", nutrition: label({ kcal: 410 }) }];
    /* The importer split the glaze off as its own recipe: both cite the
     * page, and the page's label is the cake's. */
    expect(
      pickPageLabel(cake, { name: "Lemon Cake", others: ["Lemon Glaze"] }),
    ).toEqual({ status: "label", nutrition: cake[0].nutrition });
    expect(
      pickPageLabel(cake, { name: "Lemon Glaze", others: ["Lemon Cake"] }),
    ).toMatchObject({
      status: "ambiguous",
      node: "Lemon Cake",
      others: ["Lemon Cake"],
      why: expect.stringMatching(
        /isn't named as this one, and another recipe cites the page \(Lemon Cake\)/,
      ),
    });
    /* Renamed, but the page's only citer: its only node is this one. */
    expect(
      pickPageLabel(cake, { name: "Sunday Citrus Loaf", others: [] }),
    ).toEqual({ status: "label", nutrition: cake[0].nutrition });
    /* Who else cites it not known: a name match only. */
    expect(pickPageLabel(cake, { name: "Sunday Citrus Loaf" })).toMatchObject({
      status: "ambiguous",
      others: [],
    });
    /* A node both recipes are named like, as closely: neither. */
    const both = [
      {
        name: "Lemon Cake with Lemon Glaze",
        nutrition: label({ kcal: 450 }),
      },
    ];
    for (const [name, other] of [
      ["Lemon Cake", "Lemon Glaze"],
      ["Lemon Glaze", "Lemon Cake"],
    ]) {
      expect(pickPageLabel(both, { name, others: [other] })).toMatchObject({
        status: "ambiguous",
        others: [other],
        why: expect.stringMatching(
          /named as another recipe citing the page too/,
        ),
      });
    }
    /* The same words beat the same dish: "Chocolate Chip Cookie Dough"
     * citing the page too is no rival for "Chocolate Chip Cookies". */
    const cookies = [
      { name: "Chocolate Chip Cookies", nutrition: label({ kcal: 190 }) },
    ];
    expect(
      pickPageLabel(cookies, {
        name: "The Best Chocolate Chip Cookies",
        others: ["Chocolate Chip Cookie Dough"],
      }),
    ).toEqual({ status: "label", nutrition: cookies[0].nutrition });
    /* No label on the node: nothing to store either way. */
    expect(
      pickPageLabel([{ name: "Lemon Cake" }], {
        name: "Lemon Glaze",
        others: ["Lemon Cake"],
      }),
    ).toEqual({ status: "no-label" });
  });

  it("a write refuses a one-recipe page's label for a recipe split off it", async () => {
    const url = "https://bake.example.com/lemon-cake";
    pages.set(
      url,
      pageHtml([{ name: "Lemon Cake", nutrition: { calories: "410" } }]),
    );
    await createRecipe(ctx, { name: "Lemon Cake", source: { url } });
    const refused = createRecipe(ctx, {
      name: "Lemon Glaze",
      source: { url },
      nutrition: { perServing: { kcal: 410 } },
    });
    await expect(refused).rejects.toMatchObject({ code: "validation" });
    await expect(refused).rejects.toThrow(
      /can't be told to be this recipe's: the page's recipe "Lemon Cake" isn't named as this one, and another recipe cites the page \(Lemon Cake\)/,
    );
    expect(await recipeExists("lemon-glaze")).toBe(false);
    /* The cake itself, named as the page's recipe, takes it. */
    await updateRecipe(ctx, "lemon-cake", {
      nutrition: { perServing: { kcal: 410 } },
    });
    expect((await readRecipeFile("lemon-cake")).nutrition?.perServing).toEqual({
      kcal: 410,
    });
    /* A renamed recipe that is the page's only citer takes its only node's. */
    const loaf = "https://bake.example.com/loaf";
    pages.set(
      loaf,
      pageHtml([{ name: "Lemon Loaf", nutrition: { calories: "300" } }]),
    );
    await createRecipe(ctx, {
      name: "Sunday Citrus Bread",
      source: { url: loaf },
      nutrition: { perServing: { kcal: 300 } },
    });
    expect(
      (await readRecipeFile("sunday-citrus-bread")).nutrition?.perServing,
    ).toEqual({ kcal: 300 });
  });

  it("the memo keys on the fetched address with its query: ?id=1 never stands for ?id=2", async () => {
    expect(memoKey("https://www.Example.com/r/?b=2&id=1#top")).toBe(
      "example.com/r?b=2&id=1",
    );
    expect(memoKey("http://example.com/r?id=1&b=2")).toBe(
      "example.com/r?b=2&id=1",
    );
    expect(memoKey("Grandma's card")).toBeUndefined();
    rememberPageLabels(["https://example.com/r?id=1"], {
      readAt: Date.now(),
      nodes: [{ name: "One", nutrition: label({ kcal: 100 }) }],
    });
    expect(recentPageLabels("https://example.com/r?id=1")).toBeDefined();
    expect(recentPageLabels("https://example.com/r?id=2")).toBeUndefined();
    expect(recentPageLabels("https://example.com/r")).toBeUndefined();

    /* A write citing ?id=2 reads its own page, not ?id=1's reading. */
    const two = "https://example.com/r?id=2";
    pages.set(two, pageHtml([{ name: "Two", nutrition: { calories: "200" } }]));
    await createRecipe(ctx, {
      name: "Two",
      source: { url: two },
      nutrition: { perServing: { kcal: 200 } },
    });
    expect(timesAsked(two)).toBe(1);
    expect((await readRecipeFile("two")).nutrition?.perServing).toEqual({
      kcal: 200,
    });
  });

  it("labelDifferences: within rounding is the page's", () => {
    const page = label({ kcal: 200, fat: 8, sodium: 300 });
    expect(
      labelDifferences(
        { perServing: { kcal: 195, fat: 9, sodium: 299 } },
        page,
      ),
    ).toEqual([]);
    expect(
      labelDifferences({ perServing: { kcal: 194, fat: 9.5 } }, page),
    ).toEqual([
      "calories 194 kcal against the page's 200 kcal",
      "fat 9.5 g against the page's 8 g",
    ]);
  });

  it("labelForWrite: none sent keeps or drops, the stored one sent back keeps", async () => {
    const stored = label({ kcal: 200 });
    const source = { url: NAAN_URL };
    expect(await labelForWrite({ posted: undefined, source })).toBeUndefined();
    expect(
      await labelForWrite({
        posted: undefined,
        stored,
        storedSource: source,
        source,
      }),
    ).toBeUndefined();
    expect(
      await labelForWrite({
        posted: undefined,
        stored,
        storedSource: source,
        source: { url: "https://elsewhere.example.com/naan" },
      }),
    ).toBeNull();
    expect(
      await labelForWrite({
        posted: { perServing: { kcal: 202 } },
        stored,
        storedSource: source,
        source,
      }),
    ).toBeUndefined();
    expect(asked).toEqual([]);
  });

  it("the form's picks keep a label only when it is the page's", async () => {
    pages.set(
      NAAN_URL,
      pageHtml([
        { name: "Naan", nutrition: NAAN_LABEL },
        { name: "Raita", nutrition: { calories: "60 kcal" } },
      ]),
    );
    const checked = await checkedPickLabels(
      [
        {
          n: 1,
          recipe: {
            name: "Naan",
            source: { url: NAAN_URL },
            nutrition: label(NAAN_PER_SERVING),
          },
        },
        {
          n: 2,
          recipe: {
            name: "Raita",
            /* Crafted in the browser: not the page's. */
            nutrition: label({ kcal: 5 }),
          },
        },
        { n: 3, recipe: { name: "Chutney" } },
      ],
      { url: NAAN_URL, contentDirectory },
    );
    expect(checked[0].recipe.nutrition).toMatchObject({
      perServing: NAAN_PER_SERVING,
    });
    expect(checked[1].recipe).not.toHaveProperty("nutrition");
    expect(checked[2]).toEqual({ n: 3, recipe: { name: "Chutney" } });
    expect(timesAsked(NAAN_URL)).toBe(1);
  });
});

function label(perServing: Record<string, number>) {
  return { source: "page" as const, perServing, readAt: 1_764_700_000_000 };
}

/* ------------------------------------------------------------------ */
/* The backfill's apply                                                */
/* ------------------------------------------------------------------ */

const A = "https://alpha.example.com";
const B = "https://beta.example.org";

/** Five candidates on two sites, and four recipes that are none. */
async function seedCorpus() {
  const recipe = (name: string, extra: Record<string, unknown> = {}) =>
    createRecipe(ctx, {
      name,
      ingredients: ["1 cup flour"],
      instructions: ["Bake."],
      ...extra,
    });
  await recipe("A One", { source: { url: `${A}/one` } });
  await recipe("A Two", { source: { url: `${A}/two` } });
  await recipe("A Three", { source: { url: `${A}/three` } });
  await recipe("B One", { source: { url: `${B}/one` } });
  await recipe("B Two", { source: { url: `${B}/two` } });
  /* Not candidates: a drink, no source, a video, one labelled already. */
  await recipe("Gimlet", { source: { url: `${A}/gimlet` }, tags: ["drink"] });
  await recipe("Family Bread");
  await recipe("Video Bread", {
    source: { url: "https://www.youtube.com/watch?v=xyz" },
  });
  pages.set(
    `${A}/labelled`,
    pageHtml([{ name: "Labelled", nutrition: { calories: "10" } }]),
  );
  await recipe("Labelled", {
    source: { url: `${A}/labelled` },
    nutrition: { perServing: { kcal: 10 } },
  });
  pages.set(
    `${A}/one`,
    pageHtml([
      { name: "A One", nutrition: { calories: "100", fatContent: "<1 g" } },
    ]),
  );
  pages.set(
    `${A}/two`,
    pageHtml([
      {
        name: "A Two",
        /* 59b review: a "1.200 kcal" settled by the label's macros (1,130). */
        nutrition: {
          calories: "1.200 kcal",
          fatContent: "50 g",
          carbohydrateContent: "130 g",
          proteinContent: "40 g",
        },
      },
    ]),
  );
  pages.set(`${A}/three`, pageHtml([{ name: "A Three" }]));
  pages.set(
    `${B}/one`,
    pageHtml([{ name: "B One", nutrition: { calories: "300" } }]),
  );
  pages.set(`${B}/two`, 500);
  forgetPageLabels();
  asked = [];
}

async function commitMessages(): Promise<string[]> {
  return (await git.log()).all.map((entry) => entry.message);
}

async function readState(): Promise<BackfillState> {
  return readJson(backfillStatePath(contentDirectory));
}

describe("the backfill's apply (59b, c04)", () => {
  it("a commit per batch, nutrition and nothing else, a record of each", async () => {
    await seedCorpus();
    const before = await readRecipeFile("a-one");
    const commitsBefore = (await commitMessages()).length;
    const result = await nutritionBackfill(ctx, { apply: true }, undefined, {
      batchSize: 2,
    });
    expect(BACKFILL_BATCH).toBe(25);
    expect(result.candidates).toBe(5);
    expect(result.skipped).toMatchObject({
      drink: 1,
      "no-source": 1,
      video: 1,
      "has-label": 1,
    });
    expect(result.read).toBe(5);
    /* One site at a time in turn (example.com has the most): a-one,
     * b-one, a-three, b-two, a-two — each said once decided, a label once
     * its batch is written. */
    expect(
      result.apply!.recipes.map((each) => [each.slug, each.outcome]),
    ).toEqual([
      ["a-one", "written"],
      ["b-one", "written"],
      ["a-three", "no-label"],
      ["b-two", "failed"],
      ["a-two", "written"],
    ]);
    expect(result.apply!.written).toBe(3);
    const messages = await commitMessages();
    expect(messages.length - commitsBefore).toBe(2);
    expect(result.apply!.commits).toEqual([
      "Add page nutrition labels: 2 recipes (example.com 1, example.org 1)",
      "Add page nutrition labels: 1 recipe (example.com 1)",
    ]);
    expect(messages.slice(0, 2)).toEqual([...result.apply!.commits].reverse());
    /* `nutrition` and nothing else. */
    const after = await readRecipeFile("a-one");
    const { nutrition, ...rest } = after;
    expect(rest).toEqual(before);
    expect(nutrition).toMatchObject({
      perServing: { kcal: 100, fat: 0.5 },
      lessThan: { fat: true },
    });
    expect((await readRecipeFile("a-two")).nutrition?.perServing.kcal).toBe(
      1200,
    );
    expect(await git.status()).toMatchObject({ files: [] });
    const state = await readState();
    expect(Object.keys(state.recipes).sort()).toEqual([
      "a-one",
      "a-three",
      "a-two",
      "b-one",
      "b-two",
    ]);
    expect(state.recipes["b-two"]).toMatchObject({
      outcome: "failed",
      why: "HTTP 500",
    });
  });

  it("is cancellable — what was read is committed — and resumes, then has nothing left", async () => {
    await seedCorpus();
    const controller = new AbortController();
    /* Cancelled while the first page is read: its label, read, is kept. */
    afterServe = () => {
      afterServe = undefined;
      controller.abort(new Error("cancelled by a person"));
    };
    await expect(
      nutritionBackfill(
        ctx,
        { apply: true },
        { signal: controller.signal },
        { batchSize: 2 },
      ),
    ).rejects.toThrow(/cancelled by a person/);
    /* a-one's label was pending: written and committed on the way out. */
    expect((await readRecipeFile("a-one")).nutrition).toBeDefined();
    for (const slug of ["b-one", "a-two"]) {
      expect(await readRecipeFile(slug)).not.toHaveProperty("nutrition");
    }
    expect((await commitMessages())[0]).toBe(
      "Add page nutrition labels: 1 recipe (example.com 1)",
    );
    expect(await git.status()).toMatchObject({ files: [] });
    expect(Object.keys((await readState()).recipes)).toEqual(["a-one"]);
    expect(asked).toEqual([`${A}/one`]);

    asked = [];
    const resumed = await nutritionBackfill(
      ctx,
      { apply: true, resume: true },
      undefined,
      { batchSize: 2 },
    );
    expect(resumed.candidates).toBe(4);
    expect(
      resumed.apply!.recipes.map((each) => [each.slug, each.outcome]),
    ).toEqual([
      ["a-three", "no-label"],
      ["b-one", "written"],
      ["a-two", "written"],
      ["b-two", "failed"],
    ]);
    expect(resumed.apply!.written).toBe(2);
    expect(resumed.apply!.commits).toEqual([
      "Add page nutrition labels: 2 recipes (example.com 1, example.org 1)",
    ]);

    /* Again with --resume: only the failed page is asked again. */
    asked = [];
    const commitsBefore = (await commitMessages()).length;
    const again = await nutritionBackfill(
      ctx,
      { apply: true, resume: true },
      undefined,
      { batchSize: 2 },
    );
    expect(again.apply!.resumed).toBe(1);
    expect(asked).toEqual([`${B}/two`]);
    expect((await commitMessages()).length).toBe(commitsBefore);
  });

  it("--limit reads at most that many pages and says how many are left", async () => {
    await seedCorpus();
    const result = await nutritionBackfill(ctx, { apply: true, limit: 2 });
    expect(result.read).toBe(2);
    expect(result.apply!.left).toBe(3);
    expect(result.apply!.written).toBe(2);
    expect(asked).toEqual([`${A}/one`, `${B}/one`]);
  });

  it("leaves a recipe that changed while its page was read", async () => {
    await seedCorpus();
    /* B One moves to another page while alpha's page is being read. */
    afterServe = async (url) => {
      if (url === `${A}/one`) {
        afterServe = undefined;
        await updateRecipe(ctx, "b-one", {
          source: { url: "https://gamma.example.net/b" },
        });
      }
    };
    const result = await nutritionBackfill(ctx, { apply: true, limit: 2 });
    /* Its page was read under its old source; the write sees the move. */
    const bOne = result.apply!.recipes.find((each) => each.slug === "b-one");
    expect(bOne).toMatchObject({ outcome: "changed" });
    expect(await readRecipeFile("b-one")).not.toHaveProperty("nutrition");
  });

  it("leaves a recipe renamed or made a drink while its page was read", async () => {
    await seedCorpus();
    afterServe = async (url) => {
      if (url === `${A}/one`) {
        afterServe = undefined;
        await updateRecipe(ctx, "b-one", { name: "B One Renamed" });
        await updateRecipe(ctx, "a-three", { tags: ["drink"] });
      }
    };
    pages.set(
      `${A}/three`,
      pageHtml([{ name: "A Three", nutrition: { calories: "90" } }]),
    );
    const result = await nutritionBackfill(ctx, { apply: true, limit: 3 });
    expect(
      result.apply!.recipes.map((each) => [each.slug, each.outcome, each.why]),
    ).toEqual([
      ["a-one", "written", undefined],
      ["b-one", "changed", "it was renamed"],
      ["a-three", "changed", "it is a drink now"],
    ]);
    expect(await readRecipeFile("b-one")).not.toHaveProperty("nutrition");
    expect(await readRecipeFile("a-three")).not.toHaveProperty("nutrition");
  });

  it("writes a shared page's label only for the recipe it names; the rest is ambiguous", async () => {
    const cake = "https://bake.example.com/lemon-cake";
    const bars = "https://bake.example.com/bars";
    const recipe = (name: string, url: string, extra = {}) =>
      createRecipe(ctx, {
        name,
        source: { url },
        ingredients: ["1 lemon"],
        ...extra,
      });
    /* lemon-glaze split off lemon-cake's one-recipe page; a drink cites
     * the bars page beside a food recipe named otherwise. */
    await recipe("Lemon Cake", cake);
    await recipe("Lemon Glaze", cake);
    await recipe("Weeknight Bars", bars);
    await recipe("Bar Cart Lemonade", bars, { tags: ["drink"] });
    await recipe("Sunday Citrus Bread", `${A}/loaf`);
    pages.set(
      cake,
      pageHtml([{ name: "Lemon Cake", nutrition: { calories: "410" } }]),
    );
    pages.set(
      bars,
      pageHtml([{ name: "Lemon Bars", nutrition: { calories: "220" } }]),
    );
    pages.set(
      `${A}/loaf`,
      pageHtml([{ name: "Lemon Loaf", nutrition: { calories: "300" } }]),
    );
    forgetPageLabels();
    const result = await nutritionBackfill(ctx, { apply: true });
    const outcomes = Object.fromEntries(
      result.apply!.recipes.map((each) => [each.slug, each.outcome]),
    );
    expect(outcomes).toEqual({
      "lemon-cake": "written",
      "lemon-glaze": "ambiguous",
      "weeknight-bars": "ambiguous",
      "sunday-citrus-bread": "written",
    });
    expect(
      result.apply!.recipes.find((each) => each.slug === "weeknight-bars")?.why,
    ).toMatch(/another recipe cites the page \(Bar Cart Lemonade\)/);
    expect(await readRecipeFile("lemon-glaze")).not.toHaveProperty("nutrition");
    expect(await readRecipeFile("weeknight-bars")).not.toHaveProperty(
      "nutrition",
    );
    expect((await readState()).recipes["lemon-glaze"]).toMatchObject({
      outcome: "ambiguous",
    });
    /* The page was read once for both recipes citing it (the memo). */
    expect(timesAsked(cake)).toBe(1);
  });

  it("a local --apply needs a named content directory (the real repo's trap)", async () => {
    const unnamed = createLocalBackend({
      contentDirectory,
      author: ctx.author,
    });
    await expect(
      unnamed.nutritionBackfill({ apply: true }),
    ).rejects.toMatchObject({
      code: "usage",
      message: expect.stringMatching(/RECIPE_API_URL/),
    });
    /* A dry run reads only: it runs. */
    await expect(
      unnamed.nutritionBackfill({ limit: 1 }),
    ).resolves.toMatchObject({ dryRun: true });
    expect(resolveBackendConfig({}, {})).not.toHaveProperty(
      "contentDirectoryNamed",
    );
    expect(
      resolveBackendConfig({ contentDir: "/flag/content" }, {}),
    ).toMatchObject({ contentDirectoryNamed: true });
    expect(
      resolveBackendConfig({}, { CONTENT_DIRECTORY: "/env/content" }),
    ).toMatchObject({ contentDirectoryNamed: true });
  });

  it("without --apply is 58c's dry run: a report, nothing written", async () => {
    await seedCorpus();
    const commitsBefore = (await commitMessages()).length;
    const result = await nutritionBackfill(ctx, { limit: 10, seed: 58 });
    expect(result.apply).toBeUndefined();
    expect(result.dryRun).toBe(true);
    expect(result.report!.summary).toMatchObject({
      asked: 5,
      failed: 1,
      label: 3,
    });
    expect(result.report!.text).toMatch(/a dry run; nothing was written/);
    expect((await commitMessages()).length).toBe(commitsBefore);
    expect(await readRecipeFile("a-one")).not.toHaveProperty("nutrition");
    expect(await pathExists(backfillStatePath(contentDirectory))).toBe(false);
  });

  it("names the sites in the commit, the most first", () => {
    expect(
      backfillCommitMessage([
        { host: "b.com" },
        { host: "a.com" },
        { host: "a.com" },
        { host: "c.com" },
        { host: "d.com" },
        { host: "e.com" },
      ]),
    ).toBe(
      "Add page nutrition labels: 6 recipes (a.com 2, b.com 1, c.com 1, 2 more sites)",
    );
  });
});
