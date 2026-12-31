// @vitest-environment node
//
// Files that are in no list (menus and the like) saved through `saveFiles`:
// whole or not at all, in one commit of exactly what was touched. The cooked
// log's saves are among them, a plan's rename and delete too, which it follows.

import { spawn, spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { saveFiles } from "@discontent/cms/content/saveFiles";
import {
  commitTestHooks,
  MergeInProgressError,
} from "@discontent/cms/git/commit";
import { derivedContentPaths } from "@discontent/cms/content/derivedPaths";
import { recipeContentTypes } from "../websites/recipe-website/editor/controller/contentTypes";
import { KITCHEN_SAVES, PHOTO, PIE, SOUP } from "./support/kitchenSaves";
import { FILE_SAVES } from "./support/fileSaves";
import { leftBehind, nextWrite } from "./support/leftBehind";

const TSX = resolve(
  __dirname,
  "../websites/recipe-website/editor/node_modules/.bin/tsx",
);
const ALL_SAVES = { ...FILE_SAVES, ...KITCHEN_SAVES };
const root = mkdtempSync(join(tmpdir(), "save-files-"));
const site = join(root, "site");
const author = { name: "Ann", email: "ann@test.local" };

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

/** What is built from the files: `wholeSaves.test.ts` compares those. */
const DERIVED =
  /^([a-z-]+\/(index|pagination|aggregates)\/|\.pagination-changes)/;

/** Every file and folder, HEAD's tree and what git calls changed. */
function stateOf(directory: string): string[] {
  const entries = readdirSync(directory, {
    recursive: true,
    withFileTypes: true,
  })
    .map((entry) => {
      const path = join(entry.parentPath, entry.name);
      const name = path.slice(directory.length + 1);
      return entry.isDirectory()
        ? `${name}/`
        : `${name} ${readFileSync(path, "utf8")}`;
    })
    .filter((line) => !line.startsWith(".git/") && !DERIVED.test(line))
    .sort();
  return [
    ...entries,
    `tree ${git(directory, "rev-parse", "HEAD^{tree}")}`,
    `changed ${git(directory, "status", "--porcelain")}`,
  ];
}

const leftovers = (directory: string) =>
  readdirSync(join(directory, ".git")).filter((name) =>
    name.startsWith("discontent-undo"),
  );

beforeAll(() => {
  mkdirSync(join(site, "menus/header/uploads"), { recursive: true });
  mkdirSync(join(site, "notes"));
  writeFileSync(
    join(site, "menus/header/menu.json"),
    '{\n  "items": [\n    { "name": "About", "href": "/about" }\n  ]\n}\n',
  );
  writeFileSync(join(site, "menus/header/uploads/a.txt"), "a");
  mkdirSync(join(site, "inventory"));
  writeFileSync(
    join(site, "inventory/on-hand.json"),
    '{\n  "items": [\n    "gin",\n    "limes"\n  ]\n}\n',
  );
  writeFileSync(
    join(site, "inventory/since.json"),
    '{\n  "since": {\n    "limes": "2026-12-01"\n  }\n}\n',
  );
  mkdirSync(join(site, "conversions"));
  writeFileSync(
    join(site, "conversions/grams.json"),
    '{\n  "entries": [\n    { "key": "walnut", "name": "walnuts", "gramsPerCup": 115, "updatedAt": "2026-12-01T00:00:00.000Z" }\n  ]\n}\n',
  );
  writeFileSync(join(site, "notes/one.json"), '{"n":1}\n');
  writeFileSync(join(site, "notes/old.txt"), "old");
  const json = (path: string, value: unknown) => {
    mkdirSync(dirname(join(site, path)), { recursive: true });
    writeFileSync(join(site, path), `${JSON.stringify(value, null, 2)}\n`);
  };
  json("recipes/data/pie/recipe.json", {
    name: "Pie",
    date: 1,
    ingredients: [{ ingredient: "1 tsp pepper" }],
  });
  json("recipes/data/soup/recipe.json", { name: "Soup", date: 2 });
  json("groups/data/feast/group.json", {
    name: "Feast",
    date: 3,
    items: [{ recipe: "pie" }, { recipe: "soup" }],
  });
  json(`cooked/${PIE}.json`, {
    recipe: "pie",
    name: "Pie",
    date: "2026-12-01",
    note: "More pepper",
    photo: PHOTO,
  });
  json(`cooked/${SOUP}.json`, {
    recipe: "soup",
    name: "Soup",
    date: "2026-12-01",
    plan: "feast",
    row: "recipe:soup",
    ticked: true,
  });
  json("cooked/plans/feast.json", {
    at: "2026-12-03",
    dishes: [{ row: "recipe:soup", recipe: "soup", answer: "again" }],
  });
  json(`leftovers/${SOUP}.json`, {
    recipe: "soup",
    name: "Soup",
    made: "2026-12-02",
    portions: 1,
    place: "fridge",
  });
  json(`books/${SOUP}.json`, {
    title: "Soups",
    lines: [{ text: "Broth", pages: "3" }],
  });
  for (const [id, text] of [
    [PIE, "eggs"],
    [SOUP, "milk"],
  ]) {
    json(`shopping/items/${id}.json`, { id, text });
  }
  json("shopping/usuals.json", { items: ["milk"], declined: [] });
  mkdirSync(join(site, "cooked/photos"));
  writeFileSync(join(site, "cooked/photos", PHOTO), "photo 3");
  writeFileSync(
    join(site, "cooked/photos", PHOTO.replace(".webp", ".small.webp")),
    "small 3",
  );
  writeFileSync(
    join(site, ".gitignore"),
    derivedContentPaths(recipeContentTypes),
  );
  git(site, "init", "-q", "-b", "main");
  git(site, "config", "user.name", "Test Curator");
  git(site, "config", "user.email", "curator@test.local");
  git(site, "config", "commit.gpgsign", "false");
  git(site, "add", ".");
  git(site, "commit", "-q", "-m", "The site");
});
afterEach(() => {
  commitTestHooks.beforeUpdateRef = undefined;
});
afterAll(() => rmSync(root, { recursive: true }));

function interrupt(
  directory: string,
  name: string,
  n: number,
  how: "kill" | "throw",
): Promise<boolean> {
  return new Promise((done) => {
    spawn(
      TSX,
      [
        resolve(__dirname, "support/interruptedSave.ts"),
        directory,
        name,
        String(n),
        how,
      ],
      { stdio: "ignore" },
    ).on("exit", (code) => done(code === 0));
  });
}

/* `WHOLE_SAVES_EVERY=1` stops at every change, as in `wholeSaves.test.ts`. */
const EVERY = Number(process.env.WHOLE_SAVES_EVERY ?? 5);

/** Written as another here is: stopped with `WHOLE_SAVES_EVERY=1` only. */
const ALIKE = [
  "change of a cooking and its photo",
  "cooking taken out",
  "tick off a plan",
  "plan started over",
  "look back on a plan",
  "leftovers put away",
  "leftovers eaten up",
  "cookbook's line",
  "cookbook taken off the shelf",
  "change of the usuals",
  "shopping done",
  '"two recipes" answer',
];
const stopped = Object.keys(ALL_SAVES).filter(
  (name) => EVERY === 1 || !ALIKE.includes(name),
);

describe.each(stopped)("a %s stopped part-way", (name) => {
  /* A rename goes through without what follows it, and says so (52b, Db6). */
  const ways = name === "plan's rename" ? ["kill"] : ["kill", "throw"];
  it.each(ways as ("kill" | "throw")[])(
    "leaves all of it or none of it: %s",
    async (how) => {
      const whole = copyOfSite();
      const before = stateOf(whole);
      await ALL_SAVES[name](whole);
      const after = stateOf(whole);
      expect(after).not.toEqual(before);
      expect(leftovers(whole)).toEqual([]);

      const seen = { before: 0, after: 0 };
      const wrong: string[] = [];
      let over = false;
      const stopAt = async (n: number) => {
        const directory = copyOfSite();
        if (await interrupt(directory, name, n, how)) over = true;
        if (how === "kill") {
          await nextWrite(directory);
        }
        const state = stateOf(directory).join("\n");
        if (state === before.join("\n")) seen.before++;
        else if (state === after.join("\n")) seen.after++;
        else wrong.push(`${n}: ${state}`);
        if (await leftBehind(directory, leftovers, stateOf)) {
          wrong.push(`${n}: a journal`);
        }
        rmSync(directory, { recursive: true });
      };
      for (let n = 1; !over && n < 200; n += 4 * EVERY) {
        await Promise.all([0, 1, 2, 3].map((i) => stopAt(n + i * EVERY)));
      }
      expect(wrong).toEqual([]);
      expect(seen.before).toBeGreaterThan(1);
      expect(over).toBe(true);
    },
    EVERY < 5 ? 600_000 : 60_000,
  );
});

describe("saving files that are in no list", () => {
  const refuseTheCommit = () => {
    commitTestHooks.beforeUpdateRef = async () => {
      commitTestHooks.beforeUpdateRef = undefined;
      throw new Error("no room");
    };
  };

  it.each(Object.entries(ALL_SAVES))(
    "takes a %s back when its commit fails, and the same one then goes through",
    async (_name, save) => {
      const directory = copyOfSite();
      const before = stateOf(directory);
      refuseTheCommit();
      await expect(save(directory)).rejects.toThrow(
        /no room — nothing was saved: /,
      );
      expect(stateOf(directory)).toEqual(before);
      await save(directory);
      expect(git(directory, "status", "--porcelain")).toBe("");
      expect(git(directory, "log", "--format=%s").split("\n")).toHaveLength(2);
    },
  );

  it("commits only what it touched, under its own message", async () => {
    const directory = copyOfSite();
    writeFileSync(join(directory, "notes/old.txt"), "edited by hand");
    await saveFiles(
      { contentDirectory: directory, author, message: "A note" },
      async (files) => {
        await files.writeJson("notes/one.json", { n: 5 });
        files.message = "A note: 5";
      },
    );
    expect(git(directory, "show", "--format=%s %an", "--name-only")).toBe(
      "A note: 5 Ann\n\nnotes/one.json",
    );
    expect(git(directory, "status", "--porcelain")).toBe("M notes/old.txt");
  });

  it("makes no commit when it touched nothing", async () => {
    const directory = copyOfSite();
    const head = git(directory, "rev-parse", "HEAD");
    const answer = await saveFiles(
      { contentDirectory: directory, author, message: "Nothing" },
      async () => "as it was",
    );
    expect(answer).toBe("as it was");
    expect(git(directory, "rev-parse", "HEAD")).toBe(head);
  });

  it("writes nothing while a merge is under way", async () => {
    const directory = copyOfSite();
    writeFileSync(
      join(directory, ".git/MERGE_HEAD"),
      git(directory, "rev-parse", "HEAD"),
    );
    const save = FILE_SAVES["menu delete"](directory);
    await expect(save).rejects.toBeInstanceOf(MergeInProgressError);
    expect(existsSync(join(directory, "menus/header/menu.json"))).toBe(true);
  });

  it("stays inside the content folder", async () => {
    const directory = copyOfSite();
    for (const path of ["../outside.txt", "/etc/outside.txt", ""]) {
      await expect(
        saveFiles(
          { contentDirectory: directory, message: "Out" },
          ({ remove }) => remove(path),
        ),
      ).rejects.toThrow();
    }
  });

  it("just writes the files outside a repository", async () => {
    const directory = mkdtempSync(join(root, "plain-"));
    await FILE_SAVES["first menu"](directory);
    expect(existsSync(join(directory, "menus/footer/menu.json"))).toBe(true);
    await FILE_SAVES["menu delete"](directory);
  });
});
