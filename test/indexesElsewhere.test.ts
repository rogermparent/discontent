// @vitest-environment node
//
// The engine with its lists somewhere other than LMDB (`setIndexStore`). The
// recipe site's own content types, untouched, go through the same history of
// saves with the lists in LMDB, SQLite and memory: the files and commits have to
// come out the same, and so does every entry of every list, tag and count.

import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { readContentIndex } from "@discontent/cms/content/readContentIndex";
import { rebuildIndex } from "@discontent/cms/content/rebuildIndex";
import { readContentStamps } from "@discontent/cms/lmdb/contentStamp";
import { findEnvironments } from "@discontent/cms/lmdb/dumpEnvironments";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import { readAfter, readHead } from "@discontent/cms/pagination/readPage";
import { setIndexStore } from "@discontent/cms/store/indexes";
import { memoryIndex } from "@discontent/cms/store/memoryIndex";
import { sqliteIndex } from "@discontent/cms/store/sqliteIndex";
import type { IndexStore } from "@discontent/cms/store/types";
import { recipeHistory, recipeTypes } from "./support/recipeHistory";
import { lists, save } from "./support/siteState";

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
afterEach(() => setIndexStore());
afterAll(async () => {
  await closeCachedEnvironments();
  for (const directory of scratch) rmSync(directory, { recursive: true });
});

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

const inSqlite = (directory: string) =>
  sqliteIndex({ file: join(directory, ".git", "lists.sqlite") });
const elsewhere: [string, (directory: string) => IndexStore][] = [
  ["memory", () => memoryIndex()],
  ["sqlite", inSqlite],
];

describe("the engine with its lists elsewhere", () => {
  let lmdbDirectory: string;
  let inLmdb: Awaited<ReturnType<typeof run>>;
  beforeAll(async () => {
    lmdbDirectory = place();
    inLmdb = await run(lmdbDirectory);
  }, 60_000);

  it.each(elsewhere)(
    "saves, lists and reports as in LMDB: %s",
    async (_, open) => {
      const directory = place();
      setIndexStore(open);
      const there = await run(directory);

      expect(inLmdb.lists.length).toBeGreaterThan(60);
      expect(there).toEqual(inLmdb);
      /* Not one LMDB file: nothing went round the adapter. */
      expect(await findEnvironments(directory)).toEqual([]);
    },
    60_000,
  );

  it.each(elsewhere)(
    "makes the lists again from the files alone: %s",
    async (_, open) => {
      setIndexStore(open);
      expect(await lists(lmdbDirectory)).toEqual([]);
      for (const config of recipeTypes) {
        await rebuildIndex({
          config,
          contentDirectory: lmdbDirectory,
          cascadeDependents: false,
        });
      }
      expect(await lists(lmdbDirectory)).toEqual(inLmdb.lists);
    },
    60_000,
  );

  it("moves the content stamp of the types a save touched", async () => {
    const directory = place();
    setIndexStore(() => memoryIndex());
    const stamps = () => readContentStamps(recipeTypes, directory);
    const before = await stamps();
    const [term] = recipeHistory(0);
    await save(directory, term);
    const after = await stamps();
    expect(after["tag-terms"]).not.toBe(before["tag-terms"]);
    expect(after.groups).toBe(before.groups);
  });
});
