// @vitest-environment node
//
// Bringing the lists up to date by reading only what changed
// (`packages/cms/content/catchUpIndexes.ts`) has to give what a full rebuild
// gives, row for row. Each case changes the recipe site from outside the
// engine, as a pull or a shell would, catches up, and compares with a rebuild.

import { spawnSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  catchUpIndexes,
  noteFullRebuild,
} from "@discontent/cms/content/catchUpIndexes";
import { createContent } from "@discontent/cms/content/createContent";
import { rebuildIndex } from "@discontent/cms/content/rebuildIndex";
import { updateContent } from "@discontent/cms/content/updateContent";
import { readIndexedSince } from "@discontent/cms/git/indexedSince";
import {
  computeIndexVersion,
  readIndexFreshness,
} from "@discontent/cms/git/indexStamp";
import {
  readContentStamps,
  typeSpaces,
} from "@discontent/cms/lmdb/contentStamp";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import { indexesOf } from "@discontent/cms/store/indexes";
import { recipe, recipeTypes } from "./support/recipeHistory";
import { author, makeSite, typeOf } from "./support/wholeSaves";

const version = computeIndexVersion(recipeTypes);
const root = mkdtempSync(join(tmpdir(), "catch-up-"));
const site = join(root, "site");

function git(cwd: string, ...args: string[]): string {
  const { status, stdout, stderr } = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
  });
  if (status !== 0) throw new Error(`git ${args.join(" ")}: ${stderr}`);
  return stdout.trim();
}

async function rebuildAll(contentDirectory: string) {
  for (const config of recipeTypes) {
    await rebuildIndex({ config, contentDirectory, cascadeDependents: false });
  }
  await noteFullRebuild({ types: recipeTypes, contentDirectory, version });
}

/** Every row of every list, tag and count, without the write times. */
async function lists(directory: string): Promise<string[]> {
  const index = indexesOf(directory);
  const lines: string[] = [];
  for (const space of recipeTypes.flatMap(typeSpaces)) {
    for (const { key, value } of await index.range(space, { start: null })) {
      lines.push(
        `${space} ${JSON.stringify(key)} ${JSON.stringify(sorted(value))}`,
      );
    }
  }
  return lines;
}
function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([name, entry]) => name !== "updatedAt" && entry !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([name, entry]) => [name, sorted(entry)]),
  );
}

/** Another machine's hands on a copy of the site. */
class Hands {
  constructor(readonly directory: string) {}
  path = (...parts: string[]) => join(this.directory, ...parts);
  write(file: string, data: unknown) {
    mkdirSync(dirname(this.path(file)), { recursive: true });
    writeFileSync(
      this.path(file),
      typeof data === "string" ? data : JSON.stringify(data, null, 2),
    );
  }
  recipe(slug: string, data: unknown) {
    this.write(`recipes/data/${slug}/recipe.json`, data);
  }
  edit(file: string, change: Record<string, unknown>) {
    const now = JSON.parse(readFileSync(this.path(file), "utf8"));
    this.write(file, { ...now, ...change });
  }
  editRecipe(slug: string, change: Record<string, unknown>) {
    this.edit(`recipes/data/${slug}/recipe.json`, change);
  }
  move(from: string, to: string) {
    renameSync(this.path(from), this.path(to));
  }
  remove(path: string) {
    rmSync(this.path(path), { recursive: true });
  }
  commit(message = "From elsewhere") {
    git(this.directory, "add", "-A");
    git(this.directory, "commit", "-q", "-m", message);
  }
  git = (...args: string[]) => git(this.directory, ...args);
}

let copies = 0;
function copyOfSite(): Hands {
  const directory = join(root, `copy-${++copies}`);
  cpSync(site, directory, { recursive: true });
  return new Hands(directory);
}

const catchUp = ({ directory }: Hands) =>
  catchUpIndexes({ types: recipeTypes, contentDirectory: directory, version });

/** Caught up, and exactly as a rebuild would have it. Answers what was read. */
async function expectCaughtUp(hands: Hands) {
  const result = await catchUp(hands);
  expect(result).toMatchObject({ caughtUp: true });
  const { directory } = hands;
  const freshness = await readIndexFreshness(directory, { version });
  expect(freshness.stale || freshness.versionStale).toBe(false);
  const caughtUp = await lists(directory);
  await rebuildAll(directory);
  expect(caughtUp).toEqual(await lists(directory));
  return result.caughtUp ? result.changed : {};
}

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
  for (let i = 8; i < 30; i++) {
    await createContent({
      config: typeOf("recipes"),
      contentDirectory: site,
      author,
      slug: `recipe-${i}`,
      data: recipe(i),
    });
  }
  await rebuildAll(site);
  await closeCachedEnvironments();
}, 60_000);
afterAll(async () => {
  await closeCachedEnvironments();
  rmSync(root, { recursive: true });
});

describe("catching up gives what a rebuild gives", () => {
  const cases: [
    string,
    (hands: Hands) => void | Promise<void>,
    Record<string, string[]>,
  ][] = [
    ["nothing", () => {}, {}],
    [
      "an edit",
      (h) => {
        h.editRecipe("recipe-12", { name: "Edited", tags: ["soup", "new"] });
        h.commit();
      },
      { recipes: ["recipe-12"] },
    ],
    [
      "a new recipe and a deleted one",
      (h) => {
        h.recipe("arrival", { ...recipe(40), name: "Arrival" });
        h.remove("recipes/data/recipe-9");
        h.commit();
      },
      { recipes: ["arrival", "recipe-9"] },
    ],
    [
      "an older date, across pages",
      (h) => {
        h.editRecipe("recipe-28", { date: 5 });
        h.commit();
      },
      { recipes: ["recipe-28"] },
    ],
    [
      "a new name on a recipe that is featured",
      (h) => {
        h.editRecipe("recipe-3", { name: "Borrowed anew" });
        h.commit();
      },
      { recipes: ["recipe-3"], "featured-recipes": ["pick"] },
    ],
    [
      "a featured recipe renamed, and what names it in the same commit",
      (h) => {
        h.move("recipes/data/recipe-3", "recipes/data/tomato-soup");
        h.edit("featured-recipes/data/pick/featured-recipe.json", {
          recipe: "tomato-soup",
        });
        h.commit();
      },
      {
        recipes: ["recipe-3", "tomato-soup"],
        "featured-recipes": ["pick"],
      },
    ],
    [
      "a featured recipe deleted",
      (h) => {
        h.remove("recipes/data/recipe-3");
        h.commit();
      },
      { recipes: ["recipe-3"], "featured-recipes": ["pick"] },
    ],
    [
      "a plan's items, and a term's parent",
      (h) => {
        h.edit("groups/data/week-one/group.json", {
          items: [{ recipe: "recipe-11" }],
        });
        h.edit("taxonomies/tag/data/quick/term.json", { parent: "dinner" });
        h.commit();
      },
      {
        groups: ["week-one"],
        "tag-terms": ["quick"],
        "featured-recipes": ["plan-pick"],
      },
    ],
    [
      "a file that is no longer JSON, and a folder with no record",
      (h) => {
        h.recipe("recipe-14", "<<<<<<< not json");
        h.write("recipes/data/empty/notes.txt", "nothing here");
        h.commit();
      },
      { recipes: ["recipe-14"] },
    ],
    [
      "only files no list reads",
      (h) => {
        h.write("uploads/recipe/recipe-1/uploads/a.jpg", "a");
        h.write("shopping/items.json", "[]");
        h.commit();
      },
      {},
    ],
    [
      "an edit nobody committed",
      (h) => {
        h.editRecipe("recipe-15", { name: "In progress" });
        h.recipe("draft", recipe(41));
      },
      { recipes: ["draft", "recipe-15"] },
    ],
    [
      "many commits, a revert among them",
      (h) => {
        for (let i = 10; i < 16; i++) {
          h.editRecipe(`recipe-${i}`, { name: `Round ${i}`, date: i });
          h.commit(`Edit ${i}`);
        }
        h.git("revert", "--no-edit", "HEAD~1");
      },
      {
        recipes: [10, 11, 12, 13, 15].map((i) => `recipe-${i}`),
      },
    ],
    [
      "history taken back to an earlier commit",
      (h) => {
        h.git("reset", "-q", "--hard", "HEAD~3");
      },
      { recipes: ["recipe-27", "recipe-28", "recipe-29"] },
    ],
  ];

  it.each(cases)("%s", async (_name, change, expected) => {
    const hands = copyOfSite();
    await change(hands);
    expect(await expectCaughtUp(hands)).toEqual(expected);
  });
});

it("does not drift over many pulls in a row", async () => {
  const hands = copyOfSite();
  /* A fixed sequence, so a failure is the same failure next time. */
  let seed = 7;
  const pick = (n: number) => {
    seed = (seed * 48271) % 2147483647;
    return seed % n;
  };
  const slugs = Array.from({ length: 30 }, (_, i) => `recipe-${i}`);
  const tags = ["soup", "dinner", "quick", "italian", "new one", "drink"];
  for (let round = 0; round < 25; round++) {
    for (let edits = 0; edits <= pick(4); edits++) {
      const slug = slugs[pick(slugs.length)];
      const kind = pick(6);
      if (kind === 0 && slugs.length > 15) {
        hands.remove(`recipes/data/${slug}`);
        slugs.splice(slugs.indexOf(slug), 1);
      } else if (kind === 1) {
        const name = `added-${round}-${edits}`;
        hands.recipe(name, { ...recipe(pick(60)), name });
        slugs.push(name);
      } else if (kind === 2) {
        const to = `moved-${round}-${edits}`;
        hands.move(`recipes/data/${slug}`, `recipes/data/${to}`);
        slugs[slugs.indexOf(slug)] = to;
      } else if (kind === 3) {
        hands.edit("featured-recipes/data/pick/featured-recipe.json", {
          recipe: slug,
          date: pick(1e6),
        });
      } else {
        hands.editRecipe(slug, {
          name: `Round ${round}`,
          date: 1_700_000_000_000 + pick(60) * 86_400_000,
          tags: tags.filter(() => pick(3) === 0),
        });
      }
    }
    hands.commit(`Round ${round}`);
    expect(await catchUp(hands)).toMatchObject({ caughtUp: true });
  }
  await expectCaughtUp(hands);
}, 60_000);

describe("what the lists picked up on their own", () => {
  async function saveOver(hands: Hands, slug: string, name: string) {
    const config = typeOf("recipes");
    const data = JSON.parse(
      readFileSync(hands.path(`recipes/data/${slug}/recipe.json`), "utf8"),
    );
    await updateContent({
      config,
      contentDirectory: hands.directory,
      author,
      slug,
      currentSlug: slug,
      currentIndexKey: config.buildIndexKey(slug, data),
      data: { ...data, name },
    });
  }

  it("reads a save again that a reset then dropped", async () => {
    const hands = copyOfSite();
    hands.editRecipe("recipe-20", { name: "Pulled" });
    hands.commit();
    /* The stamp is behind, so this save leaves it there. */
    await saveOver(hands, "recipe-21", "Saved, then dropped");
    hands.git("reset", "-q", "--hard", "HEAD~1");
    expect(await expectCaughtUp(hands)).toEqual({
      recipes: ["recipe-20", "recipe-21"],
    });
  });

  it("reads a record again that was uncommitted when the lists were made", async () => {
    const hands = copyOfSite();
    hands.editRecipe("recipe-22", { name: "Half an idea" });
    await rebuildAll(hands.directory);
    hands.git("checkout", "-q", "--", ".");
    hands.editRecipe("recipe-23", { name: "Pulled" });
    hands.commit();
    expect(await expectCaughtUp(hands)).toEqual({
      recipes: ["recipe-22", "recipe-23"],
    });
  });

  /* What a site keeps of the records themselves goes by these. */
  const stamps = ({ directory }: Hands) =>
    readContentStamps(recipeTypes, directory);
  const moved = (
    a: Record<string, string>,
    b: Record<string, string>,
  ): string[] => Object.keys(a).filter((type) => a[type] !== b[type]);

  it("moves the stamp for a change its list doesn't show", async () => {
    const hands = copyOfSite();
    const before = await stamps(hands);
    const rows = await lists(hands.directory);
    hands.editRecipe("recipe-3", {
      /* As it was, and a word: the list knows the tools the steps name. */
      instructions: [{ name: "", text: "Mix and bake. Enjoy." }],
    });
    hands.commit();
    expect(await catchUp(hands)).toMatchObject({ caughtUp: true });
    expect(await lists(hands.directory)).toEqual(rows);
    expect(moved(before, await stamps(hands))).toContain("recipes");
  });

  it("moves every stamp for a file that is no record, and none for nothing", async () => {
    const hands = copyOfSite();
    await catchUp(hands);
    const before = await stamps(hands);
    await catchUp(hands);
    expect(moved(before, await stamps(hands))).toEqual([]);
    hands.write("conversions/grams.json", { flour: 120 });
    hands.commit();
    expect(await catchUp(hands)).toEqual({ caughtUp: true, changed: {} });
    const withRows = [];
    for (const config of recipeTypes) {
      const space = typeSpaces(config)[0];
      const rows = await indexesOf(hands.directory).range(space, {
        start: null,
      });
      if (rows.length > 0) withRows.push(config.contentType);
    }
    expect(moved(before, await stamps(hands))).toEqual(
      expect.arrayContaining(withRows),
    );
  });

  it("carries on after one that was killed at any write", async () => {
    const straight = copyOfSite();
    const change = (hands: Hands) => {
      hands.editRecipe("recipe-28", { date: 5, tags: ["soup", "new"] });
      hands.editRecipe("recipe-3", { name: "Pulled" });
      hands.remove("recipes/data/recipe-9");
      hands.commit();
    };
    change(straight);
    let writes = 0;
    const counting = indexesOf(straight.directory);
    const { batch } = counting;
    counting.batch = async (...args) => {
      writes += 1;
      return batch(...args);
    };
    await catchUp(straight);
    counting.batch = batch;
    expect(writes).toBeGreaterThan(2);
    for (let stop = 1; stop <= writes; stop++) {
      const hands = copyOfSite();
      change(hands);
      const index = indexesOf(hands.directory);
      const { batch } = index;
      let left = stop;
      index.batch = async (...args) => {
        if (--left === 0) throw new Error("killed");
        return batch(...args);
      };
      await expect(catchUp(hands)).rejects.toThrow("killed");
      index.batch = batch;
      await expectCaughtUp(hands);
    }
  }, 60_000);

  it("carries on after one that stopped half way", async () => {
    const hands = copyOfSite();
    const start = hands.git("rev-parse", "HEAD");
    hands.editRecipe("recipe-3", { name: "Pulled" });
    hands.commit();
    const index = indexesOf(hands.directory);
    const { batch } = index;
    index.batch = async (space, ...rest) => {
      if (space.startsWith("featured-recipes")) throw new Error("disk full");
      return batch(space, ...rest);
    };
    await expect(catchUp(hands)).rejects.toThrow("disk full");
    index.batch = batch;
    /* Back where the lists started from: git alone would say nothing moved. */
    hands.git("reset", "-q", "--hard", start);
    expect(await expectCaughtUp(hands)).toEqual({
      recipes: ["recipe-3"],
      "featured-recipes": ["pick"],
    });
    expect((await readIndexedSince(hands.directory)).paths).toEqual([]);
  });
});

describe("asks for a full rebuild, and touches nothing", () => {
  const cases: [string, (hands: Hands) => unknown, RegExp][] = [
    [
      "other code built the lists",
      (h) => writeFileSync(h.path(".git/discontent-index-version"), "old\n"),
      /other code/,
    ],
    [
      "there is no stamp",
      (h) => rmSync(h.path(".git/discontent-indexed-head")),
      /no full rebuild/,
    ],
    [
      "the stamp names a commit that is gone",
      (h) =>
        writeFileSync(
          h.path(".git/discontent-indexed-head"),
          `${"1".repeat(40)}\n`,
        ),
      /no longer has a commit/,
    ],
    [
      "one type was rebuilt on its own",
      ({ directory }) =>
        rebuildIndex({
          config: typeOf("groups"),
          contentDirectory: directory,
        }),
      /git can't show/,
    ],
    [
      "most records changed",
      (h) => {
        for (let i = 0; i < 25; i++) h.editRecipe(`recipe-${i}`, { date: i });
        h.commit();
      },
      /25 recipes changed/,
    ],
  ];
  it.each(cases)("when %s", async (_name, change, reason) => {
    const hands = copyOfSite();
    await change(hands);
    const before = await lists(hands.directory);
    expect(await catchUp(hands)).toEqual({
      caughtUp: false,
      reason: expect.stringMatching(reason),
    });
    expect(await lists(hands.directory)).toEqual(before);
  });
});
