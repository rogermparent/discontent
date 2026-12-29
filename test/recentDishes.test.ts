// @vitest-environment node
//
// 72a: what was had lately — the cooked log and the saved meal plans, read
// from a real content directory — and what the planners make of it.

import { mkdtemp, rm, writeFile } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { simpleGit } from "simple-git";
import { derivedContentPaths } from "@discontent/cms/content/derivedPaths";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import type { RecentDish } from "recipe-website-common/util/planDays";
import {
  PLAN_CHANGED,
  planItemsKey,
} from "recipe-website-common/util/planPage";

import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import { recipeContentTypes } from "../websites/recipe-website/editor/controller/contentTypes";
import { addCooked } from "../websites/recipe-website/editor/controller/curation/cooked";
import { createGroup } from "../websites/recipe-website/editor/controller/curation/groups";
import {
  createRecipe,
  updateRecipe,
} from "../websites/recipe-website/editor/controller/curation/recipes";
import { planInstead } from "../websites/recipe-website/editor/controller/curation/planInstead";
import {
  markRecent,
  readRecentDishes,
  recentNotes,
} from "../websites/recipe-website/editor/controller/curation/recentDishes";

let contentDirectory: string;
let ctx: CurationContext;

beforeEach(async () => {
  contentDirectory = await mkdtemp(join(tmpdir(), "recent-"));
  const git = simpleGit({ baseDir: contentDirectory });
  await git.init();
  await git.addConfig("user.email", "curator@test.local");
  await git.addConfig("user.name", "Test Curator");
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
  for (const name of ["Pie", "Soup", "Stew", "Curry"]) {
    await createRecipe(ctx, { name });
  }
});

afterEach(async () => {
  await closeCachedEnvironments();
  await rm(contentDirectory, { recursive: true, force: true });
});

const START = "2026-12-14";

describe("planInstead", () => {
  const ask = async (over: object = {}) => {
    const items = [{ recipe: "pie", label: "Mon" }];
    return planInstead(ctx, {
      slug: "week",
      row: 0,
      base: planItemsKey(items),
      leaveOut: [],
      seed: 1,
      today: START,
      ...over,
    });
  };
  beforeEach(async () => {
    await updateRecipe(ctx, "pie", { recipeYield: "4 servings" });
    await updateRecipe(ctx, "soup", { recipeYield: "2 servings" });
    await createGroup(ctx, {
      name: "Week",
      kind: "meal-plan",
      items: [{ recipe: "pie", label: "Mon" }],
    });
  });

  it("offers what isn't on the plan, with both yields, lately had last", async () => {
    await addCooked(ctx, { recipe: "curry", date: "2026-12-13" });
    const found = await ask();
    if ("error" in found) throw new Error(found.error);
    expect(found.picks.map(({ slug }) => slug).sort()).toEqual([
      "curry",
      "soup",
      "stew",
    ]);
    expect(found.picks.at(-1)).toMatchObject({ slug: "curry", lately: true });
    expect(found.picks.find(({ slug }) => slug === "soup")).toMatchObject({
      yields: { servings: 2, pieces: false },
      was: { servings: 4, pieces: false },
    });
  });

  it("leaves out what was offered, and asks again of a changed plan", async () => {
    expect(await ask({ leaveOut: ["soup", "stew", "curry"] })).toEqual({
      picks: [],
    });
    expect(await ask({ base: "[]" })).toEqual({ error: PLAN_CHANGED });
  });
});

describe("readRecentDishes", () => {
  it("reads nothing where nothing was made or planned", async () => {
    const { recent, warnings } = await readRecentDishes(ctx, { start: START });
    expect(recent.size).toBe(0);
    expect(warnings).toEqual([]);
  });

  it("weighs a cooking by how long ago it was, three weeks back", async () => {
    await addCooked(ctx, { recipe: "pie", date: "2026-12-13" });
    await addCooked(ctx, { recipe: "pie", date: "2026-11-25" });
    await addCooked(ctx, { recipe: "soup", date: "2026-11-23" });
    await addCooked(ctx, { recipe: "stew", date: "2026-11-22" });
    const { recent } = await readRecentDishes(ctx, { start: START });
    expect([...recent.keys()].sort()).toEqual(["pie", "soup"]);
    expect(recent.get("pie")).toMatchObject({
      date: "2026-12-13",
      how: "made",
    });
    expect(recent.get("pie")!.weight).toBeGreaterThan(0.95);
    expect(recent.get("soup")!.weight).toBeCloseTo(0.4);
  });

  it("reads a plan's rows on their own days, leftovers aside", async () => {
    const day = (date: string) => Date.parse(`${date}T00:00:00Z`);
    await createGroup(ctx, {
      name: "Last week",
      kind: "meal-plan",
      date: day("2026-11-20"),
      items: [
        /* Before the window, and in it. */
        { recipe: "stew", day: 1, meal: "dinner", cook: "c1" },
        { recipe: "stew", day: 5, meal: "lunch", from: "c1" },
        { recipe: "soup", day: 6, meal: "dinner", cook: "c2" },
      ],
    });
    await createGroup(ctx, {
      name: "This week",
      kind: "meal-plan",
      date: day("2026-12-14"),
      items: [{ recipe: "curry" }],
    });
    await createGroup(ctx, {
      name: "New Year",
      kind: "meal-plan",
      date: day("2027-01-01"),
      items: [{ recipe: "pie" }],
    });
    const read = (leaveOut: string[] = []) =>
      readRecentDishes(ctx, { start: START, days: 7, leaveOut });
    const { recent } = await read();
    expect([...recent.keys()].sort()).toEqual(["curry", "soup"]);
    expect(recent.get("soup")).toMatchObject({
      date: "2026-11-25",
      how: "planned",
    });
    /* A plan being changed is no reason to change it. */
    expect((await read(["this-week"])).recent.has("curry")).toBe(false);

    /* Cooked weighs more than planned. */
    const planned = recent.get("curry")!.weight;
    await addCooked(ctx, { recipe: "curry", date: "2026-12-14" });
    const made = (await read()).recent.get("curry")!;
    expect(made.how).toBe("made");
    expect(made.weight).toBeGreaterThan(planned);
  });

  it("plans on when the log can't be read, and says so", async () => {
    await writeFile(join(contentDirectory, "cooked"), "not a directory");
    const { recent, warnings } = await readRecentDishes(ctx, { start: START });
    expect(recent.size).toBe(0);
    expect(warnings).toEqual([
      expect.stringContaining("I couldn't read what you made lately"),
    ]);
  });
});

describe("markRecent and recentNotes", () => {
  const made = (date: string, weight = 1): RecentDish => ({
    date,
    how: "made",
    weight,
  });
  const dish = (slug: string, name: string) => ({ slug, name });

  it("marks a recipe, and another recipe of the same dish", () => {
    const marked = markRecent(
      [
        dish("gyudon", "Gyudon"),
        dish("gyudon-2", "Gyudon (Japanese Beef Rice Bowl)"),
        dish("fish-tacos", "Fish Tacos"),
      ],
      new Map([
        ["gyudon", made("2026-12-10")],
        ["chicken-tacos", made("2026-12-11")],
        ["gone", made("2026-12-12")],
      ]),
      new Map([
        ["gyudon", "Gyudon"],
        ["chicken-tacos", "Chicken Tacos"],
      ]),
    );
    expect(marked.map((each) => each.recent?.date)).toEqual([
      "2026-12-10",
      "2026-12-10",
      undefined,
    ]);
  });

  it("names what was left out, newest first, and what is here again", () => {
    const dishes = ["A", "B", "C", "D", "E", "F", "G", "H"].map((name, at) => ({
      ...dish(name.toLowerCase(), name),
      recent: made(`2026-12-0${at + 1}`),
    }));
    expect(recentNotes(dishes, ["h"], new Set(["a"]))).toEqual([
      "I left out what you made or planned in the last 3 weeks: G, F, E, D, C and 1 more. Name a dish to have it anyway.",
      "Had lately, and here again because it fits best: H (made Dec 8, 2026).",
    ]);
    expect(recentNotes([dish("a", "A")], [])).toEqual([]);
  });
});
