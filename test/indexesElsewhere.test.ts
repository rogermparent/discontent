// @vitest-environment node
//
// The engine with its lists somewhere other than LMDB (`useIndexes`). The
// recipe site's own content types, untouched, go through the same history of
// saves with the lists in LMDB and in memory: the files and commits have to
// come out the same, and so does every entry of every list, tag and count.

import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createContent } from "@discontent/cms/content/createContent";
import { deleteContent } from "@discontent/cms/content/deleteContent";
import { readContentFromFilesystem } from "@discontent/cms/content/filesystem";
import { readContentIndex } from "@discontent/cms/content/readContentIndex";
import { rebuildIndex } from "@discontent/cms/content/rebuildIndex";
import { updateContent } from "@discontent/cms/content/updateContent";
import {
  readContentStamps,
  typeSpaces,
} from "@discontent/cms/lmdb/contentStamp";
import { findEnvironments } from "@discontent/cms/lmdb/dumpEnvironments";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import { readAfter, readHead } from "@discontent/cms/pagination/readPage";
import { indexesOf, useIndexes } from "@discontent/cms/store/indexes";
import { memoryIndex } from "@discontent/cms/store/memoryIndex";
import { recipeHistory, recipeTypes, type Step } from "./support/recipeHistory";

const author = { name: "Ann", email: "ann@test.local" };
const recipes = recipeTypes.find((type) => type.contentType === "recipes")!;

const scratch: string[] = [];
function git(cwd: string, ...args: string[]): string {
  const { status, stdout, stderr } = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
  });
  if (status !== 0) throw new Error(`git ${args.join(" ")}: ${stderr}`);
  return stdout.trim();
}
function place(): string {
  const directory = mkdtempSync(join(tmpdir(), "indexes-elsewhere-"));
  scratch.push(directory);
  git(directory, "init", "-q", "-b", "main");
  git(directory, "config", "user.name", "Test Curator");
  git(directory, "config", "user.email", "curator@test.local");
  git(directory, "config", "commit.gpgsign", "false");
  return directory;
}
afterEach(() => useIndexes());
afterAll(async () => {
  await closeCachedEnvironments();
  for (const directory of scratch) rmSync(directory, { recursive: true });
});

async function save(contentDirectory: string, step: Step) {
  const config = recipeTypes.find((type) => type.contentType === step.type)!;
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

/** Every entry of every list, tag and count, without the write times. */
async function lists(contentDirectory: string): Promise<string[]> {
  const index = indexesOf(contentDirectory);
  const lines: string[] = [];
  for (const space of recipeTypes.flatMap(typeSpaces)) {
    for (const { key, value } of await index.range(space)) {
      lines.push(
        `${space} ${JSON.stringify(key)} ${JSON.stringify(sorted(value))}`,
      );
    }
  }
  return lines;
}
function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([name, entry]) => name !== "updatedAt" && entry !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([name, entry]) => [name, sorted(entry)]),
  );
}

async function run(contentDirectory: string) {
  const told: string[] = [];
  for (const step of recipeHistory(10)) {
    const { pagination, aggregates, dependents } = await save(
      contentDirectory,
      step,
    );
    told.push(JSON.stringify({ pagination, aggregates, dependents }));
  }
  const paginationConfig = recipes.paginationIndexes![0];
  const read = { config: recipes, paginationConfig, contentDirectory };
  const head = await readHead(read);
  const after = await readAfter({
    ...read,
    after: head.nextCursor ?? undefined,
  });
  return {
    told,
    tree: git(contentDirectory, "rev-parse", "HEAD^{tree}"),
    commits: Number(git(contentDirectory, "rev-list", "--count", "HEAD")),
    lists: await lists(contentDirectory),
    read: [head, after].map(({ version: _version, ...page }) => page),
    index: await readContentIndex({
      config: recipes,
      contentDirectory,
      limit: 5,
      offset: 2,
    }),
  };
}

describe("the engine with its lists elsewhere", () => {
  let lmdbDirectory: string;
  let inLmdb: Awaited<ReturnType<typeof run>>;
  beforeAll(async () => {
    lmdbDirectory = place();
    inLmdb = await run(lmdbDirectory);
  }, 60_000);

  it("saves, lists and reports the same in memory as in LMDB", async () => {
    const directory = place();
    useIndexes(() => memoryIndex());
    const inMemory = await run(directory);

    expect(inLmdb.lists.length).toBeGreaterThan(60);
    expect(inMemory).toEqual(inLmdb);
    /* Not one LMDB file: nothing went round the adapter. */
    expect(await findEnvironments(directory)).toEqual([]);
  }, 60_000);

  it("makes the lists again from the files alone", async () => {
    useIndexes(() => memoryIndex());
    expect(await lists(lmdbDirectory)).toEqual([]);
    for (const config of recipeTypes) {
      await rebuildIndex({
        config,
        contentDirectory: lmdbDirectory,
        cascadeDependents: false,
      });
    }
    expect(await lists(lmdbDirectory)).toEqual(inLmdb.lists);
  }, 60_000);

  it("moves the content stamp of the types a save touched", async () => {
    const directory = place();
    useIndexes(() => memoryIndex());
    const stamps = () => readContentStamps(recipeTypes, directory);
    const before = await stamps();
    const [term] = recipeHistory(0);
    await save(directory, term);
    const after = await stamps();
    expect(after["tag-terms"]).not.toBe(before["tag-terms"]);
    expect(after.groups).toBe(before.groups);
  });
});
