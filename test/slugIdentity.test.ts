// @vitest-environment node
//
// Wave 2e: slugs are stored identities; the generator only proposes. Here
// the npm slugify is swapped for a deliberately different generator once
// the content exists, and nothing that exists may move: recipes, groups
// and pages keep their slugs through edits, tags still reach their pages
// and terms, plan picks and fill-ins keep their keys, a group's items
// still resolve, a typed dish still finds its plan row, and re-importing
// a page still finds the copy stored under the old slug.

import { mkdtemp, pathExists, readdir, rm } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** `null`: the real slugify. A function: the generator a test swapped in. */
const generator = vi.hoisted(() => ({
  swapped: null as null | ((text: string) => string),
}));

vi.mock("@sindresorhus/slugify", async (importOriginal) => {
  const real = await importOriginal<typeof import("@sindresorhus/slugify")>();
  return {
    ...real,
    default: (text: string, options?: Parameters<typeof real.default>[1]) =>
      generator.swapped ? generator.swapped(text) : real.default(text, options),
  };
});

import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import {
  keepOrProposeSlug,
  proposeSlug,
} from "@discontent/cms/util/proposeSlug";
import { slugCandidates } from "@discontent/cms/util/slugCandidates";
import { slugKey } from "@discontent/cms/util/slugKey";
import { termSlug } from "@discontent/cms/taxonomies/slug";
import tagSlug from "recipe-website-common/controller/tagSlug";
import createDefaultSlug from "recipe-website-common/controller/createSlug";
import { groupSlugFromName } from "recipe-website-common/controller/createGroupSlug";
import { choiceSlug } from "recipe-website-common/util/alternatives";
import { fillKey } from "recipe-website-common/util/fills";

import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import * as groups from "../websites/recipe-website/editor/controller/curation/groups";
import { importAndCreate } from "../websites/recipe-website/editor/controller/curation/importRecipe";
import {
  createRecipe,
  getRecipe,
  updateRecipe,
} from "../websites/recipe-website/editor/controller/curation/recipes";
import { reindex } from "../websites/recipe-website/editor/controller/curation/reindex";
import { searchRecipes } from "../websites/recipe-website/editor/controller/curation/search";
import {
  createTerm,
  getTerm,
} from "../websites/recipe-website/editor/controller/curation/terms";
import { matchDish } from "../websites/recipe-website/editor/controller/agent/intents/planRemove";
import {
  createPage as createPortfolioPage,
  updatePage as updatePortfolioPage,
} from "../websites/portfolio/editor/controller/actions/pages";
import {
  createProject,
  updateProject,
} from "../websites/portfolio/editor/controller/actions/projects";
import { updateRecipe as updateRecipeAction } from "../websites/recipe-website/editor/controller/actions";
import { updateGroup as updateGroupAction } from "../websites/recipe-website/editor/controller/actions/groups";
import {
  createPage as createSitePage,
  updatePage as updateSitePage,
} from "../websites/recipe-website/editor/controller/actions/pages";
import { updateFeaturedRecipe } from "../websites/recipe-website/editor/controller/actions/featuredRecipes";
import { feature } from "../websites/recipe-website/editor/controller/curation/featured";
import { placeLinkedSlug } from "../websites/recipe-website/editor/controller/curation/linkedImport";
import { auth } from "./stub_auth.js";

/** Nothing like slugify: reversed, underscored, with a version mark. */
const ODD_GENERATOR = (text: string) =>
  "v9_" +
  [...text.toLowerCase()]
    .reverse()
    .join("")
    .replace(/[^a-z0-9]+/g, "_");

const NAME = "Æbleskiver (Danish Pancake Balls)";
/** Stored under slugify 3; slugify 4 proposes `aebleskiver-…`. */
const STORED = "a-ebleskiver-danish-pancake-balls";
const PAGE_URL = "https://www.example.com/aebleskiver";

/** [text, the key it has always had] — tags, terms, choice and fill labels. */
const LABELS: [string, string][] = [
  ["A Sassy Spoon®", "a-sassy-spoon"],
  ["TidyMom®", "tidy-mom"],
  ["½ cup jam", "cup-jam"],
  ["Christmas Cookies", "christmas-cookies"],
  ["Half & Half", "half-and-half"],
  ["Mom‘s Korokke", "mom-s-korokke"],
  ["Jam flavour", "jam-flavour"],
];

let contentDirectory: string;
let ctx: CurationContext;
let previousContentDirectory: string | undefined;

beforeEach(async () => {
  generator.swapped = null;
  contentDirectory = await mkdtemp(join(tmpdir(), "slug-identity-"));
  ctx = { contentDirectory };
  previousContentDirectory = process.env.CONTENT_DIRECTORY;
  process.env.CONTENT_DIRECTORY = contentDirectory;
  vi.stubEnv("RECIPE_LLM_URL", "");
  auth.mockReset();
  auth.mockResolvedValue({ user: { email: "author@test.local" } });
});

afterEach(async () => {
  generator.swapped = null;
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await closeCachedEnvironments();
  if (previousContentDirectory === undefined) {
    delete process.env.CONTENT_DIRECTORY;
  } else {
    process.env.CONTENT_DIRECTORY = previousContentDirectory;
  }
  await rm(contentDirectory, { recursive: true, force: true });
});

function recipeHtml(name: string): string {
  const recipe = {
    "@context": "https://schema.org",
    "@type": "Recipe",
    name,
    recipeIngredient: ["1 cup flour"],
    recipeInstructions: [{ text: "Fry in the pan." }],
  };
  return `<html><head><script type="application/ld+json">${JSON.stringify(recipe)}</script></head><body></body></html>`;
}

function stubPage(html: string) {
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(html, {
          status: 200,
          headers: { "content-type": "text/html" },
        }),
    ),
  );
}

/** What exists before the generator changes: made with today's slugify. */
async function seed() {
  await createRecipe(ctx, {
    name: NAME,
    slug: STORED,
    tags: ["Christmas Cookies", "TidyMom®"],
    ingredients: ["1 cup flour"],
    instructions: ["Fry in the pan."],
    source: { url: PAGE_URL },
  });
  await createTerm(ctx, { label: "Christmas Cookies" });
  await groups.createGroup(ctx, {
    name: "Holiday Plan",
    kind: "meal-plan",
    items: [{ recipe: STORED, label: "Sat · Breakfast" }],
  });
}

describe("a different slug generator moves nothing that exists", () => {
  it("is really swapped: proposals change", () => {
    generator.swapped = ODD_GENERATOR;
    expect(proposeSlug("Christmas Cookies")).toBe("v9_seikooc_samtsirhc");
    expect(createDefaultSlug({ name: NAME })).not.toBe(STORED);
    expect(groupSlugFromName("Holiday Plan")).toBe("v9_nalp_yadiloh");
  });

  it.each(LABELS)("keeps the key of %j: %s", (text, key) => {
    generator.swapped = ODD_GENERATOR;
    expect(slugKey(text)).toBe(key);
    expect(tagSlug(text)).toBe(key);
    expect(termSlug(text)).toBe(key);
    expect(choiceSlug(text)).toBe(key);
    expect(fillKey(text)).toBe(key);
  });

  it("never moves a stored slug on update, and a typed slug is taken as it is", () => {
    generator.swapped = ODD_GENERATOR;
    expect(keepOrProposeSlug(undefined, STORED)).toBe(STORED);
    expect(keepOrProposeSlug("", STORED)).toBe(STORED);
    expect(keepOrProposeSlug("  ", STORED)).toBe(STORED);
    expect(keepOrProposeSlug(STORED, STORED)).toBe(STORED);
    expect(keepOrProposeSlug("danish-pancakes", STORED)).toBe(
      "danish-pancakes",
    );
    /* A rename typed as words is proposed, by whatever generator is current. */
    expect(keepOrProposeSlug("Danish Pancakes", STORED)).toBe(
      "v9_sekacnap_hsinad",
    );
    expect(proposeSlug(STORED)).toBe(STORED);
  });

  it("guesses a stored slug from a name by the frozen key too", () => {
    generator.swapped = ODD_GENERATOR;
    expect(slugCandidates(NAME)).toEqual([ODD_GENERATOR(NAME), STORED]);
  });

  it("keeps recipes, groups, tags and terms resolving through edits", async () => {
    await seed();
    generator.swapped = ODD_GENERATOR;

    /* A retitle, and the stored slug sent back, move nothing. */
    const retitled = await updateRecipe(ctx, STORED, { name: "Aebleskiver" });
    expect(retitled.slug).toBe(STORED);
    const resent = await updateRecipe(ctx, STORED, { slug: STORED });
    expect(resent.slug).toBe(STORED);
    expect((await getRecipe(ctx, STORED)).recipe.name).toBe("Aebleskiver");

    const group = await groups.updateGroup(ctx, "holiday-plan", {
      name: "Renamed Plan",
    });
    expect(group.slug).toBe("holiday-plan");
    const { group: stored } = await groups.getGroup(ctx, "holiday-plan");
    expect(stored.items?.[0]?.recipe).toBe(STORED);

    await reindex(ctx);
    const term = await getTerm(ctx, tagSlug("Christmas Cookies"));
    expect(term.slug).toBe("christmas-cookies");
    expect(term.record?.label).toBe("Christmas Cookies");
    expect(term.counts.own).toBe(1);
    const found = await searchRecipes(ctx, "tag:christmas-cookies");
    expect(found.recipes.map((row) => row.slug)).toEqual([STORED]);
    /* Stored lowercased ("tidymom®"), so its key has no camel-case split. */
    expect(tagSlug("tidymom®")).toBe("tidymom");
    const tidy = await searchRecipes(ctx, "tag:tidymom");
    expect(tidy.recipes.map((row) => row.slug)).toEqual([STORED]);
  });

  it("finds a typed dish on a plan by its stored slug", () => {
    generator.swapped = ODD_GENERATOR;
    const rows = [
      { slug: STORED, name: "Something else entirely" },
      { slug: "pancakes", name: "Pancakes" },
    ];
    const match = matchDish(NAME, rows as Parameters<typeof matchDish>[1]);
    expect(match.how).toBe("slug");
    expect(match.found).toEqual({ row: rows[0] });
  });

  it("re-importing the page finds the copy at the old slug, never a second one", async () => {
    await seed();
    generator.swapped = ODD_GENERATOR;
    stubPage(recipeHtml(NAME));
    await expect(importAndCreate(ctx, PAGE_URL)).rejects.toMatchObject({
      name: "SlugConflictError",
      slug: STORED,
    });
    expect(await readdir(join(contentDirectory, "recipes/data"))).toEqual([
      STORED,
    ]);
  });
});

describe("a linked or listed import without a source index (wave 2e)", () => {
  it("finds this page's copy at its old slug, never a second", async () => {
    await seed();
    generator.swapped = ODD_GENERATOR;
    const wanted = proposeSlug(NAME);
    expect(wanted).not.toBe(STORED);
    /* No name: only the proposal is tried, and it is free. */
    expect(await placeLinkedSlug(ctx, wanted, PAGE_URL)).toEqual({
      slug: wanted,
    });
    /* With the name: the frozen key is tried, and the page is this one's. */
    const placed = await placeLinkedSlug(
      ctx,
      wanted,
      PAGE_URL,
      undefined,
      NAME,
    );
    expect("existing" in placed && placed.existing.slug).toBe(STORED);
  });

  it("leaves another page's recipe at the old slug alone", async () => {
    await seed();
    generator.swapped = ODD_GENERATOR;
    const wanted = proposeSlug(NAME);
    expect(
      await placeLinkedSlug(
        ctx,
        wanted,
        "https://other.example.net/aebleskiver",
        undefined,
        NAME,
      ),
    ).toEqual({ slug: wanted });
  });
});

describe("an editor save keeps the stored slug (wave 2e)", () => {
  it("a site page saved with a blank slug stays put; a typed slug renames it", async () => {
    const create = new FormData();
    create.set("name", "About Us");
    create.set("content", "");
    await createSitePage(null, create);
    expect(await readdir(join(contentDirectory, "pages/data"))).toEqual([
      "about-us",
    ]);

    generator.swapped = ODD_GENERATOR;
    const blank = new FormData();
    blank.set("name", "About the Kitchen");
    blank.set("slug", "");
    blank.set("content", "");
    await updateSitePage(0, "about-us", null, blank);
    expect(await readdir(join(contentDirectory, "pages/data"))).toEqual([
      "about-us",
    ]);

    const typed = new FormData();
    typed.set("name", "About the Kitchen");
    typed.set("slug", "kitchen");
    typed.set("content", "");
    await updateSitePage(0, "about-us", null, typed);
    expect(await readdir(join(contentDirectory, "pages/data"))).toEqual([
      "kitchen",
    ]);
  });

  it("a feature saved with a blank slug stays put; a typed slug renames it", async () => {
    await createRecipe(ctx, { name: "Pancakes" });
    const { slug, date } = await feature(ctx, { recipe: "pancakes" });
    const entries = () =>
      readdir(join(contentDirectory, "featured-recipes/data"));
    expect(await entries()).toEqual([slug]);

    generator.swapped = ODD_GENERATOR;
    const blank = new FormData();
    blank.set("recipe", "pancakes");
    blank.set("slug", "");
    blank.set("note", "Sunday");
    const kept = await updateFeaturedRecipe(date, slug, null, blank);
    expect(kept?.message ?? "").not.toMatch(/fail|error/i);
    expect(await entries()).toEqual([slug]);

    const typed = new FormData();
    typed.set("recipe", "pancakes");
    typed.set("slug", "sunday-pancakes");
    await updateFeaturedRecipe(date, slug, null, typed);
    expect(await entries()).toEqual(["sunday-pancakes"]);
  });

  it("a recipe saved with a blank slug and a new name stays put", async () => {
    const { date } = await createRecipe(ctx, {
      name: NAME,
      slug: STORED,
      ingredients: ["1 cup flour"],
      instructions: ["Fry in the pan."],
    });
    generator.swapped = ODD_GENERATOR;
    for (const slug of ["", STORED]) {
      const form = new FormData();
      form.set("name", `Aebleskiver ${slug ? "again" : "renamed"}`);
      form.set("slug", slug);
      form.set("ingredients[0].ingredient", "1 cup flour");
      form.set("instructions[0].text", "Fry in the pan.");
      const state = await updateRecipeAction(date, STORED, null, form);
      expect(state?.message ?? "").not.toMatch(/fail|error/i);
      expect(await readdir(join(contentDirectory, "recipes/data"))).toEqual([
        STORED,
      ]);
    }
    expect((await getRecipe(ctx, STORED)).recipe.name).toBe(
      "Aebleskiver again",
    );
  });

  it("a group saved with a blank slug and a new name stays put", async () => {
    await createRecipe(ctx, { name: "Pancakes" });
    const { date } = await groups.createGroup(ctx, {
      name: "Holiday Plan",
      kind: "meal-plan",
      items: [{ recipe: "pancakes" }],
    });
    generator.swapped = ODD_GENERATOR;
    const form = new FormData();
    form.set("name", "Renamed Plan");
    form.set("slug", "");
    form.set("kind", "meal-plan");
    form.set("items[0].recipe", "pancakes");
    const state = await updateGroupAction(date, "holiday-plan", null, form);
    expect(state?.message ?? "").not.toMatch(/fail|error/i);
    expect(await readdir(join(contentDirectory, "groups/data"))).toEqual([
      "holiday-plan",
    ]);
    expect((await groups.getGroup(ctx, "holiday-plan")).group.name).toBe(
      "Renamed Plan",
    );
  });

  it("a portfolio page saved with a blank slug and a new name stays put", async () => {
    const create = new FormData();
    create.set("name", "About Me");
    create.set("content", "");
    await createPortfolioPage(null, create);
    expect(
      await pathExists(join(contentDirectory, "pages/data/about-me")),
    ).toBe(true);

    generator.swapped = ODD_GENERATOR;
    const update = new FormData();
    update.set("name", "About Roger");
    update.set("slug", "");
    update.set("content", "");
    await updatePortfolioPage(0, "about-me", null, update);
    expect(await readdir(join(contentDirectory, "pages/data"))).toEqual([
      "about-me",
    ]);
  });

  it("a portfolio project saved with a blank slug and a new name stays put", async () => {
    const create = new FormData();
    create.set("name", "Café Plan");
    create.set("slug", "");
    create.set("content", "");
    await createProject(null, create);
    expect(await readdir(join(contentDirectory, "projects/data"))).toEqual([
      "cafe-plan",
    ]);

    generator.swapped = ODD_GENERATOR;
    const update = new FormData();
    update.set("name", "Coffee Plan");
    update.set("slug", "");
    update.set("content", "");
    await updateProject(0, "cafe-plan", null, update);
    expect(await readdir(join(contentDirectory, "projects/data"))).toEqual([
      "cafe-plan",
    ]);
  });
});
