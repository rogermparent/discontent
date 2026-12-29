// @vitest-environment node
//
// A whole site in SQLite (`keepInSqlite`), records and lists, with no git. The
// recipe site's own content types, untouched, go through the same history of
// saves as they do in files, git and LMDB: every record, list, tag and count
// has to come out the same, and a save is all or nothing there too.

import { spawn } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import { createContent } from "@discontent/cms/content/createContent";
import {
  readContentFromFilesystem,
  storedSlugs,
} from "@discontent/cms/content/filesystem";
import { freshenIndexes } from "@discontent/cms/content/freshenIndexes";
import { upgradeContent } from "@discontent/cms/content/upgradeContent";
import { commitContentChanges } from "@discontent/cms/git/commit";
import { allOrNothing } from "@discontent/cms/git/journal";
import { withWriteLock } from "@discontent/cms/git/writeLock";
import { findEnvironments } from "@discontent/cms/lmdb/dumpEnvironments";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import { fileRecords } from "@discontent/cms/store/copyContent";
import { setIndexStore } from "@discontent/cms/store/indexes";
import { recordsOf, setRecordStore } from "@discontent/cms/store/records";
import { recordsIn, keepInSqlite } from "@discontent/cms/store/sqlite";
import { RecordsConflictError } from "@discontent/cms/store/types";
import { recordSpace } from "@discontent/cms/content/records";
import { recipe, recipeHistory, recipeTypes } from "./support/recipeHistory";
import { leftBehind, nextWrite } from "./support/leftBehind";
import { lists, save } from "./support/siteState";
import { countOne } from "./support/sqliteSite";
import { SAVES, author, makeSite, typeOf } from "./support/wholeSaves";

const recipes = typeOf("recipes");
const root = mkdtempSync(join(tmpdir(), "sqlite-site-"));
let places = 0;
const place = () => mkdtempSync(join(root, `${++places}-`));

const filesAndLmdb = () => {
  setRecordStore();
  setIndexStore();
};
afterEach(filesAndLmdb);
afterAll(async () => {
  await closeCachedEnvironments();
  rmSync(root, { recursive: true });
});

/** Every record as text, by its type's data directory and slug. */
async function records(
  store: Pick<ReturnType<typeof recordsIn>, "ids" | "read">,
): Promise<string[]> {
  const lines: string[] = [];
  for (const space of recipeTypes.map(recordSpace)) {
    for (const id of await store.ids(space)) {
      lines.push(`${space}/${id} ${await store.read(space, id)}`);
    }
  }
  return lines;
}

/** Uploads with their bytes, every record and every row. */
async function stateOf(directory: string): Promise<string[]> {
  const uploads = readdirSync(directory, { recursive: true, encoding: "utf8" })
    .filter((path) => /^(?!\.discontent).*\.jpg$/.test(path))
    .sort()
    .map((path) => `${path} ${readFileSync(join(directory, path), "utf8")}`);
  return [
    ...uploads,
    ...(await records(recordsIn(directory))),
    ...(await lists(directory)),
  ];
}

const leftovers = (directory: string) =>
  readdirSync(join(directory, ".discontent")).filter((name) =>
    name.startsWith("discontent-undo"),
  );

it("saves, lists and reports as a site in files and LMDB does", async () => {
  const run = async (directory: string) => {
    const told: string[] = [];
    for (const step of recipeHistory(10)) {
      const { pagination, aggregates, dependents } = await save(
        directory,
        step,
      );
      told.push(JSON.stringify({ pagination, aggregates, dependents }));
    }
    return { told, lists: await lists(directory) };
  };
  const files = place();
  const inFiles = await run(files);
  const directory = place();
  keepInSqlite();
  const inSqlite = await run(directory);

  expect(inFiles.lists.length).toBeGreaterThan(60);
  expect(inSqlite).toEqual(inFiles);
  expect(await records(recordsIn(directory))).toEqual(
    await records(fileRecords(files, recipeTypes)),
  );
  /* And nothing went round the database. */
  expect(await findEnvironments(directory)).toEqual([]);
  expect(readdirSync(directory).sort()).toEqual([
    ".discontent",
    ".pagination-changes.json",
    "content.sqlite",
    "content.sqlite-shm",
    "content.sqlite-wal",
    "lists.sqlite",
    "lists.sqlite-shm",
    "lists.sqlite-wal",
  ]);
  expect(leftovers(directory)).toEqual([]);
}, 60_000);

describe("a save", () => {
  let site: string;
  let before: string[];
  const after: Record<string, string[]> = {};
  const copyOfSite = () => {
    const directory = join(root, `copy-${++places}`);
    cpSync(site, directory, { recursive: true });
    return directory;
  };
  beforeAll(async () => {
    keepInSqlite();
    site = place();
    await makeSite(site);
    before = await stateOf(site);
    for (const [name, change] of Object.entries(SAVES)) {
      const directory = copyOfSite();
      await change(directory);
      after[name] = await stateOf(directory);
      expect(after[name]).not.toEqual(before);
      expect(leftovers(directory)).toEqual([]);
    }
    filesAndLmdb();
  }, 60_000);
  beforeEach(() => keepInSqlite());

  const dish = (directory: string, slug: string, i: number, commit = true) =>
    createContent({
      config: recipes,
      contentDirectory: directory,
      author,
      slug,
      data: recipe(i),
      commit,
    });
  /** The next save to reach the database is refused by it. */
  const refuseOnce = (directory: string) => {
    const store = recordsOf(directory)!;
    const { apply } = store;
    store.apply = async () => {
      store.apply = apply;
      throw new Error("no room");
    };
  };
  const messages = async (directory: string, slug: string) =>
    (await recordsIn(directory).versions("recipes/data", slug)).map(
      ({ message, author }) => `${message} (${author?.name})`,
    );

  it("is one revision, which says what a commit would", async () => {
    const directory = copyOfSite();
    const store = recordsIn(directory);
    const from = Number(await store.revision());
    await SAVES.rename(directory);
    expect(Number(await store.revision())).toBe(from + 1);
    expect(await messages(directory, "tomato-soup")).toEqual([
      "Update recipes: tomato-soup (Ann)",
    ]);
    expect(await messages(directory, "recipe-3")).toEqual([
      "Update recipes: tomato-soup (Ann)",
      "Add new recipes: recipe-3 (Ann)",
    ]);
  });

  it.each(Object.keys(SAVES))(
    "leaves nothing when it fails: %s",
    async (name) => {
      const directory = copyOfSite();
      refuseOnce(directory);
      await expect(SAVES[name](directory)).rejects.toThrow("no room");
      expect(await stateOf(directory)).toEqual(before);
      expect(leftovers(directory)).toEqual([]);
      await SAVES[name](directory);
      expect(await stateOf(directory)).toEqual(after[name]);
    },
  );

  it("leaves nothing over a change made meanwhile without the lock", async () => {
    const directory = copyOfSite();
    const elsewhere = { space: "notes/data", id: "x", data: "1" };
    await expect(
      createContent({
        config: recipes,
        contentDirectory: directory,
        author,
        slug: "one",
        data: recipe(30),
        alongside: async () => {
          await recordsIn(directory).apply([elsewhere], { message: "Other" });
          return { paths: [] };
        },
      }),
    ).rejects.toThrow(RecordsConflictError);
    expect(await stateOf(directory)).toEqual(before);
    await dish(directory, "one", 30);
  });

  it("is seen by nobody else until it lands", async () => {
    const directory = copyOfSite();
    const slugs = () => storedSlugs(recipes, directory);
    const outside = await slugs();
    let looked: string[] | undefined;
    let look!: () => void;
    const asked = new Promise<void>((done) => (look = done));
    /* Started out here, so it is no part of the write. */
    const looking = asked.then(async () => {
      looked = await slugs();
    });
    await withWriteLock(directory, "two", () =>
      allOrNothing(directory, async () => {
        await dish(directory, "one", 30, false);
        expect(await slugs()).toContain("one");
        look();
        await looking;
        await commitContentChanges("One dish", author, [], directory);
      }),
    );
    expect(looked).toEqual(outside);
    expect(await slugs()).toContain("one");
  });

  it("is taken back with its batch, and lands with it", async () => {
    const directory = copyOfSite();
    const batch = () =>
      withWriteLock(directory, "a batch", () =>
        allOrNothing(directory, async () => {
          await dish(directory, "one", 30, false);
          /* One that fails is undone alone. */
          refuseOnce(directory);
          await expect(dish(directory, "bad", 31)).rejects.toThrow("no room");
          await dish(directory, "two", 32, false);
          await commitContentChanges("Two dishes", author, [], directory);
        }),
      );
    const straight = copyOfSite();
    await dish(straight, "one", 30);
    await dish(straight, "two", 32);
    await batch();
    expect(await stateOf(directory)).toEqual(await stateOf(straight));
    expect(await messages(directory, "two")).toEqual(["Two dishes (Ann)"]);

    const refused = copyOfSite();
    await expect(
      withWriteLock(refused, "a batch", () =>
        allOrNothing(refused, async () => {
          await dish(refused, "one", 30, false);
          await dish(refused, "two", 32, false);
          throw new Error("changed my mind");
        }),
      ),
    ).rejects.toThrow("changed my mind");
    expect(await stateOf(refused)).toEqual(before);
  });

  it("that nobody commits lands when its lock is let go", async () => {
    const directory = copyOfSite();
    await dish(directory, "one", 30, false);
    expect(await messages(directory, "one")).toEqual([
      "create recipes/one (undefined)",
    ]);
    const straight = copyOfSite();
    await dish(straight, "one", 30);
    expect(await stateOf(directory)).toEqual(await stateOf(straight));
  });

  it("loses no count among several processes", async () => {
    const directory = copyOfSite();
    const tsx = resolve(
      __dirname,
      "../websites/recipe-website/editor/node_modules/.bin/tsx",
    );
    const writer = () =>
      new Promise<number | null>((done) => {
        spawn(
          tsx,
          [resolve(__dirname, "support/recordWriter.ts"), directory, "8"],
          { stdio: ["ignore", "ignore", "inherit"] },
        ).on("exit", done);
      });
    const others = [writer(), writer()];
    for (let i = 0; i < 8; i++) await countOne(directory);
    expect(await Promise.all(others)).toEqual([0, 0]);
    const { prepTime } = await readContentFromFilesystem<{ prepTime: number }>(
      recipes,
      "recipe-1",
      directory,
    );
    expect(prepTime).toBe(1 + 24);
  }, 60_000);

  /* As `test/wholeSaves.test.ts` does it; every statement is a point too. */
  const EVERY = Number(process.env.WHOLE_SAVES_EVERY ?? 29);
  const interrupt = (directory: string, name: string, n: number, how: string) =>
    new Promise<boolean>((done) => {
      spawn(
        process.execPath,
        [
          "--import",
          resolve(
            __dirname,
            "../websites/recipe-website/editor/node_modules/tsx/dist/loader.mjs",
          ),
          resolve(__dirname, "support/interruptedSave.ts"),
          directory,
          name,
          String(n),
          how,
        ],
        { stdio: "ignore", env: { ...process.env, TEST_STORE: "sqlite" } },
      ).on("exit", (code) => done(code === 0));
    });

  describe.each(Object.keys(SAVES))("stopped part-way: %s", (name) => {
    it.each(["kill", "throw"])(
      "leaves all of it or none of it: %s",
      async (how) => {
        const seen = { before: 0, after: 0 };
        const wrong: string[] = [];
        let over = false;
        for (let n = 1; !over && n < 600; n += 4 * EVERY) {
          await Promise.all(
            [0, 1, 2, 3].map(async (i) => {
              const at = n + i * EVERY;
              const directory = copyOfSite();
              if (await interrupt(directory, name, at, how)) over = true;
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
                const odd = state.filter((line) => !known.has(line));
                wrong.push(`${at}: ${odd.join("\n").slice(0, 600)}`);
              }
              if (await leftBehind(directory, leftovers, stateOf)) {
                wrong.push(`${at}: left`);
              }
              rmSync(directory, { recursive: true });
            }),
          );
        }
        expect(wrong).toEqual([]);
        expect(seen.before).toBeGreaterThan(2);
        expect(over).toBe(true);
      },
      EVERY < 29 ? 1_200_000 : 60_000,
    );
  });

  it("brings the lists up to date for new code, and only then", async () => {
    const directory = copyOfSite();
    expect(await freshenIndexes(recipeTypes, directory)).toBe(true);
    expect(await freshenIndexes(recipeTypes, directory)).toBe(false);
    /* Its own saves keep them so. */
    await dish(directory, "one", 30);
    expect(await freshenIndexes(recipeTypes, directory)).toBe(false);
    /* A record changed behind the engine's back does not. */
    const store = recordsIn(directory);
    const data = { ...recipe(30), name: "Renamed elsewhere" };
    await store.apply(
      [{ space: "recipes/data", id: "one", data: JSON.stringify(data) }],
      { message: "Another program" },
    );
    expect((await lists(directory)).join()).not.toContain("Renamed elsewhere");
    expect(await freshenIndexes(recipeTypes, directory)).toBe(true);
    expect((await lists(directory)).join()).toContain("Renamed elsewhere");
  });

  it("stores older records in the current shape, in one revision", async () => {
    const directory = copyOfSite();
    const config = {
      ...recipes,
      schema: {
        version: 2,
        upgrade: { 2: (data: object) => ({ ...data, course: "main" }) },
      },
    } as typeof recipes;
    const read = () =>
      readContentFromFilesystem<Record<string, unknown>>(
        config,
        "recipe-1",
        directory,
      );
    expect(await read()).toMatchObject({ course: "main" });
    const from = Number(await recordsIn(directory).revision());
    const { upgraded } = await upgradeContent({
      config,
      contentDirectory: directory,
    });
    expect(upgraded).toHaveLength(8);
    expect(Number(await recordsIn(directory).revision())).toBe(from + 1);
    expect(existsSync(join(directory, "recipes/data"))).toBe(false);
    expect(await read()).toMatchObject({ course: "main" });
  });
});
