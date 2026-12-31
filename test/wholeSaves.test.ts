// @vitest-environment node
//
// A save lands whole or leaves nothing (`packages/cms/git/journal.ts`). A
// create, a rename and a delete, with uploads, records that name the item and
// rows in every list, are stopped part-way: by a step that fails, or by killing
// the process. What is left has to be the site as it was, or, once the commit
// has landed, as the save makes it: the files, git's index and every list.

import { spawn, spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createContent } from "@discontent/cms/content/createContent";
import {
  CommitFailedError,
  commitContentChanges,
  commitTestHooks,
} from "@discontent/cms/git/commit";
import { allOrNothing } from "@discontent/cms/git/journal";
import { withWriteLock } from "@discontent/cms/git/writeLock";
import { typeSpaces } from "@discontent/cms/lmdb/contentStamp";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import { indexesOf } from "@discontent/cms/store/indexes";
import { leftBehind, nextWrite } from "./support/leftBehind";
import { recipe, recipeTypes } from "./support/recipeHistory";
import { SAVES, author, makeSite, typeOf } from "./support/wholeSaves";

const TSX = resolve(
  __dirname,
  "../websites/recipe-website/editor/node_modules/.bin/tsx",
);
const root = mkdtempSync(join(tmpdir(), "whole-saves-"));
const site = join(root, "site");
const after: Record<string, string[]> = {};
let before: string[];

function git(cwd: string, ...args: string[]): string {
  const { status, stdout, stderr } = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
  });
  if (status !== 0) throw new Error(`git ${args.join(" ")}: ${stderr}`);
  return stdout.trim();
}

let copies = 0;
function copyOfSite(): string {
  const directory = join(root, `copy-${++copies}`);
  cpSync(site, directory, { recursive: true });
  return directory;
}

/** Files with their bytes, HEAD's tree, what git calls changed, and each row. */
async function stateOf(directory: string): Promise<string[]> {
  const spaces = recipeTypes.flatMap(typeSpaces);
  const lines = readdirSync(directory, { recursive: true, encoding: "utf8" })
    .filter((path) => !path.startsWith(".git/") && path !== ".git")
    .filter((path) => !spaces.some((space) => `${path}/`.startsWith(space)))
    .filter((path) => !/(^|\/)(index|pagination|aggregates)$/.test(path))
    /* A folder counts for what is in it; the saves leave empty ones today. */
    .filter((path) => /\.\w+$/.test(path))
    .filter((path) => !path.endsWith(".pagination-changes.json"))
    .sort()
    .map((path) => `${path} ${readFileSync(join(directory, path), "utf8")}`);
  lines.push(`tree ${git(directory, "rev-parse", "HEAD^{tree}")}`);
  lines.push(`changed ${git(directory, "status", "--porcelain")}`);
  const index = indexesOf(directory);
  for (const space of spaces) {
    for (const { key, value } of await index.range(space, { start: null })) {
      lines.push(
        `${space} ${JSON.stringify(key)} ${JSON.stringify(value, (name, v) => (name === "updatedAt" ? undefined : v))}`,
      );
    }
  }
  return lines;
}

const leftovers = (directory: string) =>
  readdirSync(join(directory, ".git")).filter((name) =>
    name.startsWith("discontent-undo"),
  );

beforeAll(async () => {
  spawnSync("git", ["init", "-q", "-b", "main", site]);
  git(site, "config", "user.name", "Test Curator");
  git(site, "config", "user.email", "curator@test.local");
  git(site, "config", "commit.gpgsign", "false");
  writeFileSync(
    join(site, ".git/info/exclude"),
    "index/\npagination/\naggregates/\n.pagination-changes.json\n",
  );
  await makeSite(site);
  before = await stateOf(site);
  await closeCachedEnvironments();
  for (const [name, save] of Object.entries(SAVES)) {
    const directory = copyOfSite();
    await save(directory);
    after[name] = await stateOf(directory);
    expect(after[name]).not.toEqual(before);
    expect(leftovers(directory)).toEqual([]);
  }
}, 60_000);
afterEach(() => {
  commitTestHooks.beforeUpdateRef = undefined;
});
afterAll(async () => {
  await closeCachedEnvironments();
  rmSync(root, { recursive: true });
});

/** Run `name` in its own process and stop it at change `n`. */
function interrupt(
  directory: string,
  name: string,
  n: number,
  how: "kill" | "throw",
): Promise<{ code: number | null; signal: string | null }> {
  return new Promise((done) => {
    const child = spawn(
      TSX,
      [
        resolve(__dirname, "support/interruptedSave.ts"),
        directory,
        name,
        String(n),
        how,
      ],
      { stdio: "ignore" },
    );
    child.on("exit", (code, signal) => done({ code, signal }));
  });
}

/*
 * Every change is a point to stop at, and each needs a process of its own, so
 * a run takes a few of them (an odd step, to stop before some and after
 * others). `WHOLE_SAVES_EVERY=1` takes them all.
 */
const EVERY = Number(process.env.WHOLE_SAVES_EVERY ?? 13);

describe.each(Object.keys(SAVES))("a %s stopped part-way", (name) => {
  it.each(["kill", "throw"] as const)(
    "leaves all of it or none of it: %s",
    async (how) => {
      const seen = { before: 0, after: 0 };
      const wrong: string[] = [];
      const points = Array.from(
        { length: Math.ceil(400 / EVERY) },
        (_, i) => 1 + i * EVERY,
      );
      let over = false;
      const stopAt = async (n: number): Promise<string> => {
        const directory = copyOfSite();
        const { code, signal } = await interrupt(directory, name, n, how);
        if (signal === null && code === 0) over = true;
        if (how === "kill") {
          await nextWrite(directory);
        }
        const state = await stateOf(directory);
        const same = (one: string[]) =>
          JSON.stringify(one) === JSON.stringify(state);
        if (same(before)) seen.before++;
        else if (same(after[name])) seen.after++;
        else {
          const known = new Set([...before, ...after[name]]);
          const odd = state.filter((line) => !known.has(line)).join("\n");
          wrong.push(`${n}: ${odd.slice(0, 600)}`);
        }
        if (await leftBehind(directory, leftovers, stateOf)) {
          wrong.push(`${n}: a journal`);
        }
        return directory;
      };
      while (points.length > 0 && !over) {
        const directories = await Promise.all(points.splice(0, 4).map(stopAt));
        /* Once none of the four is being read. */
        await closeCachedEnvironments();
        for (const directory of directories) {
          rmSync(directory, { recursive: true });
        }
      }
      expect(wrong).toEqual([]);
      expect(seen.before).toBeGreaterThan(2);
      expect(over).toBe(true);
    },
    EVERY < 13 ? 1_200_000 : 60_000,
  );
});

describe("a write that fails", () => {
  const dish = (contentDirectory: string, slug: string, i: number) =>
    createContent({
      config: typeOf("recipes"),
      contentDirectory,
      author,
      slug,
      data: recipe(i),
    });
  const refuseTheCommit = () => {
    commitTestHooks.beforeUpdateRef = async () => {
      commitTestHooks.beforeUpdateRef = undefined;
      throw new Error("no room");
    };
  };

  it("says that nothing was saved, and the same save then goes through", async () => {
    const directory = copyOfSite();
    refuseTheCommit();
    const error = await SAVES.create(directory).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CommitFailedError);
    expect((error as Error).message).toMatch(/no room — nothing was saved: /);
    expect(await stateOf(directory)).toEqual(before);
    /* No empty folder is left to answer "that slug is taken". */
    expect(existsSync(join(directory, "recipes/data/new-dish"))).toBe(false);
    await SAVES.create(directory);
    expect(await stateOf(directory)).toEqual(after.create);
  });

  it("is put back alone when the writes around it stand", async () => {
    const directory = copyOfSite();
    await withWriteLock(directory, "three at once", async () => {
      const [one, two, three] = await Promise.allSettled([
        dish(directory, "one", 30),
        createContent({
          config: typeOf("recipes"),
          contentDirectory: directory,
          author,
          slug: "two",
          data: recipe(31),
          uploads: { image: { fileImportUrl: "https://example.com/a.jpg" } },
          alongside: async () => {
            await dish(directory, "with-two", 33);
            return { paths: [] };
          },
        }),
        dish(directory, "three", 32),
      ]);
      expect([one.status, two.status, three.status]).toEqual([
        "fulfilled",
        "rejected",
        "fulfilled",
      ]);
    });
    /* `with-two` had its own commit, so it stands. */
    const straight = copyOfSite();
    await dish(straight, "one", 30);
    await dish(straight, "with-two", 33);
    await dish(straight, "three", 32);
    expect(await stateOf(directory)).toEqual(await stateOf(straight));
  });

  it("takes a whole batch back when the batch's commit fails", async () => {
    const directory = copyOfSite();
    const batch = () =>
      withWriteLock(directory, "a batch", () =>
        allOrNothing(directory, async () => {
          const paths: string[] = [];
          for (const [i, slug] of ["one", "two"].entries()) {
            const { touchedPaths } = await createContent({
              config: typeOf("recipes"),
              contentDirectory: directory,
              author,
              slug,
              data: recipe(30 + i),
              commit: false,
            });
            paths.push(...(touchedPaths ?? []));
          }
          await commitContentChanges("Two dishes", author, paths, directory);
        }),
      );
    refuseTheCommit();
    await expect(batch()).rejects.toThrow("no room");
    expect(await stateOf(directory)).toEqual(before);
    await batch();
    expect(git(directory, "log", "-1", "--format=%s")).toBe("Two dishes");
    expect(git(directory, "status", "--porcelain")).toBe("");
  });

  it("leaves files alone once something else has committed", async () => {
    const directory = copyOfSite();
    commitTestHooks.beforeUpdateRef = async () => {
      commitTestHooks.beforeUpdateRef = undefined;
      git(directory, "commit", "-q", "--allow-empty", "-m", "Someone else");
      throw new Error("no room");
    };
    await expect(dish(directory, "one", 30)).rejects.toThrow(
      /no room — uncommitted: /,
    );
    expect(git(directory, "status", "--porcelain")).toBe(
      "?? recipes/data/one/",
    );
    expect(leftovers(directory)).toEqual([]);
  });

  it("puts back what a rename's hook wrote, and keeps the rename", async () => {
    const { updateContent } =
      await import("@discontent/cms/content/updateContent");
    const { writeJsonAtomic } = await import("@discontent/cms/fs/atomicWrite");
    const directory = copyOfSite();
    const config = typeOf("recipes");
    const data = recipe(5);
    const { warnings } = await updateContent({
      config,
      contentDirectory: directory,
      author,
      slug: "renamed",
      currentSlug: "recipe-5",
      currentIndexKey: config.buildIndexKey("recipe-5", data),
      data,
      onRename: async () => {
        await writeJsonAtomic(join(directory, "list/now.json"), "renamed");
        throw new Error("the list is broken");
      },
    });
    expect(warnings).toEqual([expect.stringContaining("the list is broken")]);
    expect(existsSync(join(directory, "list"))).toBe(false);
    expect(existsSync(join(directory, "recipes/data/renamed"))).toBe(true);
    expect(git(directory, "status", "--porcelain")).toBe("");
  });

  it("sets a journal it can't read aside, and saves", async () => {
    const directory = copyOfSite();
    const journal = "discontent-undo-01MANVEKNJBCHYH620724MN4CA";
    mkdirSync(join(directory, ".git", journal));
    writeFileSync(join(directory, ".git", journal, "steps"), "not json\n");
    await dish(directory, "one", 30);
    expect(leftovers(directory)).toEqual([`${journal}.failed`]);
    expect(git(directory, "status", "--porcelain")).toBe("");
  });

  /** A rename killed with its steps noted and its commit not made. */
  async function halfRenamed(): Promise<string> {
    const directory = copyOfSite();
    await interrupt(directory, "rename", 61, "kill");
    expect(leftovers(directory)).toHaveLength(1);
    expect(existsSync(join(directory, "recipes/data/tomato-soup"))).toBe(true);
    return directory;
  }

  /* A process of its own, then git's index waited for: 2 s with the machine
   * to itself, 5 s beside another file's. */
  it("is put back while another git command holds the index", async () => {
    const directory = await halfRenamed();
    const lock = join(directory, ".git/index.lock");
    writeFileSync(lock, "");
    await nextWrite(directory);
    rmSync(lock);
    expect(leftovers(directory)).toEqual([]);
    /* And git's index follows with the next commit. */
    await dish(directory, "one", 30);
    expect(git(directory, "status", "--porcelain")).toBe("");
    const straight = copyOfSite();
    await dish(straight, "one", 30);
    expect(await stateOf(directory)).toEqual(await stateOf(straight));
  }, 30_000);

  it("keeps an edit made by hand after the process died", async () => {
    const directory = await halfRenamed();
    const name = "recipes/data/tomato-soup/recipe.json";
    const file = join(directory, name);
    writeFileSync(file, "by hand");
    const later = Date.now() / 1000 + 60;
    utimesSync(file, later, later);
    await nextWrite(directory);
    const [kept] = leftovers(directory);
    expect(readFileSync(join(directory, ".git", kept, name), "utf8")).toBe(
      "by hand",
    );
    expect(await stateOf(directory)).toEqual(before);
  });

  it("does what it always did outside a repository", async () => {
    const directory = mkdtempSync(join(root, "plain-"));
    await dish(directory, "one", 30);
    expect(existsSync(join(directory, "recipes/data/one/recipe.json"))).toBe(
      true,
    );
  });
});
