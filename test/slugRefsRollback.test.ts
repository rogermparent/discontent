// @vitest-environment node
// Slug refs review: a write whose new tags need records is all or nothing.
// The records are written inside the write's lock before the item (the
// engine's `alongside` hook); when one of them fails, the ones already made
// are taken back and the item is never written — no uncommitted `term.json`
// left behind to dirty the tree, and no recipe committed with a record-less
// tag. `createContent` is wrapped so one term's create can be made to fail.
import { mkdtemp, pathExists, rm } from "fs-extra";
import { execFileSync } from "node:child_process";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const failing = vi.hoisted(() => ({ slug: null as string | null }));

vi.mock("@discontent/cms/content/createContent", async (importOriginal) => {
  const real =
    await importOriginal<
      typeof import("@discontent/cms/content/createContent")
    >();
  const createContent: typeof real.createContent = async (options) => {
    if (
      options.config.contentType === "tag-terms" &&
      options.slug === failing.slug
    ) {
      throw new Error(`disk full writing ${options.slug}`);
    }
    return real.createContent(options);
  };
  return { ...real, createContent, default: createContent };
});

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  unstable_cache: <T>(fn: T) => fn,
}));

import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import {
  createRecipe,
  updateRecipe,
} from "../websites/recipe-website/editor/controller/curation/recipes";

let contentDirectory: string;
let ctx: CurationContext;

function git(...args: string[]): string {
  return execFileSync("git", args, { cwd: contentDirectory, encoding: "utf8" });
}
const commitCount = () => Number(git("rev-list", "--count", "HEAD").trim());
const dirty = () =>
  git(
    "status",
    "--porcelain",
    "--",
    "recipes/data",
    "taxonomies/tag/data",
  ).trim();
const termExists = (slug: string) =>
  pathExists(join(contentDirectory, "taxonomies/tag/data", slug));
const recipeExists = (slug: string) =>
  pathExists(join(contentDirectory, "recipes/data", slug));

beforeEach(async () => {
  failing.slug = null;
  contentDirectory = await mkdtemp(join(tmpdir(), "slug-refs-rollback-"));
  ctx = {
    contentDirectory,
    author: { name: "Test", email: "test@example.com" },
  };
  git("init", "-q", "-b", "main");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.com");
  git("commit", "-q", "--allow-empty", "-m", "Initial commit");
});

afterEach(async () => {
  await closeCachedEnvironments();
  await rm(contentDirectory, { recursive: true, force: true });
});

describe("a failed record leaves nothing behind", () => {
  it("createRecipe: A's record taken back when B's fails, the recipe never written", async () => {
    const before = commitCount();
    failing.slug = "bad-tag";
    await expect(
      createRecipe(ctx, {
        name: "Pulled Pork",
        slug: "pulled-pork",
        tags: ["Pork Shoulder", "Bad Tag"],
      }),
    ).rejects.toThrow(/disk full writing bad-tag/);
    expect(await termExists("pork-shoulder")).toBe(false);
    expect(await recipeExists("pulled-pork")).toBe(false);
    expect(dirty()).toBe("");
    expect(commitCount()).toBe(before);

    /* The indexes were taken back too: the same write now goes through. */
    failing.slug = null;
    await createRecipe(ctx, {
      name: "Pulled Pork",
      slug: "pulled-pork",
      tags: ["Pork Shoulder", "Bad Tag"],
    });
    expect(await termExists("pork-shoulder")).toBe(true);
    expect(await termExists("bad-tag")).toBe(true);
    expect(dirty()).toBe("");
    expect(commitCount()).toBe(before + 1);
  });

  it("updateRecipe: the same, and the stored recipe unchanged", async () => {
    await createRecipe(ctx, { name: "Stew", slug: "stew", tags: ["dinner"] });
    const before = commitCount();
    failing.slug = "second";
    await expect(
      updateRecipe(ctx, "stew", { tags: ["dinner", "First", "Second"] }),
    ).rejects.toThrow(/disk full writing second/);
    expect(await termExists("first")).toBe(false);
    expect(dirty()).toBe("");
    expect(commitCount()).toBe(before);
  });
});
