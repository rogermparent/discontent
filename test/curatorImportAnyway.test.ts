// @vitest-environment node
//
// Roger, 2026-12-30: "'import it anyway' should import in one click like the
// regular import in curator" and "Allow for adding the site name at the end
// to easily avoid overlap without switching screens". A page an online run
// set aside as close to one of yours is imported from the review itself,
// queued as a held Import is. Pinned: a clash takes the site's name unasked,
// and yours is never touched; without the site's name it goes to an address
// of its own; a longer name you also have is numbered; no clash, no name
// added; the site named as your recipes name it, else by its address; a
// second tap refused; a page you have already is never imported twice; a
// failed one tried again keeps its name; a card out of date writes nothing;
// and nothing set aside ever counts as waiting. The runs are planted, the
// pages are served on 127.0.0.1, and no model is there to call.

import { mkdtemp, readdir, rm, writeFile } from "fs-extra";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import { ulid } from "@discontent/cms/util/ulid";

import { curatorRunChanges } from "../websites/recipe-website/editor/controller/agent/curator";
import {
  applyReview,
  curatorReview,
  queuedImportsSettled,
  type CuratorReviewClose,
  type ReviewDecisionInput,
} from "../websites/recipe-website/editor/controller/agent/review";
import { recordDecisions } from "../websites/recipe-website/editor/controller/agent/reviewStore";
import { TRACK_RECORD_FILE } from "../websites/recipe-website/editor/controller/agent/trackRecord";
import { curatorWaiting } from "../websites/recipe-website/editor/controller/agent/waiting";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import {
  createRecipe,
  getRecipe,
} from "../websites/recipe-website/editor/controller/curation/recipes";
import {
  newJobMeta,
  transcriptPath,
  writeJobMeta,
} from "../websites/recipe-website/editor/controller/jobs/store";
import { setFetchGuardTesting } from "../websites/recipe-website/editor/controller/urlGuard";

/** Of today: a job with an old id is pruned as the first import starts. */
const RUN = ulid();
const LOOPBACK = { allowHosts: ["127.0.0.1"] };

let dir: string;
let contentDirectory: string;
let settingsDir: string;
let ctx: CurationContext;
let server: Server;
let origin: string;
/** What each path answers: a recipe's name, or nothing (404). */
let pages: Record<string, string>;
const asked: string[] = [];

function recipePage(name: string): string {
  const node = {
    "@context": "https://schema.org",
    "@type": "Recipe",
    name,
    recipeYield: "4 servings",
    recipeIngredient: ["1 lb shrimp", "3 cloves garlic"],
    recipeInstructions: [{ "@type": "HowToStep", text: "Cook the shrimp." }],
  };
  return `<!doctype html><html><head><title>${name}</title><script type="application/ld+json">${JSON.stringify(node)}</script></head><body><h1>${name}</h1></body></html>`;
}

/** An ended online run that set `close` aside, and held `held`. */
async function plantRun(
  close: { path: string; name: string; like: { slug: string; name: string } }[],
  held: { path: string; name: string; slug: string }[] = [],
): Promise<void> {
  const at = Date.now() - 60_000;
  const prompt = "2 shrimp dinners I don't already have";
  await writeJobMeta(dir, {
    ...newJobMeta(
      RUN,
      {
        kind: "agent",
        label: prompt,
        spec: { prompt, hold: true },
        status: "done",
      },
      at,
    ),
    startedAt: at,
    endedAt: at + 1_000,
    result: {
      stopReason: "done",
      outcome: {
        kind: "online",
        subject: "shrimp dinners",
        count: 2,
        proposed: held.map((each, index) => ({
          url: `${origin}${each.path}`,
          name: each.name,
          slug: each.slug,
          call: `call_${index}`,
        })),
        close: close.map(({ path, ...each }) => ({
          url: `${origin}${path}`,
          ...each,
        })),
        had: [],
      },
    },
  });
  const t = new Date(at).toISOString();
  const calls = held.map((each, index) => ({
    id: `call_${index}`,
    name: "recipe_import",
    input: { url: `${origin}${each.path}` },
  }));
  const message = (body: unknown) => ({
    t,
    type: "message",
    job: RUN,
    message: body,
  });
  await writeFile(
    transcriptPath(dir, RUN),
    [
      {
        t,
        type: "start",
        job: RUN,
        model: "qwen3.5:9b",
        api: "ollama",
        tools: [],
        hold: true,
      },
      message({ role: "user", text: prompt }),
      message({ role: "assistant", text: "Done.", toolCalls: calls }),
      ...held.map((each, index) =>
        message({
          role: "tool",
          toolCallId: `call_${index}`,
          name: "recipe_import",
          content: "{}",
          held: {
            url: `${origin}${each.path}`,
            slug: each.slug,
            name: each.name,
          },
        }),
      ),
    ]
      .map((record) => JSON.stringify(record))
      .join("\n") + "\n",
  );
}

const review = () => curatorReview(RUN, { dir, contentDirectory });

async function row(path = "/scampi"): Promise<CuratorReviewClose> {
  const found = (await review()).close?.find(
    (each) => each.url === `${origin}${path}`,
  );
  expect(found).toBeDefined();
  return found!;
}

/** One press of the card's button, as the card sends it. */
async function press(
  each: CuratorReviewClose,
  siteName: boolean,
  extra: Partial<ReviewDecisionInput> = {},
) {
  const place = siteName ? each.offer?.named : each.offer?.plain;
  return applyReview(
    RUN,
    [
      {
        call: each.call.id,
        apply: true,
        queue: true,
        siteName,
        ...(place ? { slug: place.slug } : {}),
        ...extra,
      },
    ],
    { ctx, dir, testing: LOOPBACK },
  );
}

const slugs = async () =>
  (await readdir(join(contentDirectory, "recipes/data"))).sort();

const nameOf = async (slug: string) => (await getRecipe(ctx, slug)).recipe.name;

const YOURS = { slug: "shrimp-scampi", name: "Shrimp Scampi" };
const SAME = { path: "/scampi", name: "Shrimp Scampi", like: YOURS };

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "anyway-jobs-"));
  contentDirectory = await mkdtemp(join(tmpdir(), "anyway-content-"));
  settingsDir = await mkdtemp(join(tmpdir(), "anyway-settings-"));
  vi.stubEnv("SETTINGS_DIRECTORY", settingsDir);
  vi.stubEnv("RECIPE_JOBS_DIR", dir);
  vi.stubEnv("CONTENT_DIRECTORY", contentDirectory);
  vi.stubEnv("RECIPE_LLM_API", "");
  vi.stubEnv("RECIPE_LLM_URL", "");
  vi.stubEnv("RECIPE_LLM_MODEL", "");
  vi.stubEnv("RECIPE_LLM_CLAUDE_API_KEY", "");
  vi.stubEnv("RECIPE_POLITE_GAP_MS", "0");
  setFetchGuardTesting(LOOPBACK);
  pages = { "/scampi": "Shrimp Scampi" };
  asked.length = 0;
  server = createServer((request, response) => {
    const path = request.url ?? "/";
    asked.push(path);
    const name = pages[path];
    if (!name) response.writeHead(404).end("not found");
    else {
      response
        .writeHead(200, { "content-type": "text/html" })
        .end(recipePage(name));
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  ctx = { contentDirectory };
  await createRecipe(ctx, {
    name: "Shrimp Scampi",
    date: 1_000,
    ingredients: ["my own shrimp"],
  });
});

afterEach(async () => {
  await queuedImportsSettled();
  setFetchGuardTesting(undefined);
  vi.unstubAllEnvs();
  await new Promise((resolve) => server.close(resolve));
  await closeCachedEnvironments();
  await rm(dir, { recursive: true, force: true });
  await rm(contentDirectory, { recursive: true, force: true });
  await rm(settingsDir, { recursive: true, force: true });
});

describe("Import it anyway, in one click", () => {
  it("adds the site's name where the names clash, once however often it is tapped, and leaves yours alone", async () => {
    /* You have one from this site, and it says what the site is called. */
    await createRecipe(ctx, {
      name: "Beef Stew",
      source: { url: `${origin}/stew`, name: "Serious Eats" },
    });
    await plantRun([SAME]);
    const before = await row();
    expect(before.offer).toMatchObject({
      site: "Serious Eats",
      clash: true,
      named: {
        name: "Shrimp Scampi (Serious Eats)",
        slug: "shrimp-scampi-serious-eats",
      },
      plain: { taken: { slug: "shrimp-scampi", name: "Shrimp Scampi" } },
    });

    /* Two taps before either answers. */
    const taps = await Promise.allSettled([
      press(before, true),
      press(before, true),
    ]);
    expect(taps.map((tap) => tap.status)).toEqual(["fulfilled", "rejected"]);
    expect(String((taps[1] as PromiseRejectedResult).reason)).toMatch(
      /already queued/,
    );
    const answered = (
      taps[0] as PromiseFulfilledResult<{
        close?: CuratorReviewClose[];
      }>
    ).value.close![0];
    expect(answered.call.state).toBe("queued");
    expect(answered.savedName).toBe("Shrimp Scampi (Serious Eats)");

    await queuedImportsSettled();
    const after = await row();
    expect(after.call).toMatchObject({
      state: "applied",
      appliedSlug: "shrimp-scampi-serious-eats",
    });
    await expect(press(before, true)).rejects.toThrow(/already imported/);
    expect(await slugs()).toEqual([
      "beef-stew",
      "shrimp-scampi",
      "shrimp-scampi-serious-eats",
    ]);
    expect(await nameOf("shrimp-scampi-serious-eats")).toBe(
      "Shrimp Scampi (Serious Eats)",
    );
    const yours = (await getRecipe(ctx, "shrimp-scampi")).recipe;
    expect(JSON.stringify(yours.ingredients)).toContain("my own shrimp");
    /* It counts in "What changed", as a held Import does. */
    const changes = await curatorRunChanges(RUN, { dir, contentDirectory });
    expect(JSON.stringify(changes)).toContain("shrimp-scampi-serious-eats");
    /* But not as a change of the curator's that was kept: it proposed none. */
    expect((await readdir(dir)).includes(TRACK_RECORD_FILE)).toBe(false);
  });

  it("without the site's name, saves it at an address of its own", async () => {
    await plantRun([SAME]);
    const { offer } = await row();
    /* A site you have nothing from: its address stands for its name. */
    expect(offer?.named.name).toBe("Shrimp Scampi (127.0.0.1)");
    expect(offer?.plain.slug).toBe("shrimp-scampi-127-0-0-1");
    await press(await row(), false);
    await queuedImportsSettled();
    expect((await row()).call).toMatchObject({
      state: "applied",
      appliedSlug: "shrimp-scampi-127-0-0-1",
    });
    expect(await nameOf("shrimp-scampi-127-0-0-1")).toBe("Shrimp Scampi");
    expect(await slugs()).toHaveLength(2);
  });

  it("numbers a name you have with the site's on it too, and shows it first", async () => {
    await createRecipe(ctx, { name: "Shrimp Scampi (127.0.0.1)" });
    await plantRun([SAME]);
    const each = await row();
    expect(each.offer?.named.name).toBe("Shrimp Scampi (127.0.0.1) 2");
    await press(each, true);
    await queuedImportsSettled();
    const { appliedSlug } = (await row()).call;
    expect(appliedSlug).toBe(each.offer?.named.slug);
    expect(await nameOf(appliedSlug!)).toBe("Shrimp Scampi (127.0.0.1) 2");
    expect(await slugs()).toHaveLength(3);
  });

  it("adds nothing unasked where the names already differ", async () => {
    pages["/lemon"] = "Lemon Shrimp Scampi";
    await plantRun([
      { path: "/lemon", name: "Lemon Shrimp Scampi", like: YOURS },
    ]);
    const each = await row("/lemon");
    expect(each.offer).toMatchObject({
      clash: false,
      plain: { slug: "lemon-shrimp-scampi" },
    });
    /* Unset, the review decides by the clash. */
    await applyReview(RUN, [{ call: each.call.id, apply: true, queue: true }], {
      ctx,
      dir,
      testing: LOOPBACK,
    });
    await queuedImportsSettled();
    expect(await nameOf("lemon-shrimp-scampi")).toBe("Lemon Shrimp Scampi");
  });

  it("never imports a page that is already one of your recipes", async () => {
    await plantRun([SAME]);
    const stale = await row();
    await createRecipe(ctx, {
      name: "Scampi from there",
      source: { url: `${origin}/scampi` },
    });
    expect((await row()).existing).toEqual({
      slug: "scampi-from-there",
      name: "Scampi from there",
    });
    await press(stale, true);
    await queuedImportsSettled();
    expect(asked).toEqual([]);
    expect((await row()).call).toMatchObject({
      state: "applied",
      appliedSlug: "scampi-from-there",
    });
    expect(await slugs()).toEqual(["scampi-from-there", "shrimp-scampi"]);
  });

  it("says a page that failed, and tries it again under the same name", async () => {
    pages = {};
    await plantRun([SAME]);
    await press(await row(), true);
    await queuedImportsSettled();
    const failed = await row();
    expect(failed.call.state).toBe("failed");
    expect(failed.call.error).toBeTruthy();
    expect(await slugs()).toEqual(["shrimp-scampi"]);
    pages = { "/scampi": "Shrimp Scampi" };
    /* As Done's Retry sends it: no word of the site's name. */
    await applyReview(
      RUN,
      [{ call: failed.call.id, apply: true, retry: true, queue: true }],
      { ctx, dir, testing: LOOPBACK },
    );
    await queuedImportsSettled();
    expect((await row()).call.state).toBe("applied");
    expect(await slugs()).toHaveLength(2);
    expect(await nameOf((await row()).call.appliedSlug!)).toBe(
      "Shrimp Scampi (127.0.0.1)",
    );
  });

  it("writes nothing when it would land elsewhere than the card showed", async () => {
    await plantRun([SAME]);
    const stale = await row();
    await createRecipe(ctx, { name: "Shrimp Scampi (127.0.0.1)" });
    await expect(press(stale, true)).rejects.toMatchObject({
      code: "slug_conflict",
    });
    expect((await row()).call.state).toBe("pending");
    expect(asked).toEqual([]);
  });

  it("is never waiting, can't be skipped, and leaves held Imports as they were", async () => {
    pages["/grilled"] = "Grilled Shrimp";
    await plantRun(
      [SAME],
      [{ path: "/grilled", name: "Grilled Shrimp", slug: "grilled-shrimp" }],
    );
    const each = await row();
    const whole = await review();
    expect(whole.pending).toBe(1);
    expect(whole.calls.map((call) => call.id)).toEqual(["call_0"]);
    await expect(press(each, true, { apply: false })).rejects.toThrow(
      /set aside, not held/,
    );
    await expect(
      applyReview(RUN, [{ call: "call_0", apply: true, siteName: true }], {
        ctx,
        dir,
        testing: LOOPBACK,
      }),
    ).rejects.toThrow(/site's name is added only/);

    /* "Waiting on you": beside the held one, and in Done once decided. */
    const waiting = await curatorWaiting({ dir, contentDirectory });
    expect(waiting.pending).toBe(1);
    expect(waiting.lines[0].close?.[0].anyway?.offer?.clash).toBe(true);
    await recordDecisions(dir, RUN, {
      [each.call.id]: {
        state: "applied",
        at: Date.now(),
        input: { name: "Shrimp Scampi (127.0.0.1)" },
      },
    });
    const later = await curatorWaiting({ dir, contentDirectory });
    expect(later.pending).toBe(1);
    expect(later.done.map((done) => done.item.name)).toEqual([
      "Shrimp Scampi (127.0.0.1)",
    ]);
  });
});
