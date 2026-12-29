import {
  Ingredient,
  Instruction,
  InstructionEntry,
  InstructionGroup,
  Recipe,
  RecipeSource,
} from "../controller/types";
import type { LinkedLineMark } from "./linkedLines";
import type { SourceGroups } from "./lineGroups";
import { createIngredient, normalizeIngredientText } from "./parseIngredients";
import { dropBlankSteps } from "./blankRows";
import { dropsBareYield, siteLabel } from "./siteNames";
import { pageNutritionOf, type PageNutrition } from "./pageNutrition";
import { parseDurationToMinutes } from "./isoDuration";
import { normalizeTags } from "../controller/normalizeTags";
import {
  nodeImageUrls,
  parseRecipePage,
  TOP_IMAGES,
  type ImageCandidate,
  type JsonLdNode,
  type PageMeta,
  type ParsedRecipePage,
} from "./pageMetadata";
import { htmlToMarkdown as decodeText } from "./htmlMarkdown";
import { isEmbeddableVideoUrl, isVideoUrl } from "./videoUrl";
import type { SuggestedChoice } from "./suggestChoices";
import type { SuggestedUses } from "./usesSuggestions";

import { decodeHTML } from "entities";
import {
  RECIPE_FETCH_HEADERS,
  fetchRetrying403,
  type CheckedFetch,
  type ForbiddenRetry,
} from "./politeFetch";

/**
 * schema.org lets `author` be a bare string, a Person/Organization object, or
 * an array of either — all three occur in the wild on recipe sites.
 */
type AuthorLD = string | { name?: string } | (string | { name?: string })[];

type InstructionLD =
  | string
  | {
      text?: string;
      itemListElement?: ({ name?: string; text?: string } | string)[];
      name?: string;
    };

/** An `ItemList` or section whose own items are sections with steps in them. */
function holdsSections(
  items: readonly unknown[],
): items is Extract<InstructionLD, object>[] {
  return items.some(
    (item) =>
      !!item &&
      typeof item === "object" &&
      Array.isArray((item as { itemListElement?: unknown }).itemListElement),
  );
}

/**
 * What the mapper reads off a Recipe node. Every field is checked before use:
 * the node is whatever the page published (`JsonLdNode`), not this shape.
 */
interface RecipeLD {
  name?: string;
  description?: string;
  /** Strings per schema.org — but see `ingredientText` for what sites send. */
  recipeIngredient?: unknown[];
  /** A URL, a VideoObject, or an array of either (`getVideoUrl`, 52c). */
  video?: unknown;
  /** An array per schema.org; one string on some sites (Imbibe, 26a). */
  recipeInstructions?: InstructionLD[] | InstructionLD;
  recipeYield?: unknown;
  prepTime?: string;
  cookTime?: string;
  totalTime?: string;
  author?: AuthorLD;
  publisher?: { name?: string };
  recipeCategory?: unknown;
  recipeCuisine?: unknown;
  cookingMethod?: unknown;
  keywords?: unknown;
  /** schema.org `NutritionInformation`, read by `pageNutritionOf` (58c). */
  nutrition?: unknown;
}

/** Entities only — the value is rendered as plain text, never as markdown. */
function decodeName(value: string): string | undefined {
  return decodeHTML(value).trim() || undefined;
}

/**
 * The first usable name out of a schema.org `author`, in any of its three
 * shapes. Exported for the unit tests, which pin each shape.
 */
export function extractAuthorName(author?: AuthorLD): string | undefined {
  if (!author) return undefined;
  if (typeof author === "string") return decodeName(author);
  if (Array.isArray(author)) {
    for (const entry of author) {
      const name = extractAuthorName(entry);
      if (name) return name;
    }
    return undefined;
  }
  if (typeof author === "object" && typeof author.name === "string") {
    return decodeName(author.name);
  }
  return undefined;
}

/**
 * The citation carried by every import (D6/22a). It replaces the
 * `*Imported from [url](url)*` description prefix this importer used to write
 * (D7): the same fact, in a field the site can render and a query can read,
 * rather than prose glued to the front of the user's own description.
 *
 * The name falls back publisher → `og:site_name` → a known site's proper name
 * → the bare hostname (26d), so a page with no publisher still reads as
 * "A Couple Cooks" rather than "acouplecooks.com".
 */
export function buildSource(
  url: string,
  publisherName?: string,
  author?: string,
  siteName?: string,
): RecipeSource {
  return {
    url,
    name: publisherName || siteName || siteLabel(url),
    author,
  };
}

/** How many `suggestedTags` an import hands back, at most. */
export const SUGGESTED_TAGS_LIMIT = 10;

/** A schema.org text-or-list field as its entries: arrays and comma lists. */
function textEntries(value: unknown): string[] {
  if (typeof value === "string") {
    return value.split(",").flatMap((entry) => decodeName(entry) ?? []);
  }
  if (Array.isArray(value)) return value.flatMap(textEntries);
  return [];
}

/**
 * The page's own category signals — `recipeCategory`, `recipeCuisine`,
 * `cookingMethod`, `keywords` — as normalized candidate tags (26d).
 *
 * Suggestions only: they never reach `tags` or a draft, so a site's "Main
 * Course" does not enter the vocabulary unless the curator picks it against
 * `tag_list`. Categories come first and keywords last, since keyword lists run
 * long and SEO-flavoured and the cap should cut them, not the categories.
 */
export function suggestTags(recipe: {
  recipeCategory?: unknown;
  recipeCuisine?: unknown;
  cookingMethod?: unknown;
  keywords?: unknown;
}): string[] {
  return normalizeTags([
    ...textEntries(recipe.recipeCategory),
    ...textEntries(recipe.recipeCuisine),
    ...textEntries(recipe.cookingMethod),
    ...textEntries(recipe.keywords),
  ]).slice(0, SUGGESTED_TAGS_LIMIT);
}

/**
 * 65b (a03): a Recipe node's own `recipeCategory` entries, as the page
 * writes them ("Main Course", "Side Dish"), at most five — for the
 * curator's course when an ask names none. Like `suggestTags`, never
 * applied by the import itself.
 */
export function recipeCategories(recipe: {
  recipeCategory?: unknown;
}): string[] {
  return textEntries(recipe.recipeCategory)
    .filter((entry) => entry.length <= 60)
    .slice(0, 5);
}

export interface ImportedRecipe extends Recipe {
  imageImportUrl?: string;
  videoImportUrl?: string;
  /**
   * The page had no Recipe node, so this is its title, description and best
   * image only — the SEO fallback (26a). A form can start from it; the
   * curation layer refuses to *create* from it without `allowPartial`.
   */
  partial?: boolean;
  /** The page's top image candidates, best first (`imageImportUrl` is `[0]`). */
  images?: ImageCandidate[];
  /**
   * The page's category, cuisine, method and keywords as candidate tags
   * (`suggestTags`). Never applied: the curator picks from them.
   */
  suggestedTags?: string[];
  /**
   * Step groups that look like alternatives (45e2, `suggestChoices`): a
   * suggestion the form offers, marked, and never applies by itself; the
   * recipe carries no `choice` until a person accepts it and saves.
   */
  suggestedChoices?: SuggestedChoice[];
  /**
   * What a fill's model read each step as using (47g, `suggestUses`): a
   * suggestion the form offers under the step, marked, and never applies by
   * itself; a step stores a `uses` only when a person accepts it and saves.
   */
  suggestedUses?: SuggestedUses;
  /**
   * Lines the import rewrote to link a recipe the page links (50e,
   * `followLinked`): the form marks each until it is kept or undone; the
   * saved recipe carries no trace of it.
   */
  linkedLines?: LinkedLineMark[];
  /**
   * The groups the page's recipe card gives lines the reading has flat
   * (62n, `withSourceGroups`): schema.org's ingredient list has none. The
   * form offers them ("Add groups from the source") without a second
   * fetch; never applied by themselves, never stored. With no groups in
   * it, the card lists its ingredients flat: nothing to offer.
   */
  sourceGroups?: SourceGroups;
}

function createStep({
  name,
  text = "",
}: {
  name?: string;
  text?: string;
}): Instruction {
  const cleanedName = name
    ? decodeText(name).replaceAll(/ +/g, " ")
    : undefined;
  const cleanedText = decodeText(text).replaceAll(/ +/g, " ");
  const nameIsNotRedundant =
    cleanedName &&
    cleanedText &&
    !cleanedText.startsWith(cleanedName.replace(/\.\.\.$/, ""));
  return {
    name: nameIsNotRedundant ? cleanedName : undefined,
    text: cleanedText,
  };
}

/** A VideoObject's URLs in the order a `video` is taken from (52c). */
const VIDEO_URL_FIELDS = ["embedUrl", "url", "contentUrl"] as const;

/**
 * Every URL a JSON-LD `video` value offers, in preference order: a bare
 * string, a VideoObject's `embedUrl`, `url` then `contentUrl`, and an array
 * of either, in its own order. Relative URLs resolve against the page.
 */
function videoCandidates(value: unknown, base: string, out: string[]) {
  if (Array.isArray(value)) {
    for (const entry of value) videoCandidates(entry, base, out);
    return;
  }
  if (typeof value === "string") {
    try {
      out.push(new URL(value.trim(), base).href);
    } catch {
      /* Not a URL: nothing to offer. */
    }
    return;
  }
  if (!value || typeof value !== "object") return;
  const node = value as Record<string, unknown>;
  for (const field of VIDEO_URL_FIELDS) {
    const entry = node[field];
    if (typeof entry === "string" || Array.isArray(entry)) {
      videoCandidates(entry, base, out);
    }
  }
}

/**
 * The page's video as a recipe stores it (52c): the first URL on a host the
 * recipe page's player embeds (`isEmbeddableVideoUrl`: YouTube, Vimeo) —
 * from `embedUrl`, `url`, `contentUrl`, in that order — or none. A raw file
 * or player API URL (a jwplatform `.mp4`, Mediavine, Cloudinary, a playback
 * API) is never stored: it hotlinks the source's own video. It used to be
 * `contentUrl || embedUrl || url`, which kept 41 such links by 2026-11-29.
 */
function getVideoUrl(
  input: unknown,
  base: string,
): Pick<ImportedRecipe, "videoImportUrl" | "pageVideo"> {
  const candidates: string[] = [];
  videoCandidates(input, base, candidates);
  const embed = candidates.find(isEmbeddableVideoUrl);
  if (embed) return { videoImportUrl: embed };
  /* 71b: one we don't store: the recipe still says the page has it. */
  return candidates.length > 0 ? { pageVideo: true } : {};
}

/* `isVideoUrl` lives in `./videoUrl` (36d), small enough for the browser. */
export { isVideoUrl } from "./videoUrl";

/**
 * One `recipeIngredient` entry as text.
 *
 * schema.org says each is a string, and nearly every site agrees. Imbibe's
 * plugin publishes `{"ingredient": "1 ½ oz. white rum", "ingredient_link": ""}`
 * instead, which reached `decodeHTML` as an object and threw — so an object
 * with a string `ingredient`, `text` or `name` is read for that, and anything
 * else is skipped rather than failing the whole import.
 */
export function ingredientText(entry: unknown): string | undefined {
  if (typeof entry === "string") return entry;
  if (entry && typeof entry === "object") {
    for (const key of ["ingredient", "text", "name"] as const) {
      const value = (entry as Record<string, unknown>)[key];
      if (typeof value === "string") return value;
    }
  }
  return undefined;
}

export {
  DEFAULT_403_DELAY_MS,
  RECIPE_FETCH_HEADERS,
  fetchRetrying403,
  forbiddenRetryFromEnv,
} from "./politeFetch";
export type { CheckedFetch, ForbiddenRetry } from "./politeFetch";

export interface FetchedPage {
  html: string;
  status: number;
  ok: boolean;
  /** Where the page ended up after redirects. */
  finalUrl: string;
}

/**
 * Fetch a recipe page as Node first, and as a browser only after a 403.
 *
 * Neither identity works everywhere. Imbibe 403s Node's default agent, while
 * Cloudflare-fronted sites (A Couple Cooks) serve Node and answer a Chrome
 * `User-Agent` with a 403 "Just a moment…" challenge, since the request's TLS
 * fingerprint is not Chrome's. Asking plainly first keeps every site that
 * worked before the browser headers did. The retry waits (`ForbiddenRetry`).
 */
export async function fetchRecipePage(
  url: string,
  retry: ForbiddenRetry | undefined,
  {
    signal,
    fetcher,
  }: {
    /** Aborts the fetch, and the wait before a 403's retry (epic 37). */
    signal?: AbortSignal;
    /** The editor's guarded fetch (46a, `importerFetch`). */
    fetcher: CheckedFetch;
  },
): Promise<FetchedPage> {
  const response = await fetchRetrying403(
    fetcher,
    url,
    { next: { revalidate: 300 }, ...(signal ? { signal } : {}) },
    RECIPE_FETCH_HEADERS,
    retry,
  );
  /* Test stubs (and nothing real) omit `status`: read that as a 200. */
  const status = response.status ?? 200;
  return {
    html: await response.text(),
    status,
    ok: status >= 200 && status < 300,
    finalUrl: response.url || url,
  };
}

export { parseRecipePage };
export type { ImageCandidate, ParsedRecipePage };

/**
 * `recipeYield` in any of its shapes, as the one string the form shows.
 *
 * Sites send a number (`10`), a string (`"8 flatbreads"`) or an array that
 * repeats itself with and without the unit (`["8", "8 flatbreads"]`). The
 * array's first entry that says more than a bare number is the useful one.
 */
export function yieldText(value: unknown): string | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "string") return decodeName(value);
  if (Array.isArray(value)) {
    const entries = value
      .map(yieldText)
      .filter((entry): entry is string => !!entry);
    return entries.find((entry) => !/^[\d\s./-]+$/.test(entry)) ?? entries[0];
  }
  return undefined;
}

/**
 * `yieldText`, minus a bare number from a site whose bare numbers are wrong
 * (`SITE_QUIRKS`, 27c). A yield that says what it counts survives.
 */
function siteYield(url: string, value: unknown): string | undefined {
  const text = yieldText(value);
  if (text && dropsBareYield(url) && /^[\d\s./-]+$/.test(text)) {
    return undefined;
  }
  return text;
}

/**
 * Instructions published as one string (Imbibe's alcohol-free negroni) as
 * steps: one per line if it has lines, else one per sentence.
 */
export function splitInstructionText(text: string): Instruction[] {
  const decoded = decodeText(text).replaceAll(/ +/g, " ");
  let parts = decoded
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (parts.length <= 1) {
    parts = decoded
      .split(/(?<=[.!?])\s+(?=[A-Z0-9"“(])/)
      .map((sentence) => sentence.trim())
      .filter(Boolean);
  }
  return parts.map((part) => ({ text: part }));
}

function mapInstructions(
  recipeInstructions: RecipeLD["recipeInstructions"],
): InstructionEntry[] | undefined {
  if (!recipeInstructions) return undefined;
  if (typeof recipeInstructions === "string") {
    return splitInstructionText(recipeInstructions);
  }
  const entries = Array.isArray(recipeInstructions)
    ? recipeInstructions
    : [recipeInstructions];
  /* 45d: a page's empty HowToStep (Brian Lagerstrom's "LARGE LOAF:" ends
   * with one) is no step, and a section left with none is no section. */
  return dropBlankSteps(mapInstructionEntries(entries));
}

function mapInstructionEntries(entries: InstructionLD[]): InstructionEntry[] {
  return entries.flatMap((entry): InstructionEntry[] => {
    // Handle string-based instructions
    if (typeof entry === "string") {
      return [createStep({ text: entry })];
    }
    if (!entry || typeof entry !== "object") return [];
    // Handle instruction groups with itemListElement
    if (Array.isArray(entry.itemListElement)) {
      const { name, itemListElement } = entry;
      /* One list around the sections: its items are the entries. */
      if (holdsSections(itemListElement)) {
        return mapInstructionEntries(itemListElement);
      }
      return [
        {
          name: name && decodeText(name),
          instructions: itemListElement.map((item) =>
            typeof item === "string"
              ? createStep({ text: item }) // Handle nested string-based instructions
              : createStep(item),
          ),
        } as InstructionGroup,
      ];
    }
    // Handle standard instruction objects
    return [createStep(entry)];
  });
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * The page's own best guess at a title, without the " | Site Name" tail —
 * which sites put on `og:title` as often as on `<title>` (PUNCH: "Paper Plane
 * Cocktail Recipe | PUNCH").
 */
function seoName(meta: PageMeta): string | undefined {
  const raw = meta.ogTitle ?? meta.title;
  if (!raw) return undefined;
  const title = meta.siteName
    ? raw.replace(
        new RegExp(`\\s*[|·–—-]\\s*${escapeRegExp(meta.siteName)}\\s*$`, "i"),
        "",
      )
    : raw;
  return decodeName(title) ?? decodeName(raw);
}

/**
 * The mapping, separated from the fetch so `inspect` (26b) can run it over a
 * page it has already parsed.
 *
 * With no Recipe node this is the SEO fallback: the page's title, description
 * and best image, marked `partial` — or `undefined` when the page offers none
 * of the three, or answered with an error status (a 404 page's title is not a
 * recipe name).
 */
export function mapRecipePage(
  url: string,
  page: ParsedRecipePage,
  {
    ok = true,
    now = Date.now(),
  }: {
    ok?: boolean;
    /** When the page was read: a page label's `readAt` (58c). */
    now?: number;
  } = {},
): Partial<ImportedRecipe> | undefined {
  const { recipeNodes, meta, images } = page;
  const recipeObject = recipeNodes[0] as RecipeLD | undefined;
  const topImages = images.slice(0, TOP_IMAGES);
  const bestImage = topImages[0]?.url;

  const siteName = meta.siteName ? decodeName(meta.siteName) : undefined;

  if (!recipeObject) {
    if (!ok) return undefined;
    const name = seoName(meta);
    const rawDescription = meta.ogDescription ?? meta.description;
    const description = rawDescription ? decodeName(rawDescription) : undefined;
    if (!name && !description && !bestImage) return undefined;
    return {
      partial: true,
      name,
      description,
      imageImportUrl: bestImage,
      images: topImages,
      source: buildSource(
        url,
        undefined,
        meta.author ? decodeName(meta.author) : undefined,
        siteName,
      ),
    };
  }

  const {
    name,
    description,
    recipeIngredient,
    recipeInstructions,
    recipeYield,
    video,
    prepTime,
    cookTime,
    totalTime,
    author,
    publisher,
  } = recipeObject;
  const suggestedTags = suggestTags(recipeObject);
  /* 58c: the page's own nutrition label, per serving, checked. */
  const nutrition = pageNutritionOf(recipeObject.nutrition, now);

  const pageVideo = video ? getVideoUrl(video, url) : {};

  const newDescription =
    typeof description === "string" && description
      ? decodeText(description)
      : undefined;

  return {
    name: typeof name === "string" ? decodeText(name) : seoName(meta),
    imageImportUrl: bestImage,
    images: topImages,
    videoImportUrl: pageVideo.videoImportUrl,
    ...(pageVideo.pageVideo ? { pageVideo: true as const } : {}),
    description: newDescription,
    source: buildSource(
      url,
      typeof publisher?.name === "string"
        ? decodeName(publisher.name)
        : undefined,
      extractAuthorName(author),
      siteName,
    ),
    prepTime: parseDurationToMinutes(prepTime),
    cookTime: parseDurationToMinutes(cookTime),
    totalTime: parseDurationToMinutes(totalTime),
    recipeYield: siteYield(url, recipeYield),
    ingredients: Array.isArray(recipeIngredient)
      ? (recipeIngredient
          .map(ingredientText)
          .filter((line): line is string => !!line)
          .map((ingredientLine) => createIngredient(decodeText(ingredientLine)))
          .filter(Boolean) as Ingredient[])
      : undefined,
    instructions: mapInstructions(recipeInstructions),
    ...(nutrition ? { nutrition } : {}),
    ...(suggestedTags.length > 0 ? { suggestedTags } : {}),
  };
}

/** A page's address as two pages are compared: no query, fragment or trailing slash. */
function pageKey(url: string, base?: string): string | undefined {
  try {
    const parsed = new URL(url, base);
    return `${parsed.host.replace(/^www\./, "")}${parsed.pathname.replace(/\/+$/, "")}`;
  } catch {
    return undefined;
  }
}

/** A recipe body: ingredient lines and steps. */
function hasBody(node: RecipeLD): boolean {
  const ingredients = Array.isArray(node.recipeIngredient)
    ? node.recipeIngredient.filter((entry) => !!ingredientText(entry))
    : [];
  const steps = node.recipeInstructions;
  return (
    ingredients.length > 0 &&
    (typeof steps === "string"
      ? !!steps.trim()
      : Array.isArray(steps)
        ? steps.length > 0
        : !!steps && typeof steps === "object")
  );
}

/** A node's ingredient lines, normalised and lower-cased for comparison. */
function normalizedIngredientLines(recipe: RecipeLD): string[] {
  return (recipe.recipeIngredient ?? [])
    .map((entry) => ingredientText(entry))
    .filter((text): text is string => !!text?.trim())
    .map((text) => normalizeIngredientText(text).trim().toLowerCase());
}

/**
 * Whether `a` and `b` are mostly the same ingredient lines: at least 80% of
 * the shorter list's lines are also in the longer one. Catches a repeated
 * node whose *name* differs slightly ("Best Lemon Cake" vs "Best Lemon Cake
 * Recipe") between a plugin's graph and the theme's own markup (38c
 * review), which an exact name-and-ingredients match missed.
 */
function sameIngredients(a: readonly string[], b: readonly string[]): boolean {
  if (a.length === 0 || b.length === 0) return false;
  const [shorter, longer] = a.length <= b.length ? [a, b] : [b, a];
  const there = new Set(longer);
  const shared = shorter.filter((line) => there.has(line)).length;
  return shared / shorter.length >= 0.8;
}

/**
 * The page's own recipes, when it publishes several Recipe nodes (38c): a
 * node counts when it has a body (ingredients and steps) and is not a card
 * for another page (a `url` whose page is not this one — a "related
 * recipes" carousel), and a node repeated (the same, or near enough,
 * ingredient lines — e.g. once in a plugin's graph and once in the
 * theme's, under a slightly different name) counts once.
 */
export function pageRecipeNodes(
  url: string,
  page: ParsedRecipePage,
): JsonLdNode[] {
  const here = pageKey(url);
  const seen: string[][] = [];
  return page.recipeNodes.filter((node) => {
    const recipe = node as RecipeLD & { url?: unknown };
    if (!hasBody(recipe)) return false;
    if (typeof recipe.url === "string" && recipe.url.trim()) {
      const there = pageKey(recipe.url, url);
      if (there && here && there !== here) return false;
    }
    const lines = normalizedIngredientLines(recipe);
    if (seen.some((prior) => sameIngredients(lines, prior))) return false;
    seen.push(lines);
    return true;
  });
}

/**
 * Each of a page's own recipes mapped on its own (38c) — the page's citation
 * and pictures, each recipe's picture first when its node names one — or
 * `undefined` unless there are at least two (`pageRecipeNodes`): one Recipe
 * node maps as `mapRecipePage` always has.
 */
export function mapRecipeNodes(
  url: string,
  page: ParsedRecipePage,
  { ok = true }: { ok?: boolean } = {},
): Partial<ImportedRecipe>[] | undefined {
  if (!ok) return undefined;
  const nodes = pageRecipeNodes(url, page);
  if (nodes.length < 2) return undefined;
  return nodes.flatMap((node) => {
    const own = nodeImageUrls(node, url)[0];
    const images = own
      ? [
          page.images.find((candidate) => candidate.url === own) ?? {
            url: own,
            from: "jsonld" as const,
          },
          ...page.images.filter((candidate) => candidate.url !== own),
        ]
      : page.images;
    const recipe = mapRecipePage(
      url,
      { ...page, recipeNodes: [node], images },
      { ok },
    );
    return recipe ? [recipe] : [];
  });
}

/** One Recipe node of a page: its name, and its label when it has one (59b). */
export interface PageNodeLabel {
  name?: string;
  nutrition?: PageNutrition;
}

/**
 * A page's recipes and their labels, as an import maps them (59b, for a
 * label write's check): each of the page's own Recipe nodes when it
 * publishes several (38c, `pageRecipeNodes`), else its first, as
 * `mapRecipePage` reads it.
 */
export function pageNodeLabels(
  url: string,
  page: ParsedRecipePage,
  readAt: number,
): PageNodeLabel[] {
  const own = pageRecipeNodes(url, page);
  const nodes = own.length >= 2 ? own : page.recipeNodes.slice(0, 1);
  return nodes.map((node) => {
    const { name, nutrition: raw } = node as RecipeLD;
    const named = typeof name === "string" ? decodeName(name) : undefined;
    const nutrition = pageNutritionOf(raw, readAt);
    return {
      ...(named ? { name: named } : {}),
      ...(nutrition ? { nutrition } : {}),
    };
  });
}

/** Re-exported so a caller holding parsed nodes needs no second import. */
export type { JsonLdNode };

export async function importRecipeData(
  rawUrl: string,
  /** `fetcher`: the editor's guarded fetch (46a, `importerFetch`). */
  { retry, fetcher }: { retry?: ForbiddenRetry; fetcher: CheckedFetch },
): Promise<Partial<ImportedRecipe> | undefined> {
  // Trim hash from URL if it exists
  const url = rawUrl?.split("#")[0];

  // Check if the URL is a video platform URL
  if (isVideoUrl(url)) {
    /*
     * The bare link. yt-dlp runs server-side (`editor/controller/ytdlp.ts`),
     * and both of its callers try it before falling back to this.
     */
    return {
      videoImportUrl: url,
      source: buildSource(url),
    };
  }

  const { html, ok } = await fetchRecipePage(url, retry, { fetcher });
  return mapRecipePage(url, parseRecipePage(html, url), { ok });
}
