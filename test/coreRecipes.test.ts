// @vitest-environment node
//
// The recipe site's own content types, untouched, on the flexible core
// (`packages/cms/store`, a proof). The same saves go through the engine and
// through the core on several pairs of stores: the files have to come out the
// same byte for byte, and so do the lists, tags and counts built from them.

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { createContent } from "@discontent/cms/content/createContent";
import { deleteContent } from "@discontent/cms/content/deleteContent";
import { readContentFromFilesystem } from "@discontent/cms/content/filesystem";
import { rebuildIndex } from "@discontent/cms/content/rebuildIndex";
import type {
  AnyContentTypeConfig,
  ContentWriteResult,
} from "@discontent/cms/content/types";
import { updateContent } from "@discontent/cms/content/updateContent";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import { readHead } from "@discontent/cms/pagination/readPage";
import { copyContent } from "@discontent/cms/store/copyContent";
import {
  NewerRecordError,
  createCore,
  layoutsOf,
  type Core,
  type CoreType,
} from "@discontent/cms/store/core";
import { gitContent } from "@discontent/cms/store/gitContent";
import type { IndexStore } from "@discontent/cms/store/types";
import {
  POSTGRES,
  git,
  initRepository,
  openContent,
  openIndex,
  type ContentKind,
  type IndexKind,
} from "./support/coreStores";
import { recipeHistory, recipeTypes, type Step } from "./support/recipeHistory";

const types: CoreType[] = recipeTypes.map((config) => ({ config }));
const layouts = layoutsOf(types);
const author = { name: "Ann", email: "ann@test.local" };
const configOf = (type: string) =>
  recipeTypes.find((config) => config.contentType === type)!;

const scratch: string[] = [];
const opened: Core[] = [];
function place(): string {
  const directory = mkdtempSync(join(tmpdir(), "core-recipes-"));
  scratch.push(directory);
  initRepository(directory);
  return directory;
}
async function coreAt(
  directory: string,
  contentKind: ContentKind,
  indexKind: IndexKind,
  using: CoreType[] = types,
): Promise<Core> {
  const core = createCore({
    types: using,
    content: await openContent(contentKind, directory, layouts),
    index: await openIndex(indexKind, directory),
  });
  opened.push(core);
  return core;
}
afterAll(async () => {
  for (const { content, index } of opened) {
    await content.close();
    await index.close();
  }
  await closeCachedEnvironments();
  for (const directory of scratch) rmSync(directory, { recursive: true });
});

/** One step through the engine as it is today. */
async function throughEngine(
  contentDirectory: string,
  step: Step,
): Promise<ContentWriteResult> {
  const config = configOf(step.type);
  const shared = { config, contentDirectory, author };
  if (step.op === "create") {
    return createContent({ ...shared, slug: step.slug, data: step.data });
  }
  const stored = await readContentFromFilesystem<Record<string, unknown>>(
    config,
    step.slug,
    contentDirectory,
  );
  const indexKey = config.buildIndexKey(step.slug, stored);
  if (step.op === "delete") {
    return deleteContent({ ...shared, slug: step.slug, indexKey });
  }
  return updateContent({
    ...shared,
    slug: step.to ?? step.slug,
    currentSlug: step.slug,
    currentIndexKey: indexKey,
    data: step.change(stored),
  });
}

async function throughCore(core: Core, step: Step) {
  if (step.op === "create") {
    return core.create(step.type, step.slug, step.data, { author });
  }
  if (step.op === "delete")
    return core.delete(step.type, step.slug, { author });
  const stored = (await core.read(step.type, step.slug))!;
  return core.update(step.type, step.slug, step.change(stored), {
    author,
    slug: step.to,
  });
}

/** Every entry of every list, tag and count, without the write times. */
async function dump(index: IndexStore): Promise<string[]> {
  const lines: string[] = [];
  const parent = (path: string) => path.split("/").slice(0, -1).join("/");
  for (const config of recipeTypes) {
    const names = await spacesOf(config, parent(config.indexDirectory));
    for (const space of names) {
      for (const { key, value } of await index.range(space)) {
        lines.push(
          `${space} ${JSON.stringify(key)} ${JSON.stringify(sorted(value))}`,
        );
      }
    }
  }
  return lines;
}
async function spacesOf(config: AnyContentTypeConfig, base: string) {
  const { aggregatesOf } =
    await import("@discontent/cms/taxonomies/aggregates");
  return [
    config.indexDirectory,
    ...(config.paginationIndexes ?? []).map(
      (p) => `${base}/pagination/${p.name}`,
    ),
    ...aggregatesOf(config).map((a) => `${base}/aggregates/${a.name}`),
  ];
}
function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key, v]) => key !== "updatedAt" && v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, v]) => [key, sorted(v)]),
  );
}

const pairs: [ContentKind, IndexKind][] = [
  ["git", "lmdb"],
  ["git", "sqlite"],
  ["sqlite", "sqlite"],
  ["sqlite", "memory"],
];
if (POSTGRES) pairs.push(["postgres", "postgres"], ["postgres", "lmdb"]);

/** Three pages of the recipe list, so an older date moves across them. */
const COUNT = 26;

describe("the recipe site's types on the core", () => {
  const history = recipeHistory(COUNT);
  let engine: string;
  let engineDump: string[];
  const engineResults: ContentWriteResult[] = [];

  it("runs the saves through the engine", async () => {
    engine = place();
    for (const step of history) {
      engineResults.push(await throughEngine(engine, step));
    }
    engineDump = await dump(await openIndex("lmdb", engine));
    expect(engineDump.length).toBeGreaterThan(COUNT * 4);
  }, 120_000);

  it.each(pairs)(
    "%s with %s ends with the same content and lists",
    async (contentKind, indexKind) => {
      const directory = place();
      const core = await coreAt(directory, contentKind, indexKind);
      /* The core makes a type's empty counts at once, the engine at its first
         save, so that one save reports them differently. */
      const met = new Set<string>();
      for (const [i, step] of history.entries()) {
        const result = await throughCore(core, step);
        /* The pages a site has to refresh are the engine's, save for save. */
        const type = result.types[step.type];
        /* The engine follows a rename in a pass of its own for each kind of
           record that named it; the core brings all of it in at once. */
        const passes = [
          engineResults[i],
          ...engineResults[i].dependents.filter(
            (d) => d.contentType === step.type,
          ),
        ];
        const { pagination } = engineResults[i];
        const moved = (list: { name: string; changed: boolean }[]) =>
          [...new Set(list.filter((a) => a.changed).map((a) => a.name))].sort();
        const aggregates = passes.flatMap((pass) => pass.aggregates);
        if (type) {
          expect(type.pagination).toEqual(
            pagination.map((p, at) => {
              const pages = passes.flatMap(
                (x) => x.pagination[at]?.dirtyPages ?? [],
              );
              return {
                ...p,
                dirtyPages: [...new Set(pages)].sort((a, b) => a - b),
                rebuilt: expect.any(Boolean),
              };
            }),
          );
          if (met.has(step.type)) {
            expect(moved(type.aggregates)).toEqual(moved(aggregates));
          }
          met.add(step.type);
        } else {
          expect(pagination.every((p) => p.unchanged)).toBe(true);
          expect(moved(aggregates)).toEqual([]);
        }
      }
      expect(await dump(core.index)).toEqual(engineDump);
      if (contentKind === "git") {
        const tree = (d: string) => git(d, "rev-parse", "HEAD:recipes/data");
        expect(tree(directory)).toBe(tree(engine));
        expect(
          git(directory, "ls-tree", "-r", "HEAD", "--", ...dataPaths),
        ).toBe(git(engine, "ls-tree", "-r", "HEAD", "--", ...dataPaths));
      } else {
        for (const config of recipeTypes) {
          const name = config.contentType;
          for (const id of await core.content.ids(name)) {
            expect(await core.content.read(name, id)).toEqual(
              await readContentFromFilesystem(config, id, engine),
            );
          }
        }
      }
      /* And a rebuild from nothing agrees with all those small steps. */
      await core.rebuild();
      expect(await dump(core.index)).toEqual(engineDump);
    },
    120_000,
  );

  it("opens the index the engine left, and the engine opens the core's", async () => {
    const core = await coreAt(engine, "git", "lmdb");
    const before = await dump(core.index);
    expect(before).toEqual(engineDump);
    await throughCore(core, {
      op: "update",
      type: "recipes",
      slug: "recipe-9",
      change: (data) => ({ ...data, name: "Saved by the core" }),
    });
    await throughEngine(engine, {
      op: "update",
      type: "recipes",
      slug: "recipe-10",
      change: (data) => ({ ...data, name: "Saved by the engine" }),
    });
    const config = configOf("recipes");
    const page = await readHead({
      config,
      paginationConfig: config.paginationIndexes![0],
      contentDirectory: engine,
    });
    expect(page.total).toBe(COUNT - 1);
    /* The core sees the engine's commit as one more change to bring in. */
    const caught = await core.catchUp();
    expect(caught).toMatchObject({ mode: "changes", read: 1 });
    const afterBoth = await dump(core.index);
    await rebuildAll(engine);
    expect(await dump(core.index)).toEqual(afterBoth);
  }, 60_000);

  it("moves to a database and back without changing a byte", async () => {
    const from = gitContent({ directory: engine, layouts });
    const database = await openContent("sqlite", place(), layouts);
    const back = place();
    const collections = layouts.map((l) => l.collection);
    const there = await copyContent({ from, to: database, collections });
    expect(there.records).toBeGreaterThan(COUNT);
    await copyContent({
      from: database,
      to: gitContent({ directory: back, layouts }),
      collections,
    });
    expect(git(back, "ls-tree", "-r", "HEAD", "--", ...dataPaths)).toBe(
      git(engine, "ls-tree", "-r", "HEAD", "--", ...dataPaths),
    );
    await database.close();
  }, 60_000);
});

const dataPaths = layouts.map((l) => l.directory);
async function rebuildAll(contentDirectory: string) {
  for (const config of recipeTypes) {
    await rebuildIndex({ config, contentDirectory, cascadeDependents: false });
  }
}

describe("a save is content first, then lists", () => {
  it("brings in a pull by reading only what moved", async () => {
    const desk = place();
    const laptop = place();
    const core = await coreAt(desk, "git", "lmdb");
    for (const step of recipeHistory(12)) await throughCore(core, step);
    git(laptop, "pull", "-q", desk, "main");
    const other = await coreAt(laptop, "git", "lmdb");
    expect((await other.catchUp()).mode).toBe("rebuild");

    await core.update(
      "recipes",
      "recipe-8",
      { ...(await core.read("recipes", "recipe-8"))!, name: "From the desk" },
      { author },
    );
    await core.delete("recipes", "recipe-9", { author });
    /* Both sides moved on, so this is a merge, not a fast-forward. */
    await other.create("recipes", "laptop", {
      name: "From the laptop",
      date: 1_800_000_000_000,
      tags: ["soup"],
    });
    git(laptop, "pull", "-q", "--no-rebase", "--no-edit", desk, "main");
    const caught = await other.catchUp();
    expect(caught).toMatchObject({ mode: "changes", read: 2 });
    const small = await dump(other.index);
    expect(small.join("\n")).toContain("From the desk");
    await other.rebuild();
    expect(await dump(other.index)).toEqual(small);
  }, 60_000);

  it("finishes the lists after a stop between the two", async () => {
    const directory = place();
    const core = await coreAt(directory, "git", "lmdb");
    await core.create("recipes", "one", { name: "One", date: 1, tags: ["a"] });
    /* The commit landed and the process went away before the lists. */
    await core.content.transact({ message: "Then it stopped" }, (tx) =>
      tx.put("recipes", "two", { name: "Two", date: 2, tags: ["a", "b"] }),
    );
    expect((await core.list("recipes")).total).toBe(1);
    const again = await coreAt(directory, "git", "lmdb");
    expect(await again.catchUp()).toMatchObject({ mode: "changes", read: 1 });
    expect((await again.list("recipes")).total).toBe(2);
    expect(await again.aggregate("recipes", "tags")).toEqual([
      { slug: "a", label: "a", count: 2 },
      { slug: "b", label: "b", count: 1 },
    ]);
  });

  it("puts several records in one commit, or none", async () => {
    const directory = place();
    const core = await coreAt(directory, "git", "sqlite");
    await core.write({ message: "A recipe and its tag", author }, async (w) => {
      await w.create("tag-terms", "stew", { label: "Stew", date: 1 });
      await w.create("recipes", "one", {
        name: "One",
        date: 1,
        tags: ["stew"],
      });
    });
    expect(git(directory, "rev-list", "--count", "HEAD").trim()).toBe("1");
    await expect(
      core.write({ message: "Half", author }, async (w) => {
        await w.create("recipes", "two", { name: "Two", date: 2 });
        await w.create("recipes", "one", { name: "Again", date: 3 });
      }),
    ).rejects.toThrow("already exists");
    expect(await core.content.ids("recipes")).toEqual(["one"]);
    expect(git(directory, "status", "--short", "--", "recipes/data")).toBe("");
  });

  it("keeps lists right with several writers at once", async () => {
    const directory = place();
    const writers = [
      await coreAt(directory, "sqlite", "sqlite"),
      await coreAt(directory, "sqlite", "sqlite"),
      await coreAt(directory, "sqlite", "sqlite"),
    ];
    await Promise.all(
      writers.flatMap((core, w) =>
        Array.from({ length: 6 }, (_, i) =>
          core.create("recipes", `r-${w}-${i}`, {
            name: `Recipe ${w} ${i}`,
            date: w * 10 + i,
            tags: [`t${i % 2}`],
          }),
        ),
      ),
    );
    const small = await dump(writers[0].index);
    await writers[1].rebuild();
    expect(await dump(writers[2].index)).toEqual(small);
    expect((await writers[0].list("recipes")).total).toBe(18);
  }, 60_000);
});

describe("a type whose shape changes", () => {
  const plain = configOf("recipes");
  /* Version 2 splits one time into two; version 3 names the servings field. */
  const changed: CoreType[] = types.map((type) =>
    type.config === plain
      ? {
          ...type,
          schema: {
            version: 3,
            upgrade: {
              2: ({ time, ...rest }) => ({ ...rest, cookTime: time ?? 0 }),
              3: ({ serves, ...rest }) => ({
                ...rest,
                ...(serves ? { recipeYield: `${serves} servings` } : {}),
              }),
            },
          },
        }
      : type,
  );

  it("reads old records in the new shape and rewrites none", async () => {
    const directory = place();
    const before = await coreAt(directory, "git", "lmdb");
    for (const id of ["one", "two"]) {
      await before.create("recipes", id, {
        name: id,
        date: 1,
        time: 30,
        serves: 4,
      });
    }
    const head = await before.content.revision();
    const file = join(directory, "recipes/data/two/recipe.json");
    const bytes = readFileSync(file, "utf8");

    const after = await coreAt(directory, "git", "lmdb", changed);
    /* A new shape makes the lists again, by itself. */
    expect((await after.catchUp()).mode).toBe("rebuild");
    expect(await after.read("recipes", "one")).toEqual({
      name: "one",
      date: 1,
      cookTime: 30,
      recipeYield: "4 servings",
      schemaVersion: 3,
    });
    expect(await after.content.revision()).toBe(head);
    expect(readFileSync(file, "utf8")).toBe(bytes);

    /* Saving one stores that one in the new shape. */
    const one = (await after.read("recipes", "one"))!;
    await after.update("recipes", "one", { ...one, name: "One" });
    expect(await after.content.read("recipes", "one")).toMatchObject({
      name: "One",
      cookTime: 30,
      schemaVersion: 3,
    });
    expect(readFileSync(file, "utf8")).toBe(bytes);

    /* A machine still on the old code reads it, and will not save over it. */
    const old = await coreAt(directory, "git", "lmdb");
    const seen = (await old.read("recipes", "one"))!;
    await expect(old.update("recipes", "one", seen)).rejects.toThrow(
      NewerRecordError,
    );
  });
});
