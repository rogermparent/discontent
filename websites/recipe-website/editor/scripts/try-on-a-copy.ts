/*
 * Try this checkout's engine on a copy of real content, before an editor runs
 * it: the lists it makes, a save of each kind, and catching up after a pull.
 *
 *   CONTENT_DIRECTORY=/path/to/recipe-content NODE_ENV=production \
 *     pnpm exec tsx ./scripts/try-on-a-copy.ts
 *
 * **Writes nothing to the directory it is given.** It clones what is committed
 * there into a temporary directory, copies the list files beside it, does
 * everything on those and removes them. The editor can stay up. `KEEP=1` leaves
 * the copy and says where it is.
 *
 * It checks that
 *
 * 1. the lists made here from the files hold, row for row, what the running
 *    editor's lists hold (when those describe the same commit);
 * 2. creating, editing, renaming and deleting a recipe leaves git clean and the
 *    lists as a full rebuild would make them;
 * 3. after a commit from elsewhere, reading only what changed gives what a full
 *    rebuild gives.
 *
 * It names no recipe, and exits 1 if anything differs.
 */
import { spawnSync } from "node:child_process";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { rebuildIndex } from "@discontent/cms/content/rebuildIndex";
import { readIndexFreshness } from "@discontent/cms/git/indexStamp";
import {
  dumpEnvironments,
  findEnvironments,
} from "@discontent/cms/lmdb/dumpEnvironments";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import { recipeContentTypes } from "../controller/contentTypes";
import {
  createRecipe,
  deleteRecipe,
  updateRecipe,
} from "../controller/curation/recipes";
import { reindex } from "../controller/curation/reindex";

function git(cwd: string, ...args: string[]): string {
  const { status, stdout, stderr } = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 1 << 28,
  });
  if (status !== 0) throw new Error(`git ${args[0]}: ${stderr.trim()}`);
  return stdout.trim();
}

let failed = false;
function say(ok: boolean, what: string) {
  if (!ok) failed = true;
  console.log(`${ok ? "ok     " : "DIFFERS"}  ${what}`);
}

const timed = async <T>(fn: () => Promise<T>): Promise<[T, string]> => {
  const start = performance.now();
  const result = await fn();
  return [result, `${Math.round(performance.now() - start)} ms`];
};

/** How many rows two sets of lists don't share. */
async function rowsApart(a: string, b: string): Promise<number> {
  const [one, two] = [await dumpEnvironments(a), await dumpEnvironments(b)];
  if (one.sha256 === two.sha256) return 0;
  const [left, right] = [new Set(one.lines), new Set(two.lines)];
  return (
    one.lines.filter((line) => !right.has(line)).length +
    two.lines.filter((line) => !left.has(line)).length
  );
}

/** The list files under `from`, copied to the same places under `to`. */
async function copyLists(from: string, to: string): Promise<void> {
  for (const environment of await findEnvironments(from)) {
    const target = join(to, relative(from, environment));
    await mkdir(target, { recursive: true });
    await copyFile(join(environment, "data.mdb"), join(target, "data.mdb"));
  }
}

async function main() {
  const configured = process.env.CONTENT_DIRECTORY;
  if (!configured) throw new Error("set CONTENT_DIRECTORY to the content repo");
  const real = resolve(configured);
  const root = await mkdtemp(join(tmpdir(), "try-on-a-copy-"));
  const copy = join(root, "content");
  let kept = 0;
  /** The copy's lists as they are, set aside. */
  const setAside = async () => {
    const aside = join(root, `lists-${++kept}`);
    await mkdir(aside, { recursive: true });
    await copyLists(copy, aside);
    return aside;
  };
  /** Whether the copy's lists are what a full rebuild makes. */
  const asRebuilt = async (what: string) => {
    const before = await setAside();
    for (const config of recipeContentTypes) {
      await rebuildIndex({
        config,
        contentDirectory: copy,
        cascadeDependents: false,
      });
    }
    const apart = await rowsApart(before, copy);
    say(apart === 0, apart === 0 ? what : `${what}: ${apart} rows differ`);
    await reindex(ctx);
  };
  const ctx = {
    contentDirectory: copy,
    author: { name: "A trial", email: "trial@localhost" },
  };

  try {
    /* 1. The lists, from the files. */
    git(root, "clone", "-q", "--no-hardlinks", real, copy);
    git(copy, "config", "user.name", "A trial");
    git(copy, "config", "user.email", "trial@localhost");
    git(copy, "config", "commit.gpgsign", "false");
    const [, all] = await timed(() => reindex(ctx));
    const slugs = (await readdir(join(copy, "recipes/data"))).sort();
    console.log(`${slugs.length} recipes, every list made in ${all}\n`);

    const theirs = await readIndexFreshness(real);
    /* Without the lock a status takes to save what it learned. */
    const uncommitted = git(
      real,
      "--no-optional-locks",
      "status",
      "--porcelain",
      "--",
      "*/data",
    );
    if (theirs.stale || uncommitted) {
      console.log(
        "-        the editor's lists describe other files than its last commit; not compared",
      );
    } else {
      const aside = join(root, "theirs");
      await mkdir(aside);
      await copyLists(real, aside);
      const apart = await rowsApart(aside, copy);
      say(
        apart === 0,
        apart === 0
          ? "the same rows as the editor's lists"
          : `${apart} rows differ from the editor's lists`,
      );
    }

    /* 2. A save of each kind, on the recipe the others name most. */
    const named = git(
      copy,
      "grep",
      "-hoE",
      "/recipe/[a-z0-9-]+",
      "--",
      "*.json",
    )
      .split("\n")
      .map((link) => link.slice("/recipe/".length));
    const count = new Map<string, number>();
    for (const slug of named) count.set(slug, (count.get(slug) ?? 0) + 1);
    const popular =
      [...count]
        .filter(([slug]) => slugs.includes(slug))
        .sort(([, a], [, b]) => b - a)[0]?.[0] ?? slugs[0];
    const saves: [string, () => Promise<unknown>][] = [
      ["create", () => createRecipe(ctx, { name: "A trial dish" })],
      ["edit", () => updateRecipe(ctx, popular, { description: "A trial." })],
      ["rename", () => updateRecipe(ctx, popular, { slug: "a-trial-rename" })],
      ["delete", () => deleteRecipe(ctx, "a-trial-rename")],
    ];
    for (const [name, save] of saves) {
      const [, took] = await timed(save);
      const left = git(copy, "status", "--porcelain");
      say(left === "", `${name}, in ${took}, leaves nothing uncommitted`);
    }
    await asRebuilt("after those saves, the lists a full rebuild makes");

    /* 3. A pull. */
    for (const slug of slugs.filter((slug) => slug !== popular).slice(0, 3)) {
      const file = join(copy, "recipes/data", slug, "recipe.json");
      const data = JSON.parse(await readFile(file, "utf8"));
      await writeFile(file, JSON.stringify({ ...data, date: 1 }, null, 2));
    }
    git(copy, "commit", "-qam", "From elsewhere");
    const [result, some] = await timed(() =>
      reindex(ctx, undefined, { onlyChanged: true }),
    );
    say(
      result.changed !== undefined,
      `after 3 recipes changed elsewhere, only what changed was read, in ${some}`,
    );
    await asRebuilt("and gives the lists a full rebuild makes");
  } finally {
    await closeCachedEnvironments();
    if (process.env.KEEP) console.log(`\nkept: ${root}`);
    else await rm(root, { recursive: true, force: true });
  }
  console.log(failed ? "\nSomething differs." : "\nEverything matches.");
  process.exit(failed ? 1 : 0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
