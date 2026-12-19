// @vitest-environment node
//
// 65j: `/search`'s "Add to a group" (`addRecipesToGroup`, the editor's server
// action) and the lock it relies on — `setItems` reads, guards and writes in
// one write-lock scope, so a write that lands between its read and its write
// is never overwritten. A scratch git repository; the session mocked; no
// model.

import { mkdtemp, rm, writeFile } from "fs-extra";
import { simpleGit } from "simple-git";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { derivedContentPaths } from "@discontent/cms/content/derivedPaths";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import { recipeContentTypes } from "../websites/recipe-website/editor/controller/contentTypes";
import { planItemsKey } from "recipe-website-common/util/planPage";
import type { GroupItem } from "recipe-website-common/controller/types";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import { createRecipe } from "../websites/recipe-website/editor/controller/curation/recipes";

let ctx: CurationContext;
let signedIn: string | null = "cook@test.local";
/** Set by a test: a write to make right after the action has read the group. */
let afterRead: (() => Promise<unknown>) | undefined;

vi.mock("recipe-editor/controller/actions/shared", () => ({
  authenticateUser: async () => signedIn,
}));
vi.mock("recipe-editor/controller/apiContext", () => ({
  curationContextFor: () => ctx,
}));
vi.mock(
  "../websites/recipe-website/editor/controller/curation/groups",
  async (importOriginal) => {
    const real =
      await importOriginal<
        typeof import("../websites/recipe-website/editor/controller/curation/groups")
      >();
    return {
      ...real,
      getGroup: async (...args: Parameters<typeof real.getGroup>) => {
        const detail = await real.getGroup(...args);
        const sneak = afterRead;
        afterRead = undefined;
        if (sneak) await sneak();
        return detail;
      },
    };
  },
);

const groups =
  await import("../websites/recipe-website/editor/controller/curation/groups");
const { addRecipesToGroup } =
  await import("../websites/recipe-website/editor/controller/actions/groups");

const stored = async (slug: string) =>
  (await groups.getGroup(ctx, slug)).group.items ?? [];

/** A plan with every kind of row a save must carry through untouched. */
const PLAN_ROWS = [
  {
    recipe: "stew",
    label: "Sun · Dinner",
    note: "Double it",
    scale: "2",
    day: 1,
    meal: "dinner",
    portions: 2,
    cook: "c1",
  },
  { recipe: "stew", label: "Mon · Lunch", day: 2, meal: "lunch", from: "c1" },
  { group: "sides" },
];

beforeEach(async () => {
  const contentDirectory = await mkdtemp(join(tmpdir(), "search-select-"));
  /* A repository: outside one, `withWriteLock` takes no lock at all. */
  const git = simpleGit({ baseDir: contentDirectory });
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
  signedIn = "cook@test.local";
  afterRead = undefined;
  for (const name of ["Stew", "Salad", "Bread"]) {
    await createRecipe(ctx, { name });
  }
  await groups.createGroup(ctx, {
    name: "Sides",
    kind: "meal-plan",
    items: [{ recipe: "bread" }],
  });
  await groups.createGroup(ctx, {
    name: "Plan",
    kind: "meal-plan",
    items: PLAN_ROWS,
  });
});

afterEach(async () => {
  await closeCachedEnvironments();
  await rm(ctx.contentDirectory, { recursive: true, force: true });
});

describe("65j addRecipesToGroup", () => {
  it("appends in order, skips what is in it, and keeps every row as it was", async () => {
    const before = await stored("plan");
    const answer = await addRecipesToGroup("plan", ["salad", "stew", "bread"]);
    expect(answer).toEqual({
      ok: true,
      slug: "plan",
      name: "Plan",
      added: 2,
      skipped: 1,
    });
    expect(await stored("plan")).toEqual([
      ...before,
      { recipe: "salad" },
      { recipe: "bread" },
    ]);
    /* The labels, note, scale and day rows, and the sub-group, untouched. */
    expect(before).toEqual(PLAN_ROWS);
  });

  it("writes nothing when every pick is in the group already", async () => {
    expect(await addRecipesToGroup("plan", ["stew"])).toMatchObject({
      ok: true,
      added: 0,
      skipped: 1,
    });
    expect(await stored("plan")).toEqual(PLAN_ROWS);
  });

  it("refuses a recipe that has gone, and writes nothing", async () => {
    expect(await addRecipesToGroup("plan", ["salad", "ghost"])).toEqual({
      error: "ghost is gone. Reload the page and pick again.",
    });
    expect(await stored("plan")).toEqual(PLAN_ROWS);
  });

  it("refuses when signed out, and writes nothing", async () => {
    signedIn = null;
    expect(await addRecipesToGroup("plan", ["salad"])).toEqual({
      error: "Sign in to add recipes to a group.",
    });
    expect(await stored("plan")).toEqual(PLAN_ROWS);
  });

  it("refuses a malformed post", async () => {
    for (const [group, recipes] of [
      ["", ["salad"]],
      ["plan", []],
      ["plan", "salad"],
      ["plan", [3]],
      ["plan", Array.from({ length: 501 }, (_, i) => `r${i}`)],
    ] as const) {
      expect(await addRecipesToGroup(group, recipes)).toEqual({
        error: "Pick a group and at least one recipe.",
      });
    }
  });

  it("says the group changed when another write lands after its read, and keeps that write", async () => {
    /* An agent's group_add_item between the action's read and its write. */
    afterRead = () => groups.addItem(ctx, "plan", { recipe: "bread" });
    expect(await addRecipesToGroup("plan", ["salad"])).toEqual({
      error: "The group changed while adding. Reload the page and try again.",
    });
    expect(await stored("plan")).toEqual([...PLAN_ROWS, { recipe: "bread" }]);
  });

  it("answers a group that is gone", async () => {
    expect(await addRecipesToGroup("nope", ["salad"])).toEqual({
      error: "That group is gone. Reload the page to see the list.",
    });
  });
});

describe("65j setItems under the write lock", () => {
  it("two guarded saves over the same rows: one writes, one is refused", async () => {
    const base = planItemsKey(await stored("sides"));
    const guard = {
      force: true,
      unchanged: (rows: readonly GroupItem[]) => planItemsKey(rows) === base,
    };
    const results = await Promise.allSettled([
      groups.setItems(ctx, "sides", [{ recipe: "salad" }], guard),
      groups.setItems(ctx, "sides", [{ recipe: "stew" }], guard),
    ]);
    const won = results.filter((r) => r.status === "fulfilled");
    const lost = results.filter((r) => r.status === "rejected");
    expect(won).toHaveLength(1);
    expect(lost).toHaveLength(1);
    expect((lost[0] as PromiseRejectedResult).reason).toMatchObject({
      code: "validation",
    });
    const winner = results[0].status === "fulfilled" ? "salad" : "stew";
    expect(await stored("sides")).toEqual([{ recipe: winner }]);
  });

  it("an add racing a guarded save is never lost", async () => {
    const rows = await stored("sides");
    const base = planItemsKey(rows);
    const results = await Promise.allSettled([
      groups.addItem(ctx, "sides", { recipe: "salad" }),
      groups.setItems(ctx, "sides", [...rows, { recipe: "stew" }], {
        unchanged: (current) => planItemsKey(current) === base,
      }),
    ]);
    expect(results[0].status).toBe("fulfilled");
    const after = await stored("sides");
    expect(after).toContainEqual({ recipe: "salad" });
    /* The save either went first (and the add appended after it) or was refused. */
    if (results[1].status === "fulfilled") {
      expect(after).toEqual([
        { recipe: "bread" },
        { recipe: "stew" },
        { recipe: "salad" },
      ]);
    } else {
      expect(after).toEqual([{ recipe: "bread" }, { recipe: "salad" }]);
    }
  });
});
