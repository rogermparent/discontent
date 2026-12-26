/**
 * Another process on the same LMDB index, for `test/indexStores.test.ts`:
 * `tsx indexWriter.ts <directory> <n>` adds one to a count `n` times through
 * `updateSpace`, with no lock around it.
 */
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import { lmdbIndex } from "@discontent/cms/store/lmdbIndex";
import { addOne } from "./indexCounter";

async function main() {
  const [directory, times] = process.argv.slice(2);
  const index = lmdbIndex(directory);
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
