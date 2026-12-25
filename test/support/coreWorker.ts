/**
 * Another process on the same content, for `test/coreStores.test.ts`:
 * `tsx coreWorker.ts add <kind> <directory> <n>` adds one to the same record
 * `n` times, each its own write; `hang` does half of a large write, says so
 * and waits to be killed.
 */
import { openContent, type ContentKind } from "./coreStores";

async function main() {
  const [job, kind, directory, times] = process.argv.slice(2);
  const store = await openContent(kind as ContentKind, directory);
  if (job === "add") {
    for (let i = 0; i < Number(times); i++) {
      await store.transact(
        { message: `Add one (${process.pid})` },
        async (tx) => {
          const { n } = (await tx.read("notes", "counter")) as { n: number };
          await tx.put("notes", "counter", { n: n + 1 });
        },
      );
    }
    await store.close();
    return;
  }
  await store.transact({ message: "Never finishes" }, async (tx) => {
    await tx.put("notes", "one", { title: "Half written" });
    await tx.put("notes", "new", { title: "Should not be here" });
    await tx.move("notes", "two", "two-renamed");
    await tx.put("notes", "two-renamed", { title: "Renamed" });
    await tx.delete("notes", "three");
    process.stdout.write("half way\n");
    await new Promise((resolve) => setTimeout(resolve, 60_000));
  });
}

main().catch((error) => {
  process.stderr.write(`${error?.stack ?? error}\n`);
  process.exit(1);
});
