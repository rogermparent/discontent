/**
 * Another process on the same index, for `test/indexStores.test.ts`:
 * `tsx indexWriter.ts <lmdb|sqlite> <directory> <n>` adds one to a count `n` times through
 * `updateSpace`, with no lock around it.
 */
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import { lmdbIndex } from "@discontent/cms/store/lmdbIndex";
import { sqliteIndex } from "@discontent/cms/store/sqliteIndex";
import { join } from "node:path";
import { addOne } from "./indexCounter";

async function main() {
  const [kind, directory, times] = process.argv.slice(2);
  const index =
    kind === "sqlite"
      ? sqliteIndex({ file: join(directory, "lists.sqlite") })
      : lmdbIndex(directory);
  for (let i = 0; i < Number(times); i++) await addOne(index);
  await closeCachedEnvironments();
}

main().then(
  () => process.exit(0),
  (error) => {
    process.stderr.write(`${error?.stack ?? error}\n`);
    process.exit(1);
  },
);
