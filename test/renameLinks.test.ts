// @vitest-environment node
//
// 52b: a recipe rename rewrites the links to it — the rewriter itself, the
// summary the result carries, and the rename against a real repository: the
// links in other recipes (and the renamed one), the groups, terms and the
// shopping lists all in the rename's one commit, the indexes in step.

import { mkdir, mkdtemp, readdir, readJson, rm, writeFile } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { simpleGit, type SimpleGit } from "simple-git";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { derivedContentPaths } from "@discontent/cms/content/derivedPaths";
import { getContentDatabase } from "@discontent/cms/content/database";
import type { ContentWriteResult } from "@discontent/cms/content/types";
import { updateContent } from "@discontent/cms/content/updateContent";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";

import buildRecipeIndexValue from "../websites/recipe-website/common/controller/buildIndexValue";
import { recipeContentConfig } from "../websites/recipe-website/common/controller/recipeContentConfig";
import type {
  Recipe,
  RecipeEntryKey,
  RecipeEntryValue,
} from "../websites/recipe-website/common/controller/types";
import {
  isSiteHost,
  rewriteRecipeLinks,
  rewriteRecipeLinksDeep,
} from "../websites/recipe-website/common/util/recipeLinkRewrite";
import { recipeContentTypes } from "../websites/recipe-website/editor/controller/contentTypes";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import { gitLog } from "../websites/recipe-website/editor/controller/curation/git";
import { feature } from "../websites/recipe-website/editor/controller/curation/featured";
import { createGroup } from "../websites/recipe-website/editor/controller/curation/groups";
import {
  createRecipe,
  updateRecipe,
} from "../websites/recipe-website/editor/controller/curation/recipes";
import {
  addToShopping,
  createShoppingList,
  editShoppingList,
  readShoppingItems,
  shoppingListPaths,
} from "../websites/recipe-website/editor/controller/curation/shopping";
import { createTerm } from "../websites/recipe-website/editor/controller/curation/terms";
import {
  parseRenameNotice,
  relinkedOf,
  renameNoticeQuery,
} from "../websites/recipe-website/editor/controller/renameFollow";

const rw = (text: string, from = "pie", to = "custard-pie") =>
  rewriteRecipeLinks(text, from, to);

describe("rewriteRecipeLinks", () => {
  it("rewrites a markdown link, keeping its anchor, query, subpath and title", () => {
    expect(rw("[Pie](/recipe/pie)")).toEqual({
      text: "[Pie](/recipe/custard-pie)",
      count: 1,
    });
    expect(rw("[crust](/recipe/pie#crust)").text).toBe(
      "[crust](/recipe/custard-pie#crust)",
    );
    expect(rw("[half](/recipe/pie?scale=1/2#top)").text).toBe(
      "[half](/recipe/custard-pie?scale=1/2#top)",
    );
    expect(rw("[cook](/recipe/pie/cook)").text).toBe(
      "[cook](/recipe/custard-pie/cook)",
    );
    expect(rw("[x](/recipe/pie/)").text).toBe("[x](/recipe/custard-pie/)");
    expect(rw('[Pie](/recipe/pie "The pie")').text).toBe(
      '[Pie](/recipe/custard-pie "The pie")',
    );
    expect(rw("[Pie](</recipe/pie>)").text).toBe(
      "[Pie](</recipe/custard-pie>)",
    );
    expect(rw("[pie]: /recipe/pie").text).toBe("[pie]: /recipe/custard-pie");
    expect(rw('<a href="/recipe/pie">pie</a>').text).toBe(
      '<a href="/recipe/custard-pie">pie</a>',
    );
  });

  it("never touches a slug the old one is a prefix of, or one that ends in it", () => {
    for (const text of [
      "[crust](/recipe/pie-crust)",
      "[x](/recipe/pie2)",
      "[x](/recipe/pie_old)",
      "[x](/recipe/pie.html)",
      "[x](/recipe/apple-pie)",
    ]) {
      expect(rw(text)).toEqual({ text, count: 0 });
    }
    /* And the other way round: renaming `pie-crust` leaves `pie` alone. */
    expect(
      rewriteRecipeLinks(
        "[a](/recipe/pie) [b](/recipe/pie-crust)",
        "pie-crust",
        "flaky-crust",
      ),
    ).toEqual({
      text: "[a](/recipe/pie) [b](/recipe/flaky-crust)",
      count: 1,
    });
  });

  it("handles punctuation, parentheses and several links on one line", () => {
    expect(rw("1 batch [Pie Crust](/recipe/pie) (chilled)").text).toBe(
      "1 batch [Pie Crust](/recipe/custard-pie) (chilled)",
    );
    expect(rw("(see [the pie](/recipe/pie#step-2))").text).toBe(
      "(see [the pie](/recipe/custard-pie#step-2))",
    );
    expect(rw("Make /recipe/pie, then /recipe/pie.").text).toBe(
      "Make /recipe/custard-pie, then /recipe/custard-pie.",
    );
    expect(
      rw("[a](/recipe/pie) or [b](/recipe/pie#x), not [c](/recipe/pie-crust)"),
    ).toEqual({
      text: "[a](/recipe/custard-pie) or [b](/recipe/custard-pie#x), not [c](/recipe/pie-crust)",
      count: 2,
    });
    expect(rw("**/recipe/pie**").text).toBe("**/recipe/custard-pie**");
  });

  it("leaves a path inside a longer one alone", () => {
    for (const text of [
      "![photo](/uploads/recipe/pie/uploads/a.jpg)",
      "[x](/en/recipe/pie)",
      "[x](foo/recipe/pie)",
      "[x](//recipe/pie)",
    ]) {
      expect(rw(text)).toEqual({ text, count: 0 });
    }
  });

  it("rewrites absolute links on this site's hosts only", () => {
    expect(rw("[p](http://uraninite:3000/recipe/pie#a)").text).toBe(
      "[p](http://uraninite:3000/recipe/custard-pie#a)",
    );
    expect(rw("[p](http://localhost:3000/recipe/pie)").text).toBe(
      "[p](http://localhost:3000/recipe/custard-pie)",
    );
    expect(rw("[p](http://192.168.1.20/recipe/pie)").text).toBe(
      "[p](http://192.168.1.20/recipe/custard-pie)",
    );
    expect(rw("[p](https://kitchen.local/recipe/pie)").text).toBe(
      "[p](https://kitchen.local/recipe/custard-pie)",
    );
    const external = "[p](https://www.example.com/recipe/pie)";
    expect(rw(external)).toEqual({ text: external, count: 0 });
    expect(isSiteHost("uraninite:3000")).toBe(true);
    expect(isSiteHost("[::1]:3000")).toBe(true);
    expect(isSiteHost("pi.home.arpa")).toBe(true);
    expect(isSiteHost("sallysbakingaddiction.com")).toBe(false);
    expect(isSiteHost("8.8.8.8")).toBe(false);
  });

  it("never reads a path inside an absolute URL as a link of its own", () => {
    for (const text of [
      "[x](https://ex.com/x?next=/recipe/pie)",
      "https://ex.com/a,/recipe/pie",
      "<https://ex.com/r|/recipe/pie>",
      "[x](http://localhost:3000/x?next=/recipe/pie)",
    ]) {
      expect(rw(text)).toEqual({ text, count: 0 });
    }
    /* A site link's own path follows; a path in its query does not. */
    expect(rw("http://localhost:3000/recipe/pie?from=/recipe/pie")).toEqual({
      text: "http://localhost:3000/recipe/custard-pie?from=/recipe/pie",
      count: 1,
    });
    /* And a link right after an external one is still a link. */
    expect(rw("[x](https://ex.com/a),[y](/recipe/pie)").text).toBe(
      "[x](https://ex.com/a),[y](/recipe/custard-pie)",
    );
    expect(rw('<a href="https://ex.com/r">/recipe/pie</a>').text).toBe(
      '<a href="https://ex.com/r">/recipe/custard-pie</a>',
    );
    expect(rw("See https://ex.com/r and /recipe/pie.").text).toBe(
      "See https://ex.com/r and /recipe/custard-pie.",
    );
  });

  it("is a no-op for an unchanged slug or a text that never names it", () => {
    const text = "[Pie](/recipe/pie)";
    expect(rewriteRecipeLinks(text, "pie", "pie")).toEqual({ text, count: 0 });
    expect(rw("Nothing here.")).toEqual({ text: "Nothing here.", count: 0 });
  });
});

describe("rewriteRecipeLinksDeep", () => {
  it("rewrites every string in place and leaves keys and bare slugs alone", () => {
    const record = {
      description: "Uses [pie](/recipe/pie).",
      recipe: "pie",
      pinned: ["pie"],
      "/recipe/pie": "a key is not a link",
      instructions: [
        { text: "Bake [the pie](/recipe/pie#bake)." },
        {
          name: "Crust",
          choice: "Then make",
          instructions: [{ text: "See /recipe/pie?scale=2" }],
        },
      ],
      notes: ["[a](/recipe/pie) [b](/recipe/pie)"],
      count: 3,
    };
    expect(rewriteRecipeLinksDeep(record, "pie", "tart")).toBe(5);
    expect(record).toEqual({
      description: "Uses [pie](/recipe/tart).",
      recipe: "pie",
      pinned: ["pie"],
      "/recipe/pie": "a key is not a link",
      instructions: [
        { text: "Bake [the pie](/recipe/tart#bake)." },
        {
          name: "Crust",
          choice: "Then make",
          instructions: [{ text: "See /recipe/tart?scale=2" }],
        },
      ],
      notes: ["[a](/recipe/tart) [b](/recipe/tart)"],
      count: 3,
    });
  });
});

describe("relinkedOf / the rename notice", () => {
  const result: ContentWriteResult = {
    pagination: [],
    aggregates: [],
    dependents: [
      {
        contentType: "recipes",
        pagination: [],
        aggregates: [],
        updatedSlugs: ["custard-pie", "apple-pie"],
      },
      {
        contentType: "groups",
        pagination: [],
        aggregates: [],
        updatedSlugs: ["week-1"],
      },
      {
        contentType: "groups",
        pagination: [],
        aggregates: [],
        updatedSlugs: ["week-1", "week-2"],
      },
      {
        contentType: "featured-recipes",
        pagination: [],
        aggregates: [],
        updatedSlugs: ["feature-1"],
      },
    ],
    renamePaths: ["shopping/items/a.json", "shopping/items/b.json"],
  };

  it("unions the dependents by kind, leaving the renamed recipe out", () => {
    expect(relinkedOf(result, "custard-pie")).toEqual({
      recipes: ["apple-pie"],
      groups: ["week-1", "week-2"],
      featured: ["feature-1"],
      shoppingItems: 2,
    });
    expect(
      relinkedOf({ pagination: [], aggregates: [], dependents: [] }, "x"),
    ).toEqual({ recipes: [] });
  });

  it("counts the shopping items only: the cooked log follows silently (71f)", () => {
    const renamePaths = ["shopping/items/a.json", "cooked/b.json"];
    expect(
      relinkedOf({ ...result, renamePaths }, "custard-pie").shoppingItems,
    ).toBe(1);
    expect(
      relinkedOf({ ...result, renamePaths: ["cooked/b.json"] }, "custard-pie"),
    ).not.toHaveProperty("shoppingItems");
  });

  it("round-trips through the redirect's query, features left out", () => {
    const query = renameNoticeQuery("pie", relinkedOf(result, "custard-pie"));
    expect(query).toBe("?renamed=pie&relinked=apple-pie&plans=2&shopping=2");
    const params = Object.fromEntries(new URLSearchParams(query.slice(1)));
    expect(parseRenameNotice(params)).toEqual({
      previousSlug: "pie",
      recipes: ["apple-pie"],
      recipeTotal: 1,
      plans: 2,
      terms: 0,
      shoppingItems: 2,
      skipped: 0,
    });
    /* Only features followed: no notice, so the URL stays the bare page. */
    expect(renameNoticeQuery("pie", { recipes: [], featured: ["f"] })).toBe("");
  });

  it("says when the shopping follow-through skipped something (Db6)", () => {
    const query = renameNoticeQuery("pie", { recipes: [] }, 2);
    expect(query).toBe("?renamed=pie&skipped=2");
    expect(
      parseRenameNotice(
        Object.fromEntries(new URLSearchParams(query.slice(1))),
      ),
    ).toMatchObject({ previousSlug: "pie", skipped: 2, shoppingItems: 0 });
  });

  it("reads a typed URL strictly", () => {
    expect(parseRenameNotice({})).toBeUndefined();
    expect(parseRenameNotice({ renamed: "pie" })).toBeUndefined();
    expect(
      parseRenameNotice({ renamed: "<b>", relinked: "apple-pie" }),
    ).toBeUndefined();
    expect(
      parseRenameNotice({ renamed: "pie", relinked: "a,<x>,b", plans: "-1" }),
    ).toEqual({
      previousSlug: "pie",
      recipes: ["a", "b"],
      recipeTotal: 2,
      plans: 0,
      terms: 0,
      shoppingItems: 0,
      skipped: 0,
    });
  });
});

/* ------------------------------------------------------------------ */
/* Against a real repository                                           */
/* ------------------------------------------------------------------ */

let contentDirectory: string;
let git: SimpleGit;
let ctx: CurationContext;

async function initTestRepo(directory: string): Promise<SimpleGit> {
  const repo = simpleGit({ baseDir: directory });
  await repo.init();
  await repo.addConfig("user.email", "curator@test.local");
  await repo.addConfig("user.name", "Test Curator");
  await repo.addConfig("commit.gpgsign", "false");
  /* Before the first LMDB open, or the indexes land in the initial commit. */
  await writeFile(
    join(directory, ".gitignore"),
    derivedContentPaths(recipeContentTypes),
  );
  await repo.add(".");
  await repo.commit("Initial commit");
  return repo;
}

describe("a recipe rename (52b)", () => {
  beforeEach(async () => {
    contentDirectory = await mkdtemp(join(tmpdir(), "rename-links-"));
    git = await initTestRepo(contentDirectory);
    ctx = {
      contentDirectory,
      author: { name: "Test Curator", email: "curator@test.local" },
    };
  });

  afterEach(async () => {
    await closeCachedEnvironments();
    await rm(contentDirectory, { recursive: true, force: true });
  });

  const recipeFile = (slug: string) => `recipes/data/${slug}/recipe.json`;
  const readRecipe = (slug: string): Promise<Recipe> =>
    readJson(join(contentDirectory, recipeFile(slug)));

  async function head(): Promise<string> {
    return (await git.revparse(["HEAD"])).trim();
  }

  async function commitsSince(since: string) {
    const { commits } = await gitLog(ctx);
    return commits.slice(
      0,
      commits.findIndex((commit) => commit.hash === since),
    );
  }

  async function arrange() {
    await createRecipe(ctx, {
      name: "Pie",
      tags: ["desserts"],
      ingredients: ["2 cups flour", "1 cup butter"],
      instructions: ["Bake."],
      notes: ["[Back to the top](/recipe/pie#top)"],
    });
    await createRecipe(ctx, {
      name: "Apple Pie",
      description: "Built on [our pie](/recipe/pie).",
      ingredients: [
        "1 [Pie Crust](/recipe/pie) (chilled)",
        "6 apples",
        "[the other crust](http://uraninite:3000/recipe/pie#crust)",
      ],
      instructions: [
        { text: "Roll [the pie dough](/recipe/pie?scale=2#roll)." },
        {
          name: "Lattice",
          choice: "Then top",
          instructions: [{ text: "Weave, as in /recipe/pie." }],
        },
        {
          name: "Crumble",
          choice: "Then top",
          instructions: [{ text: "Crumble." }],
        },
      ],
      notes: ["Not [the crust](/recipe/pie-crust)."],
    });
    await createRecipe(ctx, {
      name: "Pie Crust",
      ingredients: ["[itself](/recipe/pie-crust)"],
    });
    await createGroup(ctx, {
      name: "Week 1",
      description: "Starts with [pie](/recipe/pie).",
      items: [{ recipe: "pie", note: "the [pie](/recipe/pie)" }, "pie-crust"],
    });
    await createTerm(ctx, {
      label: "Desserts",
      description: "Mostly [pie](/recipe/pie).",
      pinned: ["pie"],
    });
    await addToShopping(ctx, { recipe: "pie" });
    const saved = await createShoppingList(ctx, { name: "Thanksgiving" });
    await addToShopping(
      { ...ctx, shoppingList: saved.list.id },
      { recipe: "apple-pie" },
    );
    return saved.list.id;
  }

  it("rewrites the links, groups, terms and lists in the rename's one commit", async () => {
    const saved = await arrange();
    const before = await head();

    const result = await updateRecipe(ctx, "pie", { slug: "custard-pie" });

    expect(result.slug).toBe("custard-pie");
    expect(result.previousSlug).toBe("pie");
    const mainItems = await readShoppingItems(ctx);
    const savedItems = await readShoppingItems({
      ...ctx,
      shoppingList: saved,
    });
    const repointed = [
      ...mainItems.filter((item) => item.recipe === "custard-pie"),
      ...savedItems.filter((item) =>
        item.for?.some((step) => step.slug === "custard-pie"),
      ),
    ];
    expect(result.relinked).toEqual({
      recipes: ["apple-pie"],
      groups: ["week-1"],
      terms: ["desserts"],
      shoppingItems: repointed.length,
    });
    expect(mainItems.length).toBeGreaterThan(0);
    /* Apple Pie's crust line went on through Pie (38d), so `for` is there. */
    expect(savedItems.some((item) => item.for?.length)).toBe(true);
    expect(repointed.length).toBe(
      mainItems.length +
        savedItems.filter((item) => item.for !== undefined).length,
    );
    expect(
      [...mainItems, ...savedItems].some(
        (item) =>
          item.recipe === "pie" ||
          item.for?.some((step) => step.slug === "pie"),
      ),
    ).toBe(false);

    /* One commit: the move, the recipe that links it, the group, the term, the items. */
    const commits = await commitsSince(before);
    expect(commits).toHaveLength(1);
    expect(commits[0].message).toBe("Update recipe: custard-pie");
    const files = [...commits[0].files].sort();
    expect(files).toContain(recipeFile("custard-pie"));
    expect(files).toContain(recipeFile("apple-pie"));
    expect(files).toContain("groups/data/week-1/group.json");
    expect(files).toContain("taxonomies/tag/data/desserts/term.json");
    expect(files).not.toContain(recipeFile("pie-crust"));
    expect(files.filter((file) => file.startsWith("shopping/")).length).toBe(
      repointed.length,
    );
    expect((await git.status()).isClean()).toBe(true);

    const apple = await readRecipe("apple-pie");
    expect(apple.description).toBe("Built on [our pie](/recipe/custard-pie).");
    expect(apple.ingredients?.map((line) => line.ingredient)).toEqual([
      '<Multiplyable baseNumber="1" /> [Pie Crust](/recipe/custard-pie) (chilled)',
      '<Multiplyable baseNumber="6" /> apples',
      "[the other crust](http://uraninite:3000/recipe/custard-pie#crust)",
    ]);
    expect(JSON.stringify(apple.instructions)).toContain(
      "/recipe/custard-pie?scale=2#roll",
    );
    expect(JSON.stringify(apple.instructions)).toContain(
      "as in /recipe/custard-pie.",
    );
    expect(apple.notes).toEqual(["Not [the crust](/recipe/pie-crust)."]);
    /* The renamed recipe's own link to itself follows too. */
    expect((await readRecipe("custard-pie")).notes).toEqual([
      "[Back to the top](/recipe/custard-pie#top)",
    ]);
    expect((await readRecipe("pie-crust")).ingredients?.[0].ingredient).toBe(
      "[itself](/recipe/pie-crust)",
    );

    const group = await readJson(
      join(contentDirectory, "groups/data/week-1/group.json"),
    );
    expect(group.description).toBe("Starts with [pie](/recipe/custard-pie).");
    expect(group.items[0]).toMatchObject({
      recipe: "custard-pie",
      note: "the [pie](/recipe/custard-pie)",
    });
    expect(group.items[1]).toMatchObject({ recipe: "pie-crust" });
    const term = await readJson(
      join(contentDirectory, "taxonomies/tag/data/desserts/term.json"),
    );
    expect(term.pinned).toEqual(["custard-pie"]);
    expect(term.description).toBe("Mostly [pie](/recipe/custard-pie).");

    /* Reindexed like any write: the index holds what the file now says. */
    const db = getContentDatabase<RecipeEntryValue, RecipeEntryKey>(
      recipeContentConfig,
      contentDirectory,
    );
    const indexed = db.get([apple.date, "apple-pie"]);
    expect(indexed).toEqual(buildRecipeIndexValue(apple));
    expect(indexed?.ingredientRecipeLinks?.map((link) => link.slug)).toEqual([
      "custard-pie",
      "custard-pie",
    ]);
  });

  it("repoints a deleted list's items too, and a feature's note with its target", async () => {
    await createRecipe(ctx, { name: "Pie", ingredients: ["2 cups flour"] });
    const old = await createShoppingList(ctx, { name: "Last year" });
    await addToShopping(
      { ...ctx, shoppingList: old.list.id },
      { recipe: "pie" },
    );
    await editShoppingList(ctx, { id: old.list.id, archived: true });
    const featured = await feature(ctx, {
      recipe: "pie",
      slug: "pie-of-the-week",
      note: "This week: [pie](/recipe/pie#top).",
    });
    const before = await head();

    const result = await updateRecipe(ctx, "pie", { slug: "custard-pie" });

    const itemsDir = join(
      contentDirectory,
      shoppingListPaths(old.list.id).items,
    );
    const names = await readdir(itemsDir);
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) {
      expect((await readJson(join(itemsDir, name))).recipe).toBe("custard-pie");
    }
    expect(result.relinked).toEqual({
      recipes: [],
      featured: [featured.slug],
      shoppingItems: names.length,
    });
    /* F32's edge (`recipe`) and the link edge (`note`) on one feature, one write. */
    const stored = await readJson(
      join(
        contentDirectory,
        `featured-recipes/data/${featured.slug}/featured-recipe.json`,
      ),
    );
    expect(stored).toMatchObject({
      recipe: "custard-pie",
      note: "This week: [pie](/recipe/custard-pie#top).",
    });
    const commits = await commitsSince(before);
    expect(commits).toHaveLength(1);
    expect((await git.status()).isClean()).toBe(true);
  });

  it("an item it cannot read is skipped and said; the rest still commit (Db6)", async () => {
    const saved = await arrange();
    /* Not a file: reading it fails with EISDIR, as a real I/O error would. */
    const broken = join(
      contentDirectory,
      shoppingListPaths(saved).items,
      "01jbrokenbrokenbroken0000.json",
    );
    await mkdir(broken, { recursive: true });
    const before = await head();

    const result = await updateRecipe(ctx, "pie", { slug: "custard-pie" });

    expect(result.warnings).toEqual([
      expect.stringMatching(
        /^Could not repoint the item 01jbrokenbrokenbroken0000 on "Thanksgiving", so it still names pie: .*EISDIR/,
      ),
    ]);
    expect(result.relinked?.recipes).toEqual(["apple-pie"]);
    expect(result.relinked?.shoppingItems).toBeGreaterThan(0);
    expect(
      (await readShoppingItems(ctx)).every(
        (item) => item.recipe === "custard-pie",
      ),
    ).toBe(true);
    const commits = await commitsSince(before);
    expect(commits).toHaveLength(1);
    expect(commits[0].files).toContain(recipeFile("custard-pie"));
    expect(commits[0].files).toContain(recipeFile("apple-pie"));
    expect((await git.status()).isClean()).toBe(true);
  });

  it("a throwing onRename still commits the rename, with a warning (Db6)", async () => {
    await arrange();
    const pie = await readRecipe("pie");
    const before = await head();

    const result = await updateContent<
      Recipe,
      RecipeEntryValue,
      RecipeEntryKey
    >({
      config: recipeContentConfig,
      slug: "custard-pie",
      currentSlug: "pie",
      currentIndexKey: [pie.date, "pie"],
      data: pie,
      contentDirectory,
      author: ctx.author,
      commitMessage: "Update recipe: custard-pie",
      onRename: async ({ warn }) => {
        warn("first");
        throw new Error("EACCES: permission denied");
      },
    });

    expect(result.warnings).toEqual([
      "first",
      expect.stringContaining("EACCES: permission denied"),
    ]);
    expect(result.renamePaths).toBeUndefined();
    const commits = await commitsSince(before);
    expect(commits).toHaveLength(1);
    expect(commits[0].files).toContain(recipeFile("custard-pie"));
    expect(commits[0].files).toContain(recipeFile("apple-pie"));
    expect(commits[0].files).toContain("groups/data/week-1/group.json");
    /* The shopping items were never touched, so nothing is left dirty. */
    expect((await git.status()).isClean()).toBe(true);
  });

  it("a write that keeps its slug touches nothing else", async () => {
    await arrange();
    const before = await head();
    const result = await updateRecipe(ctx, "pie", { name: "Custard Pie" });
    expect(result.relinked).toBeUndefined();
    const commits = await commitsSince(before);
    expect(commits).toHaveLength(1);
    expect(commits[0].files).toEqual([recipeFile("pie")]);
    expect((await readRecipe("apple-pie")).description).toBe(
      "Built on [our pie](/recipe/pie).",
    );
  });

  it("a rename nothing links to says so", async () => {
    await createRecipe(ctx, { name: "Lonely" });
    const result = await updateRecipe(ctx, "lonely", { slug: "alone" });
    expect(result.relinked).toEqual({ recipes: [] });
  });
});
