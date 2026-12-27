/**
 * `pnpm --filter todo two-copies [folder]`: two people's copies of the same
 * lists, each open in an app of its own, side by side.
 *
 * It makes the example week in the folder (`copies` unless you name one) the
 * first time, and opens what is there after that.
 *
 *   --fresh      start the week again
 *   --port=N     Maya's port; Leo's is the next one (3005 and 3006)
 *   --dev        run the source as it is, not a build of it
 */
import { spawn, spawnSync } from "node:child_process";
import { readdir, rm } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { examplePlaces, makeExampleWeek } from "./exampleWeek";

const APP = path.resolve(__dirname, "..");

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      fresh: { type: "boolean", default: false },
      dev: { type: "boolean", default: false },
      port: { type: "string", default: "3005" },
    },
  });
  const folder = path.resolve(positionals[0] ?? path.join(APP, "copies"));
  const there: string[] = await readdir(folder).catch(() => []);
  if (there.length > 0 && !there.includes("hub.git")) {
    throw new Error(`${folder} has something else in it. Name another folder.`);
  }
  if (values.fresh) await rm(folder, { recursive: true, force: true });
  const places =
    there.length > 0 && !values.fresh
      ? examplePlaces(folder)
      : await makeExampleWeek(folder);

  const next = path.join(APP, "node_modules/.bin/next");
  if (!values.dev) {
    const built = spawnSync(next, ["build", "--webpack"], {
      cwd: APP,
      stdio: "inherit",
    });
    if (built.status !== 0) throw new Error("The app didn't build.");
  }
  const apps = [places.maya, places.leo].map(
    ({ contentDirectory, author }, index) => {
      const port = String(Number(values.port) + index);
      console.log(`${author.name}: http://localhost:${port}`);
      return spawn(
        next,
        [values.dev ? "dev" : "start", "-H", "127.0.0.1", "--port", port],
        {
          cwd: APP,
          stdio: "inherit",
          env: {
            ...process.env,
            TODO_NAME: author.name,
            CONTENT_DIRECTORY: contentDirectory,
            /* Each home has its own timers. */
            TODO_SETTINGS: path.join(folder, "settings", author.name),
            /* Two `next dev` can't share a build folder. */
            ...(values.dev ? { TODO_DIST_DIR: `.next-${index}` } : {}),
          },
        },
      );
    },
  );
  const stop = () => apps.forEach((app) => app.kill());
  process.on("SIGINT", stop).on("SIGTERM", stop);
  apps.forEach((app) => app.on("exit", stop));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
