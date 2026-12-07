// @vitest-environment node
//
// 62a: a recipe page's linked recipes as a pick list, and the ticked ones
// imported as one batch (`inspectList` / `importList` with `linked`) —
// against a loopback "site" serving a pie whose card links a crust, a
// filling and a technique page, into a content directory that is a git
// repository, on a fake clock (as `importList.test.ts`): picks checked
// against the page's links, "already here" linked and not fetched, Stop and
// Resume through `remaining`, the not-a-recipe look before any model, and
// whose lines are written. No real model, nothing on the network.

import { mkdtemp, rm, writeFile } from "fs-extra";
import { createServer, type Server } from "http";
import type { AddressInfo } from "net";
import { tmpdir } from "os";
import { join } from "path";
import simpleGit, { type SimpleGit } from "simple-git";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { derivedContentPaths } from "@discontent/cms/content/derivedPaths";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import {
  applyLinkedMarks,
  type LinkedLineMark,
} from "recipe-website-common/util/linkedLines";

import { recipeContentTypes } from "../websites/recipe-website/editor/controller/contentTypes";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import { CurationError } from "../websites/recipe-website/editor/controller/curation/errors";
import {
  SiteState,
  importList,
  inspectList,
  type Pacing,
} from "../websites/recipe-website/editor/controller/curation/importList";
import {
  importAndCreate,
  type ImportCreateResult,
} from "../websites/recipe-website/editor/controller/curation/importRecipe";
import {
  notARecipeReason,
  textReadsAsRecipe,
} from "../websites/recipe-website/editor/controller/curation/recipePageCheck";
import {
  getRecipe,
  updateRecipe,
} from "../websites/recipe-website/editor/controller/curation/recipes";

/* ------------------------------------------------------------------ */
/* One site: a pie, the recipes its card links, a technique page       */
/* ------------------------------------------------------------------ */

const PIE_LINES = [
  "1 batch pie crust",
  "2 cups apple filling",
  "4 tbsp butter, softened",
  "1 egg",
];
const FILLING_LINES = ["6 apples", "1/2 cup sugar", "1 tsp cinnamon"];

let now = 0;
let hits: { path: string; at: number }[] = [];
let server: Server;
let origin = "";

function pagePie(): string {
  return [
    "<html><head><title>Trio Pie</title>",
    `<script type="application/ld+json">${JSON.stringify({
      "@type": "Recipe",
      name: "Trio Pie",
      recipeIngredient: PIE_LINES,
      recipeInstructions: "Fill the crust. Bake.",
    })}</script>`,
    "</head><body><article><div class='entry-content'>",
    "<div class='wprm-recipe-container'><ul class='wprm-recipe-ingredients'>",
    "<li class='wprm-recipe-ingredient'>1 batch <a href='/r/pie-crust/'>pie crust</a></li>",
    "<li class='wprm-recipe-ingredient'>2 cups <a href='/r/apple-filling/'>apple filling</a></li>",
    "<li class='wprm-recipe-ingredient'>4 tbsp butter, <a href='/how-to/soften-butter/'>softened</a></li>",
    "<li class='wprm-recipe-ingredient'>1 egg</li>",
    "</ul></div></div></article></body></html>",
  ].join("");
}

function pageCrust(): string {
  return [
    "<html><head><title>Pie Crust</title>",
    `<script type="application/ld+json">${JSON.stringify({
      "@type": "Recipe",
      name: "Pie Crust",
      recipeIngredient: ["2 cups flour", "1 cup cold butter"],
      recipeInstructions: "Rub in the butter. Chill.",
      image: `${origin}/img/pie-crust.png`,
    })}</script>`,
    "</head><body></body></html>",
  ].join("");
}

/** An old post: the recipe is text, no Recipe node. */
function pageFilling(): string {
  return [
    "<html><head><title>Apple Filling</title></head><body><article>",
    "<h1>Apple Filling</h1><h2>Ingredients</h2><ul>",
    ...FILLING_LINES.map((line) => `<li>${line}</li>`),
    "</ul><h2>Method</h2><p>Cook the apples with the sugar.</p>",
    "</article></body></html>",
  ].join("");
}

/** A technique page: no recipe data, nothing that reads as ingredients. */
function pageButter(): string {
  return [
    "<html><head><title>How to Soften Butter</title></head><body><article>",
    "<h1>How to soften butter</h1>",
    "<p>Leave it on the counter for an hour. In a hurry? Cube it first.</p>",
    "<ol><li>Cut the butter into cubes.</li><li>Wait twenty minutes.</li></ol>",
    "</article></body></html>",
  ].join("");
}

/**
 * A pie whose card links its crust and filling only from its steps, by the
 * lines' own words ("Roll out the pie dough"): links the finder keeps only
 * because they name a line (review 5).
 */
const STEP_PIE_LINES = ["1 disc pie dough", "2 cups apple filling", "1 egg"];
function pageStepPie(): string {
  return [
    "<html><head><title>Step Pie</title>",
    `<script type="application/ld+json">${JSON.stringify({
      "@type": "Recipe",
      name: "Step Pie",
      recipeIngredient: STEP_PIE_LINES,
      recipeInstructions: "Roll out the dough. Fill. Bake.",
    })}</script>`,
    "</head><body><article><div class='entry-content'>",
    "<div class='wprm-recipe-container'><ul class='wprm-recipe-ingredients'>",
    ...STEP_PIE_LINES.map(
      (line) => `<li class='wprm-recipe-ingredient'>${line}</li>`,
    ),
    "</ul><ul class='wprm-recipe-instructions'>",
    "<li class='wprm-recipe-instruction'>Roll out the <a href='/r/pie-crust/'>pie dough</a>.</li>",
    "<li class='wprm-recipe-instruction'>Spoon in the <a href='/r/apple-filling/'>apple filling</a>.</li>",
    "</ul></div></div></article></body></html>",
  ].join("");
}

beforeAll(async () => {
  server = createServer((request, response) => {
    const path = (request.url ?? "/").split("?")[0];
    hits.push({ path, at: now });
    const html = (body: string) => {
      response.writeHead(200, { "content-type": "text/html" });
      response.end(body);
    };
    if (path === "/trio-pie/") return html(pagePie());
    if (path === "/step-pie/") return html(pageStepPie());
    if (path === "/r/pie-crust/") return html(pageCrust());
    if (path === "/r/apple-filling/") return html(pageFilling());
    if (path === "/how-to/soften-butter/") return html(pageButter());
    if (path.startsWith("/img/")) {
      response.writeHead(200, { "content-type": "image/png" });
      return response.end("png bytes");
    }
    response.writeHead(404, { "content-type": "text/html" });
    response.end("<html>Not found</html>");
  });
  await new Promise<void>((resolve) =>
    server.listen(0, "127.0.0.1", () => {
      origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      resolve();
    }),
  );
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const pieUrl = () => `${origin}/trio-pie/`;
const pages = () =>
  hits.map((hit) => hit.path).filter((path) => !path.startsWith("/img/"));

const MODEL_URL = "http://model.test:11434";

/** The local model's URL answers as Ollama with `answer`; the site is real. */
function stubModel(answer: Record<string, unknown>) {
  const realFetch = globalThis.fetch;
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (!url.startsWith(MODEL_URL)) return realFetch(input, init);
      calls.push(url);
      return new Response(
        JSON.stringify({
          model: "qwen3:8b",
          message: { role: "assistant", content: JSON.stringify(answer) },
          done: true,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }),
  );
  return calls;
}

/* ------------------------------------------------------------------ */
/* Content                                                             */
/* ------------------------------------------------------------------ */

let contentDirectory: string;
let git: SimpleGit;
let ctx: CurationContext;
let pacing: Pacing;

beforeEach(async () => {
  now = 1_000_000;
  hits = [];
  pacing = {
    now: () => now,
    sleep: async (ms) => {
      now += ms;
    },
    paceLoopback: true,
    state: new SiteState(),
  };
  vi.stubEnv("RECIPE_LLM_URL", "");
  contentDirectory = await mkdtemp(join(tmpdir(), "linked-batch-"));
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
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await closeCachedEnvironments();
  await rm(contentDirectory, { recursive: true, force: true });
});

async function commitCount(): Promise<number> {
  return Number((await git.raw(["rev-list", "--count", "HEAD"])).trim());
}

/* ------------------------------------------------------------------ */
/* The pick list                                                       */
/* ------------------------------------------------------------------ */

describe("the pick list (inspect-list with linked)", () => {
  it("lists the page's linked recipes with their lines, and marks what is here", async () => {
    const listed = await inspectList(
      ctx,
      pieUrl(),
      { pacing },
      { linked: true },
    );
    expect(listed).toMatchObject({ linked: true, title: "Trio Pie" });
    expect(
      listed.items.map(({ n, url, where, line, existing }) => ({
        n,
        url,
        where,
        line,
        existing,
      })),
    ).toEqual([
      {
        n: 1,
        url: `${origin}/r/pie-crust/`,
        where: "ingredient",
        line: "1 batch pie crust",
        existing: undefined,
      },
      {
        n: 2,
        url: `${origin}/r/apple-filling/`,
        where: "ingredient",
        line: "2 cups apple filling",
        existing: undefined,
      },
      {
        n: 3,
        url: `${origin}/how-to/soften-butter/`,
        where: "ingredient",
        line: "4 tbsp butter, softened",
        existing: undefined,
      },
    ]);
    /* One request: the page. Nothing linked is fetched to list it. */
    expect(pages()).toEqual(["/trio-pie/"]);

    await importAndCreate(ctx, `${origin}/r/pie-crust/`, {});
    const again = await inspectList(
      ctx,
      pieUrl(),
      { pacing },
      { linked: true },
    );
    expect(again.items[0].existing).toBe("pie-crust");
    expect(again.items[1].existing).toBeUndefined();
  });
});

/* ------------------------------------------------------------------ */
/* The batch                                                           */
/* ------------------------------------------------------------------ */

describe("the batch (import-list with linked)", () => {
  it("imports a pick, answers the lines it would link, and writes nothing of the page's own recipe", async () => {
    const before = await commitCount();
    const result = await importList(
      ctx,
      pieUrl(),
      { linked: true, pick: [1] },
      { pacing },
    );
    expect(result.results).toEqual([
      expect.objectContaining({ n: 1, status: "imported", slug: "pie-crust" }),
    ]);
    expect(result.remaining).toEqual([]);
    expect(result.parent).toEqual({ url: pieUrl(), name: "Trio Pie" });
    expect(result.linked?.recipes[0]).toMatchObject({
      status: "imported",
      slug: "pie-crust",
      lines: [0],
    });
    expect(result.linked?.lines).toEqual([
      expect.objectContaining({
        line: 0,
        slug: "pie-crust",
        how: "link",
        from: "1 batch pie crust",
      }),
    ]);
    expect(result.linkedLines).toEqual([
      expect.objectContaining({ line: 0, slug: "pie-crust", how: "link" }),
    ]);
    expect(result.linkedLines?.[0].after).toContain("(/recipe/pie-crust)");
    /* The crust is one commit; the pie is nobody's yet. */
    expect(await commitCount()).toBe(before + 1);
    await expect(getRecipe(ctx, "trio-pie")).rejects.toThrow();
    const log = await git.raw(["log", "-1", "--format=%s"]);
    expect(log.trim()).toMatch(
      /^Create recipe: pie-crust \(linked from 127\.0\.0\.1\/trio-pie\)$/,
    );
  });

  it("refuses a URL the page does not link, and never fetches it", async () => {
    const stray = `${origin}/r/not-linked/`;
    const result = await importList(
      ctx,
      pieUrl(),
      { linked: true, pick: [stray] },
      { pacing },
    );
    expect(result.results).toEqual([
      expect.objectContaining({
        url: stray,
        status: "skipped",
        warnings: [expect.stringMatching(/not a recipe this page links to/)],
      }),
    ]);
    expect(pages()).toEqual(["/trio-pie/"]);
    /* A position past the end is refused before any import. */
    await expect(
      importList(ctx, pieUrl(), { linked: true, pick: [9] }, { pacing }),
    ).rejects.toMatchObject({ code: "validation" });
  });

  it("links one already here without fetching or importing it again", async () => {
    await importAndCreate(ctx, `${origin}/r/pie-crust/`, {});
    hits = [];
    const before = await commitCount();
    const result = await importList(
      ctx,
      pieUrl(),
      { linked: true, pick: [1] },
      { pacing },
    );
    expect(result.results[0]).toMatchObject({
      status: "existing",
      slug: "pie-crust",
    });
    expect(result.linked?.lines.map((change) => change.line)).toEqual([0]);
    expect(pages()).toEqual(["/trio-pie/"]);
    expect(await commitCount()).toBe(before);
  });

  it("stops at the limit and resumes from `remaining`, one site 15 s apart", async () => {
    const first = await importList(
      ctx,
      pieUrl(),
      { linked: true, pick: [1, 2, 3], limit: 1 },
      { pacing },
    );
    expect(first.results.map((entry) => entry.n)).toEqual([1]);
    expect(first.remaining).toEqual([
      { n: 2, url: `${origin}/r/apple-filling/` },
      { n: 3, url: `${origin}/how-to/soften-butter/` },
    ]);
    const second = await importList(
      ctx,
      pieUrl(),
      { linked: true, pick: first.remaining, limit: 1 },
      { pacing },
    );
    expect(second.results.map((entry) => [entry.n, entry.status])).toEqual([
      /* No recipe data, no model here: its reading has none. */
      [2, "not-a-recipe"],
    ]);
    const third = await importList(
      ctx,
      pieUrl(),
      { linked: true, pick: second.remaining, limit: 1 },
      { pacing },
    );
    expect(third.results.map((entry) => [entry.n, entry.status])).toEqual([
      [3, "not-a-recipe"],
    ]);
    expect(third.remaining).toEqual([]);
    /* Each linked page once; the pie once a call. */
    expect(pages()).toEqual([
      "/trio-pie/",
      "/r/pie-crust/",
      "/trio-pie/",
      "/r/apple-filling/",
      "/trio-pie/",
      "/how-to/soften-butter/",
    ]);
    /* 30-D5: every request to the site 15 s after the last — but a page's
     * own picture, which may follow it at once (48c). */
    for (let i = 1; i < hits.length; i += 1) {
      const picture =
        hits[i].path.startsWith("/img/") &&
        !hits[i - 1].path.startsWith("/img/");
      expect(hits[i].at - hits[i - 1].at, hits[i].path).toBeGreaterThanOrEqual(
        picture ? 0 : 15_000,
      );
    }
  });

  it("never sends a page with nothing that reads as a recipe to the model", async () => {
    vi.stubEnv("RECIPE_LLM_URL", MODEL_URL);
    const calls = stubModel({
      found: true,
      name: "Apple Filling",
      ingredients: FILLING_LINES,
      instructions: ["Cook the apples with the sugar."],
    });
    const result = await importList(
      ctx,
      pieUrl(),
      { linked: true, pick: [2, 3] },
      { pacing },
    );
    expect(result.results.map((entry) => [entry.n, entry.status])).toEqual([
      [2, "imported"],
      [3, "not-a-recipe"],
    ]);
    expect(result.results[1].warnings).toEqual([
      expect.stringMatching(/not sent to a model$/),
    ]);
    /* The filling was read; the butter page never reached the model. */
    expect(calls).toHaveLength(1);
  });

  it("links the lines of the page's recipe when it is here already and asked to, in one commit", async () => {
    await importAndCreate(ctx, pieUrl(), { linked: "off" });
    const before = await commitCount();
    const result = await importList(
      ctx,
      pieUrl(),
      { linked: true, all: true, writeParent: true },
      { pacing },
    );
    expect(result.parent).toMatchObject({
      existing: "trio-pie",
      relinked: true,
    });
    const pie = await getRecipe(ctx, "trio-pie");
    expect(pie.recipe.ingredients[0].ingredient).toContain(
      "(/recipe/pie-crust)",
    );
    /* The crust, then the pie's lines. */
    expect(await commitCount()).toBe(before + 2);
  });

  it("answers a stored recipe's lines but never writes them unasked (D7, review 2)", async () => {
    await importAndCreate(ctx, pieUrl(), { linked: "off" });
    const before = await commitCount();
    /* The form's action: `writeParent: false`, and no lines of its own (a
     * reading with steps but no ingredients). */
    for (const options of [
      { linked: true, pick: [1], writeParent: false },
      { linked: true, pick: [1] },
    ]) {
      const result = await importList(ctx, pieUrl(), options, { pacing });
      expect(result.parent).toEqual({
        url: pieUrl(),
        name: "Trio Pie",
        existing: "trio-pie",
      });
      expect(result.linkedLines).toEqual([
        expect.objectContaining({ line: 0, slug: "pie-crust" }),
      ]);
    }
    const pie = await getRecipe(ctx, "trio-pie");
    expect(pie.recipe.ingredients[0].ingredient).not.toContain("/recipe/");
    /* The crust's import alone. */
    expect(await commitCount()).toBe(before + 1);
  });

  it("leaves a stored recipe edited while the pages were read alone (Da4)", async () => {
    await importAndCreate(ctx, pieUrl(), { linked: "off" });
    /* The pacer's 15 s wait before the crust's page: a person edits the pie. */
    let edited = false;
    const sleep = pacing.sleep;
    pacing.sleep = async (ms, signal) => {
      if (!edited) {
        edited = true;
        await updateRecipe(ctx, "trio-pie", { notes: ["Edited by hand."] });
      }
      return sleep(ms, signal);
    };
    const before = await commitCount();
    const result = await importList(
      ctx,
      pieUrl(),
      { linked: true, pick: [1], writeParent: true },
      { pacing },
    );
    expect(edited).toBe(true);
    expect(result.results[0]).toMatchObject({
      status: "imported",
      slug: "pie-crust",
    });
    expect(result.parent?.relinked).toBeUndefined();
    expect(result.warnings).toEqual(
      expect.arrayContaining([
        expect.stringMatching(
          /^"trio-pie" was edited while the pages were read — its lines were not linked/,
        ),
      ]),
    );
    const pie = await getRecipe(ctx, "trio-pie");
    expect(pie.recipe.ingredients[0].ingredient).not.toContain("/recipe/");
    expect(pie.recipe.notes).toEqual(["Edited by hand."]);
    /* The edit and the crust; no third commit. */
    expect(await commitCount()).toBe(before + 2);
  });

  it("keeps a line-named link on the list across chunks of a stored recipe (review 5)", async () => {
    await importAndCreate(ctx, `${origin}/step-pie/`, { linked: "off" });
    const first = await importList(
      ctx,
      `${origin}/step-pie/`,
      { linked: true, pick: [1, 2], limit: 1, writeParent: true },
      { pacing },
    );
    expect(first.results).toEqual([
      expect.objectContaining({ n: 1, status: "imported", slug: "pie-crust" }),
    ]);
    expect(first.parent?.relinked).toBe(true);
    expect(
      (await getRecipe(ctx, "step-pie")).recipe.ingredients[0].ingredient,
    ).toContain("(/recipe/pie-crust)");
    /* The next chunk reads the lines the first rewrote: the filling's link
     * still names its line, so its pick is still the page's item 2. */
    const second = await importList(
      ctx,
      `${origin}/step-pie/`,
      { linked: true, pick: first.remaining, limit: 1, writeParent: true },
      { pacing },
    );
    expect(second.results).toEqual([
      expect.objectContaining({
        n: 2,
        url: `${origin}/r/apple-filling/`,
      }),
    ]);
    expect(second.results[0].status).not.toBe("skipped");
  });

  it("takes a pick whose link only a stored line still names as that recipe, unfetched (review 5)", async () => {
    await importAndCreate(ctx, `${origin}/step-pie/`, { linked: "off" });
    await importAndCreate(ctx, `${origin}/r/pie-crust/`, {});
    /* The dough's line linked (an earlier chunk, or by hand) in words the
     * page's step link no longer names: off the page's list. */
    const pie = await getRecipe(ctx, "step-pie");
    await updateRecipe(ctx, "step-pie", {
      ingredients: [
        { ingredient: "1 disc [my flaky crust](/recipe/pie-crust)" },
        ...pie.recipe.ingredients.slice(1),
      ],
    });
    const listed = await inspectList(
      ctx,
      `${origin}/step-pie/`,
      { pacing },
      { linked: true },
    );
    expect(listed.items.map((item) => item.url)).toEqual([
      `${origin}/r/apple-filling/`,
    ]);
    hits = [];
    const before = await commitCount();
    const result = await importList(
      ctx,
      `${origin}/step-pie/`,
      {
        linked: true,
        pick: [{ n: 1, url: `${origin}/r/pie-crust/` }],
        writeParent: true,
      },
      { pacing },
    );
    expect(result.results).toEqual([
      expect.objectContaining({
        url: `${origin}/r/pie-crust/`,
        status: "existing",
        slug: "pie-crust",
      }),
    ]);
    expect(result.total).toBe(1);
    expect(result.linked?.recipes[0]).toMatchObject({
      status: "existing",
      already: true,
      lines: [0],
    });
    /* The page alone was read; nothing was written. */
    expect(pages()).toEqual(["/step-pie/"]);
    expect(await commitCount()).toBe(before);
    /* A URL neither the page nor a line links is still refused unfetched. */
    const stray = await importList(
      ctx,
      `${origin}/step-pie/`,
      { linked: true, pick: [`${origin}/r/not-linked/`], writeParent: true },
      { pacing },
    );
    expect(stray.results[0]).toMatchObject({ status: "skipped" });
    expect(pages()).toEqual(["/step-pie/", "/step-pie/"]);
  });

  it("never writes the page's recipe when the caller sends its own lines (the form)", async () => {
    await importAndCreate(ctx, pieUrl(), { linked: "off" });
    const result = await importList(
      ctx,
      pieUrl(),
      {
        linked: true,
        pick: [1],
        parentLines: PIE_LINES.map((ingredient) => ({ ingredient })),
      },
      { pacing },
    );
    expect(result.parent?.relinked).toBeUndefined();
    expect(result.linkedLines).toHaveLength(1);
    const pie = await getRecipe(ctx, "trio-pie");
    expect(pie.recipe.ingredients[0].ingredient).not.toContain("/recipe/");
  });

  it("dry-runs: what it would import and link, nothing written", async () => {
    const before = await commitCount();
    const result = await importList(
      ctx,
      pieUrl(),
      { linked: true, pick: [1], dryRun: true },
      { pacing },
    );
    expect(result).toMatchObject({ dryRun: true });
    expect(result.results[0]).toMatchObject({
      status: "would-import",
      slug: "pie-crust",
    });
    expect(result.linkedLines).toHaveLength(1);
    expect(await commitCount()).toBe(before);
  });

  it("refuses a term or parent lines that do not fit, before fetching", async () => {
    for (const options of [
      { linked: true, pick: [1], term: "pies" },
      { pick: [1], parentLines: [{ ingredient: "1 egg" }] },
      { pick: [1], writeParent: true },
      {
        linked: true,
        pick: [1],
        writeParent: true,
        parentLines: [{ ingredient: "1 egg" }],
      },
    ]) {
      const error = await importList(ctx, pieUrl(), options, { pacing }).catch(
        (thrown: unknown) => thrown,
      );
      expect(error).toBeInstanceOf(CurationError);
      expect(error).toMatchObject({ code: "validation" });
    }
    expect(hits).toEqual([]);
  });
});

/* ------------------------------------------------------------------ */
/* The import's own follow (50e) takes the same look                    */
/* ------------------------------------------------------------------ */

describe("an import following its links (50e, Da2)", () => {
  it("drops the technique page before the model, reads the rest", async () => {
    vi.stubEnv("RECIPE_LLM_URL", MODEL_URL);
    const calls = stubModel({
      found: true,
      name: "Apple Filling",
      ingredients: FILLING_LINES,
      instructions: ["Cook the apples with the sugar."],
    });
    const result = (await importAndCreate(
      ctx,
      pieUrl(),
      {},
    )) as ImportCreateResult;
    expect(
      result.linked?.recipes.map((item) => [item.url, item.status]),
    ).toEqual([
      [`${origin}/r/pie-crust/`, "imported"],
      [`${origin}/r/apple-filling/`, "imported"],
      [`${origin}/how-to/soften-butter/`, "not-a-recipe"],
    ]);
    expect(result.linked?.recipes[2].reason).toMatch(/not sent to a model$/);
    expect(calls).toHaveLength(1);
  });
});

/* ------------------------------------------------------------------ */
/* Pure parts                                                          */
/* ------------------------------------------------------------------ */

describe("the not-a-recipe look", () => {
  it("reads an ingredients label, or three amount-first lines, as a recipe", () => {
    expect(textReadsAsRecipe("# Scones\n\n## Ingredients\n\n- flour")).toBe(
      true,
    );
    expect(textReadsAsRecipe("- 2 cups flour\n- 1 egg\n- 3 tbsp sugar")).toBe(
      true,
    );
    expect(
      textReadsAsRecipe(
        "# How to soften butter\n\nLeave it out.\n\n1. Cut it.\n2. Wait 20 minutes.",
      ),
    ).toBe(false);
    /* Two amounts are a mention, not a list. */
    expect(textReadsAsRecipe("- 2 sticks butter\n- 1 hour")).toBe(false);
  });

  /* The review's pages: each a real recipe the first rule turned away. */
  const article = (body: string) =>
    `<html><body><article>${body}</article></body></html>`;
  it.each([
    [
      "a German label over amount-last lines",
      "<h1>Apfelkuchen</h1><h2>Zutaten</h2><ul><li>Mehl, 200 g</li><li>Zucker, 100 g</li></ul>",
    ],
    [
      "a Japanese label over amount-last lines",
      "<h1>照り焼き</h1><h3>材料（2人分）</h3><ul><li>砂糖 大さじ2</li><li>醤油 大さじ2</li></ul>",
    ],
    [
      "a label with a tail over lines with no amounts",
      "<h1>Pie</h1><h3>Ingredients for the crust</h3><ul><li>flour</li><li>butter</li><li>salt</li></ul>",
    ],
    [
      "a shouted label with a serving note over amounts in words",
      "<h1>Soup</h1><p><strong>INGREDIENTS (serves 4)</strong></p><ul><li>one cup flour</li><li>a pinch of salt</li></ul>",
    ],
    [
      "an <ol> ingredient list with no label",
      "<h1>Scones</h1><p>Lovely.</p><ol><li>2 cups flour</li><li>1 tbsp sugar</li><li>1 cup cream</li></ol>",
    ],
    [
      "amounts in words with no label",
      "<h1>Scones</h1><ul><li>one cup flour</li><li>a pinch of salt</li><li>two large eggs</li></ul>",
    ],
    [
      "a directions label with a list under it",
      "<h1>Bread</h1><h2>Directions</h2><ol><li>Mix flour and water.</li><li>Bake.</li></ol>",
    ],
  ])("lets through %s", (_name, body) => {
    expect(notARecipeReason(undefined, article(body))).toBeUndefined();
  });

  it("still turns the technique page away", () => {
    expect(notARecipeReason(undefined, pageButter())).toMatch(
      /not sent to a model$/,
    );
    /* A label is a word of its own, not the start of another. */
    expect(textReadsAsRecipe("Ingredientsandmore")).toBe(false);
    expect(textReadsAsRecipe("材料費について")).toBe(false);
    /* A directions label with no list under it is a heading, not steps. */
    expect(textReadsAsRecipe("## Method\n\nWe tried three ways.")).toBe(false);
  });

  it("trusts a page's own recipe body, whatever its text", () => {
    expect(
      notARecipeReason(
        { name: "Crust", ingredients: [{ ingredient: "2 cups flour" }] },
        "<html></html>",
      ),
    ).toBeUndefined();
    expect(notARecipeReason({ partial: true }, pageButter())).toMatch(
      /not sent to a model$/,
    );
  });
});

describe("applyLinkedMarks (the form's half)", () => {
  const mark = (line: number, before: string): LinkedLineMark => ({
    line,
    before,
    after: `[${before}](/recipe/x)`,
    slug: "x",
    name: "X",
    how: "link",
  });

  it("lands each mark on a line that still holds what it read, and a note once", () => {
    const reading = {
      ingredients: [
        { ingredient: "1 egg" },
        { ingredient: "pie crust" },
        { ingredient: "apple filling" },
      ],
      notes: ["Uses: [Y](/recipe/y)"],
    };
    const linked = applyLinkedMarks(
      reading,
      [mark(0, "pie crust"), mark(2, "apple filling"), mark(1, "gone")],
      ["Uses: [Y](/recipe/y)", "Uses: [Z](/recipe/z)"],
    );
    expect(linked.ingredients.map((entry) => entry.ingredient)).toEqual([
      "1 egg",
      "[pie crust](/recipe/x)",
      "[apple filling](/recipe/x)",
    ]);
    /* The marks moved to where their lines were found; "gone" stayed out. */
    expect(linked.linkedLines?.map((entry) => entry.line)).toEqual([1, 2]);
    expect(linked.notes).toEqual([
      "Uses: [Y](/recipe/y)",
      "Uses: [Z](/recipe/z)",
    ]);
    /* Again: nothing left to land. */
    const twice = applyLinkedMarks(linked, [mark(1, "pie crust")], []);
    expect(twice.ingredients).toEqual(linked.ingredients);
    expect(applyLinkedMarks(reading, [], [])).toBe(reading);
  });
});
