/**
 * Another process on the same site in SQLite, for `test/sqliteSite.test.ts`:
 * `tsx recordWriter.ts <contentDirectory> <n>` adds one to a count in a record
 * `n` times, each its own save.
 */
import { keepInSqlite } from "@discontent/cms/store/sqlite";
import { countOne } from "./sqliteSite";

async function main() {
  const [directory, times] = process.argv.slice(2);
  keepInSqlite();
  for (let i = 0; i < Number(times); i++) await countOne(directory);
}

main().then(
  () => process.exit(0),
  (error) => {
    process.stderr.write(`${error?.stack ?? error}\n`);
    process.exit(1);
  },
);
