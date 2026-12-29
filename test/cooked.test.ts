// @vitest-environment node
//
// The cooked log (71f, "Made it"): one file per cooking under `cooked/` in a
// real git repository, so every write's commit is observable.

import {
  mkdtemp,
  mkdirp,
  pathExists,
  readdir,
  readJson,
  rm,
  writeFile,
} from "fs-extra";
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
  readCooked,
  readCookedLog,
  removeCooked,
  retickCooked,
  tickCooked,
  untickCooked,
  updateCooked,
} from "../websites/recipe-website/editor/controller/curation/cooked";
import {
  createGroup,
  deleteGroup,
  updateGroup,
} from "../websites/recipe-website/editor/controller/curation/groups";
import {
  createRecipe,
  deleteRecipe,
  updateRecipe,
} from "../websites/recipe-website/editor/controller/curation/recipes";
import { changesOnlyUnindexed } from "../websites/recipe-website/editor/controller/curation/unindexed";
import {
  cookedBefore,
  cookedMinutes,
  cookedSummary,
  isCookedDay,
  localDay,
  loggedTicks,
} from "recipe-website-common/util/cookedEntry";
import { revalidatedPaths, resetRevalidatedPaths } from "./stub_cache";

let contentDirectory: string;
let git: SimpleGit;
let ctx: CurationContext;
let signedIn: string | null = null;

vi.mock("recipe-editor/controller/actions/shared", () => ({
  authenticateUser: async () => signedIn,
}));
vi.mock("recipe-editor/controller/apiContext", () => ({
  curationContextFor: (email: string) => ({
    contentDirectory,
    author: { name: email, email },
  }),
}));
const { changeCooked, forgetCooked, logCooked, tickPlanRow, untickPlanRow } =
  await import("../websites/recipe-website/editor/controller/actions/cooked");

const head = async () => (await git.revparse(["HEAD"])).trim();
const subjects = async () => (await git.log()).all.map((c) => c.message);

beforeEach(async () => {
  contentDirectory = await mkdtemp(join(tmpdir(), "cooked-"));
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
  await createRecipe(ctx, { name: "Pie" });
});

afterEach(async () => {
  await closeCachedEnvironments();
  await rm(contentDirectory, { recursive: true, force: true });
});

describe("the cooked log", () => {
  it("is empty, and makes no directory, before anything is logged", async () => {
    expect(await readCookedLog(ctx)).toEqual([]);
    expect(await pathExists(join(contentDirectory, "cooked"))).toBe(false);
  });

  it("logs a cooking as one file in one commit", async () => {
    const before = await head();
    const entry = await addCooked(ctx, {
      recipe: "pie",
      date: "2026-12-12",
      note: "  Less salt.\nLonger rest.  ",
    });
    expect(entry).toMatchObject({
      recipe: "pie",
      name: "Pie",
      date: "2026-12-12",
      note: "Less salt.\nLonger rest.",
    });
    expect(await readdir(join(contentDirectory, "cooked"))).toEqual([
      `${entry.id}.json`,
    ]);
    expect(
      await readJson(join(contentDirectory, "cooked", `${entry.id}.json`)),
    ).toEqual({
      recipe: "pie",
      name: "Pie",
      date: "2026-12-12",
      note: "Less salt.\nLonger rest.",
    });
    expect((await subjects())[0]).toBe("Made it: Pie (2026-12-12)");
    expect((await git.status()).isClean()).toBe(true);
    /* A synced entry costs the other machine no reindex. */
    expect(
      await changesOnlyUnindexed(contentDirectory, before, await head()),
    ).toBe(true);
  });

  it("reads the newest day first, the last logged first on one day", async () => {
    const first = await addCooked(ctx, { recipe: "pie", date: "2026-12-10" });
    await new Promise((resolve) => setTimeout(resolve, 5));
    const second = await addCooked(ctx, { recipe: "pie", date: "2026-12-10" });
    const older = await addCooked(ctx, { recipe: "pie", date: "2026-11-01" });
    expect((await readCookedLog(ctx)).map(({ id }) => id)).toEqual([
      second.id,
      first.id,
      older.id,
    ]);
  });

  it("changes a day or a note, clears a note, and commits nothing for no change", async () => {
    const { id } = await addCooked(ctx, {
      recipe: "pie",
      date: "2026-12-10",
      note: "Less salt",
    });
    await updateCooked(ctx, id, { date: "2026-12-11" });
    expect(await readCookedLog(ctx)).toMatchObject([
      { date: "2026-12-11", note: "Less salt" },
    ]);
    const before = await head();
    await updateCooked(ctx, id, { date: "2026-12-11", note: "Less salt" });
    expect(await head()).toBe(before);
    await updateCooked(ctx, id, { note: "" });
    expect((await readCookedLog(ctx))[0]).not.toHaveProperty("note");
  });

  it("keeps how long it took, changes it and takes it off", async () => {
    const entry = await addCooked(ctx, {
      recipe: "pie",
      date: "2026-12-12",
      minutes: 80,
    });
    expect(await readCooked(ctx, "pie")).toEqual([entry]);
    expect(entry.minutes).toBe(80);
    expect(await updateCooked(ctx, entry.id, { note: "Hotter" })).toMatchObject(
      { minutes: 80, note: "Hotter" },
    );
    expect(await updateCooked(ctx, entry.id, { minutes: 95 })).toMatchObject({
      minutes: 95,
    });
    const before = await head();
    await updateCooked(ctx, entry.id, { minutes: 95 });
    expect(await head()).toBe(before);
    expect(
      await updateCooked(ctx, entry.id, { minutes: null }),
    ).not.toHaveProperty("minutes");
    for (const minutes of [0, 1.5, 3000]) {
      await expect(updateCooked(ctx, entry.id, { minutes })).rejects.toThrow();
    }
  });

  it("removes an entry in a commit, and says when it is gone", async () => {
    const { id } = await addCooked(ctx, { recipe: "pie", date: "2026-12-10" });
    await removeCooked(ctx, id);
    expect(await readCookedLog(ctx)).toEqual([]);
    expect((await subjects())[0]).toBe("Remove made it: Pie (2026-12-10)");
    expect((await git.status()).isClean()).toBe(true);
    await expect(removeCooked(ctx, id)).rejects.toMatchObject({
      code: "not_found",
    });
    /* An id is a file name: never a path. */
    await expect(
      removeCooked(ctx, "../recipes/data/pie/recipe"),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("refuses a recipe that isn't there, a bad day and a day to come", async () => {
    const before = await head();
    await expect(
      addCooked(ctx, { recipe: "cake", date: "2026-12-10" }),
    ).rejects.toMatchObject({ code: "unknown_recipe" });
    for (const date of ["2026-02-30", "12/10/2026", "2999-01-01"]) {
      await expect(
        addCooked(ctx, { recipe: "pie", date }),
      ).rejects.toMatchObject({ code: "validation" });
    }
    expect(await head()).toBe(before);
    expect(await readCookedLog(ctx)).toEqual([]);
  });

  it("skips a file that is no entry", async () => {
    await addCooked(ctx, { recipe: "pie", date: "2026-12-10" });
    await mkdirp(join(contentDirectory, "cooked"));
    const bad = join(
      contentDirectory,
      "cooked",
      "01kd0000000000000000000000.json",
    );
    await writeFile(bad, "<<<<<<< HEAD");
    expect(await readCookedLog(ctx)).toHaveLength(1);
    await writeFile(bad, '{"recipe":"pie","name":"Pie","date":"soon"}');
    expect(await readCookedLog(ctx)).toHaveLength(1);
  });

  it("follows a rename in the rename's one commit", async () => {
    await addCooked(ctx, { recipe: "pie", date: "2026-12-10", note: "Hot" });
    const commits = (await subjects()).length;
    const result = await updateRecipe(ctx, "pie", { slug: "custard-pie" });
    expect(await subjects()).toHaveLength(commits + 1);
    expect((await git.status()).isClean()).toBe(true);
    expect(await readCooked(ctx, "custard-pie")).toMatchObject([
      { recipe: "custard-pie", note: "Hot" },
    ]);
    /* Not counted as a shopping item. */
    expect(result.relinked).not.toHaveProperty("shoppingItems");
  });

  it("finds an entry synced in under a former slug", async () => {
    await addCooked(ctx, { recipe: "pie", date: "2026-12-10" });
    expect(await readCooked(ctx, "custard-pie")).toEqual([]);
    expect(await readCooked(ctx, "custard-pie", ["pie"])).toHaveLength(1);
  });

  it("keeps what was cooked when the recipe is deleted", async () => {
    await addCooked(ctx, { recipe: "pie", date: "2026-12-10" });
    await deleteRecipe(ctx, "pie");
    expect(await readCookedLog(ctx)).toMatchObject([{ name: "Pie" }]);
  });
});

describe("a plan's ticks", () => {
  const tick = {
    recipe: "pie",
    plan: "week-1",
    row: "recipe:pie",
    date: "2026-12-10",
  };

  it("ticks a row as one entry, once", async () => {
    const entry = await tickCooked(ctx, tick);
    expect(entry).toMatchObject({ ...tick, name: "Pie" });
    const commits = (await subjects()).length;
    /* The other phone's tick, a day later, is the same tick. */
    expect(await tickCooked(ctx, { ...tick, date: "2026-12-11" })).toEqual(
      entry,
    );
    expect(await subjects()).toHaveLength(commits);
    expect(await readCookedLog(ctx)).toEqual([entry]);
    expect((await git.status()).isClean()).toBe(true);
  });

  it("is one cooking with the day's Made it, whichever came first", async () => {
    const made = await addCooked(ctx, {
      recipe: "pie",
      date: "2026-12-10",
      note: "Less salt",
    });
    expect(await tickCooked(ctx, tick)).toEqual({
      ...made,
      plan: "week-1",
      row: "recipe:pie",
    });

    const other = await tickCooked(ctx, {
      ...tick,
      date: "2026-12-12",
      plan: "week-2",
    });
    expect(
      await addCooked(ctx, { recipe: "pie", date: "2026-12-12", note: "Hot" }),
    ).toEqual({ ...other, note: "Hot", ticked: undefined });
    expect(await readCookedLog(ctx)).toHaveLength(2);
    /* A second one the same day, with words of its own, is a second one. */
    await addCooked(ctx, { recipe: "pie", date: "2026-12-12", note: "Again" });
    expect(await readCookedLog(ctx)).toHaveLength(3);
  });

  it("takes a mistaken tick out, and keeps the cook's words", async () => {
    await tickCooked(ctx, tick);
    expect(
      await untickCooked(ctx, {
        plans: ["week-1"],
        tick: { recipe: "pie", row: "recipe:pie" },
      }),
    ).toEqual({ removed: 1, kept: 0 });
    expect(await readCookedLog(ctx)).toEqual([]);

    await tickCooked(ctx, tick);
    await addCooked(ctx, { recipe: "pie", date: tick.date, note: "Hot" });
    expect(
      await untickCooked(ctx, {
        plans: ["week-1"],
        tick: { recipe: "pie", row: "recipe:pie" },
      }),
    ).toEqual({ removed: 0, kept: 1 });
    const [kept] = await readCookedLog(ctx);
    expect(kept).toMatchObject({ recipe: "pie", note: "Hot" });
    expect(kept).not.toHaveProperty("plan");
    expect(kept).not.toHaveProperty("row");
    expect(kept).not.toHaveProperty("ticked");
  });

  it("takes the time logged after the tick, and keeps it when unticked", async () => {
    const tick = { recipe: "pie", plan: "week", row: "a", date: "2026-12-12" };
    const ticked = await tickCooked(ctx, tick);
    const timed = await addCooked(ctx, {
      recipe: "pie",
      date: "2026-12-12",
      minutes: 50,
    });
    expect(timed).toMatchObject({ id: ticked.id, minutes: 50, plan: "week" });
    await untickCooked(ctx, {
      plans: ["week"],
      tick: { recipe: "pie", row: "a" },
    });
    expect(await readCooked(ctx, "pie")).toMatchObject([{ minutes: 50 }]);
  });

  it("starts a renamed plan over in one commit, the log kept", async () => {
    await createRecipe(ctx, { name: "Soup" });
    await tickCooked(ctx, { ...tick, plan: "old-week" });
    await tickCooked(ctx, { ...tick, recipe: "soup", row: "recipe:soup" });
    await tickCooked(ctx, { ...tick, plan: "week-2" });
    const commits = (await subjects()).length;
    expect(await untickCooked(ctx, { plans: ["week-1", "old-week"] })).toEqual({
      removed: 0,
      kept: 2,
    });
    expect(await subjects()).toHaveLength(commits + 1);
    expect((await git.status()).isClean()).toBe(true);
    const log = await readCookedLog(ctx);
    expect(log).toHaveLength(3);
    expect(log.flatMap(({ plan }) => plan ?? [])).toEqual(["week-2"]);
    /* Nothing left to start over: nothing committed. */
    await untickCooked(ctx, { plans: ["week-1"] });
    expect(await subjects()).toHaveLength(commits + 1);
  });

  it("unticks the row's dish of today, not the one it was swapped from", async () => {
    await createRecipe(ctx, { name: "Soup" });
    const row = "cook:c1";
    const pie = await tickCooked(ctx, { ...tick, row });
    await tickCooked(ctx, { ...tick, recipe: "soup", row, date: "2026-12-12" });
    expect(
      await untickCooked(ctx, {
        plans: ["week-1"],
        tick: { recipe: "soup", row },
      }),
    ).toEqual({ removed: 1, kept: 0 });
    expect(await readCookedLog(ctx)).toEqual([pie]);
  });

  it("keeps what the cook logged by hand, whichever came first", async () => {
    const untick = () =>
      untickCooked(ctx, {
        plans: ["week-1"],
        tick: { recipe: "pie", row: "recipe:pie" },
      });
    const made = await addCooked(ctx, { recipe: "pie", date: tick.date });
    await tickCooked(ctx, tick);
    expect(await untick()).toEqual({ removed: 0, kept: 1 });
    expect(await readCookedLog(ctx)).toEqual([made]);
    await removeCooked(ctx, made.id);

    /* Ticked, then logged from the recipe's own page with no note. */
    await tickCooked(ctx, tick);
    await addCooked(ctx, { recipe: "pie", date: tick.date });
    expect(await untick()).toEqual({ removed: 0, kept: 1 });
    const [kept] = await readCookedLog(ctx);
    expect(kept).toEqual({
      id: kept.id,
      recipe: "pie",
      name: "Pie",
      date: tick.date,
    });
    await removeCooked(ctx, kept.id);

    /* Ticked, then its day set right in the log. */
    const { id } = await tickCooked(ctx, tick);
    await updateCooked(ctx, id, { date: "2026-12-09" });
    expect(await untick()).toEqual({ removed: 0, kept: 1 });
    expect((await git.status()).isClean()).toBe(true);
  });

  it("leaves a deleted plan, so a new one at its slug opens unticked", async () => {
    const plan = {
      name: "Week 1",
      slug: "week-1",
      items: [{ recipe: "pie" }],
    };
    await createGroup(ctx, { ...plan, slug: "old-week" });
    await tickCooked(ctx, { ...tick, plan: "old-week" });
    await updateGroup(ctx, "old-week", { slug: "week-1" });
    /* From a page left open on its old address. */
    await tickCooked(ctx, { ...tick, plan: "old-week", date: "2026-12-11" });
    await tickCooked(ctx, { ...tick, plan: "week-2" });
    await deleteGroup(ctx, "week-1");
    expect((await git.status()).isClean()).toBe(true);
    await createGroup(ctx, plan);
    const log = await readCookedLog(ctx);
    expect(log).toHaveLength(3);
    expect(
      loggedTicks(log, [{ slug: "week-1" }, { slug: "old-week" }]),
    ).toEqual({});
    expect(log.flatMap(({ plan }) => plan ?? [])).toEqual(["week-2"]);
    /* Nothing of it in the log: nothing committed for it. */
    const commits = (await subjects()).length;
    await deleteGroup(ctx, "week-1");
    expect(await subjects()).toHaveLength(commits + 1);
  });

  it("follows a recipe's rename, its row's key too", async () => {
    await tickCooked(ctx, { ...tick, row: "recipe:pie~crust:oat#1" });
    await tickCooked(ctx, { ...tick, row: "cook:c1" });
    await updateRecipe(ctx, "pie", { slug: "custard-pie" });
    const rows = (await readCookedLog(ctx)).map(({ recipe, row }) => [
      recipe,
      row,
    ]);
    expect(rows.sort()).toEqual([
      ["custard-pie", "cook:c1"],
      ["custard-pie", "recipe:custard-pie~crust:oat#1"],
    ]);
  });

  it("refuses a recipe that is gone and an unreadable tick", async () => {
    await expect(
      tickCooked(ctx, { ...tick, recipe: "gone" }),
    ).rejects.toMatchObject({ code: "unknown_recipe" });
    await expect(tickCooked(ctx, { ...tick, row: "" })).rejects.toThrow();
  });
});

describe("a plan's rows that changed places", () => {
  const tick = (row: string, date: string) =>
    tickCooked(ctx, { recipe: "pie", plan: "week", row, date });
  const rows = async () =>
    (await readCookedLog(ctx)).map(({ date, row }) => `${date} ${row}`).sort();

  it("move their ticks along, two trading places too, in one commit", async () => {
    await createGroup(ctx, {
      name: "Week",
      kind: "meal-plan",
      items: [{ recipe: "pie" }, { recipe: "pie" }],
    });
    await tick("recipe:pie", "2026-12-01");
    await tick("recipe:pie#1", "2026-12-02");
    const before = await head();
    expect(
      await retickCooked(ctx, {
        plan: "week",
        rows: [
          ["recipe:pie", "recipe:pie#1"],
          ["recipe:pie#1", "recipe:pie"],
        ],
      }),
    ).toEqual({ moved: 2 });
    expect(await rows()).toEqual([
      "2026-12-01 recipe:pie#1",
      "2026-12-02 recipe:pie",
    ]);
    expect((await git.log({ from: before, to: "HEAD" })).total).toBe(1);
  });

  it("writes nothing where no tick is on them", async () => {
    const before = await head();
    const rename = [["recipe:pie#1", "recipe:pie"]];
    expect(await retickCooked(ctx, { plan: "week", rows: rename })).toEqual({
      moved: 0,
    });
    expect(await head()).toBe(before);
  });
});

describe("the recipe page's actions", () => {
  beforeEach(() => resetRevalidatedPaths());

  it("writes nothing for a guest", async () => {
    signedIn = null;
    const fields = { date: "2026-12-10", note: "" };
    const before = await head();
    for (const answer of [
      await logCooked("pie", fields),
      await changeCooked("pie", "01kd0000000000000000000000", fields),
      await forgetCooked("pie", "01kd0000000000000000000000"),
      await tickPlanRow(
        "week-1",
        { recipe: "pie", row: "recipe:pie" },
        "2026-12-10",
      ),
      await untickPlanRow("week-1", []),
    ]) {
      expect(answer).toEqual({ error: "Sign in to log what you made." });
    }
    expect(await head()).toBe(before);
  });

  it("logs as whoever is signed in, and refreshes the recipe's page", async () => {
    signedIn = "cook@test.local";
    expect(
      await logCooked("pie", { date: "2026-12-10", note: "Less salt" }),
    ).toEqual({ ok: true });
    expect((await git.log()).latest?.author_email).toBe("cook@test.local");
    expect(revalidatedPaths).toMatchObject([
      { path: "/recipe/pie" },
      { path: "/made" },
    ]);
    /* A refusal says why in words, not "Invalid input". */
    expect(await logCooked("pie", { date: "2999-01-01", note: "" })).toEqual({
      error: "The date is in the future",
    });
  });

  it("ticks a plan's row and takes it back, refreshing the plan", async () => {
    signedIn = "cook@test.local";
    const row = { recipe: "pie", row: "recipe:pie" };
    expect(await tickPlanRow("week-1", row, "2026-12-10")).toEqual({
      ok: true,
    });
    expect(await readCookedLog(ctx)).toMatchObject([{ plan: "week-1" }]);
    expect(await untickPlanRow("week-1", ["week-0"], row)).toEqual({
      ok: true,
    });
    expect(await readCookedLog(ctx)).toEqual([]);
    expect(revalidatedPaths.map(({ path }) => path)).toEqual([
      "/group/week-1",
      "/made",
      "/group/week-1",
      "/made",
    ]);
  });
});

describe("the words", () => {
  const entry = (date: string) => ({
    id: date,
    recipe: "pie",
    name: "Pie",
    date,
  });

  it("sums up the log", () => {
    expect(cookedSummary([])).toBeUndefined();
    expect(cookedSummary([entry("2026-12-12")])).toBe(
      "Made once, on Dec 12, 2026",
    );
    expect(cookedSummary([entry("2026-12-12"), entry("2026-11-01")])).toBe(
      "Made 2 times, last on Dec 12, 2026",
    );
  });

  it("takes the middle of the last five times it took", () => {
    const timed = (...all: (number | undefined)[]) =>
      cookedMinutes(
        all.map((minutes) => ({ ...entry("2026-12-12"), minutes })),
      );
    expect(timed()).toBeUndefined();
    expect(timed(undefined)).toBeUndefined();
    expect(timed(80, undefined)).toEqual({ minutes: 80, times: 1 });
    expect(timed(80, 95)).toEqual({ minutes: 90, times: 2 });
    expect(timed(60, 300, 70, 65, 75, 999)).toEqual({ minutes: 70, times: 5 });
  });

  it("says when a plan's dishes were last made, with the newest note", () => {
    const log = [
      entry("2026-12-12"),
      { ...entry("2026-12-01"), note: "Less salt" },
      { ...entry("2026-11-01"), note: "More" },
      { ...entry("2026-10-01"), recipe: "soup" },
    ];
    expect(cookedBefore(log, ["pie", "stew"])).toEqual({
      pie: { last: "2026-12-12", times: 3, note: "Less salt" },
    });
  });

  it("finds a plan's ticks, under its former slugs too", () => {
    const at = (plan: string, row: string) => ({
      ...entry("2026-12-12"),
      plan,
      row,
    });
    expect(
      loggedTicks(
        [at("old", "a"), at("week", "b"), at("other", "c"), entry("2026-1-1")],
        [{ slug: "week", formerSlugs: ["old"] }, { slug: "sub" }],
      ),
    ).toEqual({
      week: [
        { recipe: "pie", row: "a" },
        { recipe: "pie", row: "b" },
      ],
    });
  });

  it("knows a day", () => {
    expect(isCookedDay("2028-02-29")).toBe(true);
    expect(isCookedDay("2026-02-29")).toBe(false);
    expect(localDay(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
  });
});
