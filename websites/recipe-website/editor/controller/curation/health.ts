/**
 * "Is anything broken?" (`recipes health`): what the stored content points at
 * that is not there, in one list. It reads and never writes.
 *
 * What it looks for:
 *
 * - a recipe's, plan's or tag's photo (and a recipe's own video file) that is
 *   named but missing, empty, or only a git-annex placeholder here;
 * - plan and collection rows whose recipe or group is gone (a delete leaves
 *   them, on purpose: `groupContentConfig`), that name nothing, that pick an
 *   option the recipe no longer has, or that eat from a dish the plan
 *   doesn't cook;
 * - homepage picks that point at nothing;
 * - links to this site's own recipes, plans, tags and uploads that lead
 *   nowhere, in any text. A renamed recipe's old link still works, so it is
 *   no problem; other sites' links are never fetched;
 * - tags with no record, tag records under a parent that is gone, and pinned
 *   recipes that are gone;
 * - data files that can't be read.
 *
 * Uploads that nothing shows (`unused`), recipes with no photo at all
 * (`withoutPhoto`) and recipes with only half their text (`halfRecipes`:
 * ingredients and no steps, or steps and no ingredients) are told apart from
 * these: nothing on a page is broken.
 *
 * **From the data files alone**, as `migrate-slugs` plans: never an index, so
 * nothing is created and a stale index hides nothing.
 */
import type { TermTree } from "@discontent/cms/taxonomies/tree";
import { open, readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { featuredRecipeContentConfig } from "recipe-website-common/controller/featuredRecipeContentConfig";
import { groupContentConfig } from "recipe-website-common/controller/groupContentConfig";
import { recipeContentConfig } from "recipe-website-common/controller/recipeContentConfig";
import {
  nameSlug,
  tagNameIndex,
} from "recipe-website-common/controller/tagRefs";
import { tagTermContentConfig } from "recipe-website-common/controller/tagTermContentConfig";
import type { GroupItem, Recipe } from "recipe-website-common/controller/types";
import { itemVariationView } from "recipe-website-common/util/itemVariation";
import { planLinkProblem } from "recipe-website-common/util/planDayItems";
import { readVariations } from "recipe-website-common/util/readChoices";
import {
  missingHalf,
  type BodyHalf,
} from "recipe-website-common/util/recipeHalf";
import { isSiteHost } from "recipe-website-common/util/recipeLinkRewrite";
import {
  featuredUrl,
  groupUrl,
  recipeUrl,
  termUrl,
  type CurationContext,
} from "./context";
import { CurationError } from "./errors";
import { fillSourceUrl } from "./fillGaps";

export type HealthItemType = "recipe" | "group" | "featured" | "term";

/** The kinds, in the order the report lists them. */
export const HEALTH_KINDS = [
  "unreadable",
  "photo",
  "video",
  "plan-row",
  "homepage",
  "link",
  "tag",
] as const;

export type HealthKind = (typeof HEALTH_KINDS)[number];

export interface HealthProblem {
  kind: HealthKind;
  /** The item to fix. */
  type: HealthItemType;
  slug: string;
  name: string;
  /** What is wrong, as a sentence with no subject: "names a photo that …". */
  problem: string;
  /** What the broken reference was renamed to, when it was. */
  renamedTo?: string;
  /** Where to fix it: the item's edit page, or its file when unreadable. */
  fix: string;
}

export interface HealthResult {
  scanned: { recipes: number; groups: number; featured: number; terms: number };
  /** Empty when nothing is broken. */
  problems: HealthProblem[];
  /** Uploaded files nothing shows, relative to the content directory. */
  unused: { path: string; bytes: number }[];
  /** Slugs of the recipes that have no photo at all. */
  withoutPhoto: string[];
  /** Recipes with ingredients and no steps, or steps and no ingredients. */
  halfRecipes: {
    slug: string;
    name: string;
    missing: BodyHalf;
    /** The page to read it from again; none, the recipe has no source link. */
    source?: string;
    fix: string;
  }[];
}

type Data = Record<string, unknown>;

interface Item {
  type: HealthItemType;
  slug: string;
  name: string;
  data: Data;
}

const TYPES = {
  recipe: { config: recipeContentConfig, needs: ["name", "date"] },
  group: { config: groupContentConfig, needs: ["name", "date"] },
  featured: { config: featuredRecipeContentConfig, needs: ["date"] },
  term: { config: tagTermContentConfig, needs: ["label", "date"] },
} as const;

/** `uploads/<folder>/<slug>/uploads/<file>`, for the types that have them. */
const UPLOAD_FOLDERS = {
  recipe: "uploads/recipe",
  group: "uploads/group",
  term: "uploads/tag-term",
} as const;

const EDIT_URL: Record<HealthItemType, (slug: string) => string> = {
  recipe: (slug) => `${recipeUrl(slug)}/edit`,
  group: (slug) => `${groupUrl(slug)}/edit`,
  featured: (slug) => `${featuredUrl(slug)}/edit`,
  term: (slug) => `${termUrl(slug)}/edit`,
};

/** Files read at once: a large collection must not open thousands. */
const AT_ONCE = 32;

async function eachOf<T, R>(
  values: readonly T[],
  run: (value: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  for (let i = 0; i < values.length; i += AT_ONCE) {
    results.push(...(await Promise.all(values.slice(i, i + AT_ONCE).map(run))));
  }
  return results;
}

/** A path that isn't there, or runs through a file. */
function isMissing(error: unknown): boolean {
  const { code } = error as NodeJS.ErrnoException;
  return code === "ENOENT" || code === "ENOTDIR";
}

async function entriesOf(directory: string) {
  try {
    return await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (isMissing(error)) return [];
    throw error;
  }
}

async function foldersIn(directory: string): Promise<string[]> {
  return (await entriesOf(directory))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

const isText = (value: unknown): value is string =>
  typeof value === "string" && value.trim() !== "";

/** Every item of one type, and what could not be read of it. */
async function readItems(
  contentDirectory: string,
  type: HealthItemType,
): Promise<{ items: Item[]; problems: HealthProblem[] }> {
  const { config, needs } = TYPES[type];
  const items: Item[] = [];
  const problems: HealthProblem[] = [];
  const slugs = await foldersIn(
    path.join(contentDirectory, config.dataDirectory),
  );
  await eachOf(slugs, async (slug) => {
    const file = path.posix.join(
      config.dataDirectory,
      slug,
      config.dataFilename,
    );
    const unreadable = (problem: string, name = slug) =>
      problems.push({
        kind: "unreadable",
        type,
        slug,
        name,
        problem,
        fix: file,
      });
    let raw: string;
    try {
      raw = await readFile(path.join(contentDirectory, file), "utf8");
    } catch (error) {
      if (!isMissing(error)) throw error;
      /* An empty folder is left by git, which stores none: nothing is lost. */
      const left = await entriesOf(
        path.join(contentDirectory, config.dataDirectory, slug),
      );
      if (left.length > 0) {
        unreadable(`has a folder but no ${config.dataFilename}`);
      }
      return;
    }
    let data: unknown;
    try {
      data = JSON.parse(raw);
    } catch {
      unreadable(
        /^<{7} /m.test(raw)
          ? "has a merge conflict left in its file"
          : "has a file that isn't valid JSON",
      );
      return;
    }
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      unreadable("has a file that holds no record");
      return;
    }
    const record = data as Data;
    const name =
      [record.name, record.label].find(isText) ??
      (type === "featured"
        ? [record.recipe, record.group, record.term].find(isText)
        : undefined) ??
      slug;
    const lacks = needs.filter((field) =>
      field === "date"
        ? typeof record.date !== "number"
        : !isText(record[field]),
    );
    if (lacks.length > 0) unreadable(`has no ${lacks.join(" or ")}`, name);
    items.push({ type, slug, name, data: record });
  });
  items.sort((a, b) => (a.slug < b.slug ? -1 : 1));
  return { items, problems };
}

/** Why an upload can't be shown, or null when it can. */
async function uploadProblem(
  contentDirectory: string,
  upload: string,
): Promise<string | null> {
  const uploads = path.join(contentDirectory, "uploads");
  const file = path.resolve(contentDirectory, upload);
  if (!file.startsWith(uploads + path.sep)) return "isn't there";
  try {
    const info = await stat(file);
    if (!info.isFile()) return "isn't there";
    if (info.size === 0) return "is an empty file";
    /* git-annex (epic 28): the pointer's few bytes, its content elsewhere. */
    if (info.size < 1024) {
      const handle = await open(file);
      try {
        const { buffer, bytesRead } = await handle.read(
          Buffer.alloc(16),
          0,
          16,
          0,
        );
        if (
          buffer.toString("latin1", 0, bytesRead).startsWith("/annex/objects/")
        ) {
          return "is only a placeholder here: its content is on another computer (git-annex)";
        }
      } finally {
        await handle.close();
      }
    }
    return null;
  } catch (error) {
    if (isMissing(error)) return "isn't there";
    throw error;
  }
}

/** Where a string sits in its record, as a person counts: "ingredient 3". */
function placeOf(keys: readonly (string | number)[]): string {
  const [field, index, inner, innerIndex] = keys;
  if (typeof index === "number") {
    if (field === "ingredients") return `ingredient ${index + 1}`;
    if (field === "notes") return `note ${index + 1}`;
    if (field === "items") return `row ${index + 1}`;
    if (field === "instructions") {
      return inner === "instructions" && typeof innerIndex === "number"
        ? `step ${innerIndex + 1} of step group ${index + 1}`
        : `step ${index + 1}`;
    }
  }
  return `the ${String(field)}`;
}

/** Fields whose strings are no text of the page's own: checked on their own. */
const NOT_TEXT = new Set([
  "source",
  "image",
  "video",
  "tags",
  "formerSlugs",
  "nutrition",
]);

function* textsOf(
  value: unknown,
  keys: (string | number)[] = [],
): Generator<{ text: string; keys: (string | number)[] }> {
  if (typeof value === "string") {
    yield { text: value, keys };
  } else if (Array.isArray(value)) {
    for (const [index, child] of value.entries()) {
      yield* textsOf(child, [...keys, index]);
    }
  } else if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      if (keys.length === 0 && NOT_TEXT.has(key)) continue;
      yield* textsOf(child, [...keys, key]);
    }
  }
}

/** What a URL is made of in prose: a `)` only when it closes a `(` in it. */
const URL_TAIL = String.raw`(?:[^\s<>"'\x60()\]]|\([^\s()]*\))+`;
/**
 * An absolute URL, taken whole so a path inside it is never read as a link of
 * its own (`recipeLinkRewrite.ts`), or a path of ours where a URL starts.
 */
const LINKS = new RegExp(
  String.raw`(https?:\/\/${URL_TAIL})|(?<![^\s(<\[{"'=|>*_,;])(\/(?:recipe|group|tags|uploads)\/${URL_TAIL})`,
  "g",
);

export interface SiteLink {
  to: "recipe" | "group" | "tags" | "uploads";
  /** The slug, or the path under `uploads/`. */
  target: string;
  /** As written, for the report. */
  written: string;
}

function decoded(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** The links to this site's own recipes, plans, tags and uploads in a text. */
export function siteLinks(text: string): SiteLink[] {
  const found: SiteLink[] = [];
  for (const [, url, bare] of text.matchAll(LINKS)) {
    let link = bare;
    if (url !== undefined) {
      const absolute = /^https?:\/\/([^/?#]+)(\/.*)$/.exec(url);
      if (!absolute || !isSiteHost(absolute[1])) continue;
      link = absolute[2];
    }
    const match =
      /^\/(recipe|group|tags|uploads)\/([^?#]+)/.exec(link) ?? undefined;
    /* The full stop, comma or `**` after a bare link is the sentence's. */
    const rest = match?.[2].replace(/[.,;:!*_/]+$/, "");
    if (!match || !rest) continue;
    const to = match[1] as SiteLink["to"];
    const target = decoded(to === "uploads" ? rest : rest.split("/")[0]);
    found.push({ to, target, written: `/${to}/${rest}` });
  }
  return found;
}

/** Slugs that open something, and what each former slug is called now. */
interface Known {
  has(slug: string): boolean;
  renamedTo(slug: string): string | undefined;
}

function knownSlugs(items: readonly Item[], unreadable: string[]): Known {
  const slugs = new Set([...items.map(({ slug }) => slug), ...unreadable]);
  const formers = new Map<string, string>();
  for (const { slug, data } of items) {
    if (!Array.isArray(data.formerSlugs)) continue;
    for (const former of data.formerSlugs) {
      if (isText(former) && !slugs.has(former) && !formers.has(former)) {
        formers.set(former, slug);
      }
    }
  }
  return {
    has: (slug) => slugs.has(slug),
    renamedTo: (slug) => formers.get(slug),
  };
}

const TARGET_WORDS = {
  recipe: "recipe",
  group: "plan or collection",
  tags: "tag",
  uploads: "file",
} as const;

/** "Row 3 (Mon · Dinner)", as the plan page counts it. */
function rowName(item: GroupItem, index: number): string {
  const label = isText(item.label) ? ` (${item.label.trim()})` : "";
  return `row ${index + 1}${label}`;
}

export async function checkHealth(ctx: CurationContext): Promise<HealthResult> {
  const { contentDirectory } = ctx;
  if (
    (await entriesOf(contentDirectory)).every(
      (entry) => entry.name !== "recipes",
    )
  ) {
    /* Never "nothing is broken" about the wrong folder. */
    throw new CurationError(
      "not_found",
      `No recipes in ${contentDirectory}: name the content directory with --content-dir or CONTENT_DIRECTORY.`,
    );
  }
  const [recipes, groups, featured, terms] = await Promise.all([
    readItems(contentDirectory, "recipe"),
    readItems(contentDirectory, "group"),
    readItems(contentDirectory, "featured"),
    readItems(contentDirectory, "term"),
  ]);
  const all = [recipes, groups, featured, terms];
  const problems = all.flatMap((each) => each.problems);
  /* One that can't be read is there: only itself is reported, not its links. */
  const known = (each: (typeof all)[number]) =>
    knownSlugs(
      each.items,
      each.problems.map(({ slug }) => slug),
    );
  const knownRecipes = known(recipes);
  const knownGroups = known(groups);
  const knownTerms = known(terms);
  const recipeBySlug = new Map(recipes.items.map((each) => [each.slug, each]));

  const report = (
    { type, slug, name }: Item,
    kind: HealthKind,
    problem: string,
    renamedTo?: string,
  ) => {
    problems.push({
      kind,
      type,
      slug,
      name,
      problem,
      ...(renamedTo ? { renamedTo } : {}),
      fix: EDIT_URL[type](slug),
    });
  };

  /* Tags: what each name means, and who carries it. */
  const tree: TermTree = {};
  for (const { slug, name, data } of terms.items) {
    tree[slug] = {
      label: name,
      ...(Array.isArray(data.aliases)
        ? { aliases: data.aliases.filter(isText) }
        : {}),
      children: [],
    };
  }
  const tagIndex = tagNameIndex(tree);
  const unrecorded = new Map<string, { tag: string; carriers: Item[] }>();
  const tagPages = new Set<string>();
  for (const item of [...recipes.items, ...groups.items]) {
    if (!Array.isArray(item.data.tags)) continue;
    for (const tag of item.data.tags.filter(isText)) {
      const slug = nameSlug(tag);
      tagPages.add(slug);
      if (tagIndex.resolve(tag) || knownTerms.has(slug)) continue;
      const entry = unrecorded.get(slug) ?? { tag, carriers: [] };
      entry.carriers.push(item);
      unrecorded.set(slug, entry);
    }
  }
  for (const [slug, { tag, carriers }] of unrecorded) {
    const [first] = carriers;
    const more = carriers.length - 1;
    problems.push({
      kind: "tag",
      type: "term",
      slug,
      name: tag,
      problem: `has no record; it is on ${first.name}${more > 0 ? ` and ${more} more` : ""}`,
      fix: EDIT_URL[first.type](first.slug),
    });
  }

  /** Uploads something names, as `uploads/…`: never "unused". */
  const named = new Set<string>();

  const checkUpload = async (item: Item, field: "image" | "video") => {
    const file = item.data[field];
    if (!isText(file) || /^https?:/.test(file) || item.type === "featured") {
      return;
    }
    const upload = path.posix.join(
      UPLOAD_FOLDERS[item.type],
      item.slug,
      "uploads",
      file,
    );
    named.add(upload);
    const why = await uploadProblem(contentDirectory, upload);
    if (!why) return;
    const noun = field === "image" ? "photo" : "video";
    report(
      item,
      field === "image" ? "photo" : "video",
      `${noun} ${file} ${why}`,
    );
  };

  const checkTexts = async (item: Item) => {
    const seen = new Set<string>();
    for (const { text, keys } of textsOf(item.data)) {
      for (const { to, target, written } of siteLinks(text)) {
        const place = placeOf(keys);
        if (seen.has(`${place} ${written}`)) continue;
        seen.add(`${place} ${written}`);
        if (to === "uploads") {
          const upload = path.posix.join("uploads", target);
          named.add(upload);
          const why = await uploadProblem(contentDirectory, upload);
          if (why)
            report(item, "link", `${place} shows ${written}, which ${why}`);
          continue;
        }
        const opens =
          to === "tags"
            ? knownTerms.has(target) ||
              tagPages.has(target) ||
              tagIndex.resolve(target) !== undefined
            : /* `/recipe/<old>` redirects after a rename. */
              (to === "recipe" ? knownRecipes : knownGroups).has(target) ||
              (to === "recipe" ? knownRecipes : knownGroups).renamedTo(
                target,
              ) !== undefined;
        if (!opens) {
          report(
            item,
            "link",
            `${place} links to ${written}, and there is no such ${TARGET_WORDS[to]}`,
          );
        }
      }
    }
  };

  const checkPlan = (item: Item) => {
    const rows = (
      Array.isArray(item.data.items) ? item.data.items : []
    ) as GroupItem[];
    for (const [index, row] of rows.entries()) {
      const where = rowName(row ?? {}, index);
      const target = isText(row?.recipe)
        ? { slug: row.recipe, known: knownRecipes, noun: "recipe" }
        : isText(row?.group)
          ? { slug: row.group, known: knownGroups, noun: "plan or collection" }
          : undefined;
      if (!target) {
        report(item, "plan-row", `${where} names no recipe`);
        continue;
      }
      if (!target.known.has(target.slug)) {
        /* A row reads the slug itself: a rename's redirect doesn't help it. */
        const now = target.known.renamedTo(target.slug);
        report(
          item,
          "plan-row",
          `${where} names the ${target.noun} ${target.slug}, which ${now ? `is ${now} now` : "is gone"}`,
          now,
        );
        continue;
      }
      const recipe = isText(row.recipe) && recipeBySlug.get(row.recipe);
      if (!recipe || !row.variation) continue;
      const stale = itemVariationView(
        readVariations(recipe.data as Recipe),
        row,
      )?.stale;
      if (stale) {
        report(
          item,
          "plan-row",
          `${where} picks ${stale.join(", ")}, which ${recipe.name} no longer has`,
        );
      }
    }
    const link = planLinkProblem(rows.filter(Boolean));
    if (link) report(item, "plan-row", link.message.replace(/\.$/, ""));
  };

  const checkFeature = (item: Item) => {
    const targets = [
      { slug: item.data.recipe, known: knownRecipes, noun: "recipe" },
      { slug: item.data.group, known: knownGroups, noun: "plan or collection" },
      { slug: item.data.term, known: knownTerms, noun: "tag" },
    ].filter((each) => isText(each.slug));
    if (targets.length === 0) {
      report(item, "homepage", "points at nothing");
    }
    for (const { slug, known: there, noun } of targets) {
      const target = slug as string;
      if (there.has(target)) continue;
      const now = there.renamedTo(target);
      report(
        item,
        "homepage",
        `points at the ${noun} ${target}, which ${now ? `is ${now} now` : "is gone"}`,
        now,
      );
    }
  };

  const checkTerm = (item: Item) => {
    const { parent, pinned } = item.data;
    if (isText(parent) && !knownTerms.has(parent)) {
      report(item, "tag", `is under the tag ${parent}, which is gone`);
    }
    for (const slug of Array.isArray(pinned) ? pinned.filter(isText) : []) {
      if (knownRecipes.has(slug)) continue;
      const now = knownRecipes.renamedTo(slug);
      report(
        item,
        "tag",
        `pins the recipe ${slug}, which ${now ? `is ${now} now` : "is gone"}`,
        now,
      );
    }
  };

  const items = all.flatMap((each) => each.items);
  await eachOf(items, async (item) => {
    try {
      await checkUpload(item, "image");
      if (item.type === "recipe") await checkUpload(item, "video");
      if (item.type === "group") checkPlan(item);
      if (item.type === "featured") checkFeature(item);
      if (item.type === "term") checkTerm(item);
      await checkTexts(item);
    } catch (error) {
      /* A record so misshapen that a reader throws is what this is for. */
      report(
        item,
        "unreadable",
        `couldn't be checked: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  });

  /* Last: `named` is whole only once every text has been read. */
  const owners = new Map(
    items.map((item) => [`${item.type} ${item.slug}`, item]),
  );
  const unreadable = new Set(
    problems
      .filter(({ kind }) => kind === "unreadable")
      .map(({ type, slug }) => `${type} ${slug}`),
  );
  const unused: HealthResult["unused"] = [];
  for (const [type, folder] of Object.entries(UPLOAD_FOLDERS)) {
    const slugs = await foldersIn(path.join(contentDirectory, folder));
    await eachOf(slugs, async (slug) => {
      const owner = `${type} ${slug}`;
      /* What an unreadable item shows can't be told. */
      if (unreadable.has(owner)) return;
      const own = JSON.stringify(owners.get(owner)?.data ?? "");
      const directory = path.posix.join(folder, slug, "uploads");
      for (const entry of await entriesOf(
        path.join(contentDirectory, directory),
      )) {
        const upload = path.posix.join(directory, entry.name);
        if (entry.isDirectory() || entry.name.startsWith(".")) continue;
        /* Its owner may name it in a way of its own: any mention keeps it. */
        if (named.has(upload) || own.includes(entry.name)) continue;
        const bytes = await stat(path.join(contentDirectory, upload)).then(
          (info) => info.size,
          () => 0,
        );
        unused.push({ path: upload, bytes });
      }
    });
  }

  const order = new Map(HEALTH_KINDS.map((kind, index) => [kind, index]));
  return {
    scanned: {
      recipes: recipes.items.length,
      groups: groups.items.length,
      featured: featured.items.length,
      terms: terms.items.length,
    },
    /* Items finish out of order; equal keys keep the order they were found. */
    problems: problems.sort(
      (a, b) =>
        order.get(a.kind)! - order.get(b.kind)! ||
        (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0),
    ),
    unused: unused.sort((a, b) => (a.path < b.path ? -1 : 1)),
    withoutPhoto: recipes.items
      .filter(({ data }) => !isText(data.image))
      .map(({ slug }) => slug),
    halfRecipes: recipes.items.flatMap(({ slug, name, data }) => {
      const missing = missingHalf(data as Partial<Recipe>);
      if (!missing) return [];
      const source = fillSourceUrl(data as Partial<Recipe>);
      return [
        {
          slug,
          name,
          missing,
          ...(source ? { source } : {}),
          fix: EDIT_URL.recipe(slug),
        },
      ];
    }),
  };
}
