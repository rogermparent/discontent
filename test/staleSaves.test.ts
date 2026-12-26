// @vitest-environment node
//
// A save never lands over a change it hasn't seen: the edit forms' version
// check (engine and actions), the index entry that goes with the stored
// record, a form left open over a rename or a delete, and the curation seats
// reading what they patch inside the write's lock. Real engine, real recipe,
// group and term configs, a tmpdir with a real git repository.

import {
  mkdtemp,
  outputFile,
  pathExists,
  readFile,
  readJson,
  rm,
  writeFile,
} from "fs-extra";
import { simpleGit } from "simple-git";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { contentVersion } from "@discontent/cms/content/contentVersion";
import { derivedContentPaths } from "@discontent/cms/content/derivedPaths";
import { ContentChangedError } from "@discontent/cms/content/errors";
import { readContentIndex } from "@discontent/cms/content/readContentIndex";
import { updateContent } from "@discontent/cms/content/updateContent";
import { BASE_VERSION_FIELD } from "@discontent/cms/forms/formState";
import { isOwnCommit } from "@discontent/cms/git/ownCommits";
import { withWriteLock } from "@discontent/cms/git/writeLock";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import { SAVE_AS_FIELD } from "recipe-website-common/controller/formState";
import { recipeContentConfig } from "recipe-website-common/controller/recipeContentConfig";
import { NO_TERM_RECORD } from "recipe-website-common/controller/termFormState";
import type { Group, Recipe } from "recipe-website-common/controller/types";

import { saveRecipe } from "../websites/recipe-website/editor/controller/actions";
import {
  createFeaturedRecipe,
  updateFeaturedRecipe,
} from "../websites/recipe-website/editor/controller/actions/featuredRecipes";
import { updateGroup as updateGroupAction } from "../websites/recipe-website/editor/controller/actions/groups";
import {
  createPage,
  updatePage,
} from "../websites/recipe-website/editor/controller/actions/pages";
import { resolveConflict } from "../websites/recipe-website/editor/controller/actions/sync";
import { recipeContentTypes } from "../websites/recipe-website/editor/controller/contentTypes";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import { gitRestore } from "../websites/recipe-website/editor/controller/curation/git";
import {
  createGroup,
  removeItem,
  updateGroup,
} from "../websites/recipe-website/editor/controller/curation/groups";
import {
  createRecipe,
  deleteRecipe,
  updateRecipe,
} from "../websites/recipe-website/editor/controller/curation/recipes";
import {
  createTerm,
  renameTerm,
  updateTerm,
} from "../websites/recipe-website/editor/controller/curation/terms";
import { submitTermForm } from "../websites/recipe-website/editor/controller/termForm";
import { refreshAfterForeignWrites } from "../websites/recipe-website/editor/controller/instance/start";
import { readConflictChoices } from "../websites/recipe-website/editor/controller/sync/conflicts";
import { auth } from "./stub_auth.js";
import { redirects, resetRedirects } from "./stub_navigation.js";

let contentDirectory: string;
let ctx: CurationContext;
let previousContentDirectory: string | undefined;
const git = () => simpleGit({ baseDir: contentDirectory });

beforeEach(async () => {
  contentDirectory = await mkdtemp(join(tmpdir(), "stale-saves-"));
  ctx = { contentDirectory };
  previousContentDirectory = process.env.CONTENT_DIRECTORY;
  process.env.CONTENT_DIRECTORY = contentDirectory;
  vi.mocked(auth).mockResolvedValue({ user: { email: "a@example.com" } });
  resetRedirects();
  await git().init(["-b", "main"]);
  await git().addConfig("user.email", "a@example.com");
  await git().addConfig("user.name", "A");
  await writeFile(
    join(contentDirectory, ".gitignore"),
    derivedContentPaths(recipeContentTypes),
  );
  await git().add(".");
  await git().commit("Initial commit");
});

afterEach(async () => {
  await closeCachedEnvironments();
  vi.mocked(auth).mockReset();
  if (previousContentDirectory === undefined) {
    delete process.env.CONTENT_DIRECTORY;
  } else {
    process.env.CONTENT_DIRECTORY = previousContentDirectory;
  }
  await rm(contentDirectory, { recursive: true, force: true });
});

const recipePath = (slug: string) =>
  join(contentDirectory, "recipes/data", slug, "recipe.json");
const stored = (slug: string): Promise<Recipe> => readJson(recipePath(slug));
const storedGroup = (slug: string): Promise<Group> =>
  readJson(join(contentDirectory, "groups/data", slug, "group.json"));

async function indexKeys() {
  const { entries } = await readContentIndex({
    config: recipeContentConfig,
    contentDirectory,
  });
  return entries.map((entry) => (entry as { key: unknown }).key);
}

/** The edit form as opened on `recipe`, with `typed` over it. */
function formOf(recipe: Recipe, slug: string, typed: Record<string, string>) {
  const form = new FormData();
  form.set(BASE_VERSION_FIELD, contentVersion(recipe));
  form.set("name", recipe.name);
  form.set("slug", slug);
  (recipe.ingredients ?? []).forEach((line, index) =>
    form.set(`ingredients[${index}].ingredient`, line.ingredient),
  );
  for (const [key, value] of Object.entries(typed)) form.set(key, value);
  return form;
}

async function stew() {
  await createRecipe(ctx, {
    name: "Stew",
    slug: "stew",
    date: 1000,
    ingredients: ["1 lb beef"],
  });
  return stored("stew");
}

describe("contentVersion", () => {
  it("is the record's, whatever order its keys are in", () => {
    expect(contentVersion({ a: 1, b: { c: 2, d: undefined } })).toBe(
      contentVersion({ b: { c: 2 }, a: 1 }),
    );
    expect(contentVersion({ a: [1, 2] })).not.toBe(
      contentVersion({ a: [2, 1] }),
    );
  });
});

describe("the recipe form", () => {
  it("saves over the version it was opened on", async () => {
    const opened = await stew();
    await saveRecipe(
      1000,
      "stew",
      null,
      formOf(opened, "stew", { description: "Warm." }),
    );
    expect(redirects).toEqual(["/recipe/stew"]);
    expect((await stored("stew")).description).toBe("Warm.");
  });

  it("refuses a save over a newer version, and hands both back", async () => {
    const opened = await stew();
    await updateRecipe(ctx, "stew", {
      ingredients: ["1 lb beef", "2 carrots"],
      notes: ["Freezes well."],
    });
    const newer = await stored("stew");

    const state = await saveRecipe(
      1000,
      "stew",
      null,
      formOf(opened, "stew", { description: "Mine." }),
    );
    expect(state.message).toMatch(/changed since you opened it/);
    expect(state.changed).toEqual({
      slug: "stew",
      version: contentVersion(newer),
      record: newer,
    });
    expect(state.formData?.description).toBe("Mine.");
    expect(await stored("stew")).toEqual(newer);
    expect(redirects).toEqual([]);

    /* Sent again over the version it was shown, it goes through. */
    await saveRecipe(
      1000,
      "stew",
      null,
      formOf(newer, "stew", { description: "Mine.", "notes[0]": "Freezes." }),
    );
    expect(await stored("stew")).toMatchObject({
      description: "Mine.",
      notes: ["Freezes."],
    });
    expect((await stored("stew")).ingredients).toHaveLength(2);
  });

  it("is refused by a write that lands while it waits for the lock", async () => {
    const opened = await stew();
    let saving: ReturnType<typeof saveRecipe> | undefined;
    await withWriteLock(contentDirectory, "a slow writer", async () => {
      const form = formOf(opened, "stew", { description: "Mine." });
      saving = saveOutside(form);
      await new Promise((resolve) => setTimeout(resolve, 150));
      await updateRecipe(ctx, "stew", { prepTime: 20 });
    });
    const state = await saving!;
    expect(state.changed?.record).toMatchObject({ prepTime: 20 });
    expect((await stored("stew")).description).toBeUndefined();
  });

  it("follows a recipe renamed since: refused with the new slug, then saved there", async () => {
    const opened = await stew();
    await updateRecipe(ctx, "stew", { slug: "beef-stew" });
    const newer = await stored("beef-stew");
    const state = await saveRecipe(
      1000,
      "stew",
      null,
      formOf(opened, "stew", { description: "Mine." }),
    );
    expect(state.changed).toMatchObject({ slug: "beef-stew" });

    await saveRecipe(
      1000,
      "beef-stew",
      null,
      formOf(newer, "beef-stew", { description: "Mine." }),
    );
    expect(await stored("beef-stew")).toMatchObject({
      description: "Mine.",
      formerSlugs: ["stew"],
    });
    expect(await pathExists(recipePath("stew"))).toBe(false);
  });

  it("says a deleted recipe is gone, and can save what was typed as a new one", async () => {
    const opened = await stew();
    await deleteRecipe(ctx, "stew");
    const form = formOf(opened, "stew", { description: "Mine." });
    const state = await saveRecipe(1000, "stew", null, form);
    expect(state).toMatchObject({
      gone: true,
      message: expect.stringMatching(/was deleted since you opened it/),
      formData: { description: "Mine." },
    });
    form.set(SAVE_AS_FIELD, "new");
    await saveRecipe(1000, "stew", null, form);
    expect((await stored("stew")).description).toBe("Mine.");
  });

  it("refuses an overwrite of another slug too, before it deletes anything", async () => {
    const opened = await stew();
    await createRecipe(ctx, {
      name: "Pie",
      slug: "pie",
      ingredients: ["1 egg"],
    });
    await updateRecipe(ctx, "stew", { prepTime: 5 });
    const form = formOf(opened, "stew", { slug: "pie" });
    form.set(SAVE_AS_FIELD, "overwrite");
    const state = await saveRecipe(1000, "stew", null, form);
    expect(state.changed).toBeDefined();
    expect((await stored("pie")).name).toBe("Pie");
  });

  it("still writes a post that names no version", async () => {
    const opened = await stew();
    await updateRecipe(ctx, "stew", { prepTime: 5 });
    const form = formOf(opened, "stew", { description: "Script." });
    form.delete(BASE_VERSION_FIELD);
    await saveRecipe(1000, "stew", null, form);
    expect((await stored("stew")).description).toBe("Script.");
  });
});

/** A timer of the module's: what it runs isn't inside the test's lock hold. */
const outside = (() => {
  const queue: (() => void)[] = [];
  const timer = setInterval(() => queue.shift()?.(), 5);
  timer.unref();
  return (run: () => void) => queue.push(run);
})();
function saveOutside(form: FormData): ReturnType<typeof saveRecipe> {
  return new Promise((resolve, reject) => {
    outside(() => {
      saveRecipe(1000, "stew", null, form).then(resolve, reject);
    });
  });
}

describe("the engine", () => {
  it("leaves one index entry when the caller's date is an old one", async () => {
    await stew();
    await updateRecipe(ctx, "stew", { date: 5000 });
    await updateContent({
      config: recipeContentConfig,
      slug: "stew",
      currentSlug: "stew",
      currentIndexKey: [1000, "stew"],
      data: { ...(await stored("stew")), date: 1000 },
      contentDirectory,
    });
    expect(await indexKeys()).toEqual([[1000, "stew"]]);
  });

  it("checks expectVersion and writes nothing when it differs", async () => {
    const opened = await stew();
    await updateRecipe(ctx, "stew", { prepTime: 5 });
    const before = await readFile(recipePath("stew"), "utf8");
    await expect(
      updateContent({
        config: recipeContentConfig,
        slug: "stew",
        currentSlug: "stew",
        currentIndexKey: [1000, "stew"],
        data: opened,
        expectVersion: contentVersion(opened),
        contentDirectory,
      }),
    ).rejects.toBeInstanceOf(ContentChangedError);
    expect(await readFile(recipePath("stew"), "utf8")).toBe(before);
  });
});

describe("the group form", () => {
  it("refuses a plan that changed, with the rows as sent", async () => {
    await stew();
    await createGroup(ctx, {
      name: "Week",
      slug: "week",
      date: 1,
      items: [{ recipe: "stew" }],
    });
    const opened = await storedGroup("week");
    await updateGroup(ctx, "week", { description: "Newer." });
    const form = new FormData();
    form.set(BASE_VERSION_FIELD, contentVersion(opened));
    form.set("name", "Week");
    form.set("kind", "meal-plan");
    form.set("slug", "week");
    form.set("items[0].recipe", "stew");
    form.set("items[0].scale", "2");
    const state = await updateGroupAction(1, "week", null, form);
    expect(state.changed?.record).toMatchObject({ description: "Newer." });
    expect(state.formData).toMatchObject({
      name: "Week",
      items: [{ recipe: "stew", scale: "2" }],
    });
    expect((await storedGroup("week")).items).toEqual([{ recipe: "stew" }]);
  });
});

describe("curation writes that overlap", () => {
  const plain = (name: string, slug: string, more = {}) =>
    createRecipe(ctx, { name, slug, ingredients: ["1 cup flour"], ...more });

  it("two dishes taken off one plan at once both stay off", async () => {
    for (const slug of ["pie", "soup", "bread"]) await plain(slug, slug);
    await createGroup(ctx, {
      name: "Week",
      slug: "week",
      items: [{ recipe: "pie" }, { recipe: "soup" }, { recipe: "bread" }],
    });
    await Promise.all([
      removeItem(ctx, "week", { recipe: "pie" }),
      removeItem(ctx, "week", { recipe: "soup" }),
    ]);
    expect((await storedGroup("week")).items).toEqual([{ recipe: "bread" }]);
  });

  it("an edit beside a linked recipe's rename keeps the new link", async () => {
    await plain("Crust", "crust");
    await plain("Pie", "pie", { ingredients: ["1 [crust](/recipe/crust)"] });
    await Promise.all([
      updateRecipe(ctx, "crust", { slug: "pie-crust" }),
      updateRecipe(ctx, "pie", { description: "Good." }),
    ]);
    const pie = await stored("pie");
    expect(pie.description).toBe("Good.");
    expect(pie.ingredients?.[0].ingredient).toContain("/recipe/pie-crust");
  });

  it("an edit beside a term's rename keeps the new tag, on a recipe and a plan", async () => {
    await createTerm(ctx, { label: "Cookies" });
    await plain("Stew", "stew", { tags: ["cookies"] });
    await createGroup(ctx, {
      name: "Week",
      slug: "week",
      tags: ["cookies"],
      items: [{ recipe: "stew" }],
    });
    await Promise.all([
      renameTerm(ctx, "cookies", { to: "biscuits" }),
      updateRecipe(ctx, "stew", { prepTime: 5 }),
      updateGroup(ctx, "week", { description: "Mine." }),
    ]);
    expect(await stored("stew")).toMatchObject({
      prepTime: 5,
      tags: ["biscuits"],
    });
    expect(await storedGroup("week")).toMatchObject({
      description: "Mine.",
      tags: ["biscuits"],
    });
  });

  it("two edits of one term both hold", async () => {
    await createTerm(ctx, { label: "Soup" });
    await Promise.all([
      updateTerm(ctx, "soup", { description: "Warm." }),
      updateTerm(ctx, "soup", { aliases: ["broth"] }),
    ]);
    expect(
      await readJson(
        join(contentDirectory, "taxonomies/tag/data/soup/term.json"),
      ),
    ).toMatchObject({ description: "Warm.", aliases: ["broth"] });
  });
});

describe("another process's write", () => {
  it("refreshes the editor's caches; this process's own doesn't", async () => {
    const refresh = vi.fn(async () => {});
    const start = (await git().revparse(["HEAD"])).trim();
    await stew();
    const own = (await git().revparse(["HEAD"])).trim();
    expect(isOwnCommit(own)).toBe(true);
    expect(
      await refreshAfterForeignWrites(contentDirectory, own, start, refresh),
    ).toBe(false);

    /* A commit this process didn't make, with an own one on top of it. */
    await outputFile(
      join(contentDirectory, "recipes/data/x/recipe.json"),
      "{}",
    );
    await git().add(".");
    await git().commit("Update recipe: x");
    await updateRecipe(ctx, "stew", { prepTime: 5 });
    const head = (await git().revparse(["HEAD"])).trim();
    expect(
      await refreshAfterForeignWrites(contentDirectory, head, own, refresh),
    ).toBe(true);
    expect(refresh).toHaveBeenCalledTimes(1);

    /* Only the shopping list moved: nothing cached says anything about it. */
    await outputFile(join(contentDirectory, "shopping/items/a.json"), "{}");
    await git().add(".");
    await git().commit("shopping");
    const shopping = (await git().revparse(["HEAD"])).trim();
    expect(
      await refreshAfterForeignWrites(
        contentDirectory,
        shopping,
        head,
        refresh,
      ),
    ).toBe(false);
  });
});

describe("a sync conflict where one side deleted the recipe", () => {
  const photo = "uploads/recipe/stew/uploads/crème.jpg";

  /** `main` deletes it, `other` edits it (or the other way round). */
  async function conflict(deleted: "ours" | "theirs") {
    await stew();
    await outputFile(join(contentDirectory, photo), "photo");
    await git().add(".");
    await git().commit("photo");
    await git().checkoutLocalBranch("other");
    const edit = async () => {
      const recipe = await stored("stew");
      await outputFile(
        recipePath("stew"),
        JSON.stringify({ ...recipe, description: "Edited." }, null, 2),
      );
      await git().add(".");
      await git().commit("edit");
    };
    const remove = async () => {
      await git().raw(["rm", "-r", "-q", "recipes/data/stew", "uploads"]);
      await git().commit("delete");
    };
    await (deleted === "ours" ? edit() : remove());
    await git().checkout("main");
    await (deleted === "ours" ? remove() : edit());
    await git()
      .raw(["merge", "other"])
      .catch(() => undefined);
    const status = await git().status();
    expect(status.conflicted).toEqual(["recipes/data/stew/recipe.json"]);
  }

  const choose = (choice: string) => {
    const form = new FormData();
    form.set("path", "recipes/data/stew/recipe.json");
    form.set("choice", choice);
    return resolveConflict(null, form);
  };

  for (const side of ["ours", "theirs"] as const) {
    const other = side === "ours" ? "theirs" : "ours";
    it(`settles as deleted when ${side} deleted it`, async () => {
      await conflict(side);
      const [choice] = await readConflictChoices(contentDirectory, [
        { path: "recipes/data/stew/recipe.json", label: "Recipe: stew" },
      ]);
      expect(choice[side].deleted).toBe(true);
      expect(choice[other].deleted).toBeUndefined();
      expect(await choose(side)).toBeNull();
      expect((await git().status()).conflicted).toEqual([]);
      expect(await pathExists(recipePath("stew"))).toBe(false);
      expect(await pathExists(join(contentDirectory, photo))).toBe(false);
    });

    it(`keeps the recipe and its photo when ${side} deleted it`, async () => {
      await conflict(side);
      expect(await choose(other)).toBeNull();
      const status = await git().status();
      expect(status.conflicted).toEqual([]);
      expect((await stored("stew")).description).toBe("Edited.");
      expect(await readFile(join(contentDirectory, photo), "utf8")).toBe(
        "photo",
      );
    });
  }

  it("refuses a path no merge is waiting on", async () => {
    await stew();
    expect(await choose("ours")).toBe("That file isn't waiting for a choice.");
    expect(await pathExists(recipePath("stew"))).toBe(true);
  });
});

describe("restoring a version whose photo's name has an accent", () => {
  it("brings the recipe and the photo back", async () => {
    await stew();
    const photo = "uploads/recipe/stew/uploads/crème brûlée.jpg";
    await outputFile(join(contentDirectory, photo), "one");
    await git().add(".");
    await git().commit("photo");
    const rev = (await git().revparse(["HEAD"])).trim();
    await updateRecipe(ctx, "stew", { description: "Later." });
    await outputFile(join(contentDirectory, photo), "two");
    await git().add(".");
    await git().commit("another photo");
    await gitRestore(ctx, { type: "recipe", slug: "stew", rev });
    expect((await stored("stew")).description).toBeUndefined();
    expect(await readFile(join(contentDirectory, photo), "utf8")).toBe("one");
  });
});

describe("a page's, a feature's or a term's form over a newer version", () => {
  const fields = (typed: Record<string, string>, version?: string) => {
    const form = new FormData();
    for (const [key, value] of Object.entries(typed)) form.set(key, value);
    if (version) form.set(BASE_VERSION_FIELD, version);
    return form;
  };
  const read = (path: string) => readJson(join(contentDirectory, path));
  /** The version the form's page would have handed it. */
  const versionOf = async (path: string) => contentVersion(await read(path));
  const commits = async () => (await git().log()).total;

  it("refuses the page's save, says what is there now, and takes it over that", async () => {
    const file = "pages/data/about/page.json";
    const page = { name: "About", slug: "about", date: "1970-01-01T00:00:01" };
    await createPage(null, fields({ ...page, content: "One." }));
    const opened = await versionOf(file);
    await updatePage(
      1000,
      "about",
      null,
      fields({ ...page, content: "Two." }, opened),
    );
    const before = await commits();

    const mine = { ...page, name: "About us", content: "One." };
    const state = await updatePage(1000, "about", null, fields(mine, opened));
    expect(state).toMatchObject({
      message:
        "This page changed since you opened it, so nothing was saved yet.",
      changed: { slug: "about", record: { name: "About", content: "Two." } },
      formData: { name: "About us" },
    });
    expect(await commits()).toBe(before);

    await updatePage(1000, "about", null, fields(mine, state.changed!.version));
    expect(await read(file)).toMatchObject({ name: "About us" });
  });

  it("says a page that is not there any more was deleted or renamed", async () => {
    const page = { name: "About", slug: "about", date: "1970-01-01T00:00:01" };
    await createPage(null, fields({ ...page, content: "One." }));
    const opened = await versionOf("pages/data/about/page.json");
    await updatePage(
      1000,
      "about",
      null,
      fields({ ...page, slug: "us", content: "One." }, opened),
    );
    expect(
      await updatePage(
        1000,
        "about",
        null,
        fields({ ...page, content: "Mine." }, opened),
      ),
    ).toMatchObject({
      gone: true,
      message:
        "This page was deleted or renamed since you opened it, so nothing was saved.",
    });
  });

  it("refuses the feature's save", async () => {
    await stew();
    const feature = {
      recipe: "stew",
      slug: "front",
      date: "1970-01-01T00:00:01",
    };
    await createFeaturedRecipe(null, fields({ ...feature, note: "One." }));
    const file = "featured-recipes/data/front/featured-recipe.json";
    const opened = await versionOf(file);
    await updateFeaturedRecipe(
      1000,
      "front",
      null,
      fields({ ...feature, note: "Two." }, opened),
    );
    const state = await updateFeaturedRecipe(
      1000,
      "front",
      null,
      fields({ ...feature, note: "Mine." }, opened),
    );
    expect(state.changed).toMatchObject({
      slug: "front",
      record: { recipe: "stew", note: "Two." },
    });
    expect(await read(file)).toMatchObject({ note: "Two." });
  });

  it("refuses the term's save, before and under the lock", async () => {
    const file = "taxonomies/tag/data/soups/term.json";
    await createTerm(ctx, { label: "Soups", slug: "soups" });
    const opened = await versionOf(file);
    await updateTerm(ctx, "soups", { description: "Theirs." });
    const outcome = await submitTermForm(
      ctx,
      { kind: "edit", slug: "soups" },
      fields({ label: "Hot soups" }, opened),
    );
    expect(outcome).toMatchObject({
      ok: false,
      state: {
        changed: {
          slug: "soups",
          version: await versionOf(file),
          record: { label: "Soups", description: "Theirs." },
        },
        formData: { label: "Hot soups" },
      },
    });
    await expect(
      updateTerm(ctx, "soups", { label: "No" }, { expectVersion: opened }),
    ).rejects.toBeInstanceOf(ContentChangedError);

    /* One that lands while the save waits for the lock. */
    const now = await versionOf(file);
    let release!: () => void;
    const held = withWriteLock(
      contentDirectory,
      "test",
      () => new Promise<void>((resolve) => (release = resolve)),
    );
    const waiting = updateTerm(
      ctx,
      "soups",
      { label: "Late" },
      { expectVersion: now },
    );
    waiting.catch(() => {});
    await new Promise((resolve) => setTimeout(resolve, 200));
    await outputFile(
      join(contentDirectory, file),
      JSON.stringify({ label: "Soups", date: 1 }),
    );
    release();
    await held;
    await expect(waiting).rejects.toBeInstanceOf(ContentChangedError);

    expect(
      await submitTermForm(
        ctx,
        { kind: "edit", slug: "soups" },
        fields({ label: "Hot soups" }, await versionOf(file)),
      ),
    ).toMatchObject({ ok: true });
  });

  it("tells a term's record made since from one deleted since", async () => {
    const target = { kind: "edit", slug: "soups" } as const;
    const bare = fields({ label: "Soups" }, NO_TERM_RECORD);
    await createTerm(ctx, { label: "Broths", slug: "soups" });
    expect(await submitTermForm(ctx, target, bare)).toMatchObject({
      ok: false,
      state: { changed: { record: { label: "Broths" } } },
    });

    const opened = await versionOf("taxonomies/tag/data/soups/term.json");
    await rm(join(contentDirectory, "taxonomies/tag/data/soups"), {
      recursive: true,
    });
    expect(
      await submitTermForm(ctx, target, fields({ label: "Soups" }, opened)),
    ).toMatchObject({ ok: false, state: { gone: true } });
    expect(await submitTermForm(ctx, target, bare)).toMatchObject({ ok: true });
  });
});
