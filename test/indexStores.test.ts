// @vitest-environment node
//
// What every index store promises (`IndexStore` in `packages/cms/store`), one
// set of tests run on each: LMDB, which the sites use, SQLite and memory.

import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import {
  compareKeys,
  decodeKey,
  encodeKey,
  plainKey,
} from "@discontent/cms/store/keys";
import { lmdbIndex } from "@discontent/cms/store/lmdbIndex";
import { memoryIndex } from "@discontent/cms/store/memoryIndex";
import { sqliteIndex } from "@discontent/cms/store/sqliteIndex";
import {
  IndexConflictError,
  type IndexStore,
  type Key,
} from "@discontent/cms/store/types";
import { addOne } from "./support/indexCounter";

const scratch: string[] = [];
function place(): string {
  const directory = mkdtempSync(join(tmpdir(), "index-stores-"));
  scratch.push(directory);
  return directory;
}
afterAll(async () => {
  await closeCachedEnvironments();
  for (const directory of scratch) rmSync(directory, { recursive: true });
});

const sqliteIn = (directory: string) =>
  sqliteIndex({ file: join(directory, "lists.sqlite") });

const stores: [string, () => IndexStore][] = [
  ["lmdb", () => lmdbIndex(place())],
  ["sqlite", () => sqliteIn(place())],
  ["memory", () => memoryIndex()],
];

describe.each(stores)("index store: %s", (_kind, open) => {
  let index: IndexStore;
  beforeEach(() => {
    index = open();
  });

  it("answers missing for a space nobody wrote, and makes none", async () => {
    expect(await index.has("a/index")).toBe(false);
    expect(await index.get("a/index", ["x"])).toBeUndefined();
    expect(await index.range("a/index")).toEqual([]);
    expect(await index.keys("a/index")).toEqual([]);
    expect(await index.count("a/index")).toBe(0);
    expect(await index.stamp("a/index")).toBeNull();
    expect(await index.has("a/index")).toBe(false);
  });

  it("gives every kind of key in one order, in ranges either way", async () => {
    const keys: Key[] = [
      ...[null, false, true, 0, -1, 1, 0.5, -0.5, 10, 2, 1e15, -1e15].flatMap(
        (n) => [[n], [n, "a"], [n, "b"]] as Key[],
      ),
      ...["", "a", "aa", "b", "B", "é", "z", "🍋", "a b", "a-b", "10", "9"].map(
        (s) => [s] as Key,
      ),
      ...["soup", "soup-2", "soupe"].map((s) => [1738438739783, s] as Key),
      [1, 2, 3],
      [1, 2],
      [1, -10, "x"],
    ];
    const shuffled = [...keys].sort((a, b) =>
      JSON.stringify(a) < JSON.stringify(b) ? -1 : 1,
    );
    await index.batch(
      "a/index",
      shuffled.map((key) => ({ put: key, value: { key } })),
    );
    const sorted = [...keys].sort(compareKeys).map(plainKey);
    const all = await index.range("a/index");
    expect(all.map(({ key }) => key)).toEqual(sorted);
    expect(await index.keys("a/index")).toEqual(sorted);
    expect(await index.count("a/index")).toBe(sorted.length);
    /* Everything but the keys that begin with `null`. */
    expect(await index.count("a/index", { start: false })).toBe(
      sorted.length - 3,
    );

    for (const [from, to] of [
      [3, 20],
      [0, sorted.length - 1],
      [10, 11],
    ]) {
      const range = { start: sorted[from], end: sorted[to] };
      const expected = sorted.slice(from, to);
      const backwards = [...expected].reverse();
      const keysOf = async (options: object) => {
        const found = await index.keys("a/index", { ...range, ...options });
        const entries = await index.range("a/index", { ...range, ...options });
        expect(entries.map(({ key }) => key)).toEqual(found);
        return found;
      };
      expect(await keysOf({})).toEqual(expected);
      expect(await keysOf({ reverse: true })).toEqual(backwards);
      expect(await keysOf({ offset: 2, limit: 3 })).toEqual(
        expected.slice(2, 5),
      );
      expect(await keysOf({ reverse: true, offset: 1, limit: 2 })).toEqual(
        backwards.slice(1, 3),
      );
      expect(await index.count("a/index", range)).toBe(expected.length);
    }
    const last = { start: sorted.at(-1)! };
    expect(await index.keys("a/index", last)).toHaveLength(1);
    expect(await index.keys("a/index", { ...last, reverse: true })).toEqual([
      sorted.at(-1),
    ]);
  });

  it("files an item with no date under null, as LMDB always has", async () => {
    const undated = [undefined, "soup"] as unknown as Key;
    await index.batch("a/index", [{ put: undated, value: 1 }]);
    expect(await index.keys("a/index")).toEqual([[null, "soup"]]);
    expect(await index.keys("a/index", { start: false })).toEqual([]);
    expect(await index.get("a/index", undated)).toBe(1);
  });

  it("lands a batch whole or not at all", async () => {
    await index.batch("a/index", [{ put: ["a"], value: 1 }]);
    const stamp = await index.stamp("a/index");
    const broken = {
      get value(): never {
        throw new Error("unreadable");
      },
    };
    await expect(
      index.batch("a/index", [
        { put: ["b"], value: 2 },
        { remove: ["a"] },
        { put: ["c"], value: broken },
      ]),
    ).rejects.toThrow("unreadable");
    expect(await index.range("a/index")).toEqual([{ key: "a", value: 1 }]);
    expect(await index.stamp("a/index")).toBe(stamp);
  });

  it("clears and removes ranges in the same step", async () => {
    await index.batch("a/index", [
      { put: [1, "a"], value: "a" },
      { put: [1, "b"], value: "b" },
      { put: [2, "c"], value: "c" },
    ]);
    await index.batch("a/index", [
      { removeRange: { start: [1], end: [2] } },
      { put: [1, "d"], value: "d" },
    ]);
    expect((await index.range("a/index")).map(({ value }) => value)).toEqual([
      "d",
      "c",
    ]);
    await index.batch("a/index", [{ put: ["only"], value: 0 }], {
      clear: true,
    });
    expect(await index.range("a/index")).toEqual([{ key: "only", value: 0 }]);
  });

  it("refuses a batch made over an older state", async () => {
    await index.batch("a/index", [{ put: ["n"], value: 0 }], { expect: null });
    await expect(
      index.batch("a/index", [{ put: ["n"], value: 9 }], { expect: null }),
    ).rejects.toThrow(IndexConflictError);
    const stamp = await index.stamp("a/index");
    const results = await Promise.allSettled(
      [1, 2, 3, 4].map((value) =>
        index.batch("a/index", [{ put: ["n"], value }], { expect: stamp }),
      ),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await index.stamp("a/index")).not.toBe(stamp);
  });

  it("loses nothing when several updates meet", async () => {
    await Promise.all(Array.from({ length: 12 }, () => addOne(index)));
    expect(await index.get("counts", ["n"])).toBe(12);
  });

  it("keeps spaces apart", async () => {
    await index.batch("a/index", [{ put: ["x"], value: 1 }]);
    await index.batch("a/pagination/by-date", [{ put: ["x"], value: 2 }]);
    await index.batch("a/index", [], { clear: true });
    expect(await index.get("a/pagination/by-date", ["x"])).toBe(2);
    expect(await index.count("a/index")).toBe(0);
  });
});

describe("LMDB", () => {
  it("orders keys as `encodeKey` says, over many of them", async () => {
    const index = lmdbIndex(place());
    let seed = 7;
    const random = (n: number) =>
      (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    const part = () =>
      [
        () => null,
        () => random(2) === 0,
        () => random(2000) - 1000,
        () => (random(2000) - 1000) / 7,
        () => 1.7e12 + random(1_000_000),
        () =>
          Array.from({ length: random(6) }, () =>
            "ab-é z1🍋".at(random(8)),
          ).join(""),
      ][random(6)]();
    const keys = new Map<string, Key>();
    for (let i = 0; i < 3000; i++) {
      const key = Array.from({ length: 1 + random(3) }, part) as Key;
      keys.set(Buffer.from(encodeKey(key)).toString("hex"), key);
      expect(decodeKey(encodeKey(key))).toEqual(plainKey(key));
    }
    await index.batch(
      "fuzz",
      [...keys.values()].map((key) => ({ put: key, value: 0 })),
    );
    expect(await index.keys("fuzz")).toEqual(
      [...keys.values()].sort(compareKeys).map(plainKey),
    );
  });
});

it("reads any key back from its bytes", () => {
  for (const key of [
    "\u0000\u0001\u0002\u0000",
    "\ufeffmark",
    Infinity,
    -Infinity,
    Number.MIN_VALUE,
    -Number.MAX_VALUE,
    ["", "\u0001", null, true],
    [],
  ] as Key[]) {
    expect(decodeKey(encodeKey(key))).toEqual(key);
  }
});

describe.each([
  ["lmdb", lmdbIndex],
  ["sqlite", sqliteIn],
] as const)("%s among several processes", (kind, open) => {
  it("loses no update", async () => {
    const directory = place();
    const writer = () =>
      new Promise<number | null>((done) => {
        spawn(
          process.execPath,
          [
            "--import",
            resolve(
              "websites/recipe-website/editor/node_modules/tsx/dist/loader.mjs",
            ),
            resolve("test/support/indexWriter.ts"),
            kind,
            directory,
            "40",
          ],
          { stdio: ["ignore", "inherit", "inherit"] },
        ).on("exit", done);
      });
    const index = open(directory);
    const others = [writer(), writer(), writer()];
    for (let i = 0; i < 40; i++) await addOne(index);
    expect(await Promise.all(others)).toEqual([0, 0, 0]);
    expect(await index.get("counts", ["n"])).toBe(160);
  }, 60_000);
});

describe("SQLite", () => {
  it("makes no file by reading, and notices one taken away or put back", async () => {
    const directory = place();
    const file = join(directory, "lists.sqlite");
    const index = sqliteIndex({ file });
    expect(await index.range("a/index")).toEqual([]);
    expect(existsSync(file)).toBe(false);

    await index.batch("a/index", [{ put: ["n"], value: 1 }]);
    const first = await index.stamp("a/index");
    const kept = join(place(), "kept");
    /* As an app that is not running would be copied: every file of it. */
    cpSync(directory, kept, { recursive: true });
    await index.batch("a/index", [{ put: ["n"], value: 2 }]);
    rmSync(directory, { recursive: true });
    expect(await index.has("a/index")).toBe(false);
    expect(existsSync(file)).toBe(false);

    cpSync(kept, directory, { recursive: true });
    expect(await index.get("a/index", ["n"])).toBe(1);
    expect(await index.stamp("a/index")).toBe(first);
    await index.batch("a/index", [{ put: ["n"], value: 3 }]);
    expect(await index.get("a/index", ["n"])).toBe(3);
  });
});
