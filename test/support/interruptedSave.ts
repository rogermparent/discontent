/**
 * A save whose process dies part-way, for `test/wholeSaves.test.ts` and
 * `test/saveFiles.test.ts`.
 *
 * `tsx interruptedSave.ts <contentDirectory> <save> <n> <kill|throw>` runs one
 * of `SAVES`, `FILE_SAVES` or `KITCHEN_SAVES` and stops it at the `n`th change it makes to the disk: before it
 * when `n` is odd, just after it when even. Files, git's included, and lists
 * alike, and with `TEST_STORE=sqlite` each statement. `kill` ends the process with no chance to clean up; `throw` fails that
 * one change and lets the save deal with it. Exits 0 when the save was
 * over before its `n`th change, 1 when it threw, and 2 when it went through
 * all the same.
 */
import fs from "node:fs";
import promises from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";

async function main() {
  const [contentDirectory, name, at, how] = process.argv.slice(2);
  /* Loaded first: what importing it all writes is no part of the save. */
  const { SAVES } = await import("./wholeSaves");
  const { FILE_SAVES } = await import("./fileSaves");
  const save =
    { ...SAVES, ...FILE_SAVES }[name] ??
    (await import("./kitchenSaves")).KITCHEN_SAVES[name];
  const { indexesOf } = await import("@discontent/cms/store/indexes");
  const sqlite = process.env.TEST_STORE === "sqlite";
  if (sqlite) (await import("@discontent/cms/store/sqlite")).keepInSqlite();

  let count = 0;
  const step = () => {
    if (++count !== Number(at)) return;
    if (how === "kill") process.kill(process.pid, "SIGKILL");
    throw new Error("the disk said no");
  };
  type Fn = (...args: unknown[]) => Promise<unknown>;
  const counted = (fn: Fn): Fn =>
    async function (this: unknown, ...args) {
      step();
      const result = await fn.apply(this, args);
      step();
      return result;
    };
  const changes = ["rename", "rm", "link", "copyFile", "appendFile", "mkdir"];
  const patched = promises as unknown as Record<string, Fn>;
  for (const change of [...changes, "writeFile", "rmdir"]) {
    patched[change] = counted(patched[change]);
  }
  /* `fs-extra` renames through the callback form. */
  const { rename } = fs;
  const tried = (): unknown => {
    try {
      step();
    } catch (error) {
      return error;
    }
  };
  fs.rename = ((from: string, to: string, done: (e: unknown) => void) => {
    const refused = tried();
    if (refused) return done(refused);
    rename(from, to, (error) => done(error ?? tried() ?? null));
  }) as typeof fs.rename;
  syncBuiltinESMExports();
  const store = indexesOf(contentDirectory);
  store.batch = counted(store.batch as unknown as Fn) as typeof store.batch;

  if (sqlite) {
    /* Each statement too, `COMMIT` among them. */
    const { DatabaseSync, StatementSync } = await import("node:sqlite");
    const sync = (at: object, method: string) => {
      const methods = at as Record<string, (...args: unknown[]) => unknown>;
      const original = methods[method];
      methods[method] = function (...args: unknown[]) {
        step();
        const result = original.apply(this, args);
        /* One that worked never says that it failed. */
        if (how === "kill") step();
        return result;
      };
    };
    sync(DatabaseSync.prototype, "exec");
    sync(StatementSync.prototype, "run");
  }

  await save(contentDirectory);
  return count < Number(at);
}

main().then(
  (over) => process.exit(over ? 0 : 2),
  (error) => {
    process.stderr.write(`${error?.stack ?? error}\n`);
    process.exit(1);
  },
);
