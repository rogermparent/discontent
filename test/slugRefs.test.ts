// @vitest-environment node
//
// Slug refs: tags are stored as slugs, names are display only. The guard
// Roger's steer asks for — every write path that stores tags, given
// "Pork Shoulder", stores `pork-shoulder` and leaves a term record labelled
// "Pork Shoulder" — plus the rules underneath (`tagRefs.ts`) and the
// `migrate-slugs` command on a temporary content repository.

import { mkdtemp, pathExists, readJson, rm, writeJson, mkdirp } from "fs-extra";
import { execFileSync } from "node:child_process";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";

import {
  humanizeSlug,
  isSlugShaped,
  newTermLabel,
  tagLabel,
  tagNameIndex,
  tagsForWrite,
} from "../websites/recipe-website/common/controller/tagRefs";
import {
  buildTagPicker,
  addTag,
  tagChipLabel,
} from "../websites/recipe-website/common/components/Form/Tags/tagPicker";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import {
  createGroup,
  updateGroup,
} from "../websites/recipe-website/editor/controller/curation/groups";
import {
  createRecipe,
  previewUpdateRecipe,
  updateRecipe,
} from "../websites/recipe-website/editor/controller/curation/recipes";
import {
  assignTerm,
  createTerm,
  mergeTerm,
  renameTerm,
} from "../websites/recipe-website/editor/controller/curation/terms";
import {
  formatMigrateSlugs,
  migrateSlugs,
} from "../websites/recipe-website/editor/controller/curation/migrateSlugs";
import { storedFormTags } from "../websites/recipe-website/editor/controller/formTags";
import parseRecipeFormData from "../websites/recipe-website/editor/controller/parseFormData";
import { createRecipe as createRecipeAction } from "../websites/recipe-website/editor/controller/actions";
import { auth } from "./stub_auth.js";

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  unstable_cache: <T>(fn: T) => fn,
}));

const SLUG_SHAPED = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/* ------------------------------------------------------------------ */
/* The rules                                                           */
/* ------------------------------------------------------------------ */

describe("tagRefs", () => {
  const tree = {
    "bean-salads": { label: "Bean Salads", children: [] },
    chickpeas: {
      label: "Chickpeas",
      aliases: ["Garbanzo beans"],
      children: [],
    },
    beans: { label: "Beans & lentils", children: [] },
  };
  const index = tagNameIndex(tree);

  it("stores a name a term has — slug, label or alias, any case — as its slug", () => {
    expect(
      tagsForWrite(index, [
        "Bean Salads",
        "bean salads",
        "garbanzo BEANS",
        "beans & lentils",
        "chickpeas",
      ]),
    ).toEqual({ tags: ["bean-salads", "chickpeas", "beans"], newTerms: [] });
  });

  it("stores a new name's slug and asks for a record labelled as written", () => {
    expect(tagsForWrite(index, ["  Pork   Shoulder ", "agua-fresca"])).toEqual({
      tags: ["pork-shoulder", "agua-fresca"],
      newTerms: [
        { slug: "pork-shoulder", label: "Pork Shoulder" },
        { slug: "agua-fresca", label: "agua-fresca" },
      ],
    });
    expect(newTermLabel("breads & doughs")).toBe("breads & doughs");
    expect(tagsForWrite(index, ["breads & doughs"]).tags).toEqual([
      "breads-and-doughs",
    ]);
  });

  it("humanises a slug in sentence case, a proper word kept", () => {
    expect(isSlugShaped("tom-and-jerry")).toBe(true);
    expect(isSlugShaped("bean salads")).toBe(false);
    expect(isSlugShaped("Agua-Fresca")).toBe(false);
    expect(humanizeSlug("agua-fresca")).toBe("Agua fresca");
    expect(humanizeSlug("pumpkin-spice-latte")).toBe("Pumpkin spice latte");
    expect(humanizeSlug("tom-and-jerry", (word) => word === "jerry")).toBe(
      "Tom and Jerry",
    );
  });

  it("puts a drink's new tags under drink, when drink has a record", () => {
    const withDrink = tagNameIndex({
      ...tree,
      drink: { label: "Drinks", children: [] },
    });
    expect(tagsForWrite(withDrink, ["drink", "Hot Toddy"]).newTerms).toEqual([
      { slug: "hot-toddy", label: "Hot Toddy", parent: "drink" },
    ]);
    expect(tagsForWrite(withDrink, ["Hot Toddy"]).newTerms).toEqual([
      { slug: "hot-toddy", label: "Hot Toddy" },
    ]);
    /* No `drink` record, no parent to name. */
    expect(tagsForWrite(index, ["drink", "Hot Toddy"]).newTerms).toEqual([
      { slug: "drink", label: "drink" },
      { slug: "hot-toddy", label: "Hot Toddy" },
    ]);
  });

  it("reads a label from the record, else the tag as stored (with a warning)", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(tagLabel(tree, "bean-salads")).toBe("Bean Salads");
    /* A legacy name not yet migrated reads the same. */
    expect(tagLabel(tree, "bean salads")).toBe("Bean Salads");
    expect(tagLabel(new Map([["x", "X!"]]), "x")).toBe("X!");
    expect(tagLabel({ x: "X!" }, "x")).toBe("X!");
    expect(tagLabel(tree, "no-record-here")).toBe("no-record-here");
    expect(tagLabel(tree, "no-record-here")).toBe("no-record-here");
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it("the tag picker keeps a new name as typed and a known one as its slug", () => {
    const picker = buildTagPicker({
      terms: [
        { slug: "bean-salads", label: "Bean Salads", record: true },
        {
          slug: "chickpeas",
          label: "Chickpeas",
          aliases: ["garbanzo"],
          record: true,
        },
      ],
      counts: [],
    });
    expect(addTag(picker.model, [], "Pork Shoulder")).toEqual([
      "Pork Shoulder",
    ]);
    expect(addTag(picker.model, [], "BEAN SALADS")).toEqual(["bean-salads"]);
    expect(addTag(picker.model, [], "Garbanzo")).toEqual(["chickpeas"]);
    expect(addTag(picker.model, ["pork-shoulder"], "Pork Shoulder")).toEqual([
      "pork-shoulder",
    ]);
    expect(tagChipLabel(picker.model, "bean-salads")).toBe("Bean Salads");
    expect(tagChipLabel(picker.model, "Pork Shoulder")).toBe("Pork Shoulder");
    expect(tagChipLabel(picker.model, "agua-fresca")).toBe("agua-fresca");
  });
});

/* ------------------------------------------------------------------ */
/* The write paths                                                     */
/* ------------------------------------------------------------------ */

let contentDirectory: string;
let ctx: CurationContext;
let previousContentDirectory: string | undefined;

function git(...args: string[]): string {
  return execFileSync("git", args, { cwd: contentDirectory, encoding: "utf8" });
}

async function initRepo(): Promise<void> {
  git("init", "-q", "-b", "main");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.com");
  git("commit", "-q", "--allow-empty", "-m", "Initial commit");
}

beforeEach(async () => {
  contentDirectory = await mkdtemp(join(tmpdir(), "slug-refs-"));
  ctx = {
    contentDirectory,
    author: { name: "Test", email: "test@example.com" },
  };
  previousContentDirectory = process.env.CONTENT_DIRECTORY;
  process.env.CONTENT_DIRECTORY = contentDirectory;
  await initRepo();
});

afterEach(async () => {
  await closeCachedEnvironments();
  if (previousContentDirectory === undefined) {
    delete process.env.CONTENT_DIRECTORY;
  } else {
    process.env.CONTENT_DIRECTORY = previousContentDirectory;
  }
  await rm(contentDirectory, { recursive: true, force: true });
});

const recipeTags = (slug: string): Promise<string[] | undefined> =>
  readJson(join(contentDirectory, "recipes/data", slug, "recipe.json")).then(
    (recipe) => recipe.tags,
  );
const groupTags = (slug: string): Promise<string[] | undefined> =>
  readJson(join(contentDirectory, "groups/data", slug, "group.json")).then(
    (group) => group.tags,
  );
const termLabel = async (slug: string): Promise<string | undefined> => {
  const file = join(contentDirectory, "taxonomies/tag/data", slug, "term.json");
  return (await pathExists(file)) ? (await readJson(file)).label : undefined;
};
/** Files the last commit touched. */
const lastCommitFiles = () =>
  git("show", "--name-only", "--format=", "HEAD").trim().split("\n").sort();
const commitCount = () => Number(git("rev-list", "--count", "HEAD").trim());

describe("every write path stores slugs (the guard)", () => {
  it("createRecipe and updateRecipe: the slug, and the record in the same commit", async () => {
    await createRecipe(ctx, {
      name: "Pulled Pork",
      slug: "pulled-pork",
      tags: ["Pork Shoulder", "dinner"],
    });
    expect(await recipeTags("pulled-pork")).toEqual([
      "pork-shoulder",
      "dinner",
    ]);
    expect(await termLabel("pork-shoulder")).toBe("Pork Shoulder");
    expect(await termLabel("dinner")).toBe("dinner");
    expect(lastCommitFiles()).toEqual(
      expect.arrayContaining([
        "recipes/data/pulled-pork/recipe.json",
        "taxonomies/tag/data/pork-shoulder/term.json",
        "taxonomies/tag/data/dinner/term.json",
      ]),
    );

    await updateRecipe(ctx, "pulled-pork", {
      tags: ["PORK SHOULDER", "Weeknight Dinners"],
    });
    expect(await recipeTags("pulled-pork")).toEqual([
      "pork-shoulder",
      "weeknight-dinners",
    ]);
    /* The existing record is kept, not relabelled by a different case. */
    expect(await termLabel("pork-shoulder")).toBe("Pork Shoulder");
    expect(await termLabel("weeknight-dinners")).toBe("Weeknight Dinners");
    expect(lastCommitFiles()).toContain(
      "taxonomies/tag/data/weeknight-dinners/term.json",
    );

    const preview = await previewUpdateRecipe(ctx, "pulled-pork", {
      tags: ["Smoked Things"],
    });
    expect(preview.recipe.tags).toEqual(["smoked-things"]);
    expect(preview.newTerms).toEqual([
      { slug: "smoked-things", label: "Smoked Things" },
    ]);
    expect(await termLabel("smoked-things")).toBeUndefined();
  });

  it("a drink's new tag gets its record under drink, in the same commit", async () => {
    await createTerm(ctx, { label: "Drinks", slug: "drink" });
    await createRecipe(ctx, {
      name: "Hot Toddy",
      slug: "hot-toddy",
      tags: ["drink", "Hot Toddy"],
    });
    expect(
      await readJson(
        join(contentDirectory, "taxonomies/tag/data/hot-toddy/term.json"),
      ),
    ).toMatchObject({ label: "Hot Toddy", parent: "drink" });
    await createRecipe(ctx, { name: "Toast", tags: ["Breakfast Things"] });
    expect(
      await readJson(
        join(
          contentDirectory,
          "taxonomies/tag/data/breakfast-things/term.json",
        ),
      ),
    ).not.toHaveProperty("parent");
  });

  it("a name matching a term's label or alias stores that term's slug", async () => {
    await createTerm(ctx, {
      label: "Chickpeas",
      aliases: ["Garbanzo beans"],
    });
    await createRecipe(ctx, {
      name: "Hummus",
      slug: "hummus",
      tags: ["garbanzo beans", "CHICKPEAS"],
    });
    expect(await recipeTags("hummus")).toEqual(["chickpeas"]);
    expect(await termLabel("garbanzo-beans")).toBeUndefined();
  });

  it("createGroup and updateGroup", async () => {
    await createRecipe(ctx, { name: "A", slug: "a", tags: ["dinner"] });
    await createGroup(ctx, {
      name: "Week",
      slug: "week",
      tags: ["Pork Shoulder"],
      items: ["a"],
    });
    expect(await groupTags("week")).toEqual(["pork-shoulder"]);
    expect(await termLabel("pork-shoulder")).toBe("Pork Shoulder");
    await updateGroup(ctx, "week", { tags: ["Holiday Feasts"] });
    expect(await groupTags("week")).toEqual(["holiday-feasts"]);
    expect(await termLabel("holiday-feasts")).toBe("Holiday Feasts");
  });

  it("term assign, rename and merge store slugs and keep every tag recorded", async () => {
    await createRecipe(ctx, { name: "A", slug: "a" });
    await createRecipe(ctx, { name: "B", slug: "b", tags: ["stew"] });
    const before = commitCount();
    const assigned = await assignTerm(ctx, "Pork Shoulder", { add: ["a"] });
    expect(assigned.tag).toBe("pork-shoulder");
    expect(await recipeTags("a")).toEqual(["pork-shoulder"]);
    expect(await termLabel("pork-shoulder")).toBe("Pork Shoulder");
    expect(commitCount()).toBe(before + 1);

    await renameTerm(ctx, "pork-shoulder", { to: "Pork Butt" });
    expect(await recipeTags("a")).toEqual(["pork-butt"]);
    expect(await termLabel("pork-butt")).toBe("Pork Butt");

    await mergeTerm(ctx, "stew", { into: "pork-butt" });
    expect(await recipeTags("b")).toEqual(["pork-butt"]);
  });

  it("term create fills in the record a tag write made", async () => {
    await createRecipe(ctx, { name: "A", slug: "a", tags: ["dinner"] });
    expect(await termLabel("dinner")).toBe("dinner");
    const made = await createTerm(ctx, {
      label: "Dinners",
      slug: "dinner",
      description: "Evening mains",
    });
    expect(made.slug).toBe("dinner");
    /* Filled in by a person: no longer the tag write's. */
    expect(
      await readJson(
        join(contentDirectory, "taxonomies/tag/data/dinner/term.json"),
      ),
    ).not.toHaveProperty("auto");
    expect(await termLabel("dinner")).toBe("Dinners");
  });

  it("term create on a tag write's record still checks the aliases", async () => {
    await createTerm(ctx, { label: "Cookies", aliases: ["ginger snaps"] });
    await createRecipe(ctx, { name: "A", slug: "a", tags: ["snaps"] });
    await expect(
      createTerm(ctx, { label: "Ginger Snaps", slug: "snaps" }),
    ).rejects.toThrow(/alias of the term "cookies"/);
    /* A record a person made is never filled in: a conflict, as before. */
    await expect(createTerm(ctx, { label: "Cookies" })).rejects.toThrow();
  });

  it("the recipe form's server action: slugs, the record under drink, one commit", async () => {
    auth.mockResolvedValue({ user: { email: "author@test.local" } });
    await createTerm(ctx, { label: "Drinks", slug: "drink" });
    const before = commitCount();
    const form = new FormData();
    form.set("name", "Hot Toddy");
    form.append("tags[0]", "drink");
    form.append("tags[1]", " Hot  Toddy ");
    form.set("ingredients[0].ingredient", "1 oz whiskey");
    form.set("instructions[0].text", "Stir.");
    const state = await createRecipeAction(null, form);
    expect(state).toMatchObject({
      message: expect.stringMatching(/successful/),
    });
    expect(await recipeTags("hot-toddy")).toEqual(["drink", "hot-toddy"]);
    expect(
      await readJson(
        join(contentDirectory, "taxonomies/tag/data/hot-toddy/term.json"),
      ),
    ).toMatchObject({ label: "Hot Toddy", parent: "drink", auto: true });
    expect(commitCount()).toBe(before + 1);
    expect(lastCommitFiles()).toEqual(
      expect.arrayContaining([
        "recipes/data/hot-toddy/recipe.json",
        "taxonomies/tag/data/hot-toddy/term.json",
      ]),
    );
    expect(
      git(
        "status",
        "--porcelain",
        "--",
        "recipes/data",
        "taxonomies/tag/data",
      ).trim(),
    ).toBe("");
  });

  it("the recipe form: names parsed as typed, stored as slugs", async () => {
    const form = new FormData();
    form.set("name", "Pulled Pork");
    form.append("tags[0]", " Pork  Shoulder ");
    form.append("tags[1]", "Dinner");
    const parsed = parseRecipeFormData(form);
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.tags).toEqual(["Pork Shoulder", "Dinner"]);
    expect(await storedFormTags(contentDirectory, parsed.data.tags)).toEqual([
      "pork-shoulder",
      "dinner",
    ]);
  });

  it("no write path leaves a non-slug tag", async () => {
    await createRecipe(ctx, {
      name: "Mix",
      slug: "mix",
      tags: [
        "Pork Shoulder",
        "St. Patrick's Day",
        "Breads & Doughs",
        "Crème brûlée",
      ],
    });
    const tags = (await recipeTags("mix")) ?? [];
    expect(tags).toEqual([
      "pork-shoulder",
      "st-patricks-day",
      "breads-and-doughs",
      "creme-brulee",
    ]);
    for (const tag of tags) expect(tag).toMatch(SLUG_SHAPED);
  });
});

/* ------------------------------------------------------------------ */
/* migrate-slugs                                                       */
/* ------------------------------------------------------------------ */

describe("migrate-slugs", () => {
  /** Legacy content, written straight to disk as older editors left it. */
  async function legacy(): Promise<void> {
    const recipe = (
      slug: string,
      tags: string[],
      name = slug,
      extra: Record<string, unknown> = {},
    ) =>
      mkdirp(join(contentDirectory, "recipes/data", slug)).then(() =>
        writeJson(join(contentDirectory, "recipes/data", slug, "recipe.json"), {
          name,
          date: 1_000 + slug.length,
          tags,
          ...extra,
        }),
      );
    await recipe("three-bean", ["bean salads", "salad"]);
    await recipe("bread", ["breads & doughs", "bean salads"]);
    await recipe("soda", ["agua-fresca", "drink"]);
    await recipe("frose", ["frose", "drink"], "Frosé");
    /* Two carriers, two accents: not settled from the names. */
    await recipe("pate-a", ["pate"], "Pâté");
    await recipe("pate-b", ["pate"], "Paté");
    await recipe("warm", ["tom-and-jerry", "drink"], "Tom and Jerry", {
      description:
        "Batter for a Tom and Jerry. Ladle the Tom and Jerry batter into mugs.",
    });
    await mkdirp(join(contentDirectory, "taxonomies/tag/data/drink"));
    await writeJson(
      join(contentDirectory, "taxonomies/tag/data/drink/term.json"),
      { label: "Drinks", date: 1 },
    );
    await mkdirp(join(contentDirectory, "taxonomies/tag/data/bean-salads"));
    await writeJson(
      join(contentDirectory, "taxonomies/tag/data/bean-salads/term.json"),
      { label: "Bean Salads", date: 1 },
    );
    await mkdirp(join(contentDirectory, "taxonomies/tag/data/salad"));
    await writeJson(
      join(contentDirectory, "taxonomies/tag/data/salad/term.json"),
      { label: "Salads", date: 1 },
    );
    git("add", "-A");
    git("commit", "-q", "-m", "Legacy content");
  }

  it("one file with a name and its slug ends with the slug once", async () => {
    await mkdirp(join(contentDirectory, "recipes/data/mixed"));
    await writeJson(join(contentDirectory, "recipes/data/mixed/recipe.json"), {
      name: "Mixed",
      date: 1_000,
      tags: ["bean salads", "bean-salads", "Salad"],
    });
    for (const [slug, label] of [
      ["bean-salads", "Bean Salads"],
      ["salad", "Salads"],
    ]) {
      await mkdirp(join(contentDirectory, "taxonomies/tag/data", slug));
      await writeJson(
        join(contentDirectory, "taxonomies/tag/data", slug, "term.json"),
        { label, date: 1 },
      );
    }
    git("add", "-A");
    git("commit", "-q", "-m", "Legacy content");

    const dry = await migrateSlugs(ctx);
    expect(dry.files.map((file) => [file.slug, file.after])).toEqual([
      ["mixed", ["bean-salads", "salad"]],
    ]);
    expect(dry.termsToCreate).toEqual([]);
    const applied = await migrateSlugs(ctx, { apply: true });
    expect(applied.commit).toBe(
      "Migrate tags to slugs (1 recipes, 0 groups, 0 new terms)",
    );
    expect(await recipeTags("mixed")).toEqual(["bean-salads", "salad"]);
    expect((await migrateSlugs(ctx)).files).toEqual([]);
  });

  it("a dry run reports, writes nothing; --apply is one commit; a second run is empty", async () => {
    await legacy();
    const commits = commitCount();

    const dry = await migrateSlugs(ctx);
    expect(dry.applied).toBe(false);
    expect(dry.files.map((file) => [file.slug, file.after])).toEqual([
      ["bread", ["breads-and-doughs", "bean-salads"]],
      ["three-bean", ["bean-salads", "salad"]],
    ]);
    expect(dry.tagsRewritten).toBe(3);
    /*
     * A slug-shaped tag is humanised (a word the prose capitalises mid-
     * sentence kept so), a written name kept; a tag every carrier of which is
     * a drink goes under `drink`; an accent the carriers agree on is applied
     * (and listed), one they write two ways only listed.
     */
    expect(dry.termsToCreate).toEqual([
      { slug: "agua-fresca", label: "Agua fresca", parent: "drink", uses: 1 },
      { slug: "breads-and-doughs", label: "breads & doughs", uses: 1 },
      {
        slug: "frose",
        label: "Frosé",
        parent: "drink",
        uses: 1,
        unaccented: "Frose",
      },
      {
        slug: "pate",
        label: "Pate",
        uses: 2,
        accentsToCheck: ["Pate: pâté / paté"],
      },
      {
        slug: "tom-and-jerry",
        label: "Tom and Jerry",
        parent: "drink",
        uses: 1,
      },
    ]);
    expect(dry.missingRecords).toEqual([]);
    const report = formatMigrateSlugs(dry);
    expect(report).toContain(
      "Term records to create: 5 — 3 under drink, 2 with no parent; 1 with an accent from the recipe names, 1 to check.",
    );
    expect(report).toContain("Accent from the recipe names");
    expect(report).toContain('frose  "Frose" → "Frosé"');
    expect(report).toContain('pate  "Pate"  Pate: pâté / paté');
    expect(commitCount()).toBe(commits);
    expect(
      git(
        "status",
        "--porcelain",
        "--",
        "recipes/data",
        "groups/data",
        "taxonomies/tag/data",
      ).trim(),
    ).toBe("");

    const applied = await migrateSlugs(ctx, { apply: true });
    expect(applied.applied).toBe(true);
    expect(commitCount()).toBe(commits + 1);
    expect(git("log", "-1", "--format=%s").trim()).toBe(
      "Migrate tags to slugs (2 recipes, 0 groups, 5 new terms)",
    );
    expect(
      git(
        "status",
        "--porcelain",
        "--",
        "recipes/data",
        "groups/data",
        "taxonomies/tag/data",
      ).trim(),
    ).toBe("");
    expect(await recipeTags("bread")).toEqual([
      "breads-and-doughs",
      "bean-salads",
    ]);
    expect(await termLabel("breads-and-doughs")).toBe("breads & doughs");
    expect(await termLabel("agua-fresca")).toBe("Agua fresca");
    expect(await termLabel("frose")).toBe("Frosé");
    expect(
      await readJson(
        join(contentDirectory, "taxonomies/tag/data/agua-fresca/term.json"),
      ),
    ).toMatchObject({ label: "Agua fresca", parent: "drink" });
    expect(
      await readJson(
        join(
          contentDirectory,
          "taxonomies/tag/data/breads-and-doughs/term.json",
        ),
      ),
    ).not.toHaveProperty("parent");

    const again = await migrateSlugs(ctx, { apply: true });
    expect(again.files).toEqual([]);
    expect(again.termsToCreate).toEqual([]);
    expect(again.tagsRewritten).toBe(0);
    expect(commitCount()).toBe(commits + 1);
    expect(formatMigrateSlugs(again)).toContain("Nothing to migrate.");
  });
});
