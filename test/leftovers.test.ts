// @vitest-environment node
//
// Leftovers: one file per dish under `leftovers/` in a real git repository,
// so every write's commit is observable.

import {
  mkdtemp,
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
  addLeftover,
  eatLeftover,
  moveLeftover,
  readLeftoverViews,
  readLeftovers,
  removeLeftover,
  updateLeftover,
} from "../websites/recipe-website/editor/controller/curation/leftovers";
import {
  createRecipe,
  deleteRecipe,
  updateRecipe,
} from "../websites/recipe-website/editor/controller/curation/recipes";
import { changesOnlyUnindexed } from "../websites/recipe-website/editor/controller/curation/unindexed";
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
const { ateLeftover, putAwayLeftover } =
  await import("../websites/recipe-website/editor/controller/actions/leftovers");

const head = async () => (await git.revparse(["HEAD"])).trim();
const subject = async () => (await git.log()).latest?.message;
const files = () => readdir(join(contentDirectory, "leftovers"));
const DAL = {
  recipe: "dal",
  made: "2026-12-20",
  place: "fridge",
  portions: 3,
} as const;

beforeEach(async () => {
  signedIn = null;
  contentDirectory = await mkdtemp(join(tmpdir(), "leftovers-"));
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
  await createRecipe(ctx, {
    name: "Dal",
    notes: ["Leftovers keep in the fridge for 2 days."],
  });
});

afterEach(async () => {
  await closeCachedEnvironments();
  await rm(contentDirectory, { recursive: true, force: true });
});

describe("putting some away", () => {
  it("is empty, and makes no directory, before anything is", async () => {
    expect(await readLeftovers(ctx)).toEqual([]);
    expect(await pathExists(join(contentDirectory, "leftovers"))).toBe(false);
  });

  it("is one file in one commit, which costs no reindex", async () => {
    const before = await head();
    const entry = await addLeftover(ctx, DAL);
    expect(await files()).toEqual([`${entry.id}.json`]);
    expect(
      await readJson(join(contentDirectory, "leftovers", `${entry.id}.json`)),
    ).toEqual({
      recipe: "dal",
      name: "Dal",
      made: "2026-12-20",
      place: "fridge",
      portions: 3,
    });
    expect(await subject()).toBe("Leftovers: Dal, 3 portions in the fridge");
    expect((await git.status()).isClean()).toBe(true);
    expect(
      await changesOnlyUnindexed(contentDirectory, before, await head()),
    ).toBe(true);
  });

  it("takes a name with no recipe, and refuses what makes no sense", async () => {
    const { recipe: _recipe, ...bare } = DAL;
    void _recipe;
    const entry = await addLeftover(ctx, { ...bare, name: "  Takeout rice " });
    expect(entry.name).toBe("Takeout rice");
    const before = await head();
    for (const wrong of [
      bare,
      { ...DAL, recipe: "gone" },
      { ...DAL, portions: 0 },
      { ...DAL, portions: 1.5 },
      { ...DAL, made: "2126-01-01" },
      { ...DAL, made: "2026-02-30" },
      { ...DAL, place: "counter" },
      { ...DAL, id: "../../etc/passwd" },
    ]) {
      await expect(addLeftover(ctx, wrong)).rejects.toThrow();
    }
    expect(await head()).toBe(before);
  });
});

describe("eating it", () => {
  it("counts down, and takes the last off the list", async () => {
    const { id } = await addLeftover(ctx, DAL);
    expect(await eatLeftover(ctx, id)).toMatchObject({ portions: 2 });
    expect(await subject()).toBe("Ate leftovers: Dal, 2 portions left");
    expect(await eatLeftover(ctx, id, "all")).toBeNull();
    expect(await subject()).toBe("Ate the last of: Dal");
    expect(await readLeftovers(ctx)).toEqual([]);
    await expect(eatLeftover(ctx, id)).rejects.toThrow("gone");
  });

  it("comes back as it was with its own id (Undo)", async () => {
    const { id, ...fields } = await addLeftover(ctx, DAL);
    await eatLeftover(ctx, id, "all");
    await addLeftover(ctx, { id, ...fields });
    expect(await readLeftovers(ctx)).toEqual([{ id, ...fields }]);
    /* And back over a change, in the same file. */
    await moveLeftover(ctx, id, "freezer", "2026-12-21");
    await addLeftover(ctx, { id, ...fields });
    expect(await readLeftovers(ctx)).toEqual([{ id, ...fields }]);
  });
});

describe("changing it", () => {
  it("keeps what is absent, clears a day set by hand, commits only a change", async () => {
    const { id } = await addLeftover(ctx, { ...DAL, eatBy: "2026-12-30" });
    const before = await head();
    await updateLeftover(ctx, id, { portions: 3 });
    expect(await head()).toBe(before);
    expect(await updateLeftover(ctx, id, { made: "2026-12-19" })).toMatchObject(
      { made: "2026-12-19", eatBy: "2026-12-30", portions: 3 },
    );
    expect(await updateLeftover(ctx, id, { eatBy: null })).not.toHaveProperty(
      "eatBy",
    );
    await removeLeftover(ctx, id);
    expect(await subject()).toBe("Remove leftovers: Dal");
  });

  it("goes to the freezer and comes back to thaw", async () => {
    const { id } = await addLeftover(ctx, { ...DAL, eatBy: "2026-12-22" });
    expect(await moveLeftover(ctx, id, "freezer", "2026-12-21")).toEqual({
      id,
      recipe: "dal",
      name: "Dal",
      made: "2026-12-20",
      place: "freezer",
      since: "2026-12-21",
      portions: 3,
    });
    expect(await subject()).toBe("Move leftovers: Dal to the freezer");
    expect(await moveLeftover(ctx, id, "fridge", "2026-12-24")).toMatchObject({
      place: "fridge",
      since: "2026-12-24",
      thawed: true,
    });
  });
});

describe("what to eat first", () => {
  it("goes by the recipe, then the USDA, soonest first", async () => {
    const dal = await addLeftover(ctx, DAL);
    const rice = await addLeftover(ctx, {
      name: "Rice",
      made: "2026-12-19",
      place: "fridge",
      portions: 1,
    });
    const jam = await addLeftover(ctx, {
      name: "Plum jam",
      made: "2026-12-01",
      place: "fridge",
      portions: 1,
    });
    const views = await readLeftoverViews(ctx, "2026-12-21");
    expect(views.map(({ id, until, status }) => [id, until, status])).toEqual([
      [dal.id, "2026-12-22", "soon"],
      [rice.id, "2026-12-23", "fine"],
      [jam.id, undefined, "undated"],
    ]);
    expect(views[0]).toMatchObject({
      open: true,
      why: "The recipe says 2 days in the fridge.",
    });
    const [late] = await readLeftoverViews(ctx, "2026-12-23");
    expect(late).toMatchObject({ id: dal.id, status: "late" });
    /* A recipe's own page. */
    expect(
      (await readLeftoverViews(ctx, "2026-12-21", ["dal"])).map(({ id }) => id),
    ).toEqual([dal.id]);
  });

  it("counts a freezer's months from the day it went in, a thaw from then", async () => {
    const { id } = await addLeftover(ctx, DAL);
    await moveLeftover(ctx, id, "freezer", "2026-12-22");
    expect((await readLeftoverViews(ctx, "2026-12-23"))[0].until).toBe(
      "2027-04-22",
    );
    await moveLeftover(ctx, id, "fridge", "2026-12-24");
    expect((await readLeftoverViews(ctx, "2026-12-24"))[0]).toMatchObject({
      until: "2026-12-28",
      why: "Once thawed: The USDA says 3 to 4 days in the fridge.",
    });
  });

  it("goes by the day the cook set", async () => {
    await addLeftover(ctx, { ...DAL, eatBy: "2026-12-29" });
    expect((await readLeftoverViews(ctx, "2026-12-21"))[0]).toMatchObject({
      until: "2026-12-29",
      why: "The day you set.",
    });
  });

  it("skips a file that is no entry", async () => {
    const { id } = await addLeftover(ctx, DAL);
    await writeFile(
      join(contentDirectory, "leftovers", `${"0".repeat(26)}.json`),
      "<<<<<<< ours",
    );
    expect((await readLeftovers(ctx)).map((entry) => entry.id)).toEqual([id]);
  });
});

describe("the recipe changing", () => {
  it("follows a rename in the rename's own commit", async () => {
    await addLeftover(ctx, DAL);
    const before = (await git.log()).total;
    await updateRecipe(ctx, "dal", { slug: "red-dal" });
    expect((await git.log()).total).toBe(before + 1);
    expect((await readLeftovers(ctx))[0]).toMatchObject({ recipe: "red-dal" });
    expect((await git.status()).isClean()).toBe(true);
  });

  it("stays when the recipe goes, by name", async () => {
    await addLeftover(ctx, DAL);
    await deleteRecipe(ctx, "dal");
    expect((await readLeftoverViews(ctx, "2026-12-21"))[0]).toMatchObject({
      name: "Dal",
      open: false,
      until: "2026-12-24",
    });
  });
});

describe("the page's actions", () => {
  it("needs someone signed in", async () => {
    expect(await putAwayLeftover(DAL)).toEqual({
      error: "Sign in to keep track of leftovers.",
    });
    expect(await readLeftovers(ctx)).toEqual([]);
  });

  it("writes as them and refreshes both pages", async () => {
    signedIn = "cook@test.local";
    resetRevalidatedPaths();
    expect(await putAwayLeftover(DAL)).toEqual({ ok: true });
    expect(revalidatedPaths.map(({ path }) => path)).toEqual(
      expect.arrayContaining(["/leftovers", "/recipe/dal"]),
    );
    expect((await git.log()).latest?.author_email).toBe("cook@test.local");
    const [{ id }] = await readLeftovers(ctx);
    expect(await ateLeftover(id, true)).toEqual({ ok: true });
    expect(await ateLeftover(id, true)).toEqual({
      error: "That is gone from the leftovers.",
    });
    expect(await putAwayLeftover({ ...DAL, portions: 0 })).toEqual({
      error: "Portions are at least 1",
    });
  });
});
