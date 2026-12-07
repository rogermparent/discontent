// @vitest-environment node
//
// 62m: pasted links imported in turn — `importList` with `links` (the
// seat the CLI, MCP and HTTP reach) and the editor's batch of links on top
// of it (`controller/linkBatch.ts`: a record, chunk jobs, Stop/Resume, a
// restart read back). Against a loopback "site" into a content directory
// that is a git repository; a fake clock for the seat, real (unpaced
// loopback) jobs for the batch; a stand-in model, never a real one, and
// nothing on the network.

import { readFileSync } from "fs";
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

import { linksOption } from "../websites/recipe-website/editor/cli/commands/importList";
import { recipeContentTypes } from "../websites/recipe-website/editor/controller/contentTypes";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import { CurationError } from "../websites/recipe-website/editor/controller/curation/errors";
import {
  SiteState,
  importList,
  type ImportListItemResult,
  type Pacing,
} from "../websites/recipe-website/editor/controller/curation/importList";
import {
  newLinkBatch,
  readLinkBatch,
  readLinkDraft,
  updateLinkBatch,
  writeLinkBatch,
  type LinkBatch,
} from "../websites/recipe-website/editor/controller/curation/linkBatchStore";
import type { LinksSink } from "../websites/recipe-website/editor/controller/curation/linksImport";
import { createRecipe } from "../websites/recipe-website/editor/controller/curation/recipes";
import {
  batchLinkOf,
  doneUnlessWaiting,
  forgetLinkBatchDrivers,
  LINK_BATCH_CHUNK,
  linksNeedingYou,
  openHeldLink,
  redirectedRecipeSlug,
  settleLinkFromForm,
  readLinkBatchView,
  recheckLinkBatch,
  resumeLinkBatch,
  retryLink,
  skipLink,
  startLinkBatch,
  stopLinkBatch,
} from "../websites/recipe-website/editor/controller/linkBatch";
import { displayKind } from "../websites/recipe-website/editor/controller/jobs/attention";
import {
  jobLabel,
  retrySpecFor,
} from "../websites/recipe-website/editor/controller/jobs/kinds";
import { batchOfSpec } from "../websites/recipe-website/editor/controller/jobs/listing";
import { findJob } from "../websites/recipe-website/editor/controller/jobs/store";
import { notARecipeReason } from "../websites/recipe-website/editor/controller/curation/recipePageCheck";
import {
  groundingSource,
  isGrounded,
} from "../websites/recipe-website/editor/controller/llm/extractRecipe";
import { recipeAnswer } from "../websites/recipe-website/editor/playwright/fixtures/llm/standInModel";
import { pageText } from "../websites/recipe-website/common/util/pageText";

/*
 * Review 3: a hook after the batch driver's reads (`readLinkBatch` as
 * `linkBatch.ts` imports it), to land a Retry in the moment between its
 * read and its last write. A no-op unless a test sets it; the store's own
 * reads (inside `updateLinkBatch`, the sink) are the real ones.
 */
const storeHooks = vi.hoisted(() => ({
  afterRead: undefined as undefined | ((batch: unknown) => Promise<void>),
}));
vi.mock(
  "../websites/recipe-website/editor/controller/curation/linkBatchStore",
  async (importOriginal) => {
    const real =
      await importOriginal<
        typeof import("../websites/recipe-website/editor/controller/curation/linkBatchStore")
      >();
    return {
      ...real,
      readLinkBatch: async (...args: Parameters<typeof real.readLinkBatch>) => {
        const batch = await real.readLinkBatch(...args);
        await storeHooks.afterRead?.(batch);
        return batch;
      },
    };
  },
);

/* ------------------------------------------------------------------ */
/* One site                                                            */
/* ------------------------------------------------------------------ */

let hits: string[] = [];
let server: Server;
let origin = "";
/** `/flaky/` answers 500 until this is set. */
let flakyOk = false;
/** `/slow/` answers once this settles (review 1: a link read slowly). */
let slowGate: Promise<void> | undefined;

function schemaPage(
  name: string,
  {
    image,
    ingredients = ["1 cup water", "1 tsp salt"],
  }: {
    image?: string;
    ingredients?: string[];
  } = {},
): string {
  return [
    `<html><head><title>${name}</title>`,
    `<script type="application/ld+json">${JSON.stringify({
      "@type": "Recipe",
      name,
      recipeIngredient: ingredients,
      recipeInstructions: "Mix. Serve.",
      ...(image ? { image: `${origin}${image}` } : {}),
    })}</script>`,
    "</head><body></body></html>",
  ].join("");
}

/** An old post: the recipe as text, no Recipe node. */
const TEXT_LINES = ["3 apples", "1/2 cup sugar", "1 tsp cinnamon"];
function textPage(): string {
  return [
    "<html><head><title>Apple Sauce</title></head><body><article>",
    "<h1>Apple Sauce</h1><h2>Ingredients</h2><ul>",
    ...TEXT_LINES.map((line) => `<li>${line}</li>`),
    "</ul><h2>Method</h2><p>Cook the apples with the sugar.</p>",
    "</article></body></html>",
  ].join("");
}

/** A technique page: no recipe data, nothing that reads as ingredients. */
function techniquePage(): string {
  return [
    "<html><head><title>How to Soften Butter</title></head><body><article>",
    "<h1>How to soften butter</h1>",
    "<p>Leave it on the counter for an hour. In a hurry? Cube it first.</p>",
    "</article></body></html>",
  ].join("");
}

/** A page with two recipes of its own (38c). */
function twoRecipesPage(): string {
  return [
    "<html><head><title>Two Dips</title>",
    `<script type="application/ld+json">${JSON.stringify([
      {
        "@type": "Recipe",
        name: "Bean Dip",
        recipeIngredient: ["1 can beans", "1 lime"],
        recipeInstructions: "Blend.",
      },
      {
        "@type": "Recipe",
        name: "Pea Dip",
        recipeIngredient: ["2 cups peas", "1 lemon"],
        recipeInstructions: "Blend.",
      },
    ])}</script>`,
    "</head><body></body></html>",
  ].join("");
}

beforeAll(async () => {
  server = createServer((request, response) => {
    const path = (request.url ?? "/").split("?")[0];
    hits.push(path);
    const html = (body: string, status = 200) => {
      response.writeHead(status, { "content-type": "text/html" });
      response.end(body);
    };
    if (path === "/clean/") {
      return html(schemaPage("Clean Soup", { image: "/img/soup.png" }));
    }
    if (path === "/clean-two/") return html(schemaPage("Clean Stew"));
    if (path === "/clean-three/") return html(schemaPage("Clean Bread"));
    if (path === "/clean-four/") return html(schemaPage("Clean Salad"));
    if (path === "/text/") return html(textPage());
    if (path === "/technique/") return html(techniquePage());
    if (path === "/two/") return html(twoRecipesPage());
    if (path === "/taken/") return html(schemaPage("Taken Pie"));
    if (path === "/close/") return html(schemaPage("Chocolate Chip Cookies"));
    if (path === "/slow/") {
      void (slowGate ?? Promise.resolve()).then(() =>
        html(schemaPage("Slow Pie")),
      );
      return;
    }
    if (path === "/flaky/") {
      return flakyOk
        ? html(schemaPage("Flaky Rolls"))
        : html("<html>Server error</html>", 500);
    }
    if (path.startsWith("/img/")) {
      response.writeHead(200, { "content-type": "image/png" });
      return response.end("png bytes");
    }
    html("<html>Not found</html>", 404);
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

const at = (path: string) => `${origin}${path}`;
const pages = () => hits.filter((path) => !path.startsWith("/img/"));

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
let jobsDir: string;
let settingsDir: string;
let git: SimpleGit;
let ctx: CurationContext;
let pacing: Pacing;
let now = 0;

beforeEach(async () => {
  now = 1_000_000;
  hits = [];
  flakyOk = false;
  slowGate = undefined;
  storeHooks.afterRead = undefined;
  pacing = {
    now: () => now,
    sleep: async (ms) => {
      now += ms;
    },
    paceLoopback: true,
    state: new SiteState(),
  };
  contentDirectory = await mkdtemp(join(tmpdir(), "link-batch-content-"));
  jobsDir = await mkdtemp(join(tmpdir(), "link-batch-jobs-"));
  settingsDir = await mkdtemp(join(tmpdir(), "link-batch-settings-"));
  vi.stubEnv("SETTINGS_DIRECTORY", settingsDir);
  vi.stubEnv("RECIPE_JOBS_DIR", jobsDir);
  vi.stubEnv("RECIPE_LLM_API", "");
  vi.stubEnv("RECIPE_LLM_URL", "");
  vi.stubEnv("RECIPE_LLM_CLAUDE_API_KEY", "");
  vi.stubEnv("RECIPE_POLITE_GAP_MS", "0");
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
  forgetLinkBatchDrivers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await closeCachedEnvironments();
  await rm(contentDirectory, { recursive: true, force: true });
  await rm(jobsDir, { recursive: true, force: true });
  await rm(settingsDir, { recursive: true, force: true });
});

async function commitCount(): Promise<number> {
  return Number((await git.raw(["rev-list", "--count", "HEAD"])).trim());
}

/** A recipe from another source (or none), to be in the way. */
async function have(name: string, source?: string) {
  await createRecipe(ctx, {
    name,
    ingredients: ["1 thing"],
    instructions: ["Do it."],
    ...(source ? { source: { url: source, name: "Elsewhere" } } : {}),
  });
}

const statuses = (results: ImportListItemResult[]) =>
  results.map((entry) => [entry.n, entry.status, entry.needs?.code]);

/* ------------------------------------------------------------------ */
/* The seat: importList with `links`                                   */
/* ------------------------------------------------------------------ */

describe("pasted links (importList with links)", () => {
  it("saves a clean page, holds the rest with why, and writes only the clean one", async () => {
    await have("Taken Pie", "https://elsewhere.example/taken-pie");
    const before = await commitCount();
    const result = await importList(
      ctx,
      undefined,
      {
        links: [at("/clean/"), at("/text/"), at("/technique/"), at("/two/")],
        limit: 6,
      },
      { pacing },
    );
    expect(result).toMatchObject({ links: true, total: 4, remaining: [] });
    expect(result.url).toBeUndefined();
    expect(statuses(result.results)).toEqual([
      [1, "imported", undefined],
      /* No model here: the page's title and description only. */
      [2, "needs-you", "partial"],
      [3, "not-a-recipe", undefined],
      [4, "needs-you", "several"],
    ]);
    expect(result.results[0]).toMatchObject({
      slug: "clean-soup",
      name: "Clean Soup",
      image: at("/img/soup.png"),
    });
    expect(result.results[1].needs?.reason).toMatch(/no recipe data/);
    expect(result.results[3].needs?.reason).toBe(
      "the page holds 2 recipes — pick which to import",
    );
    /* One commit: the clean page. Nothing held is written. */
    expect(await commitCount()).toBe(before + 1);
  });

  it("a taken slug is held with a free one offered, and a close name with the recipe you have", async () => {
    await have("Taken Pie", "https://elsewhere.example/taken-pie");
    await have("Chocolate Chip Cookie");
    const before = await commitCount();
    const result = await importList(
      ctx,
      undefined,
      { links: [at("/taken/"), at("/close/")] },
      { pacing },
    );
    expect(statuses(result.results)).toEqual([
      [1, "needs-you", "slug-taken"],
      [2, "needs-you", "close-name"],
    ]);
    const [taken, close] = result.results;
    expect(taken.needs).toMatchObject({
      have: { slug: "taken-pie", name: "Taken Pie" },
      offer: expect.stringMatching(/^taken-pie-/),
    });
    expect(taken.needs?.reason).toMatch(/“taken-pie” is taken by “Taken Pie”/);
    expect(close.needs).toMatchObject({
      have: { slug: "chocolate-chip-cookie" },
    });
    expect(close.needs?.reason).toMatch(/looks like “Chocolate Chip Cookie”/);
    expect(await commitCount()).toBe(before);
  });

  it("holds a page the model read — never written (D7)", async () => {
    vi.stubEnv("RECIPE_LLM_URL", MODEL_URL);
    const calls = stubModel({
      found: true,
      name: "Apple Sauce",
      ingredients: TEXT_LINES,
      instructions: ["Cook the apples with the sugar."],
    });
    const before = await commitCount();
    const result = await importList(
      ctx,
      undefined,
      { links: [at("/text/")] },
      { pacing },
    );
    expect(calls.length).toBeGreaterThan(0);
    expect(statuses(result.results)).toEqual([[1, "needs-you", "model"]]);
    expect(result.results[0].needs?.reason).toMatch(
      /^read by .+ — check its reading before saving/,
    );
    expect(result.results[0].llm).toMatchObject({ found: true });
    expect(result.results[0].name).toBe("Apple Sauce");
    expect(await commitCount()).toBe(before);
  });

  it("a video is held for the form, never fetched", async () => {
    const result = await importList(
      ctx,
      undefined,
      { links: ["https://www.youtube.com/watch?v=dQw4w9WgXcQ"] },
      { pacing },
    );
    expect(statuses(result.results)).toEqual([[1, "needs-you", "video"]]);
    expect(result.requests).toBe(0);
  });

  it("already here by source: answered existing, its page never fetched", async () => {
    await importList(ctx, undefined, { links: [at("/clean/")] }, { pacing });
    hits = [];
    const again = await importList(
      ctx,
      undefined,
      { links: [at("/clean"), at("/clean-two/")] },
      { pacing },
    );
    expect(statuses(again.results)).toEqual([
      [1, "existing", undefined],
      [2, "imported", undefined],
    ]);
    expect(again.results[0].slug).toBe("clean-soup");
    expect(pages()).toEqual(["/clean-two/"]);
  });

  it("caps a call at `limit` and goes on from `remaining`", async () => {
    const links = [
      at("/clean/"),
      at("/clean-two/"),
      at("/clean-three/"),
      at("/clean-four/"),
    ];
    const first = await importList(
      ctx,
      undefined,
      { links, limit: 2 },
      { pacing },
    );
    expect(first.results.map((entry) => entry.status)).toEqual([
      "imported",
      "imported",
    ]);
    expect(first.remaining).toEqual([
      { n: 3, url: at("/clean-three/") },
      { n: 4, url: at("/clean-four/") },
    ]);
    const rest = await importList(
      ctx,
      undefined,
      { links, pick: first.remaining, limit: 2 },
      { pacing },
    );
    expect(rest.results.map((entry) => [entry.n, entry.status])).toEqual([
      [3, "imported"],
      [4, "imported"],
    ]);
    expect(rest.remaining).toEqual([]);
  });

  it("a dry run writes nothing", async () => {
    const before = await commitCount();
    const result = await importList(
      ctx,
      undefined,
      { links: [at("/clean/"), at("/text/")], dryRun: true },
      { pacing },
    );
    expect(result.dryRun).toBe(true);
    expect(statuses(result.results)).toEqual([
      [1, "would-import", undefined],
      [2, "needs-you", "partial"],
    ]);
    expect(await commitCount()).toBe(before);
  });

  it("refuses a bad source before any fetch", async () => {
    const refused = async (url: string | undefined, options: unknown) => {
      const error = await importList(ctx, url, options, { pacing }).catch(
        (caught: unknown) => caught,
      );
      expect(error).toBeInstanceOf(CurationError);
      return (error as CurationError).code;
    };
    expect(await refused(at("/list/"), { links: [at("/clean/")] })).toBe(
      "validation",
    );
    expect(
      await refused(undefined, { links: [at("/clean/")], term: "soups" }),
    ).toBe("validation");
    expect(
      await refused(undefined, { links: [at("/clean/")], linked: true }),
    ).toBe("validation");
    expect(await refused(undefined, { links: ["ftp://x.example/a"] })).toBe(
      "validation",
    );
    expect(await refused(undefined, { links: [] })).toBe("validation");
    expect(await refused(undefined, { all: true })).toBe("validation");
    expect(
      await refused(undefined, {
        links: Array.from({ length: 51 }, (_, n) => at(`/r/${n}`)),
      }),
    ).toBe("validation");
    expect(hits).toEqual([]);
  });

  it("tells a sink each link's start and end, and stops when asked", async () => {
    const events: string[] = [];
    let stop = false;
    const sink: LinksSink = {
      async stopRequested() {
        return stop;
      },
      async started(url) {
        events.push(`start ${url.slice(origin.length)}`);
        return true;
      },
      async ended(result, draft) {
        events.push(
          `end ${result.url.slice(origin.length)} ${result.status}${draft ? " draft" : ""}`,
        );
        stop = true;
      },
    };
    const result = await importList(
      ctx,
      undefined,
      { links: [at("/text/"), at("/clean/")] },
      { pacing, sink },
    );
    expect(events).toEqual(["start /text/", "end /text/ needs-you draft"]);
    expect(result.remaining).toEqual([{ n: 2, url: at("/clean/") }]);
  });
});

/* ------------------------------------------------------------------ */
/* The batch: a record, chunk jobs, the page's actions                 */
/* ------------------------------------------------------------------ */

describe("a batch of links (linkBatch.ts)", () => {
  it("runs in chunk jobs on the server and reads back: imported, held with drafts, skipped", async () => {
    await have("Taken Pie", "https://elsewhere.example/taken-pie");
    const { batch, running } = await startLinkBatch(
      ctx,
      {
        links: [
          at("/clean/"),
          at("/text/"),
          at("/technique/"),
          at("/taken/"),
          at("/clean-two/"),
        ],
      },
      { dir: jobsDir },
    );
    expect(batch.status).toBe("running");
    expect(batch.counts).toMatchObject({ total: 5, waiting: 5 });
    await running;

    const done = (await readLinkBatchView(ctx, batch.id, { dir: jobsDir }))!;
    expect(done.status).toBe("done");
    expect(done.items.map((item) => [item.n, item.state])).toEqual([
      [1, "imported"],
      [2, "needs-you"],
      [3, "skipped"],
      [4, "needs-you"],
      [5, "imported"],
    ]);
    expect(done.counts).toMatchObject({
      imported: 2,
      needsYou: 2,
      skipped: 1,
      waiting: 0,
    });
    /* Two chunk jobs (3, then 2), each named on its links. */
    expect(done.jobs).toHaveLength(2);
    expect(done.items[0].job).toBe(done.jobs[0]);
    expect(done.items[4].job).toBe(done.jobs[1]);
    expect(done.items[3].needs?.code).toBe("slug-taken");
    expect(done.items[2].reason).toMatch(/no recipe data/);

    /* The held links' readings, for the form. */
    expect(done.items[1].draft).toBe(true);
    const draft = await readLinkDraft(jobsDir, batch.id, 2);
    expect(draft).toMatchObject({
      url: at("/text/"),
      recipe: { name: "Apple Sauce", partial: true },
    });
    expect((await readLinkDraft(jobsDir, batch.id, 4))?.recipe?.name).toBe(
      "Taken Pie",
    );
    expect(await readLinkDraft(jobsDir, batch.id, 1)).toBeUndefined();

    /* The chip and /jobs count what waits for you. */
    expect(await linksNeedingYou(ctx, { dir: jobsDir })).toEqual({
      count: 2,
      batches: [{ id: batch.id, count: 2 }],
    });
    /* Another corpus reads none of it. */
    expect(
      await readLinkBatchView(
        { ...ctx, contentDirectory: `${contentDirectory}-other` },
        batch.id,
        { dir: jobsDir },
      ),
    ).toBeUndefined();
  });

  it("a held link saved from the form reads Imported; Skip settles another", async () => {
    await have("Taken Pie", "https://elsewhere.example/taken-pie");
    const { batch, running } = await startLinkBatch(
      ctx,
      { links: [at("/text/"), at("/taken/")] },
      { dir: jobsDir },
    );
    await running;
    /* The person saves the first from the form: its source is the page. */
    await createRecipe(ctx, {
      name: "Apple Sauce",
      ingredients: TEXT_LINES,
      instructions: ["Cook the apples with the sugar."],
      source: { url: at("/text/"), name: "Fixture" },
    });
    const rechecked = (await recheckLinkBatch(ctx, batch.id, {
      dir: jobsDir,
    }))!;
    expect(rechecked.items[0]).toMatchObject({
      state: "imported",
      slug: "apple-sauce",
      by: "form",
    });
    expect(rechecked.items[1].state).toBe("needs-you");

    const skipped = await skipLink(ctx, batch.id, 2, { dir: jobsDir });
    expect(skipped.items[1]).toMatchObject({
      state: "skipped",
      reason: "skipped by you",
      by: "you",
    });
    expect((await linksNeedingYou(ctx, { dir: jobsDir })).count).toBe(0);
  });

  it("already here when started: those links are never read", async () => {
    await importList(ctx, undefined, { links: [at("/clean/")] }, { pacing });
    hits = [];
    const { batch, running } = await startLinkBatch(
      ctx,
      { links: [at("/clean/"), at("/clean-two/")] },
      { dir: jobsDir },
    );
    expect(batch.items.map((item) => item.state)).toEqual([
      "existing",
      "waiting",
    ]);
    await running;
    expect(pages()).toEqual(["/clean-two/"]);
  });

  it("Stop leaves the rest waiting; Resume imports them", async () => {
    const links = [
      at("/clean/"),
      at("/clean-two/"),
      at("/clean-three/"),
      at("/clean-four/"),
    ];
    const { batch, running } = await startLinkBatch(
      ctx,
      { links },
      { dir: jobsDir },
    );
    const stopping = await stopLinkBatch(ctx, batch.id, { dir: jobsDir });
    expect(stopping.status).toBe("stopping");
    await running;
    const stopped = (await readLinkBatchView(ctx, batch.id, {
      dir: jobsDir,
    }))!;
    expect(stopped.status).toBe("stopped");
    expect(stopped.job).toBeUndefined();
    /* One chunk job only: the second never began. */
    expect(stopped.jobs).toHaveLength(1);
    /* Each link imported or waiting — none half-read — and the imported
     * ones first, in order: the stop came between links, not inside one. */
    const states = stopped.items.map((item) => item.state);
    expect(
      states.every((state) => state === "imported" || state === "waiting"),
    ).toBe(true);
    const firstWaiting = states.indexOf("waiting");
    expect(firstWaiting).toBeGreaterThanOrEqual(0);
    expect(firstWaiting).toBeLessThanOrEqual(LINK_BATCH_CHUNK);
    expect(
      states.slice(firstWaiting).every((state) => state === "waiting"),
    ).toBe(true);
    expect(stopped.items[3].state).toBe("waiting");
    /* Only what it imported was fetched. */
    expect(pages()).toHaveLength(firstWaiting);
    expect(stopped.counts).toMatchObject({
      imported: firstWaiting,
      waiting: 4 - firstWaiting,
      importing: 0,
    });

    const resumed = await resumeLinkBatch(ctx, batch.id, { dir: jobsDir });
    expect(resumed.batch.status).toBe("running");
    await resumed.running;
    const done = (await readLinkBatchView(ctx, batch.id, { dir: jobsDir }))!;
    expect(done.status).toBe("done");
    expect(done.items.map((item) => item.state)).toEqual([
      "imported",
      "imported",
      "imported",
      "imported",
    ]);
    /* Each page read once across the stop and the resume. */
    expect([...pages()].sort()).toEqual(
      ["/clean/", "/clean-two/", "/clean-three/", "/clean-four/"].sort(),
    );
  });

  it("a restart: a running record with no driver here reads back stopped, its half-read link waiting", async () => {
    const record = newLinkBatch(
      contentDirectory,
      [at("/clean/"), at("/clean-two/")],
      new Map(),
    );
    record.items[0] = {
      ...record.items[0],
      state: "importing",
      job: "01JOBJOBJOBJOBJOBJOBJOBJOB",
    };
    record.job = "01JOBJOBJOBJOBJOBJOBJOBJOB";
    await writeLinkBatch(jobsDir, record);

    const read = (await readLinkBatchView(ctx, record.id, { dir: jobsDir }))!;
    expect(read.status).toBe("stopped");
    expect(read.note).toMatch(/editor stopped while this batch ran/);
    expect(read.job).toBeUndefined();
    expect(read.items.map((item) => item.state)).toEqual([
      "waiting",
      "waiting",
    ]);
    /* Written so: the next read agrees. */
    expect((await readLinkBatch(jobsDir, record.id))?.status).toBe("stopped");

    const { running } = await resumeLinkBatch(ctx, record.id, {
      dir: jobsDir,
    });
    await running;
    expect(
      (await readLinkBatchView(ctx, record.id, { dir: jobsDir }))!.counts
        .imported,
    ).toBe(2);
  });

  it("Retry reads a failed link again", async () => {
    const { batch, running } = await startLinkBatch(
      ctx,
      { links: [at("/flaky/")] },
      { dir: jobsDir },
    );
    await running;
    const failed = (await readLinkBatchView(ctx, batch.id, { dir: jobsDir }))!;
    expect(failed.items[0].state).toBe("failed");
    expect(failed.items[0].error?.message).toMatch(/500/);
    expect(failed.status).toBe("done");

    flakyOk = true;
    const retried = await retryLink(ctx, batch.id, 1, { dir: jobsDir });
    expect(retried.batch.items[0].state).toBe("waiting");
    await retried.running;
    const done = (await readLinkBatchView(ctx, batch.id, { dir: jobsDir }))!;
    expect(done.items[0]).toMatchObject({
      state: "imported",
      slug: "flaky-rolls",
    });
    /* Only a failed or skipped link is tried again. */
    await expect(
      retryLink(ctx, batch.id, 1, { dir: jobsDir }),
    ).rejects.toMatchObject({ code: "validation" });
  });

  it("Skip on a waiting link of a chunk already running: never read, never written (review 1)", async () => {
    let release!: () => void;
    slowGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const before = await commitCount();
    const { batch, running } = await startLinkBatch(
      ctx,
      { links: [at("/slow/"), at("/clean-two/")] },
      { dir: jobsDir },
    );
    /* Link 1 is being read; link 2 waits in the same chunk job. */
    await vi.waitFor(() => expect(hits).toContain("/slow/"), {
      timeout: 10_000,
    });
    const skipped = await skipLink(ctx, batch.id, 2, { dir: jobsDir });
    expect(skipped.items.map((item) => item.state)).toEqual([
      "importing",
      "skipped",
    ]);
    release();
    await running;

    const done = (await readLinkBatchView(ctx, batch.id, { dir: jobsDir }))!;
    expect(done.status).toBe("done");
    expect(done.items[0]).toMatchObject({
      state: "imported",
      slug: "slow-pie",
    });
    expect(done.items[1]).toMatchObject({
      state: "skipped",
      by: "you",
      reason: "skipped by you",
    });
    /* Never fetched, never written: one commit, Slow Pie's. */
    expect(pages()).toEqual(["/slow/"]);
    expect(await commitCount()).toBe(before + 1);
  });

  it("a Retry that lands as the driver finds nothing waiting is driven, not stranded under done (review 3)", async () => {
    const { batch, running } = await startLinkBatch(
      ctx,
      { links: [at("/flaky/")] },
      { dir: jobsDir },
    );
    let fired = false;
    storeHooks.afterRead = async (read) => {
      const current = read as LinkBatch | undefined;
      if (fired || !current || current.id !== batch.id) return;
      if (current.status !== "running") return;
      if (current.items.some((item) => item.state !== "failed")) return;
      /* The driver has just read "nothing waits". Now a Retry lands: what
       * retryLink writes (its Resume finds this driver and leaves it). */
      fired = true;
      flakyOk = true;
      await updateLinkBatch(jobsDir, batch.id, (latest) => ({
        ...latest,
        items: latest.items.map((item) => ({
          n: item.n,
          url: item.url,
          state: "waiting" as const,
          updatedAt: Date.now(),
        })),
      }));
    };
    await running;
    expect(fired).toBe(true);
    const done = (await readLinkBatchView(ctx, batch.id, { dir: jobsDir }))!;
    expect(done.status).toBe("done");
    expect(done.items[0]).toMatchObject({
      state: "imported",
      slug: "flaky-rolls",
    });
    expect(done.jobs).toHaveLength(2);
  });

  it("done is written only when no link waits (review 3)", () => {
    const record = newLinkBatch(
      contentDirectory,
      [at("/a/"), at("/b/")],
      new Map(),
    );
    record.job = "01JOBJOBJOBJOBJOBJOBJOBJOB";
    expect(doneUnlessWaiting(record)).toBeUndefined();
    const settled: LinkBatch = {
      ...record,
      items: record.items.map((item) => ({ ...item, state: "skipped" })),
    };
    const done = doneUnlessWaiting(settled)!;
    expect(done.status).toBe("done");
    expect(done.job).toBeUndefined();
  });

  it("a chunk job is not retried from /jobs or the CLI: its batch page is (review 2)", async () => {
    const { batch, running } = await startLinkBatch(
      ctx,
      { links: [at("/flaky/")] },
      { dir: jobsDir },
    );
    await running;
    const done = (await readLinkBatchView(ctx, batch.id, { dir: jobsDir }))!;
    const meta = (await findJob(jobsDir, done.jobs[0]))!;
    expect(batchOfSpec(meta.spec)).toBe(batch.id);
    const refused = await retrySpecFor(meta, ctx).catch(
      (error: unknown) => error,
    );
    expect(refused).toBeInstanceOf(CurationError);
    expect(refused).toMatchObject({ code: "usage" });
    expect((refused as Error).message).toContain(`/import/batch/${batch.id}`);
    /* The CLI's own --links run (no batch) is retried as ever. */
    const { batch: _batch, ...plain } = meta.spec as Record<string, unknown>;
    void _batch;
    expect(batchOfSpec(plain)).toBeUndefined();
    await expect(
      retrySpecFor({ ...meta, spec: plain }, ctx),
    ).resolves.toMatchObject({ kind: "import-list" });
  });

  it("opens a held link with its reading only while it needs you (review 4)", async () => {
    await have("Taken Pie", "https://elsewhere.example/taken-pie");
    const { batch, running } = await startLinkBatch(
      ctx,
      { links: [at("/taken/"), at("/clean-two/")] },
      { dir: jobsDir },
    );
    await running;
    expect(
      await openHeldLink(ctx, batch.id, 1, { dir: jobsDir }),
    ).toMatchObject({
      held: true,
      item: { n: 1, state: "needs-you" },
      draft: { recipe: { name: "Taken Pie" } },
    });
    /* An imported row: settled, nothing to fill. */
    expect(
      await openHeldLink(ctx, batch.id, 2, { dir: jobsDir }),
    ).toMatchObject({
      held: false,
      item: { state: "imported", slug: "clean-stew" },
    });
    /* Saved from the form: a reopened tab finds it settled, no reading. */
    expect(
      await settleLinkFromForm(contentDirectory, batch.id, 1, "taken-pie-2", {
        dir: jobsDir,
      }),
    ).toBe(true);
    const reopened = await openHeldLink(ctx, batch.id, 1, { dir: jobsDir });
    expect(reopened).toMatchObject({
      held: false,
      item: { state: "imported", by: "form", slug: "taken-pie-2" },
    });
    expect(reopened).not.toHaveProperty("draft");
    /* Settled once: a second save settles nothing more. */
    expect(
      await settleLinkFromForm(contentDirectory, batch.id, 1, "again", {
        dir: jobsDir,
      }),
    ).toBe(false);
    /* Another corpus, or no such link: nothing. */
    expect(
      await openHeldLink(
        { ...ctx, contentDirectory: `${contentDirectory}-other` },
        batch.id,
        1,
        { dir: jobsDir },
      ),
    ).toBeUndefined();
    expect(
      await openHeldLink(ctx, batch.id, 9, { dir: jobsDir }),
    ).toBeUndefined();
  });

  it("a form save settles its row by batch and link, whatever its source; the chip rechecks by source (review 5)", async () => {
    const { batch, running } = await startLinkBatch(
      ctx,
      { links: [at("/text/"), at("/two/")] },
      { dir: jobsDir },
    );
    await running;
    expect((await linksNeedingYou(ctx, { dir: jobsDir })).count).toBe(2);

    /* The form's hidden fields, and the redirect a create throws. */
    const form = new FormData();
    form.set("fromBatch", batch.id);
    form.set("fromBatchLink", "1");
    expect(batchLinkOf(form)).toEqual({ id: batch.id, n: 1 });
    form.set("fromBatchLink", "0");
    expect(batchLinkOf(form)).toBeUndefined();
    expect(batchLinkOf(new FormData())).toBeUndefined();
    const redirected = (digest: string) =>
      redirectedRecipeSlug(
        Object.assign(new Error("NEXT_REDIRECT"), { digest }),
      );
    expect(
      redirected("NEXT_REDIRECT;replace;/recipe/apple-sauce-mine;307;"),
    ).toBe("apple-sauce-mine");
    expect(redirected("NEXT_REDIRECT;push;/;307;")).toBeUndefined();
    expect(redirectedRecipeSlug(new Error("boom"))).toBeUndefined();

    /* The person changed the source in the form: saved from elsewhere,
     * still settled — by batch and link, not by source. */
    await createRecipe(ctx, {
      name: "Apple Sauce Mine",
      ingredients: TEXT_LINES,
      instructions: ["Cook the apples with the sugar."],
      source: { url: "https://elsewhere.example/apple", name: "Mine" },
    });
    expect(
      await settleLinkFromForm(
        contentDirectory,
        batch.id,
        1,
        "apple-sauce-mine",
        {
          dir: jobsDir,
        },
      ),
    ).toBe(true);
    /* Never from another corpus. */
    expect(
      await settleLinkFromForm(`${contentDirectory}-other`, batch.id, 2, "x", {
        dir: jobsDir,
      }),
    ).toBe(false);

    /* One recipe of the two-recipe page saved by its source: the chip's
     * own read clears it, the batch page never opened. */
    await createRecipe(ctx, {
      name: "Bean Dip",
      ingredients: ["1 can beans", "1 lime"],
      instructions: ["Blend."],
      source: { url: at("/two/"), name: "Fixture" },
    });
    expect(await linksNeedingYou(ctx, { dir: jobsDir })).toEqual({
      count: 0,
      batches: [],
    });
    const read = (await readLinkBatchView(ctx, batch.id, { dir: jobsDir }))!;
    expect(read.items[0]).toMatchObject({
      state: "imported",
      slug: "apple-sauce-mine",
      by: "form",
    });
    /* A page of several: settled by the first, still saying there are more. */
    expect(read.items[1]).toMatchObject({
      state: "imported",
      slug: "bean-dip",
      by: "form",
      needs: { code: "several" },
    });
  });
});

/* ------------------------------------------------------------------ */
/* Surfaces                                                            */
/* ------------------------------------------------------------------ */

describe("surfaces", () => {
  it("the CLI's --links reads every link in a file, and refuses none or too many", async () => {
    const read = (text: string) => async () => text;
    expect(
      await linksOption(
        "links.txt",
        read("https://a.example/1\nsee https://b.example/2."),
      ),
    ).toEqual(["https://a.example/1", "https://b.example/2"]);
    await expect(
      linksOption("links.txt", read("no links here")),
    ).rejects.toMatchObject({ code: "usage" });
    await expect(
      linksOption(
        "links.txt",
        read(
          Array.from({ length: 51 }, (_, n) => `https://a.example/${n}`).join(
            "\n",
          ),
        ),
      ),
    ).rejects.toMatchObject({ code: "usage" });
  });

  it("/jobs names a batch's chunk for what it is", () => {
    const spec = {
      kind: "import-list" as const,
      contentDirectory: "/c",
      options: { links: ["https://a.example/x/", "https://b.example/y"] },
      batch: "01ARZ3NDEKTSV4RRFFQ69G5FAV",
    };
    expect(displayKind("import-list", spec)).toBe("import-links");
    expect(jobLabel(spec)).toBe("2 pasted links: a.example/x, b.example/y");
  });
});

/*
 * The CI failure on 62m's first push: `import-batch.spec`'s held page was
 * headings and a list, which the stand-in model (the name, the lines up to
 * a blank line, then the method) reads as no recipe — so the form got only
 * the page's title, Create saved a recipe with no lines, and the recipe
 * page had no Multiply. The page must read as a recipe to the look, and to
 * the stand-in with lines the grounding check keeps.
 */
describe("import-batch.spec's model-read page", () => {
  it("reads as a recipe to the look and to the stand-in, grounded", () => {
    const html = readFileSync(
      join(
        __dirname,
        "../websites/recipe-website/editor/playwright/fixtures/test-content/importable-uploads/uploads/batch-lentil-stew.html",
      ),
      "utf8",
    );
    expect(notARecipeReason(undefined, html)).toBeUndefined();
    const text = pageText(html);
    const answer = recipeAnswer(text);
    expect(answer).toMatchObject({
      found: true,
      name: "Batch Lentil Stew",
      ingredients: ["1 cup lentils", "2 carrots, diced", "1 onion, chopped"],
    });
    expect(answer.instructions.length).toBeGreaterThan(0);
    const source = groundingSource(text);
    for (const line of answer.ingredients) {
      expect(isGrounded(line, source)).toBe(true);
    }
  });
});
