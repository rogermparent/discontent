// @vitest-environment node
//
// Former slugs (the former-slug redirects): the engine's bookkeeping on a
// rename, the `former-slugs` aggregate, the reuse guard, and the editor's
// API helper. Real engine, real recipe and group configs, a tmpdir that is
// not a git repository (so commits no-op) — the harness `curation.test.ts`
// uses. Nothing here touches the real content repo.

import {
  mkdtemp,
  pathExists,
  readJson,
  rm,
  writeFile,
  writeJson,
} from "fs-extra";
import { simpleGit } from "simple-git";
import { derivedContentPaths } from "@discontent/cms/content/derivedPaths";
import { recipeContentTypes } from "../websites/recipe-website/editor/controller/contentTypes";
import { createLocalBackend } from "../websites/recipe-website/editor/cli/backend/local";
import { createHttpBackend } from "../websites/recipe-website/editor/cli/backend/http";
import { recipeAgentTools } from "../websites/recipe-website/editor/controller/agent/tools/bridge";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readAggregate } from "@discontent/cms/aggregates/readAggregate";
import { FormerSlugConflictError } from "@discontent/cms/content/errors";
import { formerSlugOwner } from "@discontent/cms/content/formerSlugOwner";
import {
  formerSlugsAggregate,
  nextFormerSlugs,
  withFormerSlugs,
} from "@discontent/cms/content/formerSlugs";
import { updateContent } from "@discontent/cms/content/updateContent";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";

import { groupContentConfig } from "../websites/recipe-website/common/controller/groupContentConfig";
import { recipeContentConfig } from "../websites/recipe-website/common/controller/recipeContentConfig";
import type {
  Recipe,
  RecipeEntryKey,
  RecipeEntryValue,
} from "../websites/recipe-website/common/controller/types";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import {
  SlugConflictError,
  toErrorObject,
} from "../websites/recipe-website/editor/controller/curation/errors";
import {
  createGroup,
  updateGroup,
} from "../websites/recipe-website/editor/controller/curation/groups";
import { placeLinkedSlug } from "../websites/recipe-website/editor/controller/curation/linkedImport";
import {
  createRecipe,
  deleteRecipe,
  resolveCopySlug,
  slugHolder,
  slugIsTaken,
  updateRecipe,
} from "../websites/recipe-website/editor/controller/curation/recipes";
import { reindex } from "../websites/recipe-website/editor/controller/curation/reindex";
import {
  movedGroupSlug,
  movedRecipeSlug,
  movedResponse,
} from "../websites/recipe-website/editor/controller/formerSlugs";

let contentDirectory: string;
let ctx: CurationContext;
let previousContentDirectory: string | undefined;

beforeEach(async () => {
  contentDirectory = await mkdtemp(join(tmpdir(), "former-slugs-"));
  ctx = { contentDirectory };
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

const recipe = (name: string) => ({
  name,
  ingredients: ["1 cup flour"],
  instructions: ["Bake."],
});

async function stored(slug: string): Promise<Recipe> {
  return readJson(
    join(contentDirectory, "recipes/data", slug, "recipe.json"),
  ) as Promise<Recipe>;
}

async function recipeMap() {
  return readAggregate({
    config: recipeContentConfig,
    aggregateConfig: formerSlugsAggregate,
    contentDirectory,
  });
}

describe("nextFormerSlugs", () => {
  it("appends the slug left, dedupes, and drops the slug landed on", () => {
    expect(nextFormerSlugs(undefined, { from: "a", to: "b" })).toEqual(["a"]);
    expect(nextFormerSlugs(["a"], { from: "b", to: "c" })).toEqual(["a", "b"]);
    expect(nextFormerSlugs(["a", "b"], { from: "b", to: "c" })).toEqual([
      "a",
      "b",
    ]);
    /* A rename back to a former slug takes it off the list. */
    expect(nextFormerSlugs(["a", "b"], { from: "c", to: "a" })).toEqual([
      "b",
      "c",
    ]);
  });

  it("keeps the list on a write that does not rename, and drops a released slug", () => {
    expect(nextFormerSlugs(["a"], { to: "b" })).toEqual(["a"]);
    expect(nextFormerSlugs(["a", "x"], { release: "x" })).toEqual(["a"]);
    expect(nextFormerSlugs(["x"], { release: "x" })).toBeUndefined();
    expect(nextFormerSlugs([], { to: "b" })).toBeUndefined();
  });

  it("withFormerSlugs sets or removes the key", () => {
    expect(
      withFormerSlugs({ name: "n", formerSlugs: ["a"] }, undefined),
    ).toEqual({ name: "n" });
    expect(withFormerSlugs({ name: "n" }, ["a"])).toEqual({
      name: "n",
      formerSlugs: ["a"],
    });
  });
});

describe("the former-slugs aggregate's fold", () => {
  function fold(entries: Array<[string, string[]]>) {
    let accumulator = formerSlugsAggregate.initial();
    for (const [id, formerSlugs] of entries) {
      accumulator = formerSlugsAggregate.fold(accumulator, {
        key: [0, id],
        value: { formerSlugs },
        id,
      });
    }
    return formerSlugsAggregate.finalize!(accumulator);
  }

  it("maps each former slug to its item, sorted", () => {
    expect(
      fold([
        ["c", ["b", "a"]],
        ["z", []],
      ]),
    ).toEqual({ a: "c", b: "c" });
  });

  it("lets the older item keep a slug two claim, and a live slug win over both", () => {
    expect(
      fold([
        ["old", ["x"]],
        ["new", ["x"]],
      ]),
    ).toEqual({ x: "old" });
    expect(
      fold([
        ["one", ["live"]],
        ["live", []],
      ]),
    ).toEqual({});
  });
});

describe("a recipe rename keeps its former slugs", () => {
  it("appends on each rename, keeps them through other writes, and resolves every old slug", async () => {
    await createRecipe(ctx, { ...recipe("Pie"), slug: "pie" });
    await updateRecipe(ctx, "pie", { slug: "custard-pie" });
    expect((await stored("custard-pie")).formerSlugs).toEqual(["pie"]);

    /* A write that does not rename keeps the list (it is not in the patch). */
    await updateRecipe(ctx, "custard-pie", { description: "Wobbly." });
    expect((await stored("custard-pie")).formerSlugs).toEqual(["pie"]);

    await updateRecipe(ctx, "custard-pie", { slug: "egg-custard-pie" });
    expect((await stored("egg-custard-pie")).formerSlugs).toEqual([
      "pie",
      "custard-pie",
    ]);
    expect(await recipeMap()).toEqual({
      "custard-pie": "egg-custard-pie",
      pie: "egg-custard-pie",
    });
    expect(await movedRecipeSlug(ctx, "pie")).toBe("egg-custard-pie");
    expect(await movedRecipeSlug(ctx, "never-was")).toBeUndefined();

    /* Back to a former slug: off the list, and no longer redirected. */
    await updateRecipe(ctx, "egg-custard-pie", { slug: "pie" });
    expect((await stored("pie")).formerSlugs).toEqual([
      "custard-pie",
      "egg-custard-pie",
    ]);
    expect(await recipeMap()).toEqual({
      "custard-pie": "pie",
      "egg-custard-pie": "pie",
    });
  });

  it("is engine-owned: an update that sends no formerSlugs (the form) keeps the stored list", async () => {
    await createRecipe(ctx, { ...recipe("Pie"), slug: "pie" });
    await updateRecipe(ctx, "pie", { slug: "tart" });
    const current = await stored("tart");
    const { formerSlugs: _dropped, ...withoutField } = current;
    void _dropped;
    await updateContent<Recipe, RecipeEntryValue, RecipeEntryKey>({
      config: recipeContentConfig,
      slug: "tart",
      currentSlug: "tart",
      currentIndexKey: [current.date, "tart"],
      data: { ...withoutField, description: "A form save." } as Recipe,
      contentDirectory,
    });
    expect((await stored("tart")).formerSlugs).toEqual(["pie"]);
  });

  it("a patch cannot write formerSlugs itself", async () => {
    await createRecipe(ctx, { ...recipe("Pie"), slug: "pie" });
    await expect(
      updateRecipe(ctx, "pie", { formerSlugs: ["x"] }),
    ).rejects.toThrow();
  });

  it("a delete takes its former slugs out of the lookup", async () => {
    await createRecipe(ctx, { ...recipe("Pie"), slug: "pie" });
    await updateRecipe(ctx, "pie", { slug: "tart" });
    expect(await movedRecipeSlug(ctx, "pie")).toBe("tart");
    await deleteRecipe(ctx, "tart");
    expect(await movedRecipeSlug(ctx, "pie")).toBeUndefined();
  });

  it("a reindex rebuilds the lookup from the data files", async () => {
    await createRecipe(ctx, { ...recipe("Pie"), slug: "pie" });
    await updateRecipe(ctx, "pie", { slug: "tart" });
    /* A data file edited behind the index: only a rebuild can know. */
    const file = join(contentDirectory, "recipes/data/tart/recipe.json");
    await writeJson(file, {
      ...(await stored("tart")),
      formerSlugs: ["pie", "old-tart", "../escape"],
    });
    expect(await recipeMap()).toEqual({ pie: "tart" });
    await reindex(ctx);
    /* A former slug not of the slug shape never becomes a redirect. */
    expect(await recipeMap()).toEqual({ "old-tart": "tart", pie: "tart" });
  });
});

describe("the reuse guard", () => {
  async function renamed() {
    await createRecipe(ctx, { ...recipe("Pie"), slug: "pie" });
    await updateRecipe(ctx, "pie", { slug: "tart" });
  }

  it("refuses a create at another recipe's former slug, naming it", async () => {
    await renamed();
    const error = await createRecipe(ctx, {
      ...recipe("Pie Two"),
      slug: "pie",
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(FormerSlugConflictError);
    expect(error).toBeInstanceOf(SlugConflictError);
    expect((error as FormerSlugConflictError).owner).toBe("tart");
    const { error: object } = toErrorObject(error);
    expect(object.code).toBe("slug_conflict");
    expect(object.slug).toBe("pie");
    expect(object.recipes).toEqual(["tart"]);
    expect(object.message).toContain("reuseFormerSlug");
    /* Nothing was written. */
    expect(await pathExists(join(contentDirectory, "recipes/data/pie"))).toBe(
      false,
    );
    expect(await movedRecipeSlug(ctx, "pie")).toBe("tart");
  });

  it("a confirmed create takes the slug off the other recipe, in the same commit", async () => {
    const git = simpleGit({ baseDir: contentDirectory });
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
    await renamed();
    await createRecipe(
      ctx,
      { ...recipe("Pie Two"), slug: "pie" },
      { reuseFormerSlug: true },
    );
    expect((await stored("tart")).formerSlugs).toBeUndefined();
    expect((await stored("pie")).formerSlugs).toBeUndefined();
    expect(await recipeMap()).toEqual({});
    const files = String(
      await git.raw(["show", "--name-only", "--format=", "HEAD"]),
    )
      .trim()
      .split("\n");
    expect(files).toEqual(
      expect.arrayContaining([
        "recipes/data/pie/recipe.json",
        "recipes/data/tart/recipe.json",
      ]),
    );
    expect((await git.status()).isClean()).toBe(true);
  });

  /*
   * Overwrite replaces the recipe at a slug; it is no confirm to take
   * another's old links, and its delete commits on its own — so the guard
   * runs before it, and a refusal leaves everything as it was.
   */
  it("an overwrite onto another recipe's former slug is refused before anything is deleted", async () => {
    await renamed();
    await expect(
      createRecipe(
        ctx,
        { ...recipe("Pie Two"), slug: "pie" },
        { overwrite: true },
      ),
    ).rejects.toThrow(FormerSlugConflictError);
    expect(await pathExists(join(contentDirectory, "recipes/data/pie"))).toBe(
      false,
    );
    expect((await stored("tart")).formerSlugs).toEqual(["pie"]);
    /* Over a live recipe it still replaces it, as before. */
    await createRecipe(ctx, { ...recipe("Cake"), slug: "cake" });
    await createRecipe(
      ctx,
      { ...recipe("Cake Two"), slug: "cake" },
      { overwrite: true },
    );
    expect((await stored("cake")).name).toBe("Cake Two");
  });

  it("refuses a rename onto another recipe's former slug unless confirmed", async () => {
    await renamed();
    await createRecipe(ctx, { ...recipe("Cake"), slug: "cake" });
    await expect(updateRecipe(ctx, "cake", { slug: "pie" })).rejects.toThrow(
      FormerSlugConflictError,
    );
    await updateRecipe(ctx, "cake", { slug: "pie" }, { reuseFormerSlug: true });
    expect((await stored("pie")).formerSlugs).toEqual(["cake"]);
    expect((await stored("tart")).formerSlugs).toBeUndefined();
    expect(await recipeMap()).toEqual({ cake: "pie" });
  });

  it("a create never inherits former slugs", async () => {
    await createRecipe(ctx, { ...recipe("Pie"), slug: "pie" });
    await updateRecipe(ctx, "pie", { slug: "tart" });
    const copy = await stored("tart");
    const { createContent } =
      await import("@discontent/cms/content/createContent");
    await createContent<Recipe, RecipeEntryValue, RecipeEntryKey>({
      config: recipeContentConfig,
      slug: "tart-copy",
      data: copy,
      contentDirectory,
    });
    expect((await stored("tart-copy")).formerSlugs).toBeUndefined();
  });
});

/*
 * Imports never land on a former slug: every free-slug check
 * (`slugIsTaken`, `placeLinkedSlug` — linked imports, `/import/batch`, the
 * curator's held imports and their apply) counts it as taken, so the
 * import takes the site-suffix path (e06, 54a) or fails as a live slug
 * would. Only an explicit `reuseFormerSlug` takes one.
 */
describe("imports treat a former slug as taken", () => {
  const OTHER = "https://www.otherbakes.com/pie/";
  const THIS = "https://www.example.com/pie/";

  async function renamedFrom(url: string) {
    await createRecipe(ctx, {
      ...recipe("Pie"),
      slug: "pie",
      source: { url },
    });
    await updateRecipe(ctx, "pie", { slug: "tart" });
  }

  it("slugIsTaken and slugHolder answer for the recipe renamed away", async () => {
    await renamedFrom(OTHER);
    expect(await slugHolder(ctx, "pie")).toBe("tart");
    expect(await slugIsTaken(ctx, "pie")).toBe(true);
    expect(await slugHolder(ctx, "tart")).toBe("tart");
    /* Free to the recipe that left it (a rename back), and elsewhere. */
    expect(await slugIsTaken(ctx, "pie", "tart")).toBe(false);
    expect(await slugIsTaken(ctx, "cake")).toBe(false);
  });

  it("an import from another source takes the site suffix, naming the recipe", async () => {
    await renamedFrom(OTHER);
    const placed = await placeLinkedSlug(ctx, "pie", THIS);
    expect(placed).toEqual({
      slug: "pie-example",
      taken: { slug: "pie", name: "Pie", site: "otherbakes.com" },
    });
  });

  it("an import of the same page finds the renamed recipe instead", async () => {
    await renamedFrom(THIS);
    const placed = await placeLinkedSlug(ctx, "pie", THIS);
    expect("existing" in placed && placed.existing.slug).toBe("tart");
  });

  it("a copy's slug skips a former slug", async () => {
    await createRecipe(ctx, { ...recipe("Cookies"), slug: "cookies" });
    await createRecipe(ctx, { ...recipe("Cookies Two"), slug: "cookies-2" });
    await updateRecipe(ctx, "cookies-2", { slug: "sables" });
    expect(await resolveCopySlug(ctx, { name: "Cookies" })).toBe("cookies-3");
  });
});

describe("groups", () => {
  it("keep former slugs, resolve them, and guard them as recipes do", async () => {
    await createGroup(ctx, {
      name: "Week",
      slug: "week",
      kind: "meal-plan",
      items: [],
    });
    await updateGroup(ctx, "week", { slug: "week-one" });
    const group = await readJson(
      join(contentDirectory, "groups/data/week-one/group.json"),
    );
    expect(group.formerSlugs).toEqual(["week"]);
    expect(await movedGroupSlug(ctx, "week")).toBe("week-one");
    expect(
      await formerSlugOwner(groupContentConfig, "week", contentDirectory),
    ).toBe("week-one");

    const error = await createGroup(ctx, {
      name: "Another week",
      slug: "week",
      kind: "meal-plan",
      items: [],
    }).catch((e: unknown) => e);
    expect(toErrorObject(error).error).toMatchObject({
      code: "slug_conflict",
      groups: ["week-one"],
    });
    await createGroup(
      ctx,
      { name: "Another week", slug: "week", kind: "meal-plan", items: [] },
      { reuseFormerSlug: true },
    );
    expect(await movedGroupSlug(ctx, "week")).toBeUndefined();
  });
});

describe("the CLI's two backends read a former slug alike", () => {
  /* not_found, as a write to it is, naming where it redirects. */
  it("local: not_found naming the current slug", async () => {
    await createRecipe(ctx, { ...recipe("Pie"), slug: "pie" });
    await updateRecipe(ctx, "pie", { slug: "tart" });
    const backend = createLocalBackend({ contentDirectory, inProcess: true });
    const error = await backend.getRecipe("pie").catch((e: unknown) => e);
    expect(toErrorObject(error).error).toMatchObject({
      code: "not_found",
      slug: "pie",
    });
    expect(toErrorObject(error).error.message).toContain('renamed to "tart"');
    expect((await backend.getRecipe("tart")).recipe.name).toBe("Pie");
    const never = await backend.getRecipe("never-was").catch((e: unknown) => e);
    expect(toErrorObject(never).error.message).not.toContain("renamed");
  });

  it("http: the followed 308 is the same not_found", async () => {
    const ORIGIN = "http://editor.test";
    vi.stubGlobal("fetch", async () => {
      const response = new Response(JSON.stringify({ name: "Pie" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
      Object.defineProperty(response, "url", {
        value: `${ORIGIN}/api/recipe/tart`,
      });
      return response;
    });
    try {
      const backend = createHttpBackend({ baseUrl: ORIGIN });
      const error = await backend.getRecipe("pie").catch((e: unknown) => e);
      expect(toErrorObject(error).error).toMatchObject({
        code: "not_found",
        slug: "pie",
      });
      expect(toErrorObject(error).error.message).toContain('renamed to "tart"');
      expect((await backend.getRecipe("tart")).slug).toBe("tart");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("the curator loop", () => {
  it("never sees or sends reuseFormerSlug", async () => {
    const backend = createLocalBackend({ contentDirectory, inProcess: true });
    const tools = recipeAgentTools(backend);
    for (const name of [
      "recipe_create",
      "recipe_update",
      "group_create",
      "group_update",
    ]) {
      const tool = tools.find((one) => one.name === name);
      expect(tool, name).toBeDefined();
      const properties = tool!.inputSchema.properties as Record<
        string,
        unknown
      >;
      expect(Object.keys(properties), name).not.toContain("reuseFormerSlug");
    }
    const create = tools.find((one) => one.name === "recipe_create")!;
    const answer = (await create.run(
      { recipe: recipe("Pie"), reuseFormerSlug: true },
      { signal: new AbortController().signal } as never,
    )) as { error?: { code: string } };
    expect(answer.error?.code).toBe("forbidden");
    expect(await pathExists(join(contentDirectory, "recipes/data/pie"))).toBe(
      false,
    );
  });
});

describe("movedResponse", () => {
  it("is a 308 to the current path, with the request's query", () => {
    const response = movedResponse(
      new Request("http://editor.test/api/recipe/pie?x=1"),
      "/api/recipe/tart",
    );
    expect(response.status).toBe(308);
    expect(response.headers.get("Location")).toBe("/api/recipe/tart?x=1");
    /* Never cached: a former slug can come back (a → b → a). */
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });
});
