/**
 * 65e (Roger's x01 and x04 on the 63 confirm page): what `/curator`'s
 * "Waiting on you" shows — every held change still waiting for the person,
 * across the recent conversations, grouped by the line of the ask that held
 * it — and what one-at-a-time walks through, oldest first.
 *
 * A read only. Each conversation is read through the review it already has
 * (`curatorReview`, so a call stands here exactly as its run's own cards
 * say), and each held call is placed against the outcome of the run that
 * held it: the part (line) of a compound ask, an online pick's reason,
 * musts met and missed and quota, a plan's dishes, and — where the pick's
 * slug is taken by a recipe of yours — that recipe, read now, for the
 * side-by-side. Nothing is fetched from the web: a pick that is not
 * imported yet has no picture here (the run never kept one).
 *
 * Decisions still go to each conversation's own review
 * (`POST /api/agent/<run>/review`): this module never writes.
 */
import { getRecipeBySlug } from "recipe-website-common/controller/data/read";
import { shownKey } from "recipe-website-common/util/sourceUrlKey";
import { stepPlainText } from "recipe-website-common/util/stepPlainText";
import { jobsDirectory } from "../jobs/location";
import { stat } from "node:fs/promises";
import {
  LIVE_STATUSES,
  listJobs,
  readJobMeta,
  reviewPath,
  transcriptPath,
  type JobMeta,
} from "../jobs/store";
import { askLine, listCuratorRuns, type CuratorRunRow } from "./curator";
import { siteOf } from "./conversation";
import type { IntentOutcome } from "./intents";
import type { OnlineOutcome } from "./intents/online";
import type { PlanOutcome } from "./intents/plan";
import {
  curatorReview,
  type CuratorReview,
  type CuratorReviewCall,
  type CuratorReviewClose,
} from "./review";

/** How many conversations are read for held changes (the backlog walk's reach). */
export const WAITING_RUNS_MAX = 100;

/** "Done" lists what was decided in this window (the canvas's "Done tonight"). */
export const WAITING_DONE_WINDOW_MS = 24 * 60 * 60_000;

/** At most this many of your recipes are read for the side-by-side. */
export const WAITING_YOURS_MAX = 48;

/** At most this many ingredient lines of your recipe are shown beside a pick. */
const YOURS_LINES_MAX = 8;

/** A recipe of yours, as the detail pane shows it beside a pick. */
export interface WaitingRecipe {
  slug: string;
  name: string;
  image?: string;
  tags?: string[];
  /** Its first ingredient lines (headings left out). */
  ingredients?: string[];
  /** Its source page's site, when it has one. */
  site?: string;
  /** Not found now (deleted or renamed since the run). */
  missing?: true;
}

/** What kind of decision a held call is, for the list's row and its actions. */
export type WaitingKind =
  "import" | "plan" | "replace" | "tag" | "ready" | "change";

/** One held call, with what its run knew about it. */
export interface WaitingItem {
  call: CuratorReviewCall;
  kind: WaitingKind;
  /** The dish, the plan's name, or the change in words. */
  name: string;
  /** An import's page and its site. */
  url?: string;
  site?: string;
  /** The pick's reason, in the model's words. */
  why?: string;
  /** The ask's musts and wishes it meets, and those it misses (53e). */
  meets?: string[];
  misses?: string[];
  /** 62j: the quota it was held for ("standard"). */
  group?: string;
  /** 63a: the tags its import carries, from the ask's words. */
  tags?: string[];
  /** A pick whose slug a recipe of yours holds: that recipe, read now. */
  yours?: WaitingRecipe;
  /**
   * 58e2: an older version of a plan a later run planned again (its
   * newer version is no longer waiting): marked, never ticked.
   */
  older?: true;
  /**
   * 56c: the held calls that are this one's alternatives ("Save as a new
   * plan" beside a Replace): one row stands for both, and its Skip skips
   * them all.
   */
  alternatives?: string[];
  /** A plan's dishes, in order, and its date. */
  plan?: {
    items: { slug: string; name: string; label: string; image?: string }[];
    date?: string;
  };
}

/** A pick the run set aside as close to one of yours: not held, not counted. */
export interface WaitingClose {
  url: string;
  name: string;
  site?: string;
  like: WaitingRecipe;
  /** How "Import it anyway" stands on it, from its run's review. */
  anyway?: CuratorReviewClose;
}

/** One line of an ask (a part, or the whole ask) and what it holds. */
export interface WaitingLine {
  /** `<job>:<part>` — stable across reads. */
  key: string;
  /** The conversation's newest run: what `?run=` opens and the review takes. */
  run: string;
  /** The run the line's calls were made in. */
  job: string;
  /** The line's words. */
  ask: string;
  /** Its place in a compound ask (1-based), and how many lines it had. */
  part?: { index: number; of: number };
  /** When its run was asked. */
  at: number;
  model?: string;
  /** The conversation's estimated cost (Claude). */
  costUsd?: number;
  /** The conversation is still working: nothing on it can be decided yet. */
  live: boolean;
  /** The ask's constraints as it was read (an online line's wishes). */
  constraints?: string[];
  /** Its held calls still waiting, in the order they were made. */
  items: WaitingItem[];
  /** Set aside as close to yours (shown only beside waiting items). */
  close?: WaitingClose[];
}

/** A decided held call, for "Done". */
export interface WaitingDone {
  run: string;
  ask: string;
  item: WaitingItem;
  /** When it was decided (`decidedAt`). */
  at: number;
}

/** A conversation still working. */
export interface WaitingWorking {
  run: string;
  ask: string;
  status: CuratorRunRow["status"];
  at: number;
  model?: string;
}

export interface CuratorWaiting {
  /** Lines with held calls waiting, newest run first, then in ask order. */
  lines: WaitingLine[];
  /** Held calls waiting, over every line. */
  pending: number;
  working: WaitingWorking[];
  /** Decided in the last day, newest first (queued imports among them). */
  done: WaitingDone[];
  /** How many conversations were read. */
  scanned: number;
  /** When it was read (epoch ms): the clock the list's default ticks use. */
  at: number;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function promptOf(meta: JobMeta | undefined): string | undefined {
  return text((meta?.spec as { prompt?: unknown } | undefined)?.prompt);
}

function outcomeOf(meta: JobMeta | undefined): IntentOutcome | undefined {
  const result = meta?.result as { outcome?: unknown } | undefined;
  const outcome = result?.outcome;
  return isObject(outcome) && typeof outcome.kind === "string"
    ? (outcome as unknown as IntentOutcome)
    : undefined;
}

type Proposed = OnlineOutcome["proposed"][number];

/** An online outcome's pick for a held import: by its call, else its page. */
function pickFor(
  outcome: OnlineOutcome,
  call: CuratorReviewCall,
): Proposed | undefined {
  const byCall = outcome.proposed.find((pick) => pick.call === call.id);
  if (byCall) return byCall;
  const url =
    text(call.held.url) ?? text((call.input as { url?: unknown })?.url);
  if (!url) return undefined;
  const key = shownKey(url);
  return [...outcome.proposed, ...(outcome.followUp?.shown ?? [])].find(
    (pick) => shownKey(pick.url) === key,
  ) as Proposed | undefined;
}

/** A plan outcome's own create (by its slug), for a held `group_create`. */
function planFor(
  outcome: PlanOutcome,
  call: CuratorReviewCall,
): PlanOutcome | undefined {
  const input = call.input as { group?: { slug?: unknown } } | undefined;
  return input?.group?.slug === undefined || input.group.slug === outcome.slug
    ? outcome
    : undefined;
}

/** The part of a run's outcome a call belongs to, and its words. */
function placeOf(
  outcome: IntentOutcome | undefined,
  call: CuratorReviewCall,
):
  | {
      part?: { index: number; of: number; ask: string };
      outcome?: IntentOutcome;
    }
  | undefined {
  if (!outcome) return undefined;
  if (outcome.kind !== "parts") return { outcome };
  const index = outcome.parts.findIndex((part) => part.calls.includes(call.id));
  if (index < 0) return {};
  const part = outcome.parts[index];
  return {
    part: { index: index + 1, of: outcome.parts.length, ask: part.ask },
    outcome: part.outcome,
  };
}

function kindOf(call: CuratorReviewCall): WaitingKind {
  if (call.tool === "recipe_import") return "import";
  /* 56c: a replace's "Save as a new plan" is decided with its Replace. */
  if (call.tool === "group_create") {
    return call.held.alternativeTo ? "replace" : "plan";
  }
  if (call.tool === "group_set_items") return "replace";
  /* A whole list's Before/After, and its other choice. */
  if (call.tool === "shopping_replace" || call.tool === "shopping_list_new") {
    return "replace";
  }
  /* A tagging's recipes, untags and post-check are read in its run. */
  if (call.tool === "term_assign") return "tag";
  /* 65i2: a ready update's Before/After per part is read in its run. */
  if (call.tool === "recipe_update" && call.held.expectRecipe) return "ready";
  return "change";
}

/**
 * A review's pending calls as rows: a plan's older version left out while
 * its newer one waits (marked `older` once it doesn't), and a replace's
 * alternatives folded into one row (56c's pair).
 */
function pendingRows(
  review: CuratorReview,
): Map<string, Pick<WaitingItem, "older" | "alternatives">> {
  const pending = new Map(
    review.calls
      .filter((call) => call.state === "pending")
      .map((call) => [call.id, call] as const),
  );
  const rows = new Map<string, Pick<WaitingItem, "older" | "alternatives">>();
  const folded = new Set<string>();
  for (const call of pending.values()) {
    const partner = call.held.alternativeTo;
    if (partner && pending.has(partner)) {
      folded.add(call.id);
      const into = rows.get(partner) ?? {};
      rows.set(partner, {
        ...into,
        alternatives: [...(into.alternatives ?? []), call.id],
      });
    }
  }
  for (const call of pending.values()) {
    if (folded.has(call.id)) continue;
    const newer = call.supersededBy;
    if (newer && pending.has(newer.call)) continue;
    rows.set(call.id, {
      ...rows.get(call.id),
      ...(newer ? { older: true as const } : {}),
    });
  }
  return rows;
}

/** Each held call with what its run's outcome says of it. */
function itemOf(
  call: CuratorReviewCall,
  outcome: IntentOutcome | undefined,
  yours: (slug: string) => WaitingRecipe | undefined,
): WaitingItem {
  const kind = kindOf(call);
  const input = isObject(call.input) ? call.input : {};
  const url = text(call.held.url) ?? text(input.url);
  const item: WaitingItem = {
    call,
    kind,
    name: call.held.name ?? call.phrase,
    ...(url ? { url, ...(siteOf(url) ? { site: siteOf(url) } : {}) } : {}),
  };
  if (kind === "import" && outcome?.kind === "online") {
    const pick = pickFor(outcome, call);
    if (pick) {
      item.name = pick.name || item.name;
      if (pick.why) item.why = pick.why;
      if (pick.meets?.length) item.meets = pick.meets;
      if (pick.misses?.length) item.misses = pick.misses;
      if (pick.group) item.group = pick.group;
      if (pick.tags?.length) item.tags = pick.tags;
    }
  }
  if (kind === "import" && call.taken && !call.taken.pick) {
    const mine = yours(call.taken.slug);
    if (mine) item.yours = mine;
  }
  if (kind === "ready") {
    /* 65i2: the recipe's name, and what the update changes in words. */
    const recipe =
      outcome?.kind === "ready"
        ? outcome.recipes.find((each) => each.call === call.id)
        : undefined;
    const name = recipe?.name ?? call.held.name ?? text(input.slug);
    if (name) item.name = `Get ${name} ready to cook`;
    if (recipe) {
      const changes = [
        recipe.groups.status === "done"
          ? `${recipe.groups.after.filter((part) => part.name).length} groups`
          : undefined,
        recipe.uses.status === "done"
          ? `what ${recipe.uses.steps.length} ${recipe.uses.steps.length === 1 ? "step uses" : "steps use"}`
          : undefined,
        recipe.times.status === "done" ? "estimated times" : undefined,
      ].filter((each): each is string => !!each);
      if (changes.length) item.why = changes.join(", ");
    }
  }
  if (kind === "plan") {
    const group = isObject(input.group) ? input.group : {};
    item.name = text(group.name) ?? item.name;
    const plan =
      outcome?.kind === "plan" && "items" in outcome
        ? planFor(outcome as PlanOutcome, call)
        : undefined;
    if (plan) {
      item.name = call.savedAs?.name ?? plan.name ?? item.name;
      item.plan = {
        items: plan.items.map((each) => ({
          slug: each.slug,
          name: each.name ?? each.slug,
          label: each.label,
        })),
        ...(plan.date ? { date: plan.date } : {}),
      };
    }
  }
  return item;
}

/** The slugs of your recipes the side-by-side needs, from a review. */
function yoursSlugs(
  review: CuratorReview,
  outcomes: Map<string, IntentOutcome | undefined>,
): string[] {
  const slugs: string[] = [];
  for (const call of review.calls) {
    if (call.state !== "pending") continue;
    if (call.taken && !call.taken.pick) slugs.push(call.taken.slug);
    const place = placeOf(outcomes.get(call.job), call);
    if (place?.outcome?.kind === "online") {
      for (const close of place.outcome.close) slugs.push(close.like.slug);
    }
  }
  return slugs;
}

/** Your recipe as the side-by-side shows it, read now. */
async function readYours(
  slug: string,
  contentDirectory: string,
): Promise<WaitingRecipe> {
  try {
    const stored = await getRecipeBySlug({ slug, contentDirectory });
    const lines = (Array.isArray(stored.ingredients) ? stored.ingredients : [])
      .filter((line) => line && line.type !== "heading")
      /* As read, not as stored: a `Multiplyable` as its number. */
      .map((line) => stepPlainText(text(line.ingredient)))
      .filter((line): line is string => !!line)
      .slice(0, YOURS_LINES_MAX);
    const site = siteOf(stored.source?.url);
    return {
      slug,
      name: stored.name || slug,
      ...(typeof stored.image === "string" ? { image: stored.image } : {}),
      ...(Array.isArray(stored.tags)
        ? {
            tags: stored.tags.filter(
              (tag): tag is string => typeof tag === "string",
            ),
          }
        : {}),
      ...(lines.length > 0 ? { ingredients: lines } : {}),
      ...(site ? { site } : {}),
    };
  } catch {
    return { slug, name: slug, missing: true };
  }
}

/** A conversation's review as last read, and what it was read against. */
interface CachedReview {
  stamp: string;
  at: number;
  review: CuratorReview;
}

interface WaitingCacheGlobal {
  __discontentWaitingReviews?: Map<string, CachedReview>;
}

/** A cached review is read again after this long whatever its stamp. */
const REVIEW_CACHE_TTL_MS = 30_000;

/** At most this many reviews are kept (a long-lived editor's store). */
const REVIEW_CACHE_MAX = 200;

/** A file's size and change time, or "-" when it isn't there. */
async function fileStamp(file: string): Promise<string> {
  try {
    const info = await stat(/*turbopackIgnore: true*/ file);
    return `${info.size}:${info.mtimeMs}`;
  } catch {
    return "-";
  }
}

/**
 * 65e review: `curatorReview(id)`, kept while nothing it reads has moved —
 * its transcript (size and change time), each of its runs' decisions files
 * and job records, and every agent run's state — for at most
 * `REVIEW_CACHE_TTL_MS`. A review with a run
 * live or an Import queued is never kept (it moves on its own).
 */
async function cachedReview(
  dir: string,
  id: string,
  contentDirectory: string,
  jobs: readonly JobMeta[],
  now: number,
): Promise<CuratorReview | undefined> {
  const cache = ((
    globalThis as WaitingCacheGlobal
  ).__discontentWaitingReviews ??= new Map());
  const key = `${dir}\0${contentDirectory}\0${id}`;
  const known = cache.get(key);
  const runsOf = (review?: CuratorReview) =>
    [
      ...new Set([
        id,
        ...(review?.calls ?? []).map((call) => call.job),
        ...(review?.close ?? []).map((each) => each.call.job),
      ]),
    ].sort();
  const stampOf = async (review?: CuratorReview) => {
    const parts = await Promise.all(
      runsOf(review).map(async (job) => {
        const meta = jobs.find((each) => each.id === job);
        return [
          job,
          await fileStamp(transcriptPath(dir, job)),
          await fileStamp(reviewPath(dir, job)),
          meta?.status ?? "-",
          meta?.updatedAt ?? "-",
        ].join(":");
      }),
    );
    /* A follow-up started, or any run's state moved, since: read again
     * (a conversation's newest run may hold nothing yet). */
    const agents = jobs
      .filter((meta) => meta.kind === "agent")
      .map((meta) => `${meta.id}:${meta.status}`)
      .join(",");
    return `${parts.join("|")}#${agents}`;
  };
  if (known && now - known.at < REVIEW_CACHE_TTL_MS) {
    if ((await stampOf(known.review)) === known.stamp) return known.review;
  }
  const review = await curatorReview(id, {
    dir,
    contentDirectory,
    jobs,
    offers: false,
  }).catch(() => undefined);
  if (!review) return undefined;
  const moving =
    review.live ||
    review.calls.some((call) => call.state === "queued") ||
    !!review.close?.some((each) => each.call.state === "queued");
  if (moving) {
    cache.delete(key);
  } else {
    if (cache.size >= REVIEW_CACHE_MAX) cache.clear();
    cache.set(key, { stamp: await stampOf(review), at: now, review });
  }
  return review;
}

/**
 * Every held change waiting for the person across the recent
 * conversations (65e), and what is working and what was decided today.
 * A conversation whose review can't be read is left out (it is still a
 * click away in the runs list).
 */
export async function curatorWaiting({
  dir = jobsDirectory(),
  contentDirectory,
  now = Date.now(),
}: {
  dir?: string;
  contentDirectory: string;
  now?: number;
}): Promise<CuratorWaiting> {
  /* 65e review: every job's record read once per request, and shared by
   * the run list and each review (not once per conversation). */
  const jobs = await listJobs(dir).catch((): JobMeta[] => []);
  const byId = new Map(jobs.map((meta) => [meta.id, meta] as const));
  const runs = await listCuratorRuns({ dir, limit: WAITING_RUNS_MAX, jobs });
  const since = now - WAITING_DONE_WINDOW_MS;
  const live = (row: CuratorRunRow) => LIVE_STATUSES.includes(row.status);
  /* Waiting: any conversation holding an undecided call. Done: one that
   * ran in the window, or is still working (a follow-up of an older ask). */
  const scan = runs.filter(
    (row) =>
      row.review > 0 || live(row) || (row.endedAt ?? row.queuedAt) >= since,
  );
  const reviews = await Promise.all(
    scan.map(async (row) => ({
      row,
      review: await cachedReview(dir, row.id, contentDirectory, jobs, now),
    })),
  );

  /* Each run's outcome and words, from the list already read (a run newer
   * than it, read on its own, all at once). */
  const metas = new Map<string, JobMeta | undefined>();
  const unread = new Set<string>();
  for (const { review } of reviews) {
    for (const call of review?.calls ?? []) {
      if (byId.has(call.job)) metas.set(call.job, byId.get(call.job));
      else unread.add(call.job);
    }
  }
  await Promise.all(
    [...unread].map(async (job) =>
      metas.set(job, await readJobMeta(dir, job).catch(() => undefined)),
    ),
  );
  const outcomes = new Map(
    [...metas].map(([job, meta]) => [job, outcomeOf(meta)] as const),
  );

  /* Your recipes for the side-by-side, bounded. */
  const wanted = [
    ...new Set(
      reviews.flatMap(({ review }) =>
        review ? yoursSlugs(review, outcomes) : [],
      ),
    ),
  ].slice(0, WAITING_YOURS_MAX);
  const mine = new Map(
    await Promise.all(
      wanted.map(
        async (slug) =>
          [slug, await readYours(slug, contentDirectory)] as const,
      ),
    ),
  );
  const yours = (slug: string) => mine.get(slug);

  const lines: WaitingLine[] = [];
  const done: WaitingDone[] = [];
  for (const { row, review } of reviews) {
    if (!review) continue;
    const byLine = new Map<string, WaitingLine>();
    const shown = pendingRows(review);
    for (const call of review.calls) {
      const meta = metas.get(call.job);
      const place = placeOf(outcomes.get(call.job), call);
      const item = itemOf(call, place?.outcome, yours);
      const ask =
        place?.part?.ask ?? (askLine(promptOf(meta) ?? "") || row.ask);
      if (call.state !== "pending") {
        if (call.decidedAt !== undefined && call.decidedAt >= since) {
          done.push({ run: row.id, ask, item, at: call.decidedAt });
        } else if (call.state === "queued") {
          /* A queued import is in flight however long ago it was sent. */
          done.push({ run: row.id, ask, item, at: call.decidedAt ?? now });
        }
        continue;
      }
      const shape = shown.get(call.id);
      if (!shape) continue;
      Object.assign(item, shape);
      const key = `${call.job}:${place?.part?.index ?? 0}`;
      let line = byLine.get(key);
      if (!line) {
        const online =
          place?.outcome?.kind === "online" ? place.outcome : undefined;
        line = {
          key,
          run: row.id,
          job: call.job,
          ask,
          ...(place?.part
            ? { part: { index: place.part.index, of: place.part.of } }
            : {}),
          at: meta?.queuedAt ?? row.queuedAt,
          ...(row.model ? { model: row.model } : {}),
          ...(row.costUsd !== undefined ? { costUsd: row.costUsd } : {}),
          live: review.live,
          ...(online?.constraints?.length
            ? { constraints: online.constraints }
            : {}),
          items: [],
        };
        if (online && online.close.length > 0) {
          line.close = online.close.flatMap((close) => {
            const like = yours(close.like.slug) ?? {
              slug: close.like.slug,
              name: close.like.name,
            };
            const site = siteOf(close.url);
            const key = shownKey(close.url);
            const anyway = review.close?.find(
              (each) => shownKey(each.url) === key,
            );
            return [
              {
                url: close.url,
                name: close.name,
                ...(site ? { site } : {}),
                like,
                ...(anyway ? { anyway } : {}),
              },
            ];
          });
        }
        byLine.set(key, line);
      }
      line.items.push(item);
    }
    /* A set-aside page imported anyway: in Done, as a held Import is. */
    for (const { call, savedName } of review.close ?? []) {
      const at = call.decidedAt;
      if (at === undefined || (at < since && call.state !== "queued")) continue;
      const meta = byId.get(call.job);
      const item = itemOf(call, undefined, yours);
      done.push({
        run: row.id,
        ask: askLine(promptOf(meta) ?? "") || row.ask,
        item: savedName ? { ...item, name: savedName } : item,
        at,
      });
    }
    /* A run's lines in the ask's order, its runs newest first. */
    lines.push(
      ...[...byLine.values()].sort(
        (a, b) => b.at - a.at || (a.part?.index ?? 0) - (b.part?.index ?? 0),
      ),
    );
  }
  done.sort((a, b) => b.at - a.at);
  return {
    lines,
    pending: lines.reduce((sum, line) => sum + line.items.length, 0),
    working: runs.filter(live).map((row) => ({
      run: row.id,
      ask: row.ask,
      status: row.status,
      at: row.queuedAt,
      ...(row.model ? { model: row.model } : {}),
    })),
    done,
    scanned: scan.length,
    at: now,
  };
}
