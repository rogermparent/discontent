/**
 * Another process on the same LMDB index, for `test/writeCounter.test.ts`:
 * `tsx indexFiller.ts <directory> <n> <from>` adds `n` entries in one write;
 * `tsx indexFiller.ts <directory> count` reads every entry back.
 */
import { lmdbIndex } from "@discontent/cms/store/lmdbIndex";

async function main() {
  const [directory, what, from] = process.argv.slice(2);
  const index = lmdbIndex(directory);
  if (what === "count") {
    const counts: Record<string, number> = { here: 0, elsewhere: 0 };
    for (const { key, value } of await index.range<string, [string, number]>(
      "counts",
    )) {
      const whole = (key[0] === "here" ? "x" : "y").repeat(300);
      if (value === whole) counts[key[0]] += 1;
    }
    console.log(`here ${counts.here}, elsewhere ${counts.elsewhere}`);
    return;
  }
  await index.batch(
    "counts",
    Array.from({ length: Number(what) }, (_, i) => ({
      put: ["elsewhere", Number(from) + i],
      value: "y".repeat(300),
    })),
  );
}

main().then(
  () => process.exit(0),
  (error) => {
    process.stderr.write(`${error?.stack ?? error}\n`);
    process.exit(1);
  },
);
