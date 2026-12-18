// @vitest-environment node
//
// 67r: the content stamp `GET /search/version` serves. The browser keeps its
// `/search/*` documents until this moves, so the claim worth pinning is that
// it moves on every write kind that changes them — and on nothing else.
// The real engine and the real recipe registry, in a tmpdir that is not a
// git repository (the curation harness of `curation.test.ts`).

import { execFileSync } from "child_process";
import { mkdtemp, pathExists, rm } from "fs-extra";
import { createRequire } from "module";
import { tmpdir } from "os";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  indexEnvironmentPaths,
  readContentStamp,
} from "@discontent/cms/lmdb/contentStamp";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";

import { recipeContentTypes } from "../websites/recipe-website/editor/controller/contentTypes";
import { currentContentVersion } from "../websites/recipe-website/editor/controller/contentVersion";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import * as groups from "../websites/recipe-website/editor/controller/curation/groups";
import {
  createRecipe,
  deleteRecipe,
  getRecipe,
  listRecipes,
  updateRecipe,
} from "../websites/recipe-website/editor/controller/curation/recipes";
import { reindex } from "../websites/recipe-website/editor/controller/curation/reindex";
import { createTerm } from "../websites/recipe-website/editor/controller/curation/terms";

const HERE = dirname(fileURLToPath(import.meta.url));

let contentDirectory: string;
let ctx: CurationContext;
let previousContentDirectory: string | undefined;

beforeEach(async () => {
  contentDirectory = await mkdtemp(join(tmpdir(), "content-stamp-"));
  ctx = { contentDirectory };
  previousContentDirectory = process.env.CONTENT_DIRECTORY;
  process.env.CONTENT_DIRECTORY = contentDirectory;
  vi.stubEnv("RECIPE_LLM_URL", "");
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await closeCachedEnvironments();
  if (previousContentDirectory === undefined) {
    delete process.env.CONTENT_DIRECTORY;
  } else {
    process.env.CONTENT_DIRECTORY = previousContentDirectory;
  }
  await rm(contentDirectory, { recursive: true, force: true });
});

const stamp = () => currentContentVersion(contentDirectory);

describe("the content stamp (67r)", () => {
  it("covers every index the registry owns, under the content directory", () => {
    const paths = indexEnvironmentPaths(recipeContentTypes, contentDirectory);
    expect(paths).toContain(join(contentDirectory, "recipes/index"));
    expect(paths).toContain(join(contentDirectory, "groups/index"));
    /* Paginations and aggregates (taxonomies included) are there too. */
    expect(paths.some((path) => path.includes("/pagination/"))).toBe(true);
    expect(paths.some((path) => path.includes("/aggregates/"))).toBe(true);
    expect(paths.every((path) => path.startsWith(contentDirectory))).toBe(true);
  });

  it("reads an empty content directory without creating an index", async () => {
    const empty = stamp();
    expect(empty).toMatch(/^[0-9a-f]{16}$/);
    expect(stamp()).toBe(empty);
    /* F30: a reader never materialises an environment. */
    expect(readContentStamp(recipeContentTypes, contentDirectory)).toBe(empty);
    expect(await pathExists(join(contentDirectory, "recipes/index"))).toBe(
      false,
    );
  });

  it("moves on a create, an update, a rename and a delete — and not on a read", async () => {
    const seen = new Set<string>([stamp()]);
    const moved = (label: string) => {
      const now = stamp();
      expect(seen.has(now), `${label} moved the stamp`).toBe(false);
      seen.add(now);
      return now;
    };

    await createRecipe(ctx, { name: "Monkey Bread", tags: ["bread"] });
    const created = moved("create");
    /* Reads leave it alone. */
    await getRecipe(ctx, "monkey-bread");
    await listRecipes(ctx);
    expect(stamp()).toBe(created);

    await updateRecipe(ctx, "monkey-bread", { description: "Pull apart." });
    moved("update");

    await updateRecipe(ctx, "monkey-bread", { slug: "pull-apart-bread" });
    moved("rename");

    await deleteRecipe(ctx, "pull-apart-bread");
    moved("delete");
  });

  it("moves on a group write, a term write and a reindex", async () => {
    await createRecipe(ctx, { name: "Pain de Mie" });
    const seen = new Set<string>([stamp()]);
    const moved = (label: string) => {
      const now = stamp();
      expect(seen.has(now), `${label} moved the stamp`).toBe(false);
      seen.add(now);
    };

    await groups.createGroup(ctx, {
      name: "Weekend Bakes",
      kind: "meal-plan",
      items: ["pain-de-mie"],
    });
    moved("group create");

    await groups.updateGroup(ctx, "weekend-bakes", { name: "Weekend Loaves" });
    moved("group update");

    await createTerm(ctx, { label: "Breads" });
    moved("term create");

    await reindex(ctx);
    moved("reindex");
  });

  it("moves when another process writes the same index (the CLI, a sync)", async () => {
    await createRecipe(ctx, { name: "Small Loaf" });
    const before = stamp();
    /* A child process stands in for the CLI or MCP server writing beside a
     * running editor: LMDB's meta page is shared, so no reopen is needed. */
    const lmdb = createRequire(
      join(HERE, "../packages/cms/package.json"),
    ).resolve("lmdb");
    execFileSync(process.execPath, [
      "-e",
      `const { open } = require(${JSON.stringify(lmdb)});
       const db = open({ path: ${JSON.stringify(join(contentDirectory, "recipes/index"))} });
       db.put(["67r", "stand-in"], { name: "x" }).then(() => db.close());`,
    ]);
    expect(stamp()).not.toBe(before);
  });
});
