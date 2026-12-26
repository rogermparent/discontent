// @vitest-environment node
//
// Folding one recipe into another against a real repository: what follows,
// the one commit, the doubles a fold makes, and Undo, with and without
// changes made since. Made-up recipes only.

import {
  mkdtemp,
  outputFile,
  pathExists,
  readFile,
  readJson,
  rm,
  writeFile,
} from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { simpleGit, type SimpleGit } from "simple-git";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { derivedContentPaths } from "@discontent/cms/content/derivedPaths";
import { foldContent } from "@discontent/cms/content/foldContent";
import { formerSlugOwner } from "@discontent/cms/content/formerSlugOwner";
import { dumpEnvironments } from "@discontent/cms/lmdb/dumpEnvironments";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import { recipeContentConfig } from "../websites/recipe-website/common/controller/recipeContentConfig";
import type {
  Group,
  Recipe,
  TagTerm,
} from "../websites/recipe-website/common/controller/types";
import { recipeContentTypes } from "../websites/recipe-website/editor/controller/contentTypes";
import type {
  ContentWriteEvent,
  CurationContext,
} from "../websites/recipe-website/editor/controller/curation/context";
import {
  addCooked,
  readCookedLog,
} from "../websites/recipe-website/editor/controller/curation/cooked";
import {
  feature,
  findAllFeatured,
} from "../websites/recipe-website/editor/controller/curation/featured";
import {
  createGroup,
  setItems,
  updateGroup,
} from "../websites/recipe-website/editor/controller/curation/groups";
import {
  foldRecipe,
  previewFold,
  recentFolds,
  undoFold,
} from "../websites/recipe-website/editor/controller/curation/recipeFold";
import type { TakeKey } from "../websites/recipe-website/editor/controller/curation/recipeFoldTakes";
import {
  createRecipe,
  readAllRecipeRows,
  updateRecipe,
} from "../websites/recipe-website/editor/controller/curation/recipes";
import {
  readTwins,
  setApart,
  unsetApart,
} from "../websites/recipe-website/editor/controller/curation/recipeTwins";
import { renameTerm } from "../websites/recipe-website/editor/controller/curation/terms";
import { reindex } from "../websites/recipe-website/editor/controller/curation/reindex";
import {
  addToShopping,
  readShoppingItems,
} from "../websites/recipe-website/editor/controller/curation/shopping";
import { changesOnlyUnindexed } from "../websites/recipe-website/editor/controller/curation/unindexed";

/* Each test makes a repository and a dozen commits: over the default 5 s on
 * a machine running the whole suite. */
vi.setConfig({ testTimeout: 30_000 });

let contentDirectory: string;
let git: SimpleGit;
let ctx: CurationContext;
let events: ContentWriteEvent[];
let bulk: number;

const head = async () => (await git.revparse(["HEAD"])).trim();
const recipeOf = (slug: string): Promise<Recipe> =>
  readJson(join(contentDirectory, `recipes/data/${slug}/recipe.json`));
const groupOf = (slug: string): Promise<Group> =>
  readJson(join(contentDirectory, `groups/data/${slug}/group.json`));
const photoAt = (slug: string, name: string) =>
  join(contentDirectory, `uploads/recipe/${slug}/uploads/${name}`);
const names = async () =>
  (await readAllRecipeRows(ctx)).map(({ slug }) => slug).sort();
const clean = async () => (await git.status()).isClean();

/** A photo as the editor would have stored it. */
async function givePhoto(slug: string, name: string, bytes: string) {
  await outputFile(photoAt(slug, name), bytes);
  const file = join(contentDirectory, `recipes/data/${slug}/recipe.json`);
  await writeFile(
    file,
    `${JSON.stringify({ ...(await readJson(file)), image: name }, null, 2)}\n`,
  );
  await git.add(".");
  await git.commit(`Photo of ${slug}`);
}

async function fold(
  keep: string,
  folded: string,
  take: TakeKey[] = ["tags", "notes"],
) {
  const { version } = await previewFold(ctx, keep, folded);
  return foldRecipe(ctx, { keep, fold: folded, take, version });
}

beforeEach(async () => {
  contentDirectory = await mkdtemp(join(tmpdir(), "recipe-fold-"));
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
  events = [];
  bulk = 0;
  ctx = {
    contentDirectory,
    author: { name: "Test Curator", email: "curator@test.local" },
    onWrite: (event) => events.push(event),
    onBulkChange: () => (bulk += 1),
  };

  await createRecipe(ctx, {
    name: "Refried Beans",
    tags: ["sides"],
    ingredients: ["1 pound pinto beans", "1 onion", "2 tablespoons lard"],
    instructions: ["Simmer.", "Mash."],
    recipeYield: "4 servings",
  });
  await createRecipe(ctx, {
    name: "Homemade Refried Beans",
    tags: ["sides", "beans"],
    ingredients: ["1 pound pinto beans", "1 onion", "2 tablespoons lard"],
    instructions: ["Simmer.", "Mash.", "Fry."],
    recipeYield: "8 servings",
    notes: ["Soak overnight."],
  });
  await createRecipe(ctx, {
    name: "Bean Burritos",
    ingredients: [
      "2 cups [beans](/recipe/homemade-refried-beans)",
      "8 tortillas",
    ],
    instructions: ["Fill with [these](/recipe/homemade-refried-beans#top)."],
  });
});

afterEach(async () => {
  await closeCachedEnvironments();
  await rm(contentDirectory, { recursive: true, force: true });
});

const KEEP = "refried-beans";
const FOLD = "homemade-refried-beans";

async function useBoth() {
  await createGroup(ctx, {
    name: "Taco night",
    items: [{ recipe: FOLD, label: "Tue", scale: "2" }, { recipe: KEEP }],
  });
  /* An older record: collections are no longer made, only kept. */
  await createGroup(ctx, {
    name: "Sides",
    items: [KEEP, "bean-burritos", FOLD],
  });
  const sides = join(contentDirectory, "groups/data/sides/group.json");
  await writeFile(
    sides,
    `${JSON.stringify({ ...(await readJson(sides)), kind: "collection" }, null, 2)}\n`,
  );
  await git.add(".");
  await git.commit("A collection");
  await addToShopping(ctx, { recipe: FOLD });
  await addCooked(ctx, { recipe: FOLD, date: "2026-12-10" });
  await feature(ctx, { recipe: KEEP });
  await feature(ctx, { recipe: FOLD });
}

describe("previewFold", () => {
  it("says what follows, what goes and what to look at, and writes nothing", async () => {
    await useBoth();
    const before = await head();
    const preview = await previewFold(ctx, KEEP, FOLD);
    expect(preview.follows).toEqual({
      plans: [
        { slug: "sides", name: "Sides" },
        { slug: "taco-night", name: "Taco night" },
      ],
      recipes: [{ slug: "bean-burritos", name: "Bean Burritos" }],
      tags: [],
      featured: 1,
      shoppingItems: 3,
      made: 1,
    });
    expect(preview.takes.map(({ key }) => key)).toEqual(["tags", "notes"]);
    expect(preview.folded).toMatchObject({
      steps: ["Simmer.", "Mash.", "Fry."],
      notes: 1,
      only: [],
    });
    expect(preview.notes).toEqual([
      "The one you keep makes 4 servings, the other 8 servings. Your plans keep their number of batches, so check the amounts in Sides and Taco night.",
      "Taco night has both, and will list the one you keep twice.",
    ]);
    expect(preview.blocked).toBeUndefined();
    expect(await head()).toBe(before);
    expect(await clean()).toBe(true);
  });

  it("won't fold a recipe into one it is part of", async () => {
    const { blocked, version } = await previewFold(ctx, "bean-burritos", FOLD);
    expect(blocked).toBe(
      "Homemade Refried Beans is an ingredient of Bean Burritos, so they stay two recipes.",
    );
    await expect(
      foldRecipe(ctx, { keep: "bean-burritos", fold: FOLD, take: [], version }),
    ).rejects.toThrow("stay two recipes");
    expect(await names()).toContain(FOLD);
  });
});

describe("foldRecipe", () => {
  it("moves everything to the one kept, in one commit", async () => {
    await useBoth();
    const before = await head();
    events = [];
    const result = await fold(KEEP, FOLD);

    const log = await git.log({ from: before, to: "HEAD" });
    expect(log.all.map(({ message }) => message)).toEqual([
      `Fold recipe: ${FOLD} into ${KEEP}`,
    ]);
    expect(result.commit).toBe(await head());
    expect(await clean()).toBe(true);

    expect(await names()).toEqual(["bean-burritos", KEEP]);
    expect(await recipeOf(KEEP)).toMatchObject({
      name: "Refried Beans",
      tags: ["sides", "beans"],
      notes: ["Soak overnight."],
      recipeYield: "4 servings",
      formerSlugs: [FOLD],
    });
    expect(
      await formerSlugOwner(recipeContentConfig, FOLD, contentDirectory),
    ).toBe(KEEP);

    const burritos = await recipeOf("bean-burritos");
    expect(JSON.stringify(burritos)).not.toContain(FOLD);
    expect(JSON.stringify(burritos)).toContain(`/recipe/${KEEP}#top`);
    /* The plan cooks it on both rows; the collection lists it once. */
    expect((await groupOf("taco-night")).items).toEqual([
      { recipe: KEEP, label: "Tue", scale: "2" },
      { recipe: KEEP },
    ]);
    expect((await groupOf("sides")).items).toEqual([
      { recipe: KEEP },
      { recipe: "bean-burritos" },
    ]);
    expect(
      (await readShoppingItems(ctx)).every(({ recipe }) => recipe === KEEP),
    ).toBe(true);
    expect((await readCookedLog(ctx)).map(({ recipe }) => recipe)).toEqual([
      KEEP,
    ]);
    expect(
      await findAllFeatured(contentDirectory, { recipe: KEEP }),
    ).toHaveLength(1);
    expect(result.relinked).toMatchObject({
      recipes: ["bean-burritos"],
      groups: ["sides", "taco-night"],
      shoppingItems: 3,
    });
    expect(events[0]).toMatchObject({
      contentType: "recipes",
      kind: "update",
      slug: KEEP,
      previousSlug: FOLD,
    });
  });

  it("leaves every list as a reindex would make it", async () => {
    await useBoth();
    await givePhoto(FOLD, "beans.jpg", "the other's");
    await reindex(ctx);
    await fold(KEEP, FOLD, ["photo", "tags", "notes"]);
    /* A page of a list is numbered by its history, so it may differ. */
    const lists = async () =>
      (await dumpEnvironments(contentDirectory)).lines.filter(
        (line) => !JSON.parse(line).env.includes("pagination"),
      );
    const after = await lists();
    expect(after.join("\n")).toContain(KEEP);
    await reindex(ctx);
    expect(after).toEqual(await lists());
  });

  it("changes nothing when a file can't be written", async () => {
    const before = await recipeOf(KEEP);
    await expect(
      foldContent({
        config: recipeContentConfig,
        slug: KEEP,
        foldSlug: FOLD,
        data: { ...before, image: "beans.jpg" },
        uploads: { image: { fileImportUrl: "not an address" } },
        contentDirectory,
      }),
    ).rejects.toThrow("is not a web address");
    expect(await recipeOf(KEEP)).toEqual(before);
    expect(await names()).toContain(FOLD);
    expect(await clean()).toBe(true);
  });

  it("carries a photo over, also one with the same file name", async () => {
    await givePhoto(FOLD, "beans.jpg", "the other's");
    await fold(KEEP, FOLD, ["photo"]);
    expect((await recipeOf(KEEP)).image).toBe("beans.jpg");
    expect(await readFile(photoAt(KEEP, "beans.jpg"), "utf8")).toBe(
      "the other's",
    );
    expect(await pathExists(photoAt(FOLD, "beans.jpg"))).toBe(false);

    await createRecipe(ctx, { name: "Simple Refried Beans" });
    await givePhoto("simple-refried-beans", "beans.jpg", "a third");
    const { commit } = await fold(KEEP, "simple-refried-beans", ["photo"]);
    /* Under a name of its own, or its resized copies would be the old one's. */
    const { image } = await recipeOf(KEEP);
    expect(image).toBe("beans-simple-refried-beans.jpg");
    expect(await readFile(photoAt(KEEP, image!), "utf8")).toBe("a third");
    expect(await pathExists(photoAt(KEEP, "beans.jpg"))).toBe(false);
    await undoFold(ctx, commit);
    expect((await recipeOf(KEEP)).image).toBe("beans.jpg");
    expect(await readFile(photoAt(KEEP, "beans.jpg"), "utf8")).toBe(
      "the other's",
    );
    expect(await pathExists(photoAt(KEEP, image!))).toBe(false);
  });

  it("leaves a photo behind unless it was ticked", async () => {
    await givePhoto(KEEP, "beans.jpg", "mine");
    await givePhoto(FOLD, "beans.jpg", "the other's");
    await fold(KEEP, FOLD, []);
    expect(await readFile(photoAt(KEEP, "beans.jpg"), "utf8")).toBe("mine");
  });

  it("refuses a pair that changed since it was looked at", async () => {
    const { version } = await previewFold(ctx, KEEP, FOLD);
    await updateRecipe(ctx, FOLD, { notes: ["Now with bacon."] });
    const before = await head();
    await expect(
      foldRecipe(ctx, { keep: KEEP, fold: FOLD, take: [], version }),
    ).rejects.toThrow("was changed since you opened this");
    expect(await head()).toBe(before);
    expect(await names()).toContain(FOLD);
  });

  it("brings the folded one's own former addresses along", async () => {
    await updateRecipe(ctx, FOLD, { slug: "frijoles" });
    await fold(KEEP, "frijoles");
    expect((await recipeOf(KEEP)).formerSlugs).toEqual([FOLD, "frijoles"]);
  });

  it("pins a recipe once on a tag that pinned both", async () => {
    const file = join(contentDirectory, "taxonomies/tag/data/sides/term.json");
    const term = (await readJson(file)) as TagTerm;
    await writeFile(
      file,
      `${JSON.stringify({ ...term, pinned: [FOLD, "bean-burritos", KEEP] }, null, 2)}\n`,
    );
    await git.add(".");
    await git.commit("Pin");
    await fold(KEEP, FOLD);
    expect(((await readJson(file)) as TagTerm).pinned).toEqual([
      KEEP,
      "bean-burritos",
    ]);
    expect(await clean()).toBe(true);
  });
});

describe("undoFold", () => {
  it("puts every file back as it was", async () => {
    await useBoth();
    await givePhoto(FOLD, "beans.jpg", "the other's");
    const before = await head();
    const { commit } = await fold(KEEP, FOLD, ["photo", "tags", "notes"]);
    expect(await recentFolds(ctx)).toMatchObject([
      {
        commit,
        keep: { slug: KEEP, name: "Refried Beans" },
        folded: { slug: FOLD, name: "Homemade Refried Beans" },
      },
    ]);

    expect(await undoFold(ctx, commit)).toEqual({
      folded: { slug: FOLD, name: "Homemade Refried Beans" },
      left: [],
    });
    /* Not one byte differs from before the fold. */
    expect(await git.raw(["diff", "--name-only", before, "HEAD"])).toBe("");
    expect(await clean()).toBe(true);
    expect(await names()).toEqual(["bean-burritos", FOLD, KEEP].sort());
    expect(
      await formerSlugOwner(recipeContentConfig, FOLD, contentDirectory),
    ).toBeUndefined();
    expect(
      await findAllFeatured(contentDirectory, { recipe: FOLD }),
    ).toHaveLength(1);
    expect(bulk).toBe(1);
    expect(await recentFolds(ctx)).toEqual([]);
    await expect(undoFold(ctx, commit)).rejects.toThrow("nothing to undo");
  });

  it("keeps what was changed since, and says what it couldn't untangle", async () => {
    await useBoth();
    /* Saved long ago, all on one line. */
    const file = join(contentDirectory, `recipes/data/${KEEP}/recipe.json`);
    await writeFile(file, JSON.stringify(await readJson(file)));
    await git.add(".");
    await git.commit("An old layout");
    const { commit } = await fold(KEEP, FOLD);
    /* The kept recipe edited, a plan's own row rewritten, a line ticked off. */
    await updateRecipe(ctx, KEEP, { description: "Better the next day." });
    await setItems(ctx, "taco-night", [{ recipe: KEEP, label: "Wed" }]);
    const [item] = await readShoppingItems(ctx);
    await rm(join(contentDirectory, `shopping/items/${item.id}.json`));
    await git.add(".");
    await git.commit("Ticked off");

    const { left } = await undoFold(ctx, commit);
    expect(left).toEqual(["the plan Taco night"]);
    expect(await names()).toContain(FOLD);
    const kept = await recipeOf(KEEP);
    expect(kept.description).toBe("Better the next day.");
    expect(kept.formerSlugs).toBeUndefined();
    expect(kept.notes).toBeUndefined();
    expect(kept.tags).toEqual(["sides"]);
    expect((await groupOf("taco-night")).items).toEqual([
      { recipe: KEEP, label: "Wed" },
    ]);
    expect((await groupOf("sides")).items).toHaveLength(3);
    const items = await readShoppingItems(ctx);
    expect(items).toHaveLength(2);
    expect(items.every(({ recipe }) => recipe === FOLD)).toBe(true);
    expect(await clean()).toBe(true);
  });

  it("gives the address back when the kept one was renamed since", async () => {
    const { commit } = await fold(KEEP, FOLD);
    await updateRecipe(ctx, KEEP, { slug: "frijoles" });
    await undoFold(ctx, commit);
    expect(await names()).toEqual(["bean-burritos", "frijoles", FOLD]);
    expect((await recipeOf("frijoles")).formerSlugs).toEqual([KEEP]);
  });

  it("follows a plan and a tag renamed since", async () => {
    await useBoth();
    const pins = join(contentDirectory, "taxonomies/tag/data/sides/term.json");
    await writeFile(
      pins,
      JSON.stringify({ ...(await readJson(pins)), pinned: [FOLD] }),
    );
    await git.add(".");
    await git.commit("A pin");
    const before = (await groupOf("taco-night")).items;
    const { commit } = await fold(KEEP, FOLD);
    await updateGroup(ctx, "taco-night", { slug: "tacos" });
    await renameTerm(ctx, "sides", { to: "side dishes" });

    expect((await undoFold(ctx, commit)).left).toEqual([]);
    expect((await groupOf("tacos")).items).toEqual(before);
    expect(
      await readJson(
        join(contentDirectory, "taxonomies/tag/data/side-dishes/term.json"),
      ),
    ).toMatchObject({ pinned: [FOLD] });
    expect(
      await pathExists(join(contentDirectory, "groups/data/taco-night")),
    ).toBe(false);
    expect(await clean()).toBe(true);
  });

  it("takes everything back from a kept one renamed since", async () => {
    await useBoth();
    await givePhoto(KEEP, "mine.jpg", "mine");
    await givePhoto(FOLD, "beans.jpg", "the other's");
    await updateRecipe(ctx, FOLD, {
      notes: ["Like [these](/recipe/refried-beans)."],
    });
    const { commit } = await fold(KEEP, FOLD, ["photo", "tags", "notes"]);
    await updateRecipe(ctx, KEEP, { slug: "frijoles" });
    expect(await readFile(photoAt("frijoles", "beans.jpg"), "utf8")).toBe(
      "the other's",
    );

    expect((await undoFold(ctx, commit)).left).toEqual([]);
    const kept = await recipeOf("frijoles");
    expect(kept).toMatchObject({
      image: "mine.jpg",
      tags: ["sides"],
      formerSlugs: [KEEP],
    });
    expect(kept.notes).toBeUndefined();
    expect(await readFile(photoAt("frijoles", "mine.jpg"), "utf8")).toBe(
      "mine",
    );
    expect(await pathExists(photoAt("frijoles", "beans.jpg"))).toBe(false);
    expect(await pathExists(photoAt(KEEP, "mine.jpg"))).toBe(false);
    expect(await readFile(photoAt(FOLD, "beans.jpg"), "utf8")).toBe(
      "the other's",
    );
    expect((await recipeOf(FOLD)).notes).toEqual([
      "Like [these](/recipe/frijoles).",
    ]);
    expect((await groupOf("taco-night")).items).toEqual([
      { recipe: FOLD, label: "Tue", scale: "2" },
      { recipe: "frijoles" },
    ]);
    expect((await groupOf("sides")).items).toEqual([
      { recipe: "frijoles" },
      { recipe: "bean-burritos" },
      { recipe: FOLD },
    ]);
    expect(await clean()).toBe(true);
  });

  it("names what went on into a third recipe", async () => {
    await createRecipe(ctx, { name: "Simple Refried Beans" });
    const first = await fold(KEEP, FOLD);
    await fold("simple-refried-beans", KEEP);
    const { left } = await undoFold(ctx, first.commit);
    expect(left).toEqual(["the recipe Simple Refried Beans"]);
    expect((await recipeOf("simple-refried-beans")).formerSlugs).toEqual([
      KEEP,
    ]);
    expect(JSON.stringify(await recipeOf("bean-burritos"))).toContain(
      `/recipe/${FOLD}`,
    );
  });

  it("undoes folds only", async () => {
    await expect(undoFold(ctx, await head())).rejects.toThrow("not a fold");
    await expect(undoFold(ctx, "HEAD")).rejects.toThrow("not a fold");
    await expect(undoFold(ctx, "--output=x")).rejects.toThrow("not a fold");
  });
});

describe("readTwins", () => {
  it("lists the pair with its uses, until a person says they are two", async () => {
    await useBoth();
    const { pairs, read } = await readTwins(ctx);
    expect(read).toBe(3);
    expect(pairs).toEqual([
      {
        a: { slug: FOLD, name: "Homemade Refried Beans", plans: 2, made: 1 },
        b: { slug: KEEP, name: "Refried Beans", plans: 2, made: 0 },
        sort: "same",
        reasons: ["Named alike", "All 3 ingredients the same"],
      },
    ]);

    const before = await head();
    await setApart(ctx, [KEEP, FOLD]);
    expect(
      await changesOnlyUnindexed(contentDirectory, before, await head()),
    ).toBe(true);
    /* The answer stands through a rename. */
    await updateRecipe(ctx, FOLD, { slug: "frijoles" });
    const later = await readTwins(ctx);
    expect(later.pairs).toEqual([]);
    expect(later.apart).toMatchObject([
      { a: { slug: "frijoles" }, b: { slug: KEEP } },
    ]);

    await unsetApart(ctx, [KEEP, "frijoles"]);
    expect((await readTwins(ctx)).pairs).toHaveLength(1);
    expect(await clean()).toBe(true);
  });
});
