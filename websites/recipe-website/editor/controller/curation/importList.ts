/**
 * Roundup ("meta-list") import (epic 34, D11): read a list page, then import
 * the recipes it names, politely.
 *
 * Two seats beside epic 26's `inspect` → draft → create:
 *
 * - **`inspectList`** fetches one page and answers `{title, items}` — each
 *   item `{n, url, name, image?, existing?}`, `n` its 1-based position and
 *   `existing` the slug of a recipe whose `source.url` is that page. Read-only.
 * - **`importList`** fetches the list again and imports the picks one by one
 *   through the importer's own path (`importedToInput` → `createRecipe`), so
 *   each recipe is its own commit and no write lock is held across the run.
 *   `existing` items are skipped and reported. With `term`, the term record is
 *   created if missing and assigned to every imported and existing item —
 *   create and assign in one commit (F34), at the end of the call.
 *
 * ## Politeness (30-D5)
 *
 * Every request goes through the process's per-site queue (`sitePacing.ts`):
 * one at a time per site, at least 15 s after the last one ended, the list
 * page, recipe pages, images and 403 retries alike — across calls too. A
 * site that refuses twice is dropped for an hour; its picks stay in
 * `remaining`.
 *
 * One real import is two requests (the page and its image), so a call is
 * capped (`limit`, default `IMPORT_LIST_LIMIT`, at most
 * `IMPORT_LIST_MAX_LIMIT`): 1 + 3 × 2 requests is six 15 s gaps, about 90 s,
 * inside an MCP client's patience; the maximum, 1 + 6 × 2, is about 3 min,
 * well inside Node's 300 s headers timeout for `/api/import-list`. A dry run
 * skips the image, so its default cap is twice that. What the cap left comes
 * back as `remaining: [{n, url}]`, and the caller runs again with
 * `pick: remaining` to continue — the URLs are checked against the list as it
 * is then, so an edited roundup cannot shift a pick onto another recipe.
 *
 * The clock is a seam (`Pacing`) so tests assert the spacing without waiting
 * for it.
 *
 * ## The local model (36b)
 *
 * Each item goes through `applyLlm` (epic 36, D3) with the call's `llm` mode,
 * default `auto`: a recipe page with no Recipe node — refused as `partial`
 * before 36b — is read by the local model when one is configured, and
 * imported when the model's reading is trusted (D4). The model call is not a
 * request to the site, so it is not paced; it does make the call longer
 * (~4–45 s an item on qwen3:8b).
 */
import { getIndexDirectory } from "@discontent/cms/content/database";
import { environmentExists } from "@discontent/cms/lmdb/environmentCache";
import { recipeContentConfig } from "recipe-website-common/controller/recipeContentConfig";
import { hostnameLabel } from "recipe-website-common/util/hostnameLabel";
import { isYouTubeHost } from "recipe-website-common/util/videoUrl";
import {
  isVideoUrl,
  type FetchedPage,
} from "recipe-website-common/util/importRecipeData";
import { notesModeFor, withPageNotes } from "../notes/importNotes";
import { jobContext, type JobContext, type JobRun } from "../jobs/context";
import { fetchPageStep, headSha, parsePage } from "../jobs/steps";
import {
  parseRoundupPage,
  sourceUrlKey,
  type ParsedRoundup,
  type RoundupPages,
  type RoundupSource,
} from "recipe-website-common/util/roundupPage";
import { tagSlug } from "recipe-website-common/controller/tagSlug";
import type { TagTerm } from "recipe-website-common/controller/types";
import type {
  LinkedSkip,
  LinkedWhere,
} from "recipe-website-common/util/linkedRecipes";
import type { LinkedLineMark } from "recipe-website-common/util/linkedLines";
import type { LinkedReport } from "./linkedImport";
import type { LinksSink, NeedsYou } from "./linksImport";
import { PASTED_LINKS_MAX } from "recipe-website-common/util/pastedLinks";
import { z } from "zod";
import { fetchImageFile } from "../imageImport";
import { isTestAllowedUrl } from "../urlGuard";
import { countsTail, withBatchCommit } from "./batch";
import type { CurationContext } from "./context";
import {
  ImportError,
  NotFoundError,
  UrlRefusedError,
  ValidationError,
  toErrorObject,
  type ErrorObject,
} from "./errors";
import { importedToInput } from "./importRecipe";
import { readerNote, readerNoun } from "../llm/readerLabel";
import {
  LLM_MODES,
  applyLlm,
  assertLlmMode,
  usedModel,
  type LlmImportInfo,
  type LlmMode,
} from "../llm/importWithLlm";
import { MODEL_CHOICES } from "../llm/modelChoice";
import {
  createRecipe,
  getRecipe,
  readAllRecipeRows,
  resolveCreateSlug,
  type RecipeDetail,
} from "./recipes";
import { parseInput } from "./schema";
import {
  SiteDroppedError,
  SitePacer,
  realPacing,
  type Pacing,
} from "./sitePacing";
import {
  assignTerm,
  createTerm,
  getTerm,
  termAliasOwners,
  type TermAssignResult,
} from "./terms";

export { POLITE_GAP_MS, SiteState, type Pacing } from "./sitePacing";

/** Items one real `importList` call attempts, by default: ~90 s of pacing. */
export const IMPORT_LIST_LIMIT = 3;

/** A dry run fetches only pages, so the same ~90 s covers twice as many. */
export const IMPORT_LIST_DRY_RUN_LIMIT = 6;

/**
 * The most `limit` may ask for: 1 + 6 × 2 requests, about 3 min of pacing —
 * under Node's 300 s headers timeout, which a `--remote` CLI call or any
 * other HTTP client of `/api/import-list` waits within.
 */
export const IMPORT_LIST_MAX_LIMIT = 6;

/** The most picks one call may name (a range typo should not be a loop). */
export const IMPORT_LIST_MAX_PICKS = 1000;

/* ------------------------------------------------------------------ */
/* inspectList                                                         */
/* ------------------------------------------------------------------ */

export interface RoundupItem {
  /** 1-based, as listed: what `pick` names. */
  n: number;
  url: string;
  /** The list's name for it; a linked recipe's (62a): the link's words. */
  name: string;
  image?: string;
  /** The slug of a recipe already imported from this page. */
  existing?: string;
  /** 62a, a linked recipe: where the parent's page links it. */
  where?: LinkedWhere;
  /** 62a, a linked recipe: the parent's ingredient line it sits on. */
  line?: string;
}

export interface InspectListResult {
  /** The job that ran it (epic 37): `recipes jobs show <job>` has its steps. */
  job?: string;
  url: string;
  finalUrl: string;
  status: number;
  title?: string;
  /**
   * `itemlist` (schema.org JSON-LD), `links` (the article body's) or, 62l,
   * `archive` (a category or archive page's post cards).
   */
  source?: RoundupSource;
  /**
   * 62l: the list goes on past this page, which is all that was read — the
   * next page is a list page of its own, to inspect or import the same way.
   */
  pages?: RoundupPages;
  /** 62a: `items` are the recipes this recipe page links to. */
  linked?: true;
  items: RoundupItem[];
  /** 62a: links that looked like recipes and were left alone, and why. */
  skipped?: LinkedSkip[];
  /** Why `items` is empty, when it is. */
  reason?: string;
  /** The recipe index is missing, so nothing is marked `existing` (35p). */
  warnings?: string[];
}

/** What a caller (a test) may swap: the clock; and the job (epic 37). */
export interface ImportListDeps {
  pacing?: Pacing;
  job?: JobRun;
  /**
   * 62m: a batch of pasted links (`links`) tells its record what each link
   * is doing as it goes, and is asked before each one whether to stop.
   */
  sink?: LinksSink;
}

/**
 * Said when the recipe index is not built (35p): every item would read as
 * new, so a `--term` run or an `--all` would re-import what the corpus has.
 */
export const MISSING_INDEX_WARNING =
  "The recipes index is missing, so `existing` is empty — every item reads as new. Reindex first (recipes reindex).";

/**
 * Whether the recipe index is built (F30: an unbuilt one reads as empty,
 * which looks like "you have none"). 51b's plans stop on it rather than
 * propose what you may already have.
 */
export function recipeIndexExists(ctx: CurationContext): boolean {
  return environmentExists(
    getIndexDirectory(recipeContentConfig, ctx.contentDirectory),
  );
}

/**
 * `source.url` key → recipe slug, for the recipes from `urls`' hosts, and a
 * warning when there is no recipe index to ask.
 *
 * The recipe index carries each recipe's source *host* (27d) but not its URL,
 * so only the recipes from the hosts in question are read whole. An unbuilt
 * index reads as empty (F30) — `readContentIndex` checks
 * `environmentExists` and answers nothing — which is indistinguishable from
 * "none of these are here" unless it is said (epic 34's 34e: a scratch clone
 * without a reindex marked nothing `existing`).
 */
export async function existingBySource(
  ctx: CurationContext,
  urls: string[],
): Promise<{ found: Map<string, string>; warnings: string[] }> {
  const found = new Map<string, string>();
  if (!recipeIndexExists(ctx)) {
    return { found, warnings: [MISSING_INDEX_WARNING] };
  }
  /* Every YouTube host is one (46b): a `youtu.be` link finds the recipe
   * saved from `www.youtube.com/watch?v=…`, and `m.youtube.com` the one
   * saved from `youtu.be`. */
  const hostKey = (host: string) => (isYouTubeHost(host) ? "youtube" : host);
  const hosts = new Set(
    urls
      .map(hostnameLabel)
      .filter((host): host is string => Boolean(host))
      .map(hostKey),
  );
  if (hosts.size === 0) return { found, warnings: [] };
  const rows = (await readAllRecipeRows(ctx)).filter(
    (row) => row.sourceHost && hosts.has(hostKey(row.sourceHost)),
  );
  const details = await Promise.all(
    rows.map((row) => getRecipe(ctx, row.slug).catch(() => undefined)),
  );
  for (const detail of details) {
    const sourceUrl = detail?.recipe.source?.url;
    const key = sourceUrl ? sourceUrlKey(sourceUrl) : undefined;
    if (key && !found.has(key)) found.set(key, detail!.slug);
  }
  return { found, warnings: [] };
}

/**
 * The recipe already imported from `url`, if there is one (43e1: the new
 * recipe form's duplicate check at Import time) — the roundup's own
 * `existingBySource`, so the two agree on what "the same link" is
 * (`sourceUrlKey`: no hash, no trailing slash, one key per YouTube video).
 * Nothing when the index is
 * not built: the check only informs, and the slug conflict at Create still
 * stands behind it.
 */
export async function recipeBySource(
  ctx: CurationContext,
  url: string,
): Promise<RecipeDetail | undefined> {
  const key = URL.canParse(url) ? sourceUrlKey(url) : undefined;
  if (!key) return undefined;
  const { found } = await existingBySource(ctx, [url]);
  const slug = found.get(key);
  if (!slug) return undefined;
  return getRecipe(ctx, slug).catch(() => undefined);
}

function toItems(
  parsed: ParsedRoundup,
  existing: Map<string, string>,
): RoundupItem[] {
  return parsed.items.map((item, index) => {
    const slug = existing.get(sourceUrlKey(item.url) ?? "");
    return {
      n: index + 1,
      url: item.url,
      name: item.name,
      ...(item.image ? { image: item.image } : {}),
      ...(slug ? { existing: slug } : {}),
    };
  });
}

function checkUrl(rawUrl: string): string {
  const url = rawUrl.split("#")[0].trim();
  if (!URL.canParse(url) || !/^https?:$/.test(new URL(url).protocol)) {
    throw new ValidationError(`"${rawUrl}" is not an http(s) URL`);
  }
  return url;
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * The roundup page itself (or, 62a, the recipe page whose links are the
 * list): queued, and refused outright after a second 403.
 */
export async function fetchListPage(
  pacer: SitePacer,
  url: string,
  job: JobContext,
): Promise<FetchedPage> {
  let page: FetchedPage;
  try {
    page = await pacer.request(
      url,
      (retry) => fetchPageStep(url, retry, job),
      (fetched) => fetched.finalUrl,
    );
  } catch (error) {
    if (
      error instanceof SiteDroppedError ||
      error instanceof UrlRefusedError ||
      job.signal?.aborted
    ) {
      throw error;
    }
    throw new ImportError(`Could not fetch ${url}: ${describe(error)}`);
  }
  if (page.status === 403) {
    await pacer.drop(url, `refused (HTTP 403) at ${url}`);
    throw new ImportError(
      `${url} answered 403 twice — its site is dropped for an hour.`,
    );
  }
  return page;
}

/** The roundup's list as a `parse` step: how it was found, how many. */
function parseListStep(
  page: FetchedPage,
  url: string,
  { log }: JobContext,
): Promise<ParsedRoundup> {
  return log.step("parse", { list: true }, (step) => {
    const pageUrl = page.finalUrl || url;
    const parsed = parseRoundupPage(page.html, pageUrl, {
      allowPrivateLinks: isTestAllowedUrl(pageUrl),
    });
    step.set({
      items: parsed.items.length,
      ...(parsed.source ? { source: parsed.source } : {}),
      ...(parsed.pages?.last ? { pages: parsed.pages.last } : {}),
      ...(parsed.reason ? { reason: parsed.reason } : {}),
    });
    return parsed;
  });
}

/**
 * Read a roundup page and list its recipes, marking the ones the corpus
 * already has. One request (two after a 403), in the site's queue — so it can
 * wait up to 15 s behind another request to the same site; nothing written.
 * Throws `ImportError` only when the page cannot be fetched at all.
 *
 * 62a: with `linked`, the page is a recipe's and the list is the recipes it
 * links to (`inspectLinked`) — the same one request, nothing read by a model.
 */
export async function inspectList(
  ctx: CurationContext,
  rawUrl: string,
  { pacing = realPacing(), job: run }: ImportListDeps = {},
  { linked = false }: { linked?: boolean } = {},
): Promise<InspectListResult> {
  const job = jobContext(run);
  const url = checkUrl(rawUrl);
  if (linked) {
    const { inspectLinked } = await import("./linkedImport");
    return inspectLinked(ctx, url, new SitePacer(pacing, job), job);
  }
  const page = await fetchListPage(new SitePacer(pacing, job), url, job);
  const parsed = await parseListStep(page, url, job);
  const existing = await existingBySource(
    ctx,
    parsed.items.map((item) => item.url),
  );
  const items = toItems(parsed, existing.found);
  const reason =
    parsed.reason ??
    (page.ok ? undefined : `The page answered HTTP ${page.status}.`);
  return {
    url,
    finalUrl: page.finalUrl,
    status: page.status,
    ...(parsed.title ? { title: parsed.title } : {}),
    ...(parsed.source ? { source: parsed.source } : {}),
    ...(parsed.pages ? { pages: parsed.pages } : {}),
    items,
    ...(items.length === 0 && reason ? { reason } : {}),
    ...(existing.warnings.length ? { warnings: existing.warnings } : {}),
  };
}

/* ------------------------------------------------------------------ */
/* importList                                                          */
/* ------------------------------------------------------------------ */

/**
 * A pick: a position from `inspectList`, a URL from it, or a `remaining`
 * entry `{n, url}` handed back as it came. The two with a URL are checked
 * against the list as fetched now.
 */
export const ListPickSchema = z.union([
  z.number().int().min(1),
  z.string().min(1),
  z.strictObject({ n: z.number().int().min(1), url: z.string().min(1) }),
]);

export type ListPick = z.infer<typeof ListPickSchema>;

/** 62a: a recipe's ingredient entries as a caller read them (`parentLines`). */
export const ParentLinesSchema = z
  .array(
    z.strictObject({
      ingredient: z.string().max(4000),
      type: z.literal("heading").optional(),
    }),
  )
  .max(1000);

export const ImportListOptionsSchema = z
  .strictObject({
    pick: z.array(ListPickSchema).min(1).max(IMPORT_LIST_MAX_PICKS).optional(),
    all: z.boolean().optional(),
    /** Make the list a collection: this term, created if missing, on every item. */
    term: z.string().trim().min(1).optional(),
    /** The created term's label; default an existing tag's label, else the list's title. */
    termLabel: z.string().trim().min(1).optional(),
    dryRun: z.boolean().optional(),
    limit: z.number().int().min(1).max(IMPORT_LIST_MAX_LIMIT).optional(),
    /** The local model on each item: `auto` (default), `force`, `off` (36b). */
    llm: z.enum(LLM_MODES).optional(),
    /**
     * 61a: which model reads the items — `auto`, `local`, `claude` — chosen
     * once for the call; unset, Settings' "AI model for imports".
     */
    model: z.enum(MODEL_CHOICES).optional(),
    /**
     * 62a: `url` is a recipe page, and the list is the recipes it links to
     * — the links its own page yields, never another URL (D6). `pick` names
     * them as `inspect-list` with `linked` lists them; each is imported as
     * an import's own follow does it, one commit each, and the answer says
     * which of the page's lines would link them (`importLinked`, Da4).
     */
    linked: z.boolean().optional(),
    /**
     * 62a (Da4): with `linked`, when the page's recipe is here already, its
     * stored lines are rewritten to link the picks, one commit. Opt-in, and
     * only from the CLI, MCP and HTTP: the form's server action passes
     * `false` (its reading is applied in the form, kept or undone before
     * Save — D7). Unset or `false`, the lines are answered, never written.
     */
    writeParent: z.boolean().optional(),
    /**
     * 62a: the page's ingredient lines as the caller read them (the form's
     * reading), so the links and lines are the ones it listed; else the
     * page's own recipe data.
     */
    parentLines: ParentLinesSchema.optional(),
    /**
     * 62m: no list page — the person's own links, imported in turn (`url`
     * is then not given). Each is fetched through the fetch guard and the
     * site's queue as any pick is; `pick` (positions in `links`, their
     * URLs, or `remaining`) narrows them, and without it every link is
     * taken. A link that needs the person — the model read it, the page
     * holds several recipes, its slug is taken, the reading is partial, it
     * looks like a recipe you have — is answered `needs-you` with why, and
     * never written (D7).
     */
    links: z
      .array(z.string().trim().min(1).max(2000))
      .min(1)
      .max(PASTED_LINKS_MAX, `At most ${PASTED_LINKS_MAX} links a batch`)
      .optional(),
  })
  .refine(
    (data) =>
      data.links
        ? !(data.pick?.length && data.all)
        : Boolean(data.pick?.length) !== Boolean(data.all),
    {
      message:
        "Pass `pick` (positions from inspect-list) or `all` — one of them",
      path: ["pick"],
    },
  )
  .refine(
    (data) =>
      !data.links ||
      !(
        data.term ||
        data.linked ||
        data.parentLines ||
        data.writeParent !== undefined
      ),
    {
      message:
        "`links` are pasted links — they take no `term`, `linked`, `parentLines` or `writeParent`",
      path: ["links"],
    },
  )
  .refine((data) => !data.termLabel || data.term, {
    message: "`termLabel` labels the `term` — pass `term` too",
    path: ["termLabel"],
  })
  .refine((data) => !(data.linked && data.term), {
    message:
      "`term` is a roundup's collection — a page's linked recipes take none",
    path: ["term"],
  })
  .refine((data) => !data.parentLines || data.linked, {
    message: "`parentLines` are a linked import's — pass `linked: true` too",
    path: ["parentLines"],
  })
  .refine((data) => !data.writeParent || data.linked, {
    message: "`writeParent` is a linked import's — pass `linked: true` too",
    path: ["writeParent"],
  })
  .refine((data) => !(data.writeParent && data.parentLines), {
    message:
      "`parentLines` are the caller's own reading, never written — `writeParent` writes the stored recipe's lines; pass one of them",
    path: ["writeParent"],
  });

export type ImportListOptions = z.infer<typeof ImportListOptionsSchema>;

/**
 * 62a: `not-a-recipe` — a linked page with no recipe on it (Da2); 62m:
 * `needs-you` — a pasted link held for the person, not written (`needs`).
 */
export type ImportListItemStatus =
  | "imported"
  | "existing"
  | "would-import"
  | "failed"
  | "skipped"
  | "not-a-recipe"
  | "needs-you";

export interface ImportListItemResult {
  /** The item's position on the list as fetched now; 0 when it is gone. */
  n: number;
  url: string;
  /** The list's name for it; `slug` is what the recipe is stored under. */
  name: string;
  /** `skipped`: a URL pick no longer on the list (see `warnings`). */
  status: ImportListItemStatus;
  slug?: string;
  /** The image a real import downloads (a dry run does not fetch it). */
  image?: string;
  /** The page's own categories — hints for tagging, never applied. */
  suggestedTags?: string[];
  /** The local model's part (36b), whenever it was asked. */
  llm?: LlmImportInfo;
  /** 62m, `needs-you`: why the link waits for the person, and the offer. */
  needs?: NeedsYou;
  error?: ErrorObject["error"];
  warnings?: string[];
}

export interface ImportListTermResult {
  slug: string;
  label?: string;
  /** This call created the record (in a dry run: would create it). */
  created: boolean;
  tag?: string;
  updated?: string[];
  unchanged?: string[];
  missing?: string[];
  /** A dry run: the recipes a real run would assign the term to. */
  assign?: string[];
  error?: ErrorObject["error"];
  warnings?: string[];
}

export interface RemainingPick {
  n: number;
  url: string;
}

export interface ImportListResult {
  /** The job that ran it (epic 37): `recipes jobs show <job>` has its steps. */
  job?: string;
  /** The list page; 62m: none for pasted links (`links`). */
  url?: string;
  /** 62m: the call imported pasted links, not a list page's. */
  links?: true;
  title?: string;
  source?: RoundupSource;
  dryRun?: true;
  /** Items on the list (62m: the links pasted). */
  total: number;
  /** The positions this call resolved its picks to, in order. */
  picked: number[];
  /** One entry per pick, in pick order — but `remaining` ones. */
  results: ImportListItemResult[];
  /** Picks not attempted — the cap, or a dropped site. Pass back as `pick`. */
  remaining: RemainingPick[];
  /** Sites dropped after a second 403, with why. Don't re-run at once. */
  dropped?: { site: string; reason: string }[];
  term?: ImportListTermResult;
  /** Requests this call made, the list page and 403 retries included. */
  requests: number;
  /** Why the list had no items, when it had none. */
  reason?: string;
  /** The recipe index is missing, so nothing was `existing` (35p). */
  warnings?: string[];
  /**
   * 62a, `linked`: the recipe page, and its recipe's slug when it is here
   * already — `relinked` when this call linked its lines (`writeParent`,
   * one commit, Da4).
   */
  parent?: { url: string; name?: string; existing?: string; relinked?: true };
  /**
   * 62a, `linked`: each pick followed (the import's own `linked` report),
   * the page's lines that would link them, and "Uses:" notes for the rest.
   */
  linked?: LinkedReport;
  /** 62a, `linked`: those lines as the form marks them, to keep or undo. */
  linkedLines?: LinkedLineMark[];
}

function errorOf(error: unknown): ErrorObject["error"] {
  return toErrorObject(error).error;
}

async function slugTaken(ctx: CurationContext, slug: string): Promise<boolean> {
  try {
    await getRecipe(ctx, slug);
    return true;
  } catch (error) {
    if (error instanceof NotFoundError) return false;
    throw error;
  }
}

/* --- the term, decided before the first fetch ---------------------------- */

interface TermPlan {
  slug: string;
  record: TagTerm | null;
  /** Known before the fetch: the record's, the caller's, or the tag's own. */
  label?: string;
  warnings: string[];
}

/**
 * Resolve `term` the way `tag:` does — an alias names its owner — and settle
 * what can be settled before anything is fetched: whether the record exists,
 * and a label that is not another term's alias.
 */
async function planTerm(
  ctx: CurationContext,
  raw: string,
  termLabel: string | undefined,
): Promise<TermPlan> {
  let slug = tagSlug(raw);
  if (!slug)
    throw new ValidationError(`"${raw}" does not slugify to anything.`);
  const warnings: string[] = [];
  const owners = await termAliasOwners(ctx, slug);
  if (owners.slug) {
    warnings.push(
      `"${slug}" is an alias of "${owners.slug}": using that term.`,
    );
    slug = owners.slug;
  }
  let detail;
  try {
    detail = await getTerm(ctx, slug);
  } catch (error) {
    if (!(error instanceof NotFoundError)) throw error;
  }
  const record = detail?.record ?? null;
  if (record) return { slug, record, label: record.label, warnings };
  /* No record: the caller's label, else the tag's own (it may be carried). */
  const label = termLabel ?? detail?.label;
  if (termLabel) {
    const { label: owner } = await termAliasOwners(ctx, slug, termLabel);
    if (owner) {
      throw new ValidationError(
        `"${termLabel}" is an alias of the term "${owner}" — pick another termLabel.`,
        [{ path: "termLabel", message: `an alias of "${owner}"` }],
      );
    }
  }
  return { slug, record: null, ...(label ? { label } : {}), warnings };
}

/** The label to create with, once the list's title is known. */
async function finishLabel(
  ctx: CurationContext,
  plan: TermPlan,
  title: string | undefined,
): Promise<string> {
  if (plan.label) return plan.label;
  if (title) {
    const { label: owner } = await termAliasOwners(ctx, plan.slug, title);
    if (!owner) return title;
    plan.warnings.push(
      `The list's title "${title}" is an alias of "${owner}"; labelled "${plan.slug}" instead.`,
    );
  }
  return plan.slug;
}

/** Create the term if missing and assign it — one commit (F34). */
async function applyTerm(
  ctx: CurationContext,
  plan: TermPlan,
  label: string,
  carriers: string[],
): Promise<ImportListTermResult> {
  let created = false;
  let assigned: TermAssignResult | undefined;
  const warnings = [...plan.warnings];
  try {
    await withBatchCommit(
      ctx,
      () =>
        `${created ? "Create" : "Assign"} term: ${plan.slug}` +
        countsTail([[assigned?.updated.length ?? 0, "recipe", "+"]]),
      async (batchCtx) => {
        if (!plan.record) {
          const made = await createTerm(batchCtx, { label, slug: plan.slug });
          created = true;
          warnings.push(...(made.warnings ?? []));
        }
        assigned = await assignTerm(batchCtx, plan.slug, { add: carriers });
      },
    );
  } catch (error) {
    /* A partial: whatever was written is committed "(partial)" (F34). */
    return {
      slug: plan.slug,
      label,
      created,
      error: errorOf(error),
      ...(warnings.length ? { warnings } : {}),
    };
  }
  return {
    slug: plan.slug,
    label,
    created,
    tag: assigned!.tag,
    updated: assigned!.updated,
    unchanged: assigned!.unchanged,
    missing: assigned!.missing,
    ...(warnings.length ? { warnings } : {}),
  };
}

/* --- one item ------------------------------------------------------------- */

/**
 * Import one list item: its page, mapped by the importer; then (unless a dry
 * run) its image, then `createRecipe` with it. An image that cannot be had —
 * its site dropped, a refused or broken download — does not fail the item:
 * the recipe is created without it and says so, for `recipe_set_image` later.
 */
async function importItem(
  ctx: CurationContext,
  pacer: SitePacer,
  item: RoundupItem,
  dryRun: boolean,
  mode: LlmMode | undefined,
  job: JobContext,
): Promise<ImportListItemResult> {
  const { log } = job;
  const base = { n: item.n, url: item.url, name: item.name };
  if (isVideoUrl(item.url)) {
    throw new ImportError(
      `${item.url} is a video page — import it on its own with recipe_import.`,
    );
  }

  const page = await pacer.request(
    item.url,
    (retry) => fetchPageStep(item.url, retry, job),
    (fetched) => fetched.finalUrl,
  );
  if (page.status === 403) {
    await pacer.drop(item.url, `refused (HTTP 403) at ${item.url}`);
    throw new ImportError(`${item.url} answered 403 twice.`);
  }
  /* Relative image URLs resolve against where the page ended up. */
  const { parsed, mapped } = await parsePage(item.url, page, {
    base: page.finalUrl || item.url,
    job,
  });
  /* 48c: its own picture may follow it without the gap (this pacer's state). */
  if (page.ok) {
    pacer.namePictures(
      item.url,
      parsed.images.map((candidate) => candidate.url),
    );
  }
  const {
    recipe: imported,
    llm,
    warnings: llmWarnings,
  } = await withPageNotes(
    await applyLlm({
      url: item.url,
      source: { html: page.html, ok: page.ok, meta: parsed.meta },
      mapped,
      mode,
      job,
    }),
    item.url,
    page.html,
    /* 47j: one learning per site; its later pages reuse the selector. */
    { mode: notesModeFor(mode), job },
  );
  const said = llmWarnings.length ? ` (${llmWarnings.join("; ")})` : "";
  if (!imported) {
    throw new ImportError(
      page.ok
        ? `No recipe found at ${item.url}${said}.`
        : `${item.url} answered HTTP ${page.status}.`,
    );
  }
  if (imported.partial) {
    throw new ImportError(
      (usedModel(llm)
        ? `The ${readerNoun(llm?.api)}'s reading of ${item.url} is partial${said}. `
        : `No schema.org Recipe at ${item.url} — only its title, description and image${said}. `) +
        "Inspect it and create it by hand, or skip it.",
    );
  }
  const input = importedToInput(imported);
  const slug = resolveCreateSlug(input);
  /* Before the image download, so a taken slug costs no request. */
  if (await slugTaken(ctx, slug)) {
    throw new ValidationError(
      `A recipe already has the slug "${slug}" (from another source) — import this one on its own with a slug.`,
    );
  }
  const hints = {
    ...(imported.suggestedTags?.length
      ? { suggestedTags: imported.suggestedTags }
      : {}),
    ...(llm ? { llm } : {}),
  };

  if (dryRun) {
    return {
      ...base,
      status: "would-import",
      slug,
      ...(input.imageImportUrl ? { image: input.imageImportUrl } : {}),
      ...hints,
      ...(llmWarnings.length ? { warnings: llmWarnings } : {}),
    };
  }

  const warnings: string[] = [...llmWarnings];
  const imageUrl = input.imageImportUrl ?? undefined;
  let file: File | undefined;
  if (imageUrl) {
    try {
      file = await pacer.request(
        imageUrl,
        (retry) => fetchImageFile(imageUrl, { retry, job }),
        undefined,
        { image: true },
      );
    } catch (error) {
      /* A cancel is the job's, not a picture to do without (T10). */
      if (job.signal?.aborted) throw error;
      log.warn("image", `skipped — ${describe(error)}`, { skipped: true });
      warnings.push(
        `Imported without its image (${describe(error)}) — set one later with recipe_set_image.`,
      );
    }
  }
  const result = await log.step("write", { slug }, async (step) => {
    const written = await createRecipe(
      ctx,
      file ? input : { ...input, imageImportUrl: undefined },
      {
        ...(file ? { fetchImage: async () => file } : {}),
        ...(usedModel(llm) ? { commitNote: readerNote(llm) } : {}),
        /* 58c: the page's own nutrition label, as a single import keeps it. */
        pageNutrition: imported.nutrition,
      },
    );
    step.set({
      slug: written.slug,
      ...(log.live ? { commit: await headSha(ctx.contentDirectory) } : {}),
    });
    return written;
  });
  warnings.push(...(result.warnings ?? []));
  return {
    ...base,
    status: "imported",
    slug: result.slug,
    ...(file && imageUrl ? { image: imageUrl } : {}),
    ...hints,
    ...(warnings.length ? { warnings } : {}),
  };
}

/* --- picks ---------------------------------------------------------------- */

export type Resolved =
  { item: RoundupItem; warning?: string } | { gone: ImportListItemResult };

/**
 * Each pick as an item of the list as fetched now, or why it is not one.
 * `gone` words a URL pick that is not on it (62a: a linked recipe's list).
 */
export function resolvePicks(
  picks: ListPick[],
  items: RoundupItem[],
  reason: string | undefined,
  gone: (url: string, was: number | undefined) => string = (url, was) =>
    `${url} is no longer on the list${was === undefined ? "" : ` (it was item ${was})`} — skipped.`,
): Resolved[] {
  const byKey = new Map(
    items.map((item) => [sourceUrlKey(item.url) ?? item.url, item]),
  );
  const outOfRange = picks.filter(
    (pick): pick is number => typeof pick === "number" && pick > items.length,
  );
  if (outOfRange.length > 0) {
    throw new ValidationError(
      items.length === 0
        ? `The page lists no recipes${reason ? `: ${reason}` : "."}`
        : `No item ${outOfRange.join(", ")} — the list has ${items.length}.`,
    );
  }
  return picks.map((pick): Resolved => {
    if (typeof pick === "number") return { item: items[pick - 1] };
    const url = typeof pick === "string" ? pick : pick.url;
    const key = (URL.canParse(url) && sourceUrlKey(url)) || url;
    const at = typeof pick === "string" ? undefined : items[pick.n - 1];
    if (at && (sourceUrlKey(at.url) ?? at.url) === key) return { item: at };
    const found = byKey.get(key);
    if (found) {
      return typeof pick === "string"
        ? { item: found }
        : {
            item: found,
            warning: `The list changed: ${url} was item ${pick.n}, is now ${found.n}.`,
          };
    }
    return {
      gone: {
        n: 0,
        url,
        name: url,
        status: "skipped",
        warnings: [gone(url, typeof pick === "string" ? undefined : pick.n)],
      },
    };
  });
}

/* --- the seat ------------------------------------------------------------- */

/**
 * Import the picked items of a roundup, politely and one commit each.
 *
 * Failures of one item are reported in its result and the call goes on; the
 * call itself throws only for bad input (`validation`, checked before any
 * fetch — the term included) or a list page that cannot be fetched
 * (`import_failed`).
 */
export async function importList(
  ctx: CurationContext,
  rawUrl: string | undefined,
  rawOptions: unknown,
  { pacing = realPacing(), job: run, sink }: ImportListDeps = {},
): Promise<ImportListResult> {
  const job = jobContext(run);
  const options = parseInput(ImportListOptionsSchema, rawOptions);
  assertLlmMode(options.llm);
  /* 62m: the person's own links, no list page. */
  if (options.links) {
    if (rawUrl) {
      throw new ValidationError(
        "Pass `url` (a list page) or `links` (pasted links) — not both",
        [{ path: "links", message: "`url` given too" }],
      );
    }
    const { importLinks } = await import("./linksImport");
    return importLinks(ctx, options, new SitePacer(pacing, job), job, sink);
  }
  if (!rawUrl) {
    throw new ValidationError("import-list needs a `url` or `links`", [
      { path: "url", message: "Required" },
    ]);
  }
  const url = checkUrl(rawUrl);
  /* 62a: a recipe page's linked recipes, as the list. */
  if (options.linked) {
    const { importLinked } = await import("./linkedImport");
    return importLinked(ctx, url, options, new SitePacer(pacing, job), job);
  }
  const dryRun = options.dryRun === true;
  const plan = options.term
    ? await planTerm(ctx, options.term, options.termLabel)
    : undefined;
  const limit =
    options.limit ?? (dryRun ? IMPORT_LIST_DRY_RUN_LIMIT : IMPORT_LIST_LIMIT);
  const pacer = new SitePacer(pacing, job);

  const page = await fetchListPage(pacer, url, job);
  const parsed = await parseListStep(page, url, job);
  const existing = await existingBySource(
    ctx,
    parsed.items.map((item) => item.url),
  );
  const items = toItems(parsed, existing.found);
  const resolved = resolvePicks(
    options.all ? items.map((item) => item.n) : (options.pick ?? []),
    items,
    parsed.reason,
  );

  const results: ImportListItemResult[] = [];
  const remaining: RemainingPick[] = [];
  const picked: number[] = [];
  const seen = new Set<number>();
  let attempted = 0;
  for (const entry of resolved) {
    if ("gone" in entry) {
      results.push(entry.gone);
      continue;
    }
    const { item, warning } = entry;
    if (seen.has(item.n)) continue;
    seen.add(item.n);
    picked.push(item.n);
    const notes = warning ? { warnings: [warning] } : {};
    const base = { n: item.n, url: item.url, name: item.name };
    if (item.existing) {
      results.push({
        ...base,
        status: "existing",
        slug: item.existing,
        ...notes,
      });
      continue;
    }
    if (attempted >= limit || (await pacer.droppedReason(item.url))) {
      remaining.push({ n: item.n, url: item.url });
      continue;
    }
    attempted += 1;
    try {
      const result = await importItem(
        ctx,
        pacer,
        item,
        dryRun,
        options.llm,
        job,
      );
      results.push(
        warning
          ? { ...result, warnings: [warning, ...(result.warnings ?? [])] }
          : result,
      );
    } catch (error) {
      /* A cancel ends the call, not just this item. */
      if (job.signal?.aborted) throw error;
      if (error instanceof SiteDroppedError) {
        /* Dropped while this call waited in the queue: nothing fetched. */
        attempted -= 1;
        remaining.push({ n: item.n, url: item.url });
        continue;
      }
      results.push({
        ...base,
        status: "failed",
        error: errorOf(error),
        ...notes,
      });
    }
  }

  let termResult: ImportListTermResult | undefined;
  if (plan) {
    const carriers = [
      ...new Set(
        results
          .filter((result) =>
            dryRun
              ? result.status === "would-import" || result.status === "existing"
              : result.status === "imported" || result.status === "existing",
          )
          .map((result) => result.slug!),
      ),
    ];
    const label = await finishLabel(ctx, plan, parsed.title);
    if (dryRun) {
      termResult = {
        slug: plan.slug,
        label,
        created: !plan.record,
        assign: carriers,
        ...(plan.warnings.length ? { warnings: plan.warnings } : {}),
      };
    } else if (carriers.length > 0) {
      termResult = await applyTerm(ctx, plan, label, carriers);
    } else {
      termResult = {
        slug: plan.slug,
        label,
        created: false,
        updated: [],
        ...(plan.warnings.length ? { warnings: plan.warnings } : {}),
      };
    }
  }

  return {
    url,
    ...(parsed.title ? { title: parsed.title } : {}),
    ...(parsed.source ? { source: parsed.source } : {}),
    ...(dryRun ? { dryRun: true as const } : {}),
    total: items.length,
    picked,
    results,
    remaining,
    ...(pacer.dropped.size > 0
      ? {
          dropped: [...pacer.dropped].map(([site, reason]) => ({
            site,
            reason,
          })),
        }
      : {}),
    ...(termResult ? { term: termResult } : {}),
    requests: pacer.requests,
    ...(items.length === 0 && parsed.reason ? { reason: parsed.reason } : {}),
    ...(existing.warnings.length ? { warnings: existing.warnings } : {}),
  };
}
