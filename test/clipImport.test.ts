// @vitest-environment node
//
// The "Save recipe" bookmark's import, on the server: the action any page
// could ask for through the receiving page, the page kept in the job store,
// and the form filled from it. No request leaves: `fetch` throws.

import { mkdtemp, pathExists, readFile, readdir, rm, utimes } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  pruneClips,
  readClipFile,
  storeClip,
} from "../websites/recipe-website/editor/controller/jobs/clips";
import {
  JOB_HANDLERS,
  jobLabel,
  jobResources,
} from "../websites/recipe-website/editor/controller/jobs/kinds";
import {
  metaPath,
  readJobMeta,
} from "../websites/recipe-website/editor/controller/jobs/store";
import {
  CLIP_HTML_MAX,
  CLIP_URL_MAX,
} from "../websites/recipe-website/editor/src/clip/message";

const who = vi.hoisted(() => ({
  user: "cook@test.local" as string | undefined,
}));
vi.mock("recipe-editor/controller/actions/shared", () => ({
  authenticateUser: async () => who.user,
}));

const { clipPageAction } =
  await import("../websites/recipe-website/editor/src/app/(recipes)/new-recipe/clip/actions");

const page = (recipe: object | undefined, extra = "") =>
  `<html><head><title>Pear Tart | Food</title>
  <link rel="canonical" href="https://food.test/pear-tart">
  <meta property="og:image" content="https://food.test/tart.jpg">
  ${recipe ? `<script type="application/ld+json">${JSON.stringify(recipe)}</script>` : ""}
  </head><body><article><h1>Pear Tart</h1>${extra}</article></body></html>`;

const TART = {
  "@type": "Recipe",
  name: "Pear Tart",
  image: "https://food.test/tart.jpg",
  cookTime: "PT40M",
  recipeIngredient: ["2 pears", "1 sheet puff pastry"],
  recipeInstructions: "Slice the pears.\nBake them.",
};
const URL_AS_OPEN = "https://food.test/pear-tart?gift_token=abc#top";

const send = (fields: Record<string, string | undefined>) => {
  const formData = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    if (value !== undefined) formData.set(name, value);
  }
  return clipPageAction(formData);
};

let dir: string;
const fetched = vi.fn(async () => {
  throw new Error("a saved page must not be fetched");
});

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "clip-"));
  who.user = "cook@test.local";
  vi.stubEnv("RECIPE_JOBS_DIR", dir);
  vi.stubEnv("CONTENT_DIRECTORY", join(dir, "content"));
  vi.stubEnv("RECIPE_LLM_URL", "");
  vi.stubEnv("RECIPE_LLM_CLAUDE_API_KEY", "");
  vi.stubGlobal("fetch", fetched);
  fetched.mockClear();
});
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await rm(dir, { recursive: true, force: true });
});

async function ended(job: string) {
  return vi.waitFor(
    async () => {
      const meta = await readJobMeta(dir, job);
      expect(meta?.endedAt).toBeDefined();
      return meta!;
    },
    { timeout: 10_000 },
  );
}

describe("clipPageAction", () => {
  it("fills the form from the page's recipe data, fetching nothing", async () => {
    const answer = await send({ url: URL_AS_OPEN, html: page(TART) });
    expect(answer).toEqual({ job: expect.any(String) });
    const meta = await ended((answer as { job: string }).job);
    expect(meta.status).toBe("done");
    expect(meta.kind).toBe("form-clip");
    expect(meta.label).toBe("food.test/pear-tart (from your browser)");
    const { recipe } = meta.result as {
      recipe: Record<string, unknown> & { source: { url: string } };
    };
    expect(recipe).toMatchObject({
      name: "Pear Tart",
      cookTime: 40,
      imageImportUrl: "https://food.test/tart.jpg",
    });
    expect(recipe.ingredients).toHaveLength(2);
    expect(recipe.instructions).toHaveLength(2);
    /* The address a reader will see holds nothing of the person's. */
    expect(recipe.source.url).toBe("https://food.test/pear-tart");
    expect(await readFile(metaPath(dir, meta.id), "utf8")).not.toMatch(
      /gift_token|<article>/,
    );
    expect(fetched).not.toHaveBeenCalled();
  });

  it("refuses a signed-out sender, and starts nothing", async () => {
    who.user = undefined;
    expect(await send({ url: URL_AS_OPEN, html: page(TART) })).toEqual({
      message: expect.stringContaining("Sign in"),
    });
    expect(await readdir(dir)).toEqual([]);
  });

  it.each([
    ["no page", { url: URL_AS_OPEN }],
    ["no address", { html: page(TART) }],
    ["a file's address", { url: "file:///etc/passwd", html: page(TART) }],
    [
      "too long a page",
      { url: URL_AS_OPEN, html: "x".repeat(CLIP_HTML_MAX + 1) },
    ],
    [
      "too long an address",
      { url: `https://food.test/${"a".repeat(CLIP_URL_MAX)}`, html: "x" },
    ],
  ])("refuses %s, and starts nothing", async (_name, fields) => {
    expect(await send(fields)).toEqual({ message: expect.any(String) });
    expect(await readdir(dir)).toEqual([]);
  });

  it("sends a video's page to the link import", async () => {
    expect(
      await send({
        url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        html: "<p>x</p>",
      }),
    ).toEqual({ video: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" });
    expect(await readdir(dir)).toEqual([]);
  });

  it("asks before a model reads a page with no recipe data", async () => {
    vi.stubEnv("RECIPE_LLM_CLAUDE_API_KEY", "sk-test");
    expect(await send({ url: URL_AS_OPEN, html: page(undefined) })).toEqual({
      ask: { name: "Pear Tart | Food" },
    });
    expect(await readdir(dir)).toEqual([]);
    /* "Just its title and picture": no model either. */
    const answer = await send({
      url: URL_AS_OPEN,
      html: page(undefined),
      read: "plain",
    });
    const meta = await ended((answer as { job: string }).job);
    expect(meta.result).toMatchObject({
      recipe: { partial: true, imageImportUrl: "https://food.test/tart.jpg" },
    });
    expect(fetched).not.toHaveBeenCalled();
  });

  it("with no model set up, fills in what the page has", async () => {
    const answer = await send({ url: URL_AS_OPEN, html: page(undefined) });
    expect(answer).toEqual({ job: expect.any(String) });
    await ended((answer as { job: string }).job);
  });

  it("keeps a hostile page's script and address as words, or drops them", async () => {
    const answer = await send({
      url: URL_AS_OPEN,
      html: page({
        ...TART,
        name: "<img src=x onerror=alert(1)>Tart",
        image: "javascript:alert(1)",
        video: "javascript:alert(1)",
      }),
    });
    const meta = await ended((answer as { job: string }).job);
    const text = JSON.stringify(meta.result);
    expect(text).not.toContain("javascript:");
    expect(text).not.toContain("<img");
  });

  it("answers a page that breaks the reader with a message", async () => {
    const deep = "<div>".repeat(60_000);
    const answer = await send({ url: URL_AS_OPEN, html: deep });
    if ("job" in answer) await ended(answer.job);
    else expect(answer).toEqual({ message: expect.any(String) });
  });
});

describe("the job", () => {
  it("runs again from the stored page, and says when that is gone", async () => {
    const clip = await storeClip(dir, page(TART));
    const spec = {
      kind: "form-clip" as const,
      url: "https://food.test/pear-tart",
      clip,
      llm: "off" as const,
      contentDirectory: join(dir, "content"),
    };
    expect(jobLabel(spec)).toContain("food.test/pear-tart");
    expect(jobResources(spec)).toEqual(["gpu"]);
    expect(JOB_HANDLERS["form-clip"]).toBeTypeOf("function");
    await rm(join(dir, clip.path));
    await expect(readClipFile(dir, clip)).rejects.toThrow(/no longer kept/);
  });

  it.each(["../secret", "clips/../../x.html", "/etc/passwd", "photos/a.jpg"])(
    "reads no other file: %s",
    async (path) => {
      await expect(readClipFile(dir, { path, bytes: 1 })).rejects.toThrow(
        /not a saved page/,
      );
    },
  );

  it("prunes a page no job names, once its hour is up", async () => {
    const kept = await storeClip(dir, "<p>kept</p>");
    const gone = await storeClip(dir, "<p>gone</p>");
    const fresh = await storeClip(dir, "<p>fresh</p>");
    const old = new Date(Date.now() - 2 * 60 * 60 * 1000);
    for (const clip of [kept, gone]) {
      await utimes(join(dir, clip.path), old, old);
    }
    expect(await pruneClips(dir, [{ clip: kept }, undefined])).toBe(1);
    expect(await pathExists(join(dir, kept.path))).toBe(true);
    expect(await pathExists(join(dir, gone.path))).toBe(false);
    expect(await pathExists(join(dir, fresh.path))).toBe(true);
  });
});
