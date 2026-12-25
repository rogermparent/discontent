// @vitest-environment node
//
// 72b: "How did it go?" kept — one commit per save, the dishes' words in the
// cooked log, in a real git repository.

import { mkdtemp, pathExists, readJson, rm, writeFile, mkdirp } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { simpleGit, type SimpleGit } from "simple-git";
import { derivedContentPaths } from "@discontent/cms/content/derivedPaths";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";

import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import { recipeContentTypes } from "../websites/recipe-website/editor/controller/contentTypes";
import {
  addCooked,
  readCookedLog,
  tickCooked,
  untickCooked,
} from "../websites/recipe-website/editor/controller/curation/cooked";
import {
  createGroup,
  deleteGroup,
  updateGroup,
} from "../websites/recipe-website/editor/controller/curation/groups";
import {
  readLookBacks,
  saveLookBack,
} from "../websites/recipe-website/editor/controller/curation/lookBack";
import {
  createRecipe,
  updateRecipe,
} from "../websites/recipe-website/editor/controller/curation/recipes";
import { createTerm } from "../websites/recipe-website/editor/controller/curation/terms";
import { changesOnlyUnindexed } from "../websites/recipe-website/editor/controller/curation/unindexed";

let signedIn: string | null = null;
vi.mock("recipe-editor/controller/actions/shared", () => ({
  authenticateUser: async () => signedIn,
}));
const { savePlanLookBack } =
  await import("../websites/recipe-website/editor/controller/actions/cooked");

let contentDirectory: string;
let git: SimpleGit;
let ctx: CurationContext;

const head = async () => (await git.revparse(["HEAD"])).trim();
const subjects = async () => (await git.log()).all.map((c) => c.message);
const answers = (dishes: object[], at = "2026-12-21") => ({
  plan: "dinner",
  at,
  dishes,
});

beforeEach(async () => {
  contentDirectory = await mkdtemp(join(tmpdir(), "look-back-"));
  git = simpleGit({ baseDir: contentDirectory });
  await git.init();
  await git.addConfig("user.email", "curator@test.local");
  await git.addConfig("user.name", "Test Curator");
  await git.addConfig("commit.gpgsign", "false");
  await writeFile(
    join(contentDirectory, ".gitignore"),
    derivedContentPaths(recipeContentTypes),
  );
  await git.add(".");
  await git.commit("Initial commit");
  ctx = {
    contentDirectory,
    author: { name: "Test Curator", email: "curator@test.local" },
  };
  for (const name of ["Roast", "Potatoes", "Beans"]) {
    await createRecipe(ctx, { name });
  }
  await createGroup(ctx, {
    name: "Dinner",
    slug: "dinner",
    date: "2026-12-20",
    items: [{ recipe: "roast" }, { recipe: "potatoes" }, { recipe: "beans" }],
  });
});

afterEach(async () => {
  signedIn = null;
  await closeCachedEnvironments();
  await rm(contentDirectory, { recursive: true, force: true });
});

describe("saveLookBack", () => {
  it("keeps the answers, and logs what was made with its note, in one commit", async () => {
    await tickCooked(ctx, {
      recipe: "roast",
      plan: "dinner",
      row: "recipe:roast",
      date: "2026-12-20",
    });
    const before = await head();
    const count = (await subjects()).length;
    await saveLookBack(
      ctx,
      answers([
        { row: "recipe:roast", answer: "again", note: " 40 minutes longer " },
        { row: "recipe:potatoes", answer: "change", amount: "less" },
        { row: "recipe:beans", answer: "skip", amount: "less", note: "No" },
      ]),
    );
    expect(await subjects()).toHaveLength(count + 1);
    expect((await subjects())[0]).toBe("How it went: Dinner");
    expect((await git.status()).isClean()).toBe(true);
    /* No reindex, here or where it is synced to. */
    expect(await changesOnlyUnindexed(contentDirectory, before, "HEAD")).toBe(
      true,
    );

    expect(await readLookBacks(ctx)).toEqual([
      {
        plan: "dinner",
        at: "2026-12-21",
        dishes: [
          { row: "recipe:roast", recipe: "roast", answer: "again" },
          {
            row: "recipe:potatoes",
            recipe: "potatoes",
            answer: "change",
            amount: "less",
          },
          { row: "recipe:beans", recipe: "beans", answer: "skip" },
        ],
      },
    ]);
    const log = await readCookedLog(ctx);
    expect(log).toHaveLength(2);
    /* The tick took the note; the dish not ticked is logged on its day. */
    expect(log.find(({ recipe }) => recipe === "roast")).toMatchObject({
      date: "2026-12-20",
      note: "40 minutes longer",
    });
    expect(log.find(({ recipe }) => recipe === "potatoes")).toMatchObject({
      date: "2026-12-20",
      plan: "dinner",
      row: "recipe:potatoes",
      name: "Potatoes",
    });
    /* The plan itself, which the public site shows, says nothing of it. */
    const plan = await readJson(
      join(contentDirectory, "groups/data/dinner/group.json"),
    );
    expect(JSON.stringify(plan)).not.toContain("40 minutes");
  });

  it("makes a ticked dish the cook's own: an untick no longer deletes it", async () => {
    const tick = { recipe: "roast", plan: "dinner", row: "recipe:roast" };
    await tickCooked(ctx, { ...tick, date: "2026-12-20" });
    await saveLookBack(
      ctx,
      answers([{ row: "recipe:roast", answer: "again" }]),
    );
    await untickCooked(ctx, {
      plans: ["dinner"],
      tick: { recipe: tick.recipe, row: tick.row },
    });
    expect(await readCookedLog(ctx)).toEqual([
      expect.objectContaining({ recipe: "roast", date: "2026-12-20" }),
    ]);
  });

  it("answers again: the same entries, changed; the same answers, no commit", async () => {
    const first = answers([
      { row: "recipe:roast", answer: "again", note: "Hotter" },
    ]);
    await saveLookBack(ctx, first);
    const [entry] = await readCookedLog(ctx);
    const before = await head();
    await saveLookBack(ctx, first);
    expect(await head()).toBe(before);
    await saveLookBack(
      ctx,
      answers([{ row: "recipe:roast", answer: "change", note: "" }]),
    );
    expect(await readCookedLog(ctx)).toEqual([
      expect.objectContaining({ id: entry.id }),
    ]);
    expect((await readCookedLog(ctx))[0].note).toBeUndefined();
  });

  it("takes a dish logged from its own page that day, note and all", async () => {
    const own = await addCooked(ctx, {
      recipe: "roast",
      date: "2026-12-20",
      note: "Lovely",
    });
    await saveLookBack(
      ctx,
      answers([{ row: "recipe:roast", answer: "again", note: "" }]),
    );
    expect(await readCookedLog(ctx)).toEqual([
      expect.objectContaining({ id: own.id, note: "Lovely", plan: "dinner" }),
    ]);
  });

  it("keeps a note written that day beside the one typed now", async () => {
    const own = await addCooked(ctx, {
      recipe: "roast",
      date: "2026-12-20",
      note: "Out at 125F",
    });
    const save = (note: string) =>
      saveLookBack(
        ctx,
        answers([{ row: "recipe:roast", answer: "again", note }]),
      );
    await save("More salt");
    const both = "Out at 125F\nMore salt";
    expect(await readCookedLog(ctx)).toEqual([
      expect.objectContaining({ id: own.id, note: both, plan: "dinner" }),
    ]);
    /* The form shows both from then on, and saves what it shows. */
    await save(both);
    expect((await readCookedLog(ctx))[0].note).toBe(both);
    await save("More salt");
    expect((await readCookedLog(ctx))[0].note).toBe("More salt");
  });

  it("logs its own entry when the two notes are too long for one", async () => {
    const [first, second] = ["a".repeat(900), "b".repeat(900)];
    await addCooked(ctx, { recipe: "roast", date: "2026-12-20", note: first });
    await saveLookBack(
      ctx,
      answers([{ row: "recipe:roast", answer: "again", note: second }]),
    );
    expect((await readCookedLog(ctx)).map(({ note }) => note).sort()).toEqual([
      first,
      second,
    ]);
  });

  it("dates a holiday's plan by the holiday, and never after the answer", async () => {
    await createTerm(ctx, { label: "Holidays" });
    await createTerm(ctx, { label: "Christmas", parent: "holidays" });
    await updateGroup(ctx, "dinner", {
      date: Date.UTC(2026, 11, 1, 15),
      tags: ["christmas"],
    });
    const dish = [{ row: "recipe:roast", answer: "again" }];
    await saveLookBack(ctx, answers(dish, "2026-12-25"));
    expect((await readCookedLog(ctx))[0].date).toBe("2026-12-25");
  });

  it("refuses a row the plan no longer has, and an empty form", async () => {
    await expect(
      saveLookBack(ctx, answers([{ row: "recipe:pie", answer: "again" }])),
    ).rejects.toThrow("The plan changed");
    await expect(saveLookBack(ctx, answers([]))).rejects.toMatchObject({
      code: "validation",
    });
    expect(await pathExists(join(contentDirectory, "cooked"))).toBe(false);
  });

  it("follows a recipe's rename, and a plan's", async () => {
    await saveLookBack(
      ctx,
      answers([{ row: "recipe:roast", answer: "change", amount: "more" }]),
    );
    await updateRecipe(ctx, "roast", { slug: "prime-rib" });
    expect((await git.status()).isClean()).toBe(true);
    expect((await readLookBacks(ctx))[0].dishes[0]).toMatchObject({
      row: "recipe:prime-rib",
      recipe: "prime-rib",
    });
    await updateGroup(ctx, "dinner", { slug: "feast" });
    await saveLookBack(ctx, {
      ...answers([{ row: "recipe:beans", answer: "skip" }]),
      plan: "feast",
    });
    expect((await readLookBacks(ctx)).map(({ plan }) => plan)).toEqual([
      "feast",
    ]);
  });

  it("goes with a deleted plan; the notes stay in the log", async () => {
    await saveLookBack(
      ctx,
      answers([{ row: "recipe:roast", answer: "again", note: "Hotter" }]),
    );
    await deleteGroup(ctx, "dinner");
    expect(await readLookBacks(ctx)).toEqual([]);
    const log = await readCookedLog(ctx);
    expect(log).toEqual([expect.objectContaining({ note: "Hotter" })]);
    expect(log[0].plan).toBeUndefined();
    expect((await git.status()).isClean()).toBe(true);
  });

  it("reads past a file that is no look back", async () => {
    const plans = join(contentDirectory, "cooked/plans");
    await mkdirp(plans);
    await writeFile(join(plans, "torn.json"), "{<<<<");
    await writeFile(join(plans, "other.json"), '{"at":"soon"}');
    expect(await readLookBacks(ctx)).toEqual([]);
    expect(await readCookedLog(ctx)).toEqual([]);
  });
});

describe("the page's action", () => {
  it("writes nothing for a guest", async () => {
    const before = await head();
    expect(
      await savePlanLookBack("dinner", "2026-12-21", [
        { row: "recipe:roast", answer: "again" },
      ]),
    ).toEqual({ error: "Sign in to log what you made." });
    expect(await head()).toBe(before);
  });
});
