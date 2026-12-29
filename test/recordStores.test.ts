// @vitest-environment node
//
// What every record store promises (`RecordStore` in `packages/cms/store`),
// and moving a site's records from one to another.

import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { copyContent, fileRecords } from "@discontent/cms/store/copyContent";
import { recordsIn } from "@discontent/cms/store/sqlite";
import { RecordsConflictError } from "@discontent/cms/store/types";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import { recipeTypes } from "./support/recipeHistory";
import { author, makeSite } from "./support/wholeSaves";

const scratch: string[] = [];
function place(): string {
  const directory = mkdtempSync(join(tmpdir(), "record-stores-"));
  scratch.push(directory);
  return directory;
}
afterAll(async () => {
  await closeCachedEnvironments();
  for (const directory of scratch) rmSync(directory, { recursive: true });
});

describe("record store: sqlite", () => {
  let directory: string;
  let store: ReturnType<typeof recordsIn>;
  beforeEach(() => {
    directory = place();
    store = recordsIn(directory);
  });
  const put = (id: string, data: string | null) => ({
    space: "notes/data",
    id,
    data,
  });

  it("answers missing before anything is written, and makes nothing", async () => {
    expect(await store.revision()).toBeNull();
    expect(await store.read("notes/data", "a")).toBeUndefined();
    expect(await store.ids("notes/data")).toEqual([]);
    expect(await store.versions("notes/data", "a")).toEqual([]);
    expect(readdirSync(directory)).toEqual([]);
  });

  it("gives a record back as the text it was given", async () => {
    const odd = '{"z":1,"a":[1e21,-0.5,"é🍋\\u0000 \\"x\\""],"10":null}';
    await store.apply([put("b", odd), put("a", "{}")], { message: "Two" });
    expect(await store.read("notes/data", "b")).toBe(odd);
    expect(await store.ids("notes/data")).toEqual(["a", "b"]);
    expect(await store.ids("notes")).toEqual([]);
  });

  it("makes a revision of what changed, and none of what did not", async () => {
    const one = await store.apply([put("a", "1"), put("b", "1")], {
      message: "One",
      author,
    });
    expect(await store.apply([put("a", "1")], { message: "Same" })).toBe(one);
    expect(await store.apply([put("no", null)], { message: "None" })).toBe(one);
    const two = await store.apply([put("a", "2"), put("b", "1")], {
      message: "Two",
      author: { ...author, at: 5 },
    });
    expect(two).not.toBe(one);
    expect(await store.revision()).toBe(two);
    await store.apply([put("a", null)], { message: "Three" });
    expect(await store.read("notes/data", "a")).toBeUndefined();

    const versions = await store.versions("notes/data", "a");
    expect(versions.map(({ message, data }) => [message, data])).toEqual([
      ["Three", null],
      ["Two", "2"],
      ["One", "1"],
    ]);
    expect(versions[0].author).toBeNull();
    expect(versions[1]).toMatchObject({ revision: two, author, at: 5 });
    expect(await store.versions("notes/data", "b")).toHaveLength(1);
  });

  it("refuses changes made over an older revision, whole", async () => {
    const expecting = (expect: string | null) => ({ message: "Save", expect });
    const one = await store.apply([put("a", "1")], expecting(null));
    await expect(store.apply([put("a", "9")], expecting(null))).rejects.toThrow(
      RecordsConflictError,
    );
    const results = await Promise.allSettled(
      [1, 2, 3, 4].map((n) =>
        store.apply([put("n", String(n)), put(`n${n}`, "1")], expecting(one)),
      ),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await store.ids("notes/data")).toHaveLength(3);
  });

  it("leaves nothing of an apply that fails", async () => {
    await store.apply([put("a", "1")], { message: "One" });
    const broken = put("c", undefined as unknown as string);
    await expect(
      store.apply([put("a", "2"), put("b", "1"), broken], { message: "Two" }),
    ).rejects.toThrow();
    expect(await store.read("notes/data", "a")).toBe("1");
    expect(await store.ids("notes/data")).toEqual(["a"]);
    expect(await store.versions("notes/data", "a")).toHaveLength(1);
  });

  it("notices its file taken away, and another put there", async () => {
    await store.apply([put("a", "1")], { message: "One" });
    const other = recordsIn(place());
    await other.apply([put("other", "1")], { message: "Other" });
    rmSync(directory, { recursive: true });
    expect(await store.ids("notes/data")).toEqual([]);
    cpSync(scratch.at(-1)!, directory, { recursive: true });
    expect(await store.ids("notes/data")).toEqual(["other"]);
  });
});

describe("copyContent", () => {
  const files = (directory: string) =>
    readdirSync(directory, { recursive: true, encoding: "utf8" })
      .filter((path) => path.endsWith(".json") && !path.startsWith("."))
      .sort()
      .map((path) => [path, readFileSync(join(directory, path), "utf8")]);

  it("moves a site to SQLite and back, byte for byte", async () => {
    const site = place();
    await makeSite(site);
    const to = recordsIn(place());
    const types = recipeTypes;
    const there = await copyContent({
      /* As `CONTENT_DIRECTORY` may give it. */
      from: fileRecords(relative("", site), types),
      to,
      types,
    });
    expect(there.records).toBe(files(site).length);
    expect(there.records).toBeGreaterThan(15);
    expect(await to.revision()).toBe("1");

    const back = place();
    const git = (...args: string[]) =>
      spawnSync("git", args, { cwd: back, encoding: "utf8" }).stdout.trim();
    git("init", "-q", "-b", "main");
    git("config", "user.name", "Test Curator");
    git("config", "user.email", "curator@test.local");
    git("config", "commit.gpgsign", "false");
    await copyContent({
      from: to,
      to: fileRecords(back, types),
      types,
      author,
    });
    expect(files(back)).toEqual(files(site));
    expect(git("log", "--format=%s by %an")).toBe(
      `Copy ${there.records} records from sqlite by Ann`,
    );
    expect(git("status", "--porcelain")).toBe("");
  });

  it("copies nothing over records that are there, or from ones it can't read", async () => {
    const site = place();
    await makeSite(site);
    const directory = place();
    const to = recordsIn(directory);
    const copy = () =>
      copyContent({
        from: fileRecords(site, recipeTypes),
        to,
        types: recipeTypes,
      });
    const file = join(site, "recipes/data/recipe-2/recipe.json");
    const good = readFileSync(file);
    writeFileSync(file, "{ half");
    await expect(copy()).rejects.toThrow();
    expect(existsSync(join(directory, "content.sqlite"))).toBe(false);

    writeFileSync(file, good);
    /* A folder with no record in it is no record. */
    mkdirSync(join(site, "recipes/data/empty"));
    await copy();
    expect(await to.ids("recipes/data")).not.toContain("empty");
    await expect(copy()).rejects.toThrow(/already; nothing copied/);
  });
});
