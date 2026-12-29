import { spawnSync } from "node:child_process";
import {
  fstatSync,
  mkdtempSync,
  openSync,
  readSync,
  rmSync,
  writeSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  closeCachedEnvironments,
  openCachedEnvironment,
} from "@discontent/cms/lmdb/environmentCache";
import {
  mendAfterOpening,
  snapshotId,
} from "@discontent/cms/lmdb/writeCounter";
import { lmdbIndex } from "@discontent/cms/store/lmdbIndex";

/*
 * A process opening an LMDB environment can put the count of writes in the lock
 * file back to what it was a moment ago, past a write another process just
 * committed (see `writeCounter.ts`). The moment is microseconds long, so these
 * tests put the count back themselves, exactly as that opening does.
 */
const places: string[] = [];
function place(): string {
  const directory = mkdtempSync(join(tmpdir(), "write-counter-"));
  places.push(directory);
  return directory;
}

afterEach(async () => {
  await closeCachedEnvironments();
  for (const directory of places.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

const COUNTER = 8;

/** Kept open: closing the lock file would drop LMDB's own lock on it. */
function lockFileOf(directory: string) {
  const file = openSync(join(directory, "counts/lock.mdb"), "r+");
  expect(fstatSync(file).isFile()).toBe(true);
  const count = Buffer.alloc(8);
  return {
    read() {
      readSync(file, count, 0, 8, COUNTER);
      return Number(count.readBigUInt64LE());
    },
    putBack(writes: number) {
      const before = this.read();
      count.writeBigUInt64LE(BigInt(before - writes));
      writeSync(file, count, 0, 8, COUNTER);
    },
  };
}

const TSX = resolve(
  "websites/recipe-website/editor/node_modules/tsx/dist/loader.mjs",
);

/** Another process adding to the same index: see `test/support/indexFiller.ts`. */
function fillElsewhere(directory: string, ...args: string[]): string {
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [
      "--import",
      TSX,
      resolve("test/support/indexFiller.ts"),
      directory,
      ...args,
    ],
    { encoding: "utf8" },
  );
  expect(stderr).toBe("");
  expect(status).toBe(0);
  return stdout.trim();
}

describe("the count of writes LMDB shares between processes", () => {
  it("keeps a write another program's opening put out of sight", async () => {
    const directory = place();
    const index = lmdbIndex(directory);
    for (const name of ["a", "b", "c"]) {
      await index.batch("counts", [{ put: [name], value: name }]);
    }
    const lock = lockFileOf(directory);
    expect(lock.read()).toBe(3);
    lock.putBack(1);

    await index.batch("counts", [{ put: ["d"], value: "d" }]);

    expect(lock.read()).toBe(4);
    expect(await index.keys("counts")).toEqual(["a", "b", "c", "d"]);
  });

  it("refuses an update made from the state before that write", async () => {
    const directory = place();
    const index = lmdbIndex(directory);
    await index.batch("counts", [{ put: ["n"], value: 1 }]);
    await index.batch("counts", [{ put: ["n"], value: 2 }]);
    lockFileOf(directory).putBack(1);
    const stamp = await index.stamp("counts");
    expect(await index.get("counts", ["n"])).toBe(1);

    await expect(
      index.batch("counts", [{ put: ["n"], value: 2 }], { expect: stamp }),
    ).rejects.toMatchObject({ name: "IndexConflictError" });

    expect(await index.get("counts", ["n"])).toBe(2);
  });

  it("is put right by the program that opened", async () => {
    const directory = place();
    const index = lmdbIndex(directory);
    await index.batch("counts", [{ put: ["n"], value: 1 }]);
    await index.batch("counts", [{ put: ["n"], value: 2 }]);
    const lock = lockFileOf(directory);
    const path = join(directory, "counts");
    const db = openCachedEnvironment(path);
    lock.putBack(1);
    expect(snapshotId(db)).toBe(1);

    mendAfterOpening(path, db);

    expect(lock.read()).toBe(2);
    expect(await index.get("counts", ["n"])).toBe(2);
  });

  it("writes over no page the missed write used", async () => {
    const directory = place();
    const index = lmdbIndex(directory);
    const fill = (from: number, length = 200) =>
      index.batch(
        "counts",
        Array.from({ length }, (_, i) => ({
          put: ["here", from + i],
          value: "x".repeat(300),
        })),
      );
    /* Written and cleared, so LMDB has plenty of free pages to remember. */
    await fill(0, 4000);
    await index.batch("counts", [], { clear: true });
    for (let i = 0; i < 4; i++) await fill(0, 10);
    const lock = lockFileOf(directory);
    for (let round = 1; round <= 5; round++) {
      await fill(round * 1000);
      fillElsewhere(directory, "200", String(round * 1000));
      lock.putBack(1);
      await fill(round * 1000 + 500);
    }
    /* Read by a process that never saw any of it happen. */
    expect(fillElsewhere(directory, "count")).toBe("here 2010, elsewhere 1000");
  }, 60_000);
});
