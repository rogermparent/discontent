/**
 * An import follows the recipes its page links to (50e). Roger, 2026-11-21:
 * "Ideally importing recipes should also follow and import attached recipes
 * like this" — Pear Panna Cotta Cake needs a batch of poached pears, and its
 * page links Zoë's poached pears on the purée line.
 *
 * The page's links are found when it is read (`findLinkedRecipes`, in
 * `importPage`: the card's ingredient lines, steps and notes, and a cued
 * link in the body). `followLinked` takes each of them, in order, once:
 *
 * 1. **Already here** — a recipe imported from that link (`recipeBySource`,
 *    the duplicate check's own matching): linked to, not fetched.
 * 2. **Otherwise read** through `importPage` — the site's queue and polite
 *    gap (30-D5), the SSRF-guarded fetch (46a), the same `llm` mode, read as
 *    one recipe. A page that holds no recipe (no ingredient lines, or only
 *    its title) is dropped: the link was not a recipe.
 * 3. **Imported** as its own recipe in the same job, its own commit, with
 *    the parent's tags only where its own page says so (De5) — or, in a dry
 *    run, shown with the slug a create would use. A slug another source's
 *    recipe holds gets the linked page's site on it ("whipped-cream-
 *    zoebakes", e06), and the item says so (`renamedFrom`, `note`).
 *
 * One level deep: a linked recipe's own links are never followed. Then the
 * parent's lines are matched (`matchLinkedLines`: the link on the line, or
 * its name) and rewritten to 38d's sub-recipe form (`linkLine`), each
 * rewrite in `lines` — the CLI and MCP result, a `linked` step in the job
 * log, and the form's marks (`linkedLines` on the recipe, to approve). A
 * linked recipe no line makes is a note: "Uses: [Poached Pears](/recipe/
 * poached-pears)".
 */
import type {
  FetchedPage,
  ImportedRecipe,
} from "recipe-website-common/util/importRecipeData";
import {
  LINKED_PICK_MAX,
  type LinkedCandidate,
  type LinkedFind,
  type LinkedSkip,
  type LinkedWhere,
} from "recipe-website-common/util/linkedRecipes";
import {
  linkLine,
  matchLinkedLines,
  type LinkedHow,
  type LinkedLineMark,
  type LinkedTarget,
} from "recipe-website-common/util/linkedLines";
import { recipeLinkSlugs } from "recipe-website-common/controller/buildIndexValue";
import { fold } from "recipe-website-common/util/fold";
import { jobContext, type JobContext, type JobRun } from "../jobs/context";
import { fetchImageFile } from "../imageImport";
import type { LlmMode } from "../llm/importWithLlm";
import type { CurationContext } from "./context";
import { toErrorObject, type ErrorObject } from "./errors";
import { NotARecipeError } from "./recipePageCheck";
import {
  createRecipe,
  getRecipe,
  resolveCreateSlug,
  slugHolder,
  type RecipeDetail,
} from "./recipes";
import type {
  ImportListItemResult,
  ImportListOptions,
  ImportListResult,
  InspectListResult,
  ListPick,
  RemainingPick,
  RoundupItem,
} from "./importList";
import { pacedRequest, SiteDroppedError, type SitePacer } from "./sitePacing";
import { proposeSlug } from "@discontent/cms/util/proposeSlug";
import { slugCandidates } from "@discontent/cms/util/slugCandidates";
import {
  paceKey,
  siteKey,
  sourceUrlKey,
} from "recipe-website-common/util/roundupPage";

/** Two source links name the same page (the duplicate check's key). */
function sameSource(stored: string | undefined, url: string): boolean {
  const key = stored ? sourceUrlKey(stored) : undefined;
  return key !== undefined && key === sourceUrlKey(url);
}

export { LINKED_MODES, type LinkedMode } from "./linkedMode";

/** One linked recipe, and what became of it. */
export interface LinkedRecipeItem {
  url: string;
  /** The link's words on the page. */
  text: string;
  where: LinkedWhere;
  /**
   * `existing`: already imported from that link; `imported` now (or
   * `would-import` in a dry run); `not-a-recipe`: its page holds none;
   * `failed`: it could not be read or written — `reason` says why.
   */
  status: "existing" | "imported" | "would-import" | "not-a-recipe" | "failed";
  slug?: string;
  name?: string;
  reason?: string;
  error?: ErrorObject["error"];
  /** The parent's lines that now link it (0-based). */
  lines?: number[];
  /** Those lines linked it before this import or scan (nothing rewritten). */
  already?: true;
  /** The parent's tags it was written with (De5). */
  tags?: string[];
  /**
   * The slug its name makes, held by another source's recipe (e06): it was
   * saved (or would be) at `slug`, that slug with its site's name on.
   */
  renamedFrom?: string;
  /** The recipe at `renamedFrom`: its name, and its source's site. */
  takenBy?: { name: string; site?: string };
  /** Why, for a person: "saved as … — … is your … from …" (e06). */
  note?: string;
}

/** How many `-2`, `-3`… a suffixed slug tries before it gives up (e06). */
const MAX_SUFFIX_TRIES = 9;

/**
 * A linked page's site as a slug suffix (e06): the first label of its
 * registrable domain (`paceKey`, the pacer's own) — "zoebakes" for
 * www.zoebakes.com, "bbcgoodfood" for bbcgoodfood.co.uk; an IP address or
 * a single-label host whole, port aside.
 */
export function siteSuffix(url: string): string | undefined {
  const key = paceKey(url);
  if (!key) return undefined;
  const host = key.replace(/:\d+$/, "").replace(/^\[|\]$/g, "");
  const label =
    /^\d+(\.\d+){3}$/.test(host) || host.includes(":")
      ? host
      : host.split(".")[0];
  return proposeSlug(label) || undefined;
}

/**
 * The slugs a recipe from `url` tries when `slug` is another source's (e06):
 * `<slug>-<site>`, then `-2` … `-9`. Empty when the URL has no site.
 */
export function siteSuffixedSlugs(slug: string, url: string): string[] {
  const suffix = siteSuffix(url);
  if (!suffix) return [];
  const base = `${slug}-${suffix}`;
  return Array.from({ length: MAX_SUFFIX_TRIES }, (_, index) =>
    index === 0 ? base : `${base}-${index + 1}`,
  );
}

/** The recipe at a taken slug, as the note names it. */
export interface TakenBy {
  slug: string;
  name: string;
  /** Its source's site ("sallysbakingaddiction.com"), if it has one. */
  site?: string;
}

/**
 * Where a linked recipe is saved (e06, amending De3). Its own slug when
 * free; a recipe at it from the same page is that recipe (Te3, first);
 * one from another source keeps its slug and the linked one takes
 * `<slug>-<site>`, then `-2`, `-3`… — each tried slug checked for the
 * same page too (a fresh clone has no index to ask).
 *
 * 53b: the curator's held imports use it too (the online plan at hold
 * time, the review's apply). `reserved` holds slugs that run already means
 * to use (an earlier pick), each with what it is: such a slug counts as
 * another source's.
 *
 * Wave 2e: with the recipe's `name`, the slugs it may already be stored
 * under (`slugCandidates`: the frozen key every slug before slugify 4 was
 * made with) are tried first — each only when the recipe there is this
 * page's — so a fresh clone with no source index still finds the copy it
 * has rather than saving a second.
 */
export async function placeLinkedSlug(
  ctx: CurationContext,
  slug: string,
  url: string,
  reserved: ReadonlyMap<string, Omit<TakenBy, "slug">> = new Map(),
  name?: string,
): Promise<
  | { slug: string; taken?: TakenBy }
  | { existing: RecipeDetail }
  | { failed: string }
> {
  /* The recipe at a taken slug: this page's (`existing`) or another's. */
  const holder = async (
    at: string,
  ): Promise<
    | { here?: RecipeDetail; same: boolean; reserved?: Omit<TakenBy, "slug"> }
    | undefined
  > => {
    const mine = reserved.get(at);
    if (mine) return { same: false, reserved: mine };
    /* A former slug is held by the recipe renamed away from it: that
     * recipe is the one asked about, and an import never takes its slug. */
    const holderSlug = await slugHolder(ctx, at);
    if (!holderSlug) return undefined;
    /* Without the recipe index (a fresh clone) `recipeBySource` finds
     * nothing; the recipe at the slug may still be this page's, so read
     * its own file before calling it another source's. */
    const here = await getRecipe(ctx, holderSlug).catch(() => undefined);
    return { here, same: sameSource(here?.recipe.source?.url, url) };
  };
  for (const candidate of slugCandidates(name)) {
    if (candidate === slug || reserved.has(candidate)) continue;
    const held = await holder(candidate);
    if (held?.same && held.here) return { existing: held.here };
  }
  const first = await holder(slug);
  if (!first) return { slug };
  if (first.same && first.here) return { existing: first.here };
  const other = first.here?.recipe;
  const otherSource = other?.source?.url;
  const taken: TakenBy = first.reserved
    ? { slug, ...first.reserved }
    : {
        slug,
        name: other?.name || slug,
        ...(otherSource && paceKey(otherSource)
          ? { site: paceKey(otherSource) }
          : {}),
      };
  const tries = siteSuffixedSlugs(slug, url);
  if (tries.length === 0) {
    return {
      failed: `a recipe from another source already has the slug "${slug}" — import ${url} on its own with --slug`,
    };
  }
  const base = tries[0];
  for (const at of tries) {
    const held = await holder(at);
    if (!held) return { slug: at, taken };
    if (held.same && held.here) return { existing: held.here };
  }
  return {
    failed: `"${slug}" and "${base}" through "${base}-${MAX_SUFFIX_TRIES}" are other sources' recipes — import ${url} on its own with --slug`,
  };
}

/** e06's note: what the linked recipe is saved as, and whose slug it missed. */
function renamedNote(
  wanted: string,
  slug: string,
  taken: TakenBy,
  dryRun: boolean,
): string {
  const whose = `${taken.name}${taken.site ? `, from ${taken.site}` : ""}`;
  return `${dryRun ? "would be saved" : "saved"} as "${slug}" — "${wanted}" is your other recipe (${whose})`;
}

/** One rewritten line of the parent. */
export interface LinkedLineChange {
  /** Its index in the parent's ingredients (0-based). */
  line: number;
  /** As read, and as rewritten — plain text. */
  from: string;
  to: string;
  slug: string;
  name: string;
  /** The page's link on the line, or the line naming what it makes. */
  how: LinkedHow;
  /** The shopping list opens it into the linked recipe's lines (38d). */
  expands: boolean;
}

/** What following the links did (the import result's `linked`). */
export interface LinkedReport {
  recipes: LinkedRecipeItem[];
  lines: LinkedLineChange[];
  /** "Uses: …" notes added for linked recipes no line makes. */
  notes?: string[];
  /** Links that looked like recipes and were left alone, and why. */
  skipped?: LinkedSkip[];
}

export interface FollowInput {
  /** The parent as read: its lines are matched and rewritten. */
  recipe: Partial<ImportedRecipe>;
  candidates: readonly LinkedCandidate[];
  skipped?: readonly LinkedSkip[];
  /** The parent's page, for the commit note ("linked from …"). */
  source?: string;
  /** Read each linked page as the parent was (default `auto`). */
  mode?: LlmMode;
  dryRun?: boolean;
  /** The tags the parent is written with: carried only where they fit (De5). */
  tags?: readonly string[];
}

/** A tag's words as a page's categories are compared: folded, singular. */
function tagWords(text: string): string {
  return fold(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map((word) =>
      word.length > 3 && word.endsWith("s") && !word.endsWith("ss")
        ? word.slice(0, -1)
        : word,
    )
    .join(" ");
}

/**
 * The parent's tags a linked recipe takes (De5): only those its own page
 * says — its categories, cuisine and keywords (`suggestedTags`) or its name
 * hold the tag's words. "dessert" goes to Zoë's poached pears (her page
 * says Dessert); "project" or "christmas" does not, unless the page says
 * so. Nothing is copied blind.
 */
export function fittingTags(
  tags: readonly string[] | undefined,
  linked: Pick<Partial<ImportedRecipe>, "name" | "suggestedTags">,
): string[] {
  if (!tags?.length) return [];
  const said = [linked.name ?? "", ...(linked.suggestedTags ?? [])]
    .map(tagWords)
    .map((text) => ` ${text} `);
  return tags.filter((tag) => {
    const words = tagWords(tag.replace(/[-_]/g, " "));
    return words && said.some((text) => text.includes(` ${words} `));
  });
}

/** "zoebakes.com/2019/10/13/pear-panna-cotta-cake": a page as a commit names it. */
function shortPage(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    return `${parsed.hostname.replace(/^www\./, "")}${parsed.pathname.replace(/\/$/, "")}`;
  } catch {
    return url;
  }
}

/** A recipe body: ingredient lines (a linked recipe must have some). */
function hasLines(recipe: Partial<ImportedRecipe> | undefined): boolean {
  return (recipe?.ingredients ?? []).some((entry) => entry.type !== "heading");
}

/** A stored line as a person reads it: numbers unmarked, links kept. */
function plain(line: string): string {
  return line
    .replace(/<Multiplyable\s+baseNumber="([^"]*)"\s*\/>/g, "$1")
    .replace(/\\\*/g, "*")
    .replace(/\s+/g, " ")
    .trim();
}

/** One link followed: what became of it, and what it is for the lines. */
interface Followed {
  item: LinkedRecipeItem;
  target?: LinkedTarget;
}

/** How each linked page is read (`followOne`). */
interface FollowOneOptions {
  /** The page read as one recipe; `NotARecipeError` turns it away (Da2). */
  read: (url: string) => Promise<Partial<ImportedRecipe> | undefined>;
  /** Its picture, on the queue the page went through. */
  fetchImage: (url: string) => Promise<File>;
  dryRun: boolean;
  tags?: readonly string[];
  /** The parent's page, short, for the commit note. */
  from?: string;
  /**
   * 62a: a site the batch's pacer dropped is not this link's failure — the
   * pick goes back to the caller (`remaining`) — so the error is thrown.
   */
  throwDropped?: boolean;
}

/** A recipe here, as the line matcher reads it. */
function existingFollowed(
  base: Pick<LinkedRecipeItem, "url" | "text" | "where">,
  existing: RecipeDetail,
  line: { line?: number },
): Followed {
  const name = existing.recipe.name ?? existing.slug;
  return {
    item: { ...base, status: "existing", slug: existing.slug, name },
    target: {
      slug: existing.slug,
      name,
      ...line,
      ingredients: (existing.recipe.ingredients ?? []).map(
        (entry) => entry.ingredient,
      ),
    },
  };
}

/**
 * One linked recipe (see the module comment, 1–3): here already, or read
 * and imported (or shown, in a dry run) — each its own `linked` step and
 * its own commit. A failure is the item's, never the call's: only a cancel
 * (and, with `throwDropped`, a dropped site) is thrown.
 */
async function followOne(
  ctx: CurationContext,
  candidate: LinkedCandidate,
  { read, fetchImage, dryRun, tags, from, throwDropped }: FollowOneOptions,
  job: JobContext,
): Promise<Followed> {
  const { recipeBySource } = await import("./importList");
  const { importedToInput } = await import("./importRecipe");
  const base = {
    url: candidate.url,
    text: candidate.text,
    where: candidate.where,
  };
  const line = candidate.line !== undefined ? { line: candidate.line } : {};
  return job.log.step(
    "linked",
    { url: candidate.url, where: candidate.where },
    async (step): Promise<Followed> => {
      const asExisting = (existing: RecipeDetail): Followed => {
        step.set({ status: "existing", slug: existing.slug });
        return existingFollowed(base, existing, line);
      };
      const existing = await recipeBySource(ctx, candidate.url);
      if (existing) return asExisting(existing);
      let linked;
      try {
        linked = await read(candidate.url);
      } catch (error) {
        if (job.signal?.aborted) throw error;
        if (throwDropped && error instanceof SiteDroppedError) throw error;
        const why = error instanceof Error ? error.message : String(error);
        if (error instanceof NotARecipeError) {
          step.set({ status: "not-a-recipe" });
          return { item: { ...base, status: "not-a-recipe", reason: why } };
        }
        step.fail(why);
        return { item: { ...base, status: "failed", reason: why } };
      }
      if (!linked || linked.partial || !hasLines(linked)) {
        step.set({ status: "not-a-recipe" });
        return {
          item: {
            ...base,
            status: "not-a-recipe",
            reason: linked?.partial
              ? "its page has no recipe data — only a title and a picture"
              : "no ingredient lines were found on its page",
          },
        };
      }
      const carried = fittingTags(tags, linked);
      try {
        const reading = importedToInput(linked, { tags: carried });
        const wanted = resolveCreateSlug(reading);
        const placed = await placeLinkedSlug(
          ctx,
          wanted,
          candidate.url,
          undefined,
          reading.name,
        );
        if ("existing" in placed) return asExisting(placed.existing);
        if ("failed" in placed) {
          step.fail(placed.failed);
          return {
            item: {
              ...base,
              status: "failed",
              name: reading.name,
              reason: placed.failed,
            },
          };
        }
        const { slug } = placed;
        const input = slug === wanted ? reading : { ...reading, slug };
        /* e06: saved under a suffix, and every surface says why. */
        const renamed = placed.taken
          ? {
              renamedFrom: wanted,
              takenBy: {
                name: placed.taken.name,
                ...(placed.taken.site ? { site: placed.taken.site } : {}),
              },
              note: renamedNote(wanted, slug, placed.taken, dryRun),
            }
          : {};
        const ingredients = (linked.ingredients ?? []).map(
          (entry) => entry.ingredient,
        );
        const target = { name: input.name, ...line, ingredients };
        const tagged = carried.length ? { tags: carried } : {};
        if (dryRun) {
          step.set({ status: "would-import", slug, ...renamed });
          return {
            item: {
              ...base,
              status: "would-import",
              slug,
              name: input.name,
              ...renamed,
              ...tagged,
            },
            target: { ...target, slug },
          };
        }
        const written = await createRecipe(ctx, input, {
          fetchImage,
          commitNote: from ? `linked from ${from}` : "linked recipe",
          /* 58c: the linked page's own nutrition label. */
          pageNutrition: linked.nutrition,
        });
        step.set({ status: "imported", slug: written.slug, ...renamed });
        return {
          item: {
            ...base,
            status: "imported",
            slug: written.slug,
            name: input.name,
            ...renamed,
            ...tagged,
          },
          target: { ...target, slug: written.slug },
        };
      } catch (error) {
        if (job.signal?.aborted) throw error;
        const { error: shaped } = toErrorObject(error);
        step.fail(shaped.message);
        return {
          item: {
            ...base,
            status: "failed",
            reason: shaped.message,
            error: shaped,
          },
        };
      }
    },
  );
}

/** What linking the parent's lines did (`linkParentLines`). */
export interface ParentLinks {
  /** The parent with its lines rewritten, notes added and `linkedLines`. */
  recipe: Partial<ImportedRecipe>;
  lines: LinkedLineChange[];
  marks: LinkedLineMark[];
  /** "Uses: …" notes added for linked recipes no line makes. */
  notes: string[];
}

/**
 * The parent's lines each linked recipe makes, rewritten to link it
 * (`matchLinkedLines`, `linkLine`), and a "Uses:" note for one no line
 * makes; each target's item gets its `lines` (or `already`). Pure but for
 * the job log's `linked` line.
 */
export function linkParentLines(
  recipe: Partial<ImportedRecipe>,
  targets: readonly (LinkedTarget & { item: LinkedRecipeItem })[],
  job?: JobContext,
): ParentLinks {
  const ingredients = [...(recipe.ingredients ?? [])];
  const matches = matchLinkedLines(ingredients, targets);
  const lines: LinkedLineChange[] = [];
  const marks: LinkedLineMark[] = [];
  for (const match of matches) {
    const target = targets.find((entry) => entry.slug === match.slug)!;
    const entry = ingredients[match.line];
    const linked = linkLine(entry.ingredient, match.slug);
    if (!linked) continue;
    ingredients[match.line] = { ...entry, ingredient: linked.ingredient };
    lines.push({
      line: match.line,
      from: plain(entry.ingredient),
      to: plain(linked.ingredient),
      slug: match.slug,
      name: target.name,
      how: match.how,
      expands: linked.expands,
    });
    marks.push({
      line: match.line,
      before: entry.ingredient,
      after: linked.ingredient,
      slug: match.slug,
      name: target.name,
      how: match.how,
    });
    target.item.lines = [...(target.item.lines ?? []), match.line];
  }

  /* A linked recipe no line makes: a note says the recipe uses it. */
  const notes = [...(recipe.notes ?? [])];
  const added: string[] = [];
  for (const target of targets) {
    if (target.item.lines?.length) continue;
    /* A line links it already (a scan of a recipe linked by hand). */
    if (
      ingredients.some((entry) =>
        recipeLinkSlugs(entry.ingredient).includes(target.slug),
      )
    ) {
      target.item.lines = ingredients.flatMap((entry, index) =>
        recipeLinkSlugs(entry.ingredient).includes(target.slug) ? [index] : [],
      );
      target.item.already = true;
      continue;
    }
    const link = `/recipe/${encodeURIComponent(target.slug)}`;
    if (notes.some((note) => note.includes(`](${link})`))) continue;
    const note = `Uses: [${target.name.replace(/([[\]\\])/g, "\\$1")}](${link})`;
    notes.push(note);
    added.push(note);
  }

  if (job && (lines.length || added.length)) {
    job.log.info(
      "linked",
      `${lines.length} line${lines.length === 1 ? "" : "s"} linked${added.length ? `, ${added.length} "Uses:" note${added.length === 1 ? "" : "s"}` : ""}`,
      {
        lines: lines.map((change) => ({
          line: change.line + 1,
          from: change.from,
          to: change.to,
          how: change.how,
        })),
        ...(added.length ? { notes: added } : {}),
      },
    );
  }

  return {
    recipe: {
      ...recipe,
      ingredients,
      ...(added.length ? { notes } : {}),
      ...(marks.length ? { linkedLines: marks } : {}),
    },
    lines,
    marks,
    notes: added,
  };
}

/**
 * Follow the parent's linked recipes (see the module comment): what became
 * of each, and the parent with its lines rewritten (and `linkedLines`) and
 * any "Uses:" notes added.
 */
export async function followLinked(
  ctx: CurationContext,
  {
    recipe,
    candidates,
    skipped = [],
    source,
    mode,
    dryRun = false,
    tags,
  }: FollowInput,
  run?: JobRun,
): Promise<{ recipe: Partial<ImportedRecipe>; report: LinkedReport }> {
  const job = jobContext(run);
  const { importPage } = await import("./importRecipe");
  const targets: (LinkedTarget & { item: LinkedRecipeItem })[] = [];
  const items: LinkedRecipeItem[] = [];
  const options: FollowOneOptions = {
    read: async (url) =>
      (
        await importPage(
          url,
          {
            llm: mode,
            asOne: true,
            /* 53b: the curator's own approval reads its source only. */
            ...(ctx.pageCheck ? { pageCheck: ctx.pageCheck } : {}),
            /* 62a (Da2): a technique page is never a model's to read. */
            skipNonRecipe: true,
          },
          job,
        )
      ).recipe,
    fetchImage: (imageUrl) =>
      pacedRequest(
        imageUrl,
        (retry) => fetchImageFile(imageUrl, { retry, job }),
        undefined,
        job,
        { image: true },
      ),
    dryRun,
    ...(tags ? { tags } : {}),
    from: shortPage(source ?? recipe.source?.url),
  };
  for (const candidate of candidates) {
    const followed = await followOne(ctx, candidate, options, job);
    items.push(followed.item);
    if (followed.target)
      targets.push({ ...followed.target, item: followed.item });
  }
  const linked = linkParentLines(recipe, targets, job);
  return {
    recipe: linked.recipe,
    report: {
      recipes: items,
      lines: linked.lines,
      ...(linked.notes.length ? { notes: linked.notes } : {}),
      ...(skipped.length ? { skipped: [...skipped] } : {}),
    },
  };
}

/* ------------------------------------------------------------------ */
/* `recipes linked --scan`: the recipes already here                   */
/* ------------------------------------------------------------------ */

export interface LinkedScanOptions {
  /** Only these recipes (default: every recipe with a source page). */
  slugs?: string[];
  /** At most this many recipes read, in slug order. */
  limit?: number;
  dryRun?: boolean;
  /** How each linked page is read (default `auto`). */
  llm?: LlmMode;
}

/** One recipe the scan read. */
export interface LinkedScanRecipe {
  slug: string;
  name: string;
  source?: string;
  /**
   * `linked`: lines rewritten or a note added (`would-link` in a dry run);
   * `unchanged`: its page links recipes, and nothing here needs changing;
   * `none`: its page links no recipe; `skipped`: no page to read (no
   * source, a video); `failed`: the page could not be read.
   */
  status: "linked" | "would-link" | "unchanged" | "none" | "skipped" | "failed";
  reason?: string;
  linked?: LinkedReport;
}

export interface LinkedScanResult {
  /** The job that ran it: `recipes jobs show <job>` has its steps. */
  job?: string;
  dryRun?: true;
  /** Recipes read (skipped ones aside). */
  scanned: number;
  recipes: LinkedScanRecipe[];
}

/**
 * The same follow as an import's, for recipes already here (50e): each
 * recipe's stored source page read again — on its site's queue, politely,
 * one page at a time — its linked recipes found against the **stored**
 * lines, imported or linked, and the lines that make them rewritten (one
 * commit per recipe). A dry run reads the pages and writes nothing.
 */
export async function scanLinked(
  ctx: CurationContext,
  { slugs, limit, dryRun = false, llm }: LinkedScanOptions = {},
  run?: JobRun,
): Promise<LinkedScanResult> {
  const job = jobContext(run);
  const { log } = job;
  const { readAllRecipeRows, updateRecipe } = await import("./recipes");
  const { fetchPageStep } = await import("../jobs/steps");
  const { findLinkedRecipes, linkedLineTexts } =
    await import("recipe-website-common/util/linkedRecipes");
  const { isVideoUrl } =
    await import("recipe-website-common/util/importRecipeData");
  const { isTestAllowedUrl } = await import("../urlGuard");
  const wanted = slugs?.length
    ? slugs
    : (await readAllRecipeRows(ctx)).map((row) => row.slug).sort();
  const recipes: LinkedScanRecipe[] = [];
  let scanned = 0;
  for (const slug of wanted) {
    if (limit !== undefined && scanned >= limit) break;
    if (job.signal?.aborted) throw job.signal.reason;
    const detail = await getRecipe(ctx, slug);
    const stored = detail.recipe;
    const name = stored.name ?? slug;
    const source = stored.source?.url;
    const base = { slug, name, ...(source ? { source } : {}) };
    if (!source || !/^https?:\/\//i.test(source) || isVideoUrl(source)) {
      recipes.push({
        ...base,
        status: "skipped",
        reason: source ? "its source is a video" : "it has no source page",
      });
      continue;
    }
    scanned += 1;
    const pageUrl = source.split("#")[0];
    let html: string;
    try {
      const page = await pacedRequest(
        pageUrl,
        (retry) => fetchPageStep(pageUrl, retry, job),
        undefined,
        job,
      );
      if (!page.ok) throw new Error(`HTTP ${page.status}`);
      html = page.html;
    } catch (error) {
      if (job.signal?.aborted) throw error;
      recipes.push({
        ...base,
        status: "failed",
        reason: error instanceof Error ? error.message : String(error),
      });
      continue;
    }
    const found = findLinkedRecipes(html, pageUrl, {
      ...linkedLineTexts(stored.ingredients),
      allowPrivateLinks: isTestAllowedUrl(pageUrl),
    });
    if (found.candidates.length === 0) {
      recipes.push({
        ...base,
        status: "none",
        ...(found.skipped.length
          ? { linked: { recipes: [], lines: [], skipped: found.skipped } }
          : {}),
      });
      continue;
    }
    const followed = await followLinked(
      ctx,
      {
        recipe: stored,
        candidates: found.candidates,
        skipped: found.skipped,
        source: pageUrl,
        ...(llm ? { mode: llm } : {}),
        dryRun,
        ...(stored.tags ? { tags: stored.tags } : {}),
      },
      job,
    );
    const { report } = followed;
    const changed = report.lines.length > 0 || (report.notes?.length ?? 0) > 0;
    if (changed && !dryRun) {
      /* The pages took minutes: an edit made meanwhile is not overwritten. */
      const now = await getRecipe(ctx, slug);
      if (
        JSON.stringify(now.recipe.ingredients ?? []) !==
          JSON.stringify(stored.ingredients ?? []) ||
        JSON.stringify(now.recipe.notes ?? []) !==
          JSON.stringify(stored.notes ?? [])
      ) {
        recipes.push({
          ...base,
          status: "failed",
          reason:
            "it was edited while its page was read — nothing written; scan it again",
          linked: report,
        });
        continue;
      }
      await log.step("write", { slug }, async () =>
        updateRecipe(ctx, slug, {
          ingredients: followed.recipe.ingredients,
          ...(report.notes?.length ? { notes: followed.recipe.notes } : {}),
        }),
      );
    }
    recipes.push({
      ...base,
      status: changed ? (dryRun ? "would-link" : "linked") : "unchanged",
      linked: report,
    });
  }
  return { ...(dryRun ? { dryRun: true as const } : {}), scanned, recipes };
}

/* ------------------------------------------------------------------ */
/* 62a: the linked recipes as a pick list; the ticked ones a batch     */
/* ------------------------------------------------------------------ */

/** A parent's ingredient entries, as the link finder and matcher read them. */
type ParentLines = readonly { ingredient: string; type?: "heading" }[];

/** Why a pick list is empty. */
const NO_LINKED = "The page links no recipe its own recipe uses.";

/**
 * The links a parent's page yields (`findLinkedRecipes`) as a pick list:
 * 1-based, in the finder's order, each "already here" (`existing`, by
 * source — the roundup's own `existingBySource`) and with the parent's line
 * it sits on. `warnings` says when there was no index to ask.
 */
export async function linkedPickItems(
  ctx: CurationContext,
  found: LinkedFind,
  lines: ParentLines | undefined,
): Promise<{ items: RoundupItem[]; warnings: string[] }> {
  const { existingBySource } = await import("./importList");
  const existing = await existingBySource(
    ctx,
    found.candidates.map((candidate) => candidate.url),
  );
  const items = found.candidates.map((candidate, index): RoundupItem => {
    const slug = existing.found.get(sourceUrlKey(candidate.url) ?? "");
    const on =
      candidate.line !== undefined ? lines?.[candidate.line] : undefined;
    return {
      n: index + 1,
      url: candidate.url,
      name: candidate.text || candidate.url,
      where: candidate.where,
      ...(on ? { line: plain(on.ingredient) } : {}),
      ...(slug ? { existing: slug } : {}),
    };
  });
  return { items, warnings: existing.warnings };
}

/** The parent's page, fetched on the call's pacer, and its lines. */
async function readParent(
  ctx: CurationContext,
  pacer: SitePacer,
  url: string,
  given: ParentLines | undefined,
  job: JobContext,
): Promise<{
  page: FetchedPage;
  pageUrl: string;
  name?: string;
  lines: ParentLines;
  found: LinkedFind;
  stored?: RecipeDetail;
}> {
  const { fetchListPage, recipeBySource } = await import("./importList");
  const { parsePage } = await import("../jobs/steps");
  const { findLinkedRecipes, linkedLineTexts } =
    await import("recipe-website-common/util/linkedRecipes");
  const { isTestAllowedUrl } = await import("../urlGuard");
  /* Da4: the page's recipe here already — its stored lines are the ones
   * matched (as `--scan` matches them), unless the caller sent its own. */
  const stored = given ? undefined : await recipeBySource(ctx, url);
  const page = await fetchListPage(pacer, url, job);
  const pageUrl = page.finalUrl || url;
  const { mapped } = await parsePage(url, page, { job });
  const own = mapped && !mapped.partial ? mapped.ingredients : undefined;
  const lines = given ?? stored?.recipe.ingredients ?? own ?? [];
  const found = findLinkedRecipes(page.html, pageUrl, {
    ...linkedLineTexts(lines),
    /* 46a: only a test's fixture host keeps its private links. */
    allowPrivateLinks: isTestAllowedUrl(pageUrl),
    max: LINKED_PICK_MAX,
  });
  const name = stored?.recipe.name ?? mapped?.name;
  return {
    page,
    pageUrl,
    ...(name ? { name } : {}),
    lines,
    found,
    ...(stored ? { stored } : {}),
  };
}

/**
 * `inspect-list` with `linked`: a recipe page's linked recipes, listed —
 * one request (two after a 403), its own data read, no model, nothing
 * written. Its lines are the stored recipe's when the page's recipe is
 * here (so the positions are the ones `importLinked` reads), else the
 * page's own.
 */
export async function inspectLinked(
  ctx: CurationContext,
  url: string,
  pacer: SitePacer,
  job: JobContext,
): Promise<InspectListResult> {
  const { page, name, lines, found } = await readParent(
    ctx,
    pacer,
    url,
    undefined,
    job,
  );
  const { items, warnings } = await linkedPickItems(ctx, found, lines);
  const reason =
    items.length > 0
      ? undefined
      : page.ok
        ? NO_LINKED
        : `The page answered HTTP ${page.status}.`;
  return {
    url,
    finalUrl: page.finalUrl,
    status: page.status,
    ...(name ? { title: name } : {}),
    linked: true,
    items,
    ...(found.skipped.length ? { skipped: found.skipped } : {}),
    ...(reason ? { reason } : {}),
    ...(warnings.length ? { warnings } : {}),
  };
}

/** A URL as the pick list compares them (`resolvePicks`' key). */
function pickKey(url: string): string {
  return (URL.canParse(url) && sourceUrlKey(url)) || url;
}

/**
 * 62a (review 5): URL picks the page's links no longer name, each matched
 * to a stored parent's line that links a recipe imported from that URL —
 * its line, linked by an earlier chunk of the batch (or by hand) — and
 * listed past the page's own as that recipe, here already. Such an item
 * is linked to, never fetched (D6 holds: no URL of the caller's is read).
 */
async function alreadyLinkedPicks(
  ctx: CurationContext,
  picks: readonly ListPick[],
  listed: readonly RoundupItem[],
  lines: ParentLines,
  pageUrl: string,
): Promise<{ item: Omit<RoundupItem, "n">; candidate: LinkedCandidate }[]> {
  const onList = new Set(listed.map((item) => pickKey(item.url)));
  const wanted = new Set(
    picks
      .flatMap((pick) =>
        typeof pick === "number"
          ? []
          : [pickKey(typeof pick === "string" ? pick : pick.url)],
      )
      .filter((key) => !onList.has(key)),
  );
  if (wanted.size === 0) return [];
  const out: { item: Omit<RoundupItem, "n">; candidate: LinkedCandidate }[] =
    [];
  for (const [index, entry] of lines.entries()) {
    if (entry.type === "heading") continue;
    for (const slug of recipeLinkSlugs(entry.ingredient)) {
      const detail = await getRecipe(ctx, slug).catch(() => undefined);
      const source = detail?.recipe.source?.url;
      if (!detail || !source) continue;
      const key = pickKey(source);
      if (!wanted.has(key)) continue;
      wanted.delete(key);
      const name = detail.recipe.name ?? detail.slug;
      out.push({
        item: {
          url: source,
          name,
          where: "ingredient",
          line: plain(entry.ingredient),
          existing: detail.slug,
        },
        candidate: {
          url: source,
          text: name,
          where: "ingredient",
          line: index,
          sameSite: siteKey(source) === siteKey(pageUrl),
        },
      });
    }
  }
  return out;
}

/** One pick's followed item, as a list result. */
function listResult(
  pick: RoundupItem,
  item: LinkedRecipeItem,
  warning: string | undefined,
): ImportListItemResult {
  const warnings = [
    ...(warning ? [warning] : []),
    ...(item.note ? [item.note] : []),
    ...(item.status === "not-a-recipe" && item.reason ? [item.reason] : []),
  ];
  const error: ErrorObject["error"] | undefined =
    item.status !== "failed"
      ? undefined
      : (item.error ?? {
          code: "import_failed",
          message: item.reason ?? "it could not be read",
        });
  return {
    n: pick.n,
    url: pick.url,
    name: item.name ?? pick.name,
    status: item.status,
    ...(item.slug ? { slug: item.slug } : {}),
    ...(error ? { error } : {}),
    ...(warnings.length ? { warnings } : {}),
  };
}

/**
 * `import-list` with `linked` (62a): the parent's linked recipes, picked
 * from the list `inspectLinked` gives — each pick checked against the links
 * its page yields now (D6: a URL it does not link is `skipped`, never
 * fetched) — followed as an import follows them (`followOne`: here already
 * is linked to, not fetched; a page with nothing that reads as a recipe is
 * `not-a-recipe` before any model; the rest imported, one commit each), on
 * the call's pacer: one site at a time, 15 s apart, a site dropped after a
 * second 403. At most `limit` pages a call; the rest come back as
 * `remaining`, to pass back as `pick` — so a caller stops between calls
 * and resumes later, as the roundup picker does.
 *
 * The parent's lines that make what was picked are matched and rewritten
 * as the import's follow does (`linked.lines`, `linkedLines`,
 * `linked.notes`). Whose lines (Da4): `parentLines` are the caller's (the
 * form's unsaved reading) — answered for it to apply, never written; else
 * the page's recipe here already (`parent.existing`, by source) — its
 * stored lines, answered, and with `writeParent` (the CLI's, MCP's or
 * HTTP's opt-in; never the form's) rewritten in one commit after the
 * picks, as `linked --scan` does (not when it was edited meanwhile, nor in
 * a dry run); else the page's own, answered only.
 *
 * A URL pick the page's links no longer name — its line linked by an
 * earlier chunk, or by hand — is the recipe a stored line links from that
 * URL, here already (`alreadyLinkedPicks`), not "no longer linked".
 */
export async function importLinked(
  ctx: CurationContext,
  url: string,
  options: ImportListOptions,
  pacer: SitePacer,
  job: JobContext,
): Promise<ImportListResult> {
  const { IMPORT_LIST_DRY_RUN_LIMIT, IMPORT_LIST_LIMIT, resolvePicks } =
    await import("./importList");
  const { importPage } = await import("./importRecipe");
  const dryRun = options.dryRun === true;
  const limit =
    options.limit ?? (dryRun ? IMPORT_LIST_DRY_RUN_LIMIT : IMPORT_LIST_LIMIT);
  const { page, pageUrl, name, lines, found, stored } = await readParent(
    ctx,
    pacer,
    url,
    options.parentLines,
    job,
  );
  const { items: listed, warnings } = await linkedPickItems(ctx, found, lines);
  const reason =
    listed.length > 0
      ? undefined
      : page.ok
        ? NO_LINKED
        : `The page answered HTTP ${page.status}.`;
  /* Review 5: a stored parent's line may link a pick the page's text no
   * longer names; it joins the list past the page's own, here already. */
  const items: RoundupItem[] = [...listed];
  const candidates: LinkedCandidate[] = [...found.candidates];
  const rescued = new Set<number>();
  if (stored && options.pick) {
    const extras = await alreadyLinkedPicks(
      ctx,
      options.pick,
      listed,
      lines,
      pageUrl,
    );
    if (extras.length) {
      /* A position is the page's: one past its list is still refused. */
      resolvePicks(
        options.pick.filter((pick) => typeof pick === "number"),
        listed,
        reason,
      );
    }
    for (const extra of extras) {
      const n = items.length + 1;
      items.push({ ...extra.item, n });
      candidates.push(extra.candidate);
      rescued.add(n);
    }
  }
  const resolved = resolvePicks(
    options.all ? items.map((item) => item.n) : (options.pick ?? []),
    items,
    reason,
    (pick, was) =>
      was === undefined
        ? `${pick} is not a recipe this page links to — skipped, never fetched.`
        : `${pick} is no longer linked from the page (it was item ${was}) — skipped.`,
  );

  const follow: FollowOneOptions = {
    read: async (link) =>
      (
        await importPage(
          link,
          {
            llm: options.llm,
            asOne: true,
            ...(ctx.pageCheck ? { pageCheck: ctx.pageCheck } : {}),
            pacer,
            skipNonRecipe: true,
          },
          job,
        )
      ).recipe,
    fetchImage: (imageUrl) =>
      pacer.request(
        imageUrl,
        (retry) => fetchImageFile(imageUrl, { retry, job }),
        undefined,
        { image: true },
      ),
    dryRun,
    from: shortPage(pageUrl),
    throwDropped: true,
  };

  const results: ImportListItemResult[] = [];
  const remaining: RemainingPick[] = [];
  const picked: number[] = [];
  const seen = new Set<number>();
  const recipes: LinkedRecipeItem[] = [];
  const targets: (LinkedTarget & { item: LinkedRecipeItem })[] = [];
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
    const candidate = candidates[item.n - 1];
    const line = candidate.line !== undefined ? { line: candidate.line } : {};
    let followed: Followed | undefined;
    /* Here already: linked to — no request, no second import. */
    if (item.existing) {
      const detail = await getRecipe(ctx, item.existing).catch(() => undefined);
      if (detail) {
        followed = existingFollowed(
          { url: candidate.url, text: candidate.text, where: candidate.where },
          detail,
          line,
        );
      }
    }
    /* A rescued pick is here already or nothing: never fetched (D6). */
    if (!followed && rescued.has(item.n)) {
      results.push({
        n: 0,
        url: item.url,
        name: item.name,
        status: "skipped",
        warnings: [
          `${item.url} is not a recipe this page links to — skipped, never fetched.`,
        ],
      });
      continue;
    }
    if (!followed) {
      if (attempted >= limit || (await pacer.droppedReason(item.url))) {
        remaining.push({ n: item.n, url: item.url });
        continue;
      }
      attempted += 1;
      try {
        followed = await followOne(ctx, candidate, follow, job);
      } catch (error) {
        if (job.signal?.aborted) throw error;
        if (!(error instanceof SiteDroppedError)) throw error;
        /* Dropped while this call waited in the queue: nothing fetched. */
        attempted -= 1;
        remaining.push({ n: item.n, url: item.url });
        continue;
      }
    }
    recipes.push(followed.item);
    if (followed.target) {
      targets.push({ ...followed.target, item: followed.item });
    }
    results.push(listResult(item, followed.item, warning));
  }

  const linked = linkParentLines(
    stored
      ? { ingredients: [...lines], notes: stored.recipe.notes ?? [] }
      : { ingredients: [...lines] },
    targets,
    job,
  );
  /* Da4: the page's recipe here already and `writeParent` — its lines
   * linked, one commit. */
  let relinked = false;
  const changed = linked.lines.length > 0 || linked.notes.length > 0;
  if (stored && changed && !dryRun && options.writeParent === true) {
    /* The pages took minutes: an edit made meanwhile is not overwritten. */
    const now = await getRecipe(ctx, stored.slug).catch(() => undefined);
    if (
      !now ||
      JSON.stringify(now.recipe.ingredients ?? []) !==
        JSON.stringify(stored.recipe.ingredients ?? []) ||
      JSON.stringify(now.recipe.notes ?? []) !==
        JSON.stringify(stored.recipe.notes ?? [])
    ) {
      warnings.push(
        `"${stored.slug}" was edited while the pages were read — its lines were not linked; run again.`,
      );
    } else {
      const { updateRecipe } = await import("./recipes");
      await job.log.step("write", { slug: stored.slug }, async () =>
        updateRecipe(ctx, stored.slug, {
          ingredients: linked.recipe.ingredients,
          ...(linked.notes.length ? { notes: linked.recipe.notes } : {}),
        }),
      );
      relinked = true;
    }
  }
  return {
    url,
    ...(name ? { title: name } : {}),
    ...(dryRun ? { dryRun: true as const } : {}),
    total: listed.length,
    picked,
    results,
    remaining,
    ...(pacer.dropped.size > 0
      ? {
          dropped: [...pacer.dropped].map(([site, why]) => ({
            site,
            reason: why,
          })),
        }
      : {}),
    requests: pacer.requests,
    ...(reason ? { reason } : {}),
    ...(warnings.length ? { warnings } : {}),
    parent: {
      url,
      ...(name ? { name } : {}),
      ...(stored ? { existing: stored.slug } : {}),
      ...(relinked ? { relinked: true as const } : {}),
    },
    linked: {
      recipes,
      lines: linked.lines,
      ...(linked.notes.length ? { notes: linked.notes } : {}),
      ...(found.skipped.length ? { skipped: found.skipped } : {}),
    },
    ...(linked.marks.length ? { linkedLines: linked.marks } : {}),
  };
}
