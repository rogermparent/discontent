// @vitest-environment node
//
// `recipes health` ("Is anything broken?"): what the stored content points at
// that is not there. Made-up content written straight to disk, as a hand edit,
// a delete or a bad merge leaves it; every problem it should find sits beside
// a near miss it should not report. The report changes nothing.

import { mkdirp, mkdtemp, readdir, rm, writeFile } from "fs-extra";
import { tmpdir } from "os";
import { dirname, join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createHttpBackend } from "../websites/recipe-website/editor/cli/backend/http";
import { createLocalBackend } from "../websites/recipe-website/editor/cli/backend/local";
import { formatHealth } from "../websites/recipe-website/editor/cli/commands/health";
import {
  checkHealth,
  siteLinks,
  type HealthKind,
  type HealthResult,
} from "../websites/recipe-website/editor/controller/curation/health";

let contentDirectory: string;

beforeEach(async () => {
  contentDirectory = await mkdtemp(join(tmpdir(), "health-"));
});
afterEach(async () => {
  await rm(contentDirectory, { recursive: true, force: true });
});

async function put(path: string, content: string | object): Promise<void> {
  const file = join(contentDirectory, path);
  await mkdirp(dirname(file));
  await writeFile(
    file,
    typeof content === "string" ? content : JSON.stringify(content),
  );
}

const recipe = (slug: string, data: object = {}) =>
  put(`recipes/data/${slug}/recipe.json`, { name: slug, date: 1, ...data });
const group = (slug: string, data: object = {}) =>
  put(`groups/data/${slug}/group.json`, {
    name: slug,
    date: 1,
    kind: "meal-plan",
    items: [],
    ...data,
  });
const feature = (slug: string, data: object = {}) =>
  put(`featured-recipes/data/${slug}/featured-recipe.json`, {
    date: 1,
    ...data,
  });
const term = (slug: string, data: object = {}) =>
  put(`taxonomies/tag/data/${slug}/term.json`, {
    label: slug,
    date: 1,
    ...data,
  });
const photo = (slug: string, file: string, content = "a picture") =>
  put(`uploads/recipe/${slug}/uploads/${file}`, content);

const check = () => checkHealth({ contentDirectory });
/** One kind's problems as "slug: what". */
const found = (result: HealthResult, kind: HealthKind) =>
  result.problems
    .filter((each) => each.kind === kind)
    .map((each) => `${each.slug}: ${each.problem}`);

/** Every file under the content directory. */
async function filesNow(): Promise<string[]> {
  return (await readdir(contentDirectory, { recursive: true }))
    .map(String)
    .sort();
}

describe("recipes health", () => {
  it("lists the recipes with only half their text, and where to read the rest", async () => {
    const lines = { ingredients: [{ ingredient: "2 eggs" }] };
    await recipe("omelette", {
      name: "Omelette",
      image: "https://ex.com/o.jpg",
      ...lines,
      source: { url: "https://ex.com/omelette" },
    });
    await recipe("burger-sauce", { name: "Burger Sauce", ...lines });
    await recipe("boiled-eggs", {
      ...lines,
      instructions: [{ text: "Boil them." }],
    });
    await recipe("note", {});
    const result = await check();
    expect(result.halfRecipes).toEqual([
      {
        slug: "burger-sauce",
        name: "Burger Sauce",
        missing: "instructions",
        fix: "/recipe/burger-sauce/edit",
      },
      {
        slug: "omelette",
        name: "Omelette",
        missing: "instructions",
        source: "https://ex.com/omelette",
        fix: "/recipe/omelette/edit",
      },
    ]);
    const text = formatHealth(result);
    expect(text).toContain("2 recipes have only half their text.");
    expect(text).toContain(
      "Burger Sauce: no steps, and no source link to read",
    );
    expect(text).toContain("Omelette: no steps\n");
  });

  it("says nothing is broken when nothing is, and leaves the folder alone", async () => {
    await term("dessert", { aliases: ["sweets"] });
    await recipe("pie", {
      image: "pie.jpg",
      video: "https://www.youtube.com/watch?v=x",
      tags: ["dessert"],
      formerSlugs: ["old-pie"],
      description:
        "With [cream](/recipe/cream), as in [the old pie](/recipe/old-pie). See [desserts](/tags/sweets), [dinner](/group/dinner) or http://editor:3000/recipe/cream.",
      ingredients: [{ ingredient: "1 [crust](https://ex.com/recipe/gone)" }],
      instructions: [{ text: "Fill it." }],
    });
    await photo("pie", "pie.jpg");
    await recipe("cream", { image: "cream.jpg" });
    await photo("cream", "cream.jpg");
    await group("dinner", { items: [{ recipe: "pie" }, { recipe: "cream" }] });
    await feature("pie-pick", { recipe: "pie" });
    const before = await filesNow();

    const result = await check();
    expect(result).toEqual({
      scanned: { recipes: 2, groups: 1, featured: 1, terms: 1 },
      problems: [],
      unused: [],
      withoutPhoto: [],
      halfRecipes: [],
    });
    expect(formatHealth(result)).toBe(
      [
        "Read 2 recipes, 1 plan or collection, 1 homepage pick and 1 tag.",
        "Nothing is broken.",
        "",
        "This only looked: nothing was changed.",
      ].join("\n"),
    );
    expect(await filesNow()).toEqual(before);
  });

  it("finds photos and videos that are missing, empty or a placeholder", async () => {
    await recipe("gone", { image: "gone.jpg", video: "clip.mp4" });
    await recipe("empty", { image: "e.jpg" });
    await photo("empty", "e.jpg", "");
    await recipe("annexed", { image: "a.jpg" });
    await photo("annexed", "a.jpg", "/annex/objects/SHA256E-s1--abc.jpg\n");
    await recipe("escapes", { image: "../../../../recipes/data/x.jpg" });
    await recipe("plain");
    await group("plan", { image: "p.jpg" });
    await term("soup", { image: "s.jpg" });

    const result = await check();
    expect(found(result, "photo")).toEqual([
      "annexed: photo a.jpg is only a placeholder here: its content is on another computer (git-annex)",
      "empty: photo e.jpg is an empty file",
      "escapes: photo ../../../../recipes/data/x.jpg isn't there",
      "gone: photo gone.jpg isn't there",
      "plan: photo p.jpg isn't there",
      "soup: photo s.jpg isn't there",
    ]);
    expect(found(result, "video")).toEqual([
      "gone: video clip.mp4 isn't there",
    ]);
    /* No photo at all is not a missing one. */
    expect(result.withoutPhoto).toEqual(["plain"]);
    expect(result.problems.find(({ slug }) => slug === "gone")?.fix).toBe(
      "/recipe/gone/edit",
    );
  });

  it("finds plan rows that point at nothing", async () => {
    await recipe("linzer", {
      ingredients: [{ ingredient: "1 cup almonds or pistachios" }],
      formerSlugs: ["linzers"],
    });
    await group("sides");
    await group("christmas", {
      items: [
        { recipe: "linzer", variation: { picks: { nuts: "pecans" } } },
        { recipe: "linzers", label: "Sat · Dessert" },
        { recipe: "deleted", label: "Sun · Dinner" },
        { group: "sides" },
        { group: "no-such-plan" },
        { label: "Mon · Dinner" },
        { recipe: "linzer", from: "c9" },
      ],
    });

    const result = await check();
    expect(found(result, "plan-row")).toEqual([
      "christmas: row 1 picks pecans, which linzer no longer has",
      "christmas: row 2 (Sat · Dessert) names the recipe linzers, which is linzer now",
      "christmas: row 3 (Sun · Dinner) names the recipe deleted, which is gone",
      "christmas: row 5 names the plan or collection no-such-plan, which is gone",
      "christmas: row 6 (Mon · Dinner) names no recipe",
      'christmas: Item 7 eats `from: "c9"`, but no item in this plan says `cook: "c9"`',
    ]);
    expect(result.problems[1].renamedTo).toBe("linzer");
    expect(result.problems[0].fix).toBe("/group/christmas/edit");
  });

  it("finds homepage picks and tags that point at nothing", async () => {
    await term("main");
    await term("fish", { parent: "seafood", pinned: ["cod", "deleted"] });
    await recipe("cod", { tags: ["fish", "Main", "weeknight"] });
    await recipe("trout", { tags: ["weeknight"] });
    await feature("a", { recipe: "deleted" });
    await feature("b", { group: "deleted" });
    await feature("c", { term: "deleted" });
    await feature("d", {});
    await feature("e", { term: "main" });

    const result = await check();
    expect(found(result, "homepage")).toEqual([
      "a: points at the recipe deleted, which is gone",
      "b: points at the plan or collection deleted, which is gone",
      "c: points at the tag deleted, which is gone",
      "d: points at nothing",
    ]);
    expect(found(result, "tag")).toEqual([
      "fish: is under the tag seafood, which is gone",
      "fish: pins the recipe deleted, which is gone",
      "weeknight: has no record; it is on cod and 1 more",
    ]);
  });

  it("finds dead links wherever they are written, and says where", async () => {
    await recipe("stew", {
      ingredients: [
        { ingredient: "1 cup [stock](/recipe/stock)" },
        { ingredient: "2 eggs" },
      ],
      instructions: [
        { text: "Boil." },
        {
          name: "Dumplings",
          instructions: [
            { text: "Mix." },
            { text: "As in http://kitchen.local:3000/recipe/dumplings." },
          ],
        },
      ],
      notes: ["Try /tags/no-such-tag, or /recipe/stew."],
      description:
        "![A bowl](/uploads/recipe/stew/uploads/bowl%20(1).jpg) ![Gone](/uploads/recipe/stew/uploads/gone.jpg)",
      source: { url: "http://localhost:3000/recipe/elsewhere" },
    });
    await photo("stew", "bowl (1).jpg");
    await group("week", { description: "After [last week](/group/last-week)" });

    const result = await check();
    expect(found(result, "link")).toEqual([
      "stew: ingredient 1 links to /recipe/stock, and there is no such recipe",
      "stew: step 2 of step group 2 links to /recipe/dumplings, and there is no such recipe",
      "stew: note 1 links to /tags/no-such-tag, and there is no such tag",
      "stew: the description shows /uploads/recipe/stew/uploads/gone.jpg, which isn't there",
      "week: the description links to /group/last-week, and there is no such plan or collection",
    ]);
    expect(result.unused).toEqual([]);
  });

  it("reports files it can't read, once, and carries on", async () => {
    await put("recipes/data/broken/recipe.json", "{ nope");
    await photo("broken", "maybe.jpg");
    await put(
      "recipes/data/merged/recipe.json",
      '{\n<<<<<<< HEAD\n"name": "a"\n=======\n"name": "b"\n>>>>>>> other\n}',
    );
    await put("recipes/data/stray/notes.txt", "?");
    await mkdirp(join(contentDirectory, "recipes/data/left-by-git"));
    await put("recipes/data/nameless/recipe.json", { date: 1 });
    await recipe("odd", { ingredients: "flour", image: "gone.jpg" });
    await group("plan", {
      items: [
        { recipe: "broken" },
        { recipe: "odd", variation: { picks: { a: "b" } } },
        null,
      ],
    });

    const result = await check();
    const unreadable = result.problems.filter(
      ({ kind }) => kind === "unreadable",
    );
    expect(
      unreadable
        .filter(({ type }) => type === "recipe")
        .map(({ slug, problem, fix }) => [slug, problem, fix]),
    ).toEqual([
      [
        "broken",
        "has a file that isn't valid JSON",
        "recipes/data/broken/recipe.json",
      ],
      [
        "merged",
        "has a merge conflict left in its file",
        "recipes/data/merged/recipe.json",
      ],
      ["nameless", "has no name", "recipes/data/nameless/recipe.json"],
      [
        "stray",
        "has a folder but no recipe.json",
        "recipes/data/stray/recipe.json",
      ],
    ]);
    /* The rest of the content is still checked. */
    expect(found(result, "photo")).toEqual(["odd: photo gone.jpg isn't there"]);
    /* What an unreadable recipe shows can't be told, so nothing is "unused". */
    expect(result.unused).toEqual([]);
  });

  it("lists uploads nothing shows, apart from what is broken", async () => {
    await recipe("pie", { image: "new.jpg" });
    await photo("pie", "new.jpg");
    await photo("pie", "old.jpg", "12345");
    await photo("pie", ".gitkeep", "");
    await photo("deleted", "kept.jpg");
    await photo("deleted", "borrowed.jpg");
    await recipe("tart", {
      description: "![](/uploads/recipe/deleted/uploads/borrowed.jpg)",
    });

    const result = await check();
    expect(result.problems).toEqual([]);
    expect(result.unused).toEqual([
      { path: "uploads/recipe/deleted/uploads/kept.jpg", bytes: 9 },
      { path: "uploads/recipe/pie/uploads/old.jpg", bytes: 5 },
    ]);
    const report = formatHealth(result);
    expect(report).toContain("Nothing is broken.");
    expect(report).toContain("1 recipe has no photo.");
    expect(report).toContain("2 uploaded files are shown nowhere (14 B):");
  });

  it("refuses a folder that holds no recipes rather than call it fine", async () => {
    await expect(check()).rejects.toThrow(/No recipes in/);
    await expect(
      checkHealth({ contentDirectory: join(contentDirectory, "nowhere") }),
    ).rejects.toThrow(/No recipes in/);
  });

  it("links each page to fix on the editor, through the backend", async () => {
    await recipe("gone", { image: "gone.jpg" });
    await put("recipes/data/broken/recipe.json", "{");
    const backend = createLocalBackend({
      contentDirectory,
      notify: { url: "http://editor:3000" },
    });
    try {
      const result = await backend.health();
      expect(result.problems.map(({ fix }) => fix)).toEqual([
        "recipes/data/broken/recipe.json",
        "http://editor:3000/recipe/gone/edit",
      ]);
      expect(formatHealth(result)).toContain(
        "Missing photos (1)\n  gone: photo gone.jpg isn't there\n    http://editor:3000/recipe/gone/edit",
      );
    } finally {
      await backend.close();
    }
  });
});

describe("recipes health --remote", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("asks the editor, and links each page to fix on it", async () => {
    await recipe("gone", { image: "gone.jpg" });
    const answer = await check();
    const seen: string[] = [];
    vi.stubGlobal("fetch", async (input: string | URL) => {
      seen.push(String(input));
      return Response.json(answer);
    });
    const result = await createHttpBackend({
      baseUrl: "http://editor:3000/",
      token: "rcp_x",
    }).health();
    expect(seen).toEqual(["http://editor:3000/api/content-health"]);
    expect(result.problems[0].fix).toBe("http://editor:3000/recipe/gone/edit");
  });
});

describe("siteLinks", () => {
  it("reads this site's links and no one else's", () => {
    const targets = (text: string) =>
      siteLinks(text).map(({ to, target }) => `${to}:${target}`);
    expect(
      targets(
        "[a](/recipe/a) [b](/recipe/b?scale=2) [c](/recipe/c#notes) </recipe/d> (see /recipe/e), **/recipe/f**. [g]: /recipe/g",
      ),
    ).toEqual(["a", "b", "c", "d", "e", "f", "g"].map((s) => `recipe:${s}`));
    expect(targets("[é](/recipe/cr%C3%A8me) /recipe/x/edit")).toEqual([
      "recipe:crème",
      "recipe:x",
    ]);
    expect(
      targets(
        "https://example.com/recipe/a https://ex.com/x?next=/recipe/b and/recipe/c /en/recipe/d /recipes /recipe/",
      ),
    ).toEqual([]);
    expect(
      targets("http://localhost:3000/recipe/a) http://192.168.1.4/group/b"),
    ).toEqual(["recipe:a", "group:b"]);
  });
});
