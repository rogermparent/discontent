// @vitest-environment node
//
// Former slugs (the former-slug redirects): the engine's bookkeeping on a
// rename, the `former-slugs` aggregate, the reuse guard, and the editor's
// API helper. Real engine, real recipe and group configs, a tmpdir that is
// not a git repository (so commits no-op) — the harness `curation.test.ts`
// uses. Nothing here touches the real content repo.

import { mkdtemp, readJson, rm } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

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
import {
  createRecipe,
  deleteRecipe,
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
    await reindex(ctx);
    expect(await recipeMap()).toEqual({ pie: "tart" });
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
    expect(await movedRecipeSlug(ctx, "pie")).toBe("tart");
  });

  it("a confirmed create takes the slug off the other recipe, in the same write", async () => {
    await renamed();
    await createRecipe(
      ctx,
      { ...recipe("Pie Two"), slug: "pie" },
      { reuseFormerSlug: true },
    );
    expect((await stored("tart")).formerSlugs).toBeUndefined();
    expect((await stored("pie")).formerSlugs).toBeUndefined();
    expect(await recipeMap()).toEqual({});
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

describe("movedResponse", () => {
  it("is a 308 to the current path, with the request's query", () => {
    const response = movedResponse(
      new Request("http://editor.test/api/recipe/pie?x=1"),
      "/api/recipe/tart",
    );
    expect(response.status).toBe(308);
    expect(response.headers.get("Location")).toBe("/api/recipe/tart?x=1");
  });
});
