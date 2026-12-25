// @vitest-environment node
//
// The flexible core's contract (`packages/cms/store`, a proof): one set of
// tests, run on every content store and every index. `docs/flexible-core.md`
// says what each promise is for.

import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import { compareKeys, encodeKey, plainKey } from "@discontent/cms/store/keys";
import {
  IndexConflictError,
  type ContentStore,
  type IndexKey,
  type IndexStore,
} from "@discontent/cms/store/types";
import {
  POSTGRES,
  git,
  initRepository,
  openContent,
  openIndex,
  type ContentKind,
  type IndexKind,
} from "./support/coreStores";

const scratch: string[] = [];
function place(): string {
  const directory = mkdtempSync(join(tmpdir(), "core-stores-"));
  scratch.push(directory);
  initRepository(directory);
  return directory;
}
afterAll(async () => {
  await closeCachedEnvironments();
  for (const directory of scratch) rmSync(directory, { recursive: true });
});

const contents: ContentKind[] = ["git", "sqlite"];
const indexes: IndexKind[] = ["lmdb", "sqlite", "memory"];
if (POSTGRES) {
  contents.push("postgres");
  indexes.push("postgres");
}

describe.each(contents)("content store: %s", (kind) => {
  let directory: string;
  let store: ContentStore;
  const put = (id: string, data: Record<string, unknown>) =>
    store.transact({ message: `Put ${id}` }, (tx) => tx.put("notes", id, data));

  beforeEach(async () => {
    directory = place();
    store = await openContent(kind, directory);
  });
  afterEach(() => store.close());

  it("starts empty", async () => {
    expect(await store.revision()).toBeNull();
    expect(await store.ids("notes")).toEqual([]);
    expect(await store.read("notes", "one")).toBeUndefined();
  });

  it("makes one revision of one write, whatever it holds", async () => {
    const first = await put("one", { title: "One" });
    expect(first.from).toBeNull();
    expect(first.changes).toEqual([
      { collection: "notes", id: "one", kind: "put" },
    ]);
    const second = await store.transact(
      { message: "Several", author: { name: "Ann", email: "ann@test.local" } },
      async (tx) => {
        await tx.put("notes", "two", { title: "Two" });
        await tx.put("tags", "soup", { label: "Soup" });
        /* Its own writes are there to read; nobody else sees them. */
        expect(await tx.ids("notes")).toEqual(["one", "two"]);
        expect(await tx.read("tags", "soup")).toEqual({ label: "Soup" });
        return "done";
      },
    );
    expect(second.value).toBe("done");
    expect(second.from).toBe(first.revision);
    expect(second.changes).toHaveLength(2);
    expect(await store.revision()).toBe(second.revision);
    const [latest, ...older] = await store.history("notes", "two");
    expect(latest).toMatchObject({ message: "Several", author: "Ann" });
    expect(older).toEqual([]);
  });

  it("makes no revision when nothing changed", async () => {
    const { revision } = await put("one", { title: "One" });
    const again = await put("one", { title: "One" });
    expect(again).toMatchObject({ from: revision, revision, changes: [] });
    const none = await store.transact({ message: "Look" }, (tx) =>
      tx.read("notes", "one"),
    );
    expect(none.revision).toBe(revision);
  });

  it("takes back a write that throws", async () => {
    await put("one", { title: "One" });
    await put("two", { title: "Two" });
    const before = await store.revision();
    await expect(
      store.transact({ message: "Fails" }, async (tx) => {
        await tx.put("notes", "one", { title: "Changed" });
        await tx.put("notes", "three", { title: "New" });
        await tx.move("notes", "two", "moved");
        await tx.delete("notes", "one");
        throw new Error("no");
      }),
    ).rejects.toThrow("no");
    expect(await store.revision()).toBe(before);
    expect(await store.ids("notes")).toEqual(["one", "two"]);
    expect(await store.read("notes", "one")).toEqual({ title: "One" });
    if (kind === "git") expect(git(directory, "status", "--short")).toBe("");
  });

  it("takes back a write whose process was killed half way", async () => {
    await put("one", { title: "One" });
    await put("two", { title: "Two" });
    await put("three", { title: "Three" });
    const before = await store.revision();
    const child = worker("hang", kind, directory);
    await child.saidHalfWay;
    child.process.kill("SIGKILL");
    await child.exited;

    const next = await put("four", { title: "Four" });
    expect(next.from).toBe(before);
    expect(next.changes).toEqual([
      { collection: "notes", id: "four", kind: "put" },
    ]);
    expect(await store.ids("notes")).toEqual(["four", "one", "three", "two"]);
    expect(await store.read("notes", "one")).toEqual({ title: "One" });
    expect(await store.read("notes", "two")).toEqual({ title: "Two" });
    if (kind === "git") expect(git(directory, "status", "--short")).toBe("");
  }, 60_000);

  it("loses no write among several processes", async () => {
    await put("counter", { n: 0 });
    const children = [1, 2, 3].map(() => worker("add", kind, directory, 8));
    await Promise.all(
      Array.from({ length: 8 }, () =>
        store.transact({ message: "Add one (here)" }, async (tx) => {
          const { n } = (await tx.read("notes", "counter")) as { n: number };
          await tx.put("notes", "counter", { n: n + 1 });
        }),
      ),
    );
    for (const child of children) expect(await child.exited).toBe(0);
    expect(await store.read("notes", "counter")).toEqual({ n: 32 });
    expect(await store.history("notes", "counter")).toHaveLength(33);
  }, 90_000);

  it("says what changed since a revision, or that it cannot", async () => {
    const first = await put("one", { title: "One" });
    await put("two", { title: "Two" });
    await store.transact({ message: "Tidy" }, async (tx) => {
      await tx.delete("notes", "one");
      await tx.move("notes", "two", "second");
      await tx.put("notes", "three", { title: "Three" });
    });
    const changes = await store.changesSince(first.revision!);
    expect(
      changes!.map(({ id, kind: what }) => `${what} ${id}`).sort(),
    ).toEqual(
      expect.arrayContaining(["delete one", "put second", "put three"]),
    );
    /* "two" came and went: naming it (as gone) is right, missing "one" is not. */
    expect(
      changes!.some(({ id, kind: k }) => id === "two" && k === "put"),
    ).toBe(false);
    expect(await store.changesSince((await store.revision())!)).toEqual([]);
    expect(await store.changesSince("f".repeat(40))).toBeNull();
  });

  it("reads any earlier version", async () => {
    const first = await put("one", { title: "One" });
    const second = await put("one", { title: "Better" });
    await store.transact({ message: "Gone" }, (tx) =>
      tx.delete("notes", "one"),
    );
    expect(await store.readAt(first.revision!, "notes", "one")).toEqual({
      title: "One",
    });
    expect(await store.readAt(second.revision!, "notes", "one")).toEqual({
      title: "Better",
    });
    expect(
      await store.readAt((await store.revision())!, "notes", "one"),
    ).toBeUndefined();
    expect(await store.history("notes", "one")).toHaveLength(3);
  });

  it("keeps a record exactly, field order included", async () => {
    const data = {
      zebra: 1,
      apple: { b: [1, null, "é 🍋"], a: false },
      "10": "ten",
      text: 'line\nline\u2028 "quoted"',
      big: 1798167137200,
      small: 0.1,
    };
    await put("one", data);
    expect(JSON.stringify(await store.read("notes", "one"))).toBe(
      JSON.stringify(data),
    );
  });
});

describe.each(indexes)("index: %s", (kind) => {
  let directory: string;
  let index: IndexStore;
  beforeEach(async () => {
    directory = place();
    index = await openIndex(kind, directory);
  });
  afterEach(() => index.close());

  it("answers missing for a space nobody wrote, and makes none", async () => {
    expect(await index.has("a/index")).toBe(false);
    expect(await index.get("a/index", ["x"])).toBeUndefined();
    expect(await index.range("a/index")).toEqual([]);
    expect(await index.count("a/index")).toBe(0);
    expect(await index.stamp("a/index")).toBeNull();
    expect(await index.has("a/index")).toBe(false);
  });

  it("gives every kind of key in one order, in ranges either way", async () => {
    const keys: IndexKey[] = [
      ...[null, false, true, 0, -1, 1, 0.5, -0.5, 10, 2, 1e15, -1e15].flatMap(
        (n) => [[n], [n, "a"], [n, "b"]] as IndexKey[],
      ),
      ...["", "a", "aa", "b", "B", "é", "z", "🍋", "a b", "a-b", "10", "9"].map(
        (s) => [s] as IndexKey,
      ),
      ...["soup", "soup-2", "soupe"].map((s) => [1738438739783, s] as IndexKey),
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
    expect(await index.count("a/index")).toBe(sorted.length);

    for (const [from, to] of [
      [3, 20],
      [0, sorted.length - 1],
      [10, 11],
    ]) {
      const range = { start: sorted[from], end: sorted[to] };
      const expected = sorted.slice(from, to);
      const keysOf = async (options: object) =>
        (await index.range("a/index", { ...range, ...options })).map(
          ({ key }) => key,
        );
      expect(await keysOf({})).toEqual(expected);
      expect(await keysOf({ reverse: true })).toEqual([...expected].reverse());
      expect(await keysOf({ offset: 2, limit: 3 })).toEqual(
        expected.slice(2, 5),
      );
      expect(await keysOf({ reverse: true, offset: 1, limit: 2 })).toEqual(
        [...expected].reverse().slice(1, 3),
      );
    }
    const last = { start: sorted.at(-1)! };
    expect(await index.range("a/index", last)).toHaveLength(1);
    expect(
      await index.range("a/index", { ...last, reverse: true }),
    ).toHaveLength(1);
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

  it("keeps spaces apart", async () => {
    await index.batch("a/index", [{ put: ["x"], value: 1 }]);
    await index.batch("a/pagination/by-date", [{ put: ["x"], value: 2 }]);
    await index.batch("a/index", [], { clear: true });
    expect(await index.get("a/pagination/by-date", ["x"])).toBe(2);
    expect(await index.count("a/index")).toBe(0);
  });

  it("runs one exclusive piece of work at a time", async () => {
    const seen: string[] = [];
    const other = kind === "memory" ? index : await openIndex(kind, directory);
    await Promise.all(
      [index, other, index].map((on, i) =>
        on.exclusive(async () => {
          seen.push(`in ${i}`);
          await new Promise((done) => setTimeout(done, 20));
          seen.push(`out ${i}`);
        }),
      ),
    );
    for (let i = 0; i < seen.length; i += 2) {
      expect(seen[i].replace("in", "out")).toBe(seen[i + 1]);
    }
    if (other !== index) await other.close();
  });
});

it("orders keys as LMDB does, over many of them", async () => {
  const index = await openIndex("lmdb", place());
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
        Array.from({ length: random(6) }, () => "ab-é z1🍋".at(random(8))).join(
          "",
        ),
    ][random(6)]();
  const keys = new Map<string, IndexKey>();
  for (let i = 0; i < 3000; i++) {
    const key = Array.from({ length: 1 + random(3) }, part) as IndexKey;
    keys.set(Buffer.from(encodeKey(key)).toString("hex"), key);
  }
  await index.batch(
    "fuzz",
    [...keys.values()].map((key) => ({ put: key, value: 0 })),
  );
  expect((await index.range("fuzz")).map(({ key }) => key)).toEqual(
    [...keys.values()].sort(compareKeys).map(plainKey),
  );
});

/* ---------------------------------------------------------- the children */

const tsx = resolve("websites/recipe-website/editor/node_modules/.bin/tsx");

function worker(
  job: "add" | "hang",
  kind: ContentKind,
  directory: string,
  times = 1,
) {
  const child = spawn(
    process.execPath,
    /* Not through `tsx`'s own launcher: a kill has to reach the writer. */
    [
      "--import",
      resolve(tsx, "../../tsx/dist/loader.mjs"),
      resolve("test/support/coreWorker.ts"),
      job,
      kind,
      directory,
      String(times),
    ],
    { stdio: ["ignore", "pipe", "inherit"] },
  );
  return {
    process: child,
    saidHalfWay: new Promise<void>((done) =>
      child.stdout.once("data", () => done()),
    ),
    exited: new Promise<number | null>((done) => child.once("exit", done)),
  };
}
