/**
 * The review of a run's held writes (epic 48, 48b, Db1–Db3): what the
 * curator page's "Review before it saves" shows (`curatorReview`), and its
 * Save (`applyReview`), which runs the ticked calls exactly as the model
 * asked — a `term_assign`'s `add` narrowed to the recipes left ticked, never
 * widened — through the same tools the run had (44b's bridge, unheld), as
 * the person, and records every decision beside the run the call was made
 * in (`reviewStore.ts`). The model is not asked again.
 *
 * - **One commit per call** (Db2): each applied call is the tool's own
 *   write, so the Git page reverts any one of them, as before 48b.
 * - **In order**: calls apply in the order the model made them, so a held
 *   import or create lands before the assign that names its slug. A call
 *   that fails is recorded with its error; the rest still run.
 * - **Only an ended run** is reviewed: a live one may still hold more
 *   (`job_live`, 409).
 * - **One write path** (53b): `runHeldCall` applies a call for Save and for
 *   the curator's own approval of a preferred source's import at the end of
 *   an online run (`autoApprove.ts`), which records its decision as the
 *   curator's (`auto`), never a person's.
 * - **A taken slug** (54a, `takenSlugs.ts`): a held import whose slug
 *   another recipe holds — yours, or an earlier pending pick of the
 *   conversation — is offered "Import as <slug>-<site>" (`offerSlug`, the
 *   decision's `suffix`); a plain Import of it fails as the conflict it is
 *   and offers the same (`retrySlug`). Only Settings › Tools › Advanced's
 *   "Rename taken slugs automatically" renames one without asking (53b's
 *   Db13, `renameTaken`).
 */
import { getRecipeBySlug } from "recipe-website-common/controller/data/read";
import { tagSlug } from "recipe-website-common/controller/tagSlug";
import { createLocalBackend } from "../../cli/backend/local";
import { placeLinkedSlug } from "../curation/linkedImport";
import type { CurationContext } from "../curation/context";
import {
  JobLiveError,
  NotFoundError,
  ValidationError,
  withJob,
} from "../curation/errors";
import type { JobContext } from "../jobs/context";
import { jobsDirectory } from "../jobs/location";
import { LIVE_STATUSES, listJobs, settleOrphanedJob } from "../jobs/store";
import { requireJob } from "../jobs/views";
import { readRenameTakenSlugs } from "./takenSlugs";
import { tagMisses, writeSummary } from "./changes";
import { recipeNames } from "./conversation";
import {
  heldCalls,
  heldPhrase,
  narrowedList,
  type HeldAutoApproval,
  type HeldCall,
  type HeldDecision,
  type HeldState,
} from "./held";
import { readDecisions, recordDecisions, withReviewLock } from "./reviewStore";
import { recipeAgentTools } from "./tools";
import {
  historyOf,
  readTranscriptText,
  transcriptRecords,
  type TranscriptRecord,
} from "./transcript";
import type { AgentHeld, AgentTool, AgentWriteSummary } from "./types";

/** A recipe a held call names, as the content stands now. */
export interface CuratorReviewRecipe {
  slug: string;
  name: string;
  image?: string;
  tags?: string[];
  /** Not a recipe (yet): a held import or create may make it. */
  missing?: true;
  /** Already carries the term a held `term_assign` adds: no change. */
  alreadyTagged?: true;
}

export interface CuratorReviewCall {
  id: string;
  /** The run the call was made in. */
  job: string;
  tool: string;
  /** "Create “Pork Braise”", "Tag 2 recipes middle-eastern" (`heldPhrase`). */
  phrase: string;
  input: unknown;
  held: AgentHeld;
  state: HeldState;
  decidedAt?: number;
  error?: string;
  /**
   * 53b: applied by the curator itself, not by a person — a preferred
   * source's import ("Imported — preferred source, approved by the curator").
   */
  auto?: HeldAutoApproval;
  /** 53b: the commit that import wrote (Undo is a revert in Git). */
  commit?: string;
  /** 53b: the slug it was held at, taken by the time it was applied. */
  renamedFrom?: string;
  /** 53b: where an applied import landed (its write's own slug). */
  appliedSlug?: string;
  /**
   * 53b: a held import that failed on a taken slug can be imported again
   * here (e06's `<slug>-<site>`): the card's "Import as …".
   */
  retrySlug?: string;
  /**
   * 54a: a pending import whose slug is taken now — by your recipe, or an
   * earlier pending pick of this conversation (`pick`) — and the curator
   * does not rename it itself: what holds it (`slug` is the taken one)…
   * Also on a `slug_conflict` failure, beside `retrySlug`.
   */
  taken?: TakenSlug;
  /** …and where "Import as …" saves it (e06's `<slug>-<site>`, `suffix`). */
  offerSlug?: string;
  /** The `add` it ran with, when the person narrowed it. */
  appliedAdd?: string[];
  /** A `term_assign`: each recipe it adds, read now. */
  recipes?: CuratorReviewRecipe[];
  /** A `recipe_update` / `recipe_set_image`: the recipe it changes. */
  target?: CuratorReviewRecipe;
  /** A `recipe_update`: the fields its patch sets. */
  fields?: string[];
  /**
   * The tagging post-check (48a, moved into the review): what this run's
   * searches found that a held `term_assign` for the term leaves out.
   */
  missed?: { slug: string; name?: string }[];
  missedCount?: number;
  unseen?: number;
}

export interface CuratorReview {
  calls: CuratorReviewCall[];
  /** Calls still waiting for the person. */
  pending: number;
  /** The newest run is still live: nothing can be decided yet. */
  live: boolean;
}

/** 54a: a taken slug, and the recipe (or earlier pick) that holds it. */
export interface TakenSlug {
  slug: string;
  name: string;
  /** That recipe's source site, when it has one. */
  site?: string;
  /** An earlier pending pick of this conversation, not a recipe yet. */
  pick?: true;
}

/** At most this many recipes are read for a review's cards. */
export const REVIEW_RECIPES_MAX = 48;

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

async function isLive(dir: string, id: string): Promise<boolean> {
  const meta = await requireJob(id, dir);
  if (!LIVE_STATUSES.includes(meta.status)) return false;
  const settled = await settleOrphanedJob(dir, meta).then(
    (result) => result.meta,
    () => meta,
  );
  return LIVE_STATUSES.includes(settled.status);
}

/**
 * Whether run `id`, or a follow-up continuing it (at any depth), is live
 * (48b review): Save from an older run's view waits for the conversation's
 * newest run, whose model would otherwise never hear the decision.
 */
async function conversationLive(
  dir: string,
  id: string,
): Promise<string | undefined> {
  if (await isLive(dir, id)) return id;
  const agents = (await listJobs(dir)).filter((meta) => meta.kind === "agent");
  const children = new Map<string, string[]>();
  for (const meta of agents) {
    const parent = (meta.spec as { continues?: unknown } | undefined)
      ?.continues;
    if (typeof parent !== "string") continue;
    children.set(parent, [...(children.get(parent) ?? []), meta.id]);
  }
  const queue = [...(children.get(id) ?? [])];
  const seen = new Set<string>();
  while (queue.length > 0) {
    const next = queue.shift() as string;
    if (seen.has(next)) continue;
    seen.add(next);
    if (await isLive(dir, next)) return next;
    queue.push(...(children.get(next) ?? []));
  }
  return undefined;
}

async function agentRecords(
  id: string,
  dir: string,
): Promise<{ id: string; records: TranscriptRecord[] }> {
  const meta = await requireJob(id, dir);
  if (meta.kind !== "agent") {
    throw new NotFoundError(`Job ${meta.id} is not an agent run.`);
  }
  const text = await readTranscriptText(dir, meta.id);
  return { id: meta.id, records: text ? transcriptRecords(text) : [] };
}

/** The review of run `id`'s conversation: its held calls and how each stands. */
export async function curatorReview(
  id: string,
  {
    dir = jobsDirectory(),
    contentDirectory,
    renameTaken,
  }: {
    dir?: string;
    contentDirectory: string;
    /**
     * 54a: the curator renames a taken slug itself, so nothing is offered.
     * Unset: the setting decides (`readRenameTakenSlugs`, off by default).
     */
    renameTaken?: boolean;
  },
): Promise<CuratorReview> {
  const { id: runId, records } = await agentRecords(id, dir);
  const calls = heldCalls(records);
  const decisions = await readDecisions(dir, calls);
  const renames = renameTaken ?? (await readRenameTakenSlugs());
  /* 54a: the slugs earlier pending imports would take, as the run's
   * reserved map held them (an earlier pick of the same slug). */
  const reserved = new Map<string, { name: string }>();
  const names = recipeNames(records);
  const misses = new Map(
    tagMisses(historyOf(records)).map((miss) => [miss.term, miss]),
  );
  let reads = 0;
  const cache = new Map<string, CuratorReviewRecipe>();
  const readRecipe = async (slug: string): Promise<CuratorReviewRecipe> => {
    const known = cache.get(slug);
    if (known) return known;
    const fallback = { slug, name: names.get(slug) ?? slug };
    if (reads >= REVIEW_RECIPES_MAX) return fallback;
    reads += 1;
    try {
      const stored = await getRecipeBySlug({ slug, contentDirectory });
      const card: CuratorReviewRecipe = {
        slug,
        name: stored.name || fallback.name,
        ...(typeof stored.image === "string" ? { image: stored.image } : {}),
        ...(Array.isArray(stored.tags)
          ? {
              tags: stored.tags.filter(
                (tag): tag is string => typeof tag === "string",
              ),
            }
          : {}),
      };
      cache.set(slug, card);
      return card;
    } catch {
      const missing = { ...fallback, missing: true as const };
      cache.set(slug, missing);
      return missing;
    }
  };

  const out: CuratorReviewCall[] = [];
  for (const call of calls) {
    const decision = decisions.get(call.id);
    const input = isObject(call.input) ? call.input : {};
    const row: CuratorReviewCall = {
      id: call.id,
      job: call.job,
      tool: call.tool,
      phrase: heldPhrase(
        { name: call.tool, input: call.input },
        call.held,
        names,
      ),
      input: call.input,
      held: call.held,
      state: decision?.state ?? "pending",
      ...(decision ? { decidedAt: decision.at } : {}),
      ...(decision?.error ? { error: decision.error } : {}),
      ...(decision?.auto ? { auto: decision.auto } : {}),
      ...(decision?.commit ? { commit: decision.commit } : {}),
      ...(decision?.renamedFrom ? { renamedFrom: decision.renamedFrom } : {}),
      ...(decision?.state === "applied" && decision.summary?.recipes?.[0]?.slug
        ? { appliedSlug: decision.summary.recipes[0].slug }
        : {}),
    };
    if (
      decision?.state === "failed" &&
      call.tool === "recipe_import" &&
      isSlugConflict(decision.error)
    ) {
      const placed = await placedImportInput(
        { contentDirectory },
        call,
        call.input,
      );
      if (placed.slug) row.retrySlug = placed.slug;
      if (placed.taken) row.taken = placed.taken;
    }
    if (!decision && call.tool === "recipe_import" && !renames) {
      /* 54a: taken now — yours, or an earlier pending pick's — is offered
       * "Import as <slug>-<site>", never renamed without asking. */
      const placed = await placedImportInput(
        { contentDirectory },
        call,
        call.input,
        reserved,
      );
      if (placed.slug && placed.taken) {
        row.taken = placed.taken;
        row.offerSlug = placed.slug;
      } else {
        const wanted = importSlugOf(call, call.input);
        if (wanted && !reserved.has(wanted)) {
          reserved.set(wanted, { name: call.held.name ?? wanted });
        }
      }
    }
    if (decision?.input && call.tool === "term_assign") {
      row.appliedAdd = strings(
        isObject(decision.input) ? decision.input.add : undefined,
      );
    }
    if (call.tool === "term_assign" && input.type !== "group") {
      const term = tagSlug(String(input.slug ?? ""));
      const recipes: CuratorReviewRecipe[] = [];
      for (const slug of strings(input.add)) {
        const card = await readRecipe(slug);
        const tagged =
          !card.missing &&
          (card.tags ?? []).some((tag) => tagSlug(tag) === term);
        recipes.push(tagged ? { ...card, alreadyTagged: true } : card);
      }
      row.recipes = recipes;
      const miss = misses.get(term);
      if (miss && miss.missedCount + miss.unseen > 0) {
        row.missed = miss.missed;
        row.missedCount = miss.missedCount;
        row.unseen = miss.unseen;
      }
    }
    if (
      (call.tool === "recipe_update" || call.tool === "recipe_set_image") &&
      typeof input.slug === "string"
    ) {
      row.target = await readRecipe(input.slug);
      if (call.tool === "recipe_update" && isObject(input.patch)) {
        row.fields = Object.keys(input.patch);
      }
    }
    out.push(row);
  }
  return {
    calls: out,
    pending: out.filter((call) => call.state === "pending").length,
    live: (await conversationLive(dir, runId)) !== undefined,
  };
}

/** One decision a Save sends (Db3). */
export interface ReviewDecisionInput {
  /** The held call's id. */
  call: string;
  /** Apply it (ticked), or skip it (unticked). */
  apply: boolean;
  /** A `term_assign` applied with fewer `add`s: those left ticked. */
  add?: string[];
  /** …and fewer `remove`s (48b review: an untag is reviewable too). */
  remove?: string[];
  /**
   * 53b: try again a held import that failed on a taken slug
   * (`slug_conflict`): it lands at e06's `<slug>-<site>` (`retrySlug`).
   */
  retry?: boolean;
  /**
   * 54a: import a pending held import whose slug is taken at e06's
   * `<slug>-<site>` (the review row's `offerSlug`: the card's "Import as
   * …"). On a `slug_conflict` failure it is `retry`.
   */
  suffix?: boolean;
}

/** The longest one applied call may take (an import with its page and images). */
export const REVIEW_CALL_TIMEOUT_MS = 10 * 60_000;

function errorMessage(value: unknown): string | undefined {
  if (!isObject(value) || !isObject(value.error)) return undefined;
  const { code, message } = value.error;
  const text = typeof message === "string" ? message : "the tool failed";
  return typeof code === "string" ? `${code}: ${text}` : text;
}

/**
 * The tools a held call is applied with: the run's, unheld (44b's bridge).
 * `testing` is the run's own fixture hosts (Ee6: the harness and the tests
 * only, as `agentToolset` takes them); the review route never passes it.
 */
export function heldCallTools(
  ctx: CurationContext,
  testing?: { allowHosts: readonly string[] },
): Map<string, AgentTool> {
  const backend = createLocalBackend({ ...ctx, inProcess: true });
  return new Map(
    recipeAgentTools(backend, {
      ...(testing ? { guard: { allowHosts: [...testing.allowHosts] } } : {}),
    }).map((tool) => [tool.name, tool] as const),
  );
}

/** What one held call did when it was applied. */
export type HeldCallRun =
  | {
      ok: true;
      result: unknown;
      summary?: AgentWriteSummary;
      /** The input it ran with (a renamed import's carries its new slug). */
      input: unknown;
      /** 53b: the slug it was held at, taken since, so it was saved as `slug`. */
      renamedFrom?: string;
    }
  | { ok: false; error: string; input: unknown };

/** Whether an error is a slug another recipe holds (`slug_conflict: …`). */
export function isSlugConflict(error: string | undefined): boolean {
  return typeof error === "string" && error.startsWith("slug_conflict");
}

/**
 * The slug a held single-recipe URL import would be saved at (the input's,
 * else its dry run's), or `undefined` for a batch, a paste, or no slug.
 */
function importSlugOf(
  call: Pick<HeldCall, "tool" | "held">,
  input: unknown,
): string | undefined {
  if (call.tool !== "recipe_import" || !isObject(input)) return undefined;
  const url = typeof input.url === "string" ? input.url : undefined;
  if (!url || input.pick !== undefined || input.all !== undefined) {
    return undefined;
  }
  if ((call.held.recipes?.length ?? 0) > 1) return undefined;
  return typeof input.slug === "string" && input.slug
    ? input.slug
    : call.held.slug;
}

/**
 * 53b (e06's rule at apply time): where a held URL import lands. Its held
 * slug (the input's, else the dry run's) when free; when another source's
 * recipe holds it now — an earlier card approved first — `<slug>-<site>`
 * (`placeLinkedSlug`, 50e's), with what holds it (`taken`). A recipe there
 * from the same page, a batch, a paste, or no free slug: the input as it
 * was (the import says why). 54a: `reserved` counts earlier pending picks
 * as holding their slugs (`taken.pick`), as the run's hold did.
 */
export async function placedImportInput(
  ctx: CurationContext,
  call: Pick<HeldCall, "tool" | "held">,
  input: unknown,
  reserved: ReadonlyMap<string, { name: string; site?: string }> = new Map(),
): Promise<{
  input: unknown;
  renamedFrom?: string;
  slug?: string;
  taken?: TakenSlug;
}> {
  const wanted = importSlugOf(call, input);
  if (!wanted || !isObject(input)) return { input };
  const url = input.url as string;
  const placed = await placeLinkedSlug(ctx, wanted, url, reserved).catch(
    () => undefined,
  );
  if (!placed || !("slug" in placed) || placed.slug === wanted) {
    return { input };
  }
  return {
    input: { ...input, slug: placed.slug },
    renamedFrom: wanted,
    slug: placed.slug,
    ...(placed.taken
      ? {
          taken: {
            slug: wanted,
            name: placed.taken.name,
            ...(placed.taken.site ? { site: placed.taken.site } : {}),
            ...(reserved.has(wanted) ? { pick: true as const } : {}),
          },
        }
      : {}),
  };
}

/**
 * Apply one held call — the review's one write path (48b, Db1): the tool
 * the run had, unheld, with `input` (the model's, or a narrowed tag). Save
 * runs every ticked call through it, and so does the curator's own approval
 * of a preferred-source import at the end of its run (53b), which hands the
 * run's `job` so the import runs inside the run — its steps nest there, and
 * it never queues behind the run's own job. Never throws.
 */
export async function runHeldCall(
  call: Pick<HeldCall, "tool" | "held">,
  asked: unknown,
  {
    tools,
    job,
    ctx,
    place = false,
  }: {
    tools: Map<string, AgentTool>;
    job?: JobContext;
    ctx?: CurationContext;
    /**
     * 54a: place a held import's slug again when another recipe took it
     * (`<slug>-<site>`): the person chose "Import as …", or Settings' "Rename
     * taken slugs automatically" is on. Off: the import runs as held, and a
     * taken slug fails as the conflict it is.
     */
    place?: boolean;
  },
): Promise<HeldCallRun> {
  const tool = tools.get(call.tool);
  if (!tool) {
    return {
      ok: false,
      error: `${call.tool} is not a tool the curator has`,
      input: asked,
    };
  }
  /* 53b: a held import whose slug was taken since lands at e06's — 54a:
   * only when asked to (the person's choice, or the advanced setting). */
  const placed =
    ctx && place ? await placedImportInput(ctx, call, asked) : { input: asked };
  const input = placed.input;
  const timeout = AbortSignal.timeout(REVIEW_CALL_TIMEOUT_MS);
  const signal = job?.signal ? AbortSignal.any([job.signal, timeout]) : timeout;
  let result: unknown;
  try {
    result = await tool.run(input, {
      signal,
      ...(job ? { job: { ...job, signal } } : {}),
    });
  } catch (error) {
    result = {
      error: {
        message: error instanceof Error ? error.message : String(error),
      },
    };
  }
  const failure = errorMessage(result);
  if (failure) return { ok: false, error: failure, input };
  const summary = writeSummary(call.tool, input, result);
  return {
    ok: true,
    result,
    input,
    ...(summary ? { summary } : {}),
    ...(placed.renamedFrom ? { renamedFrom: placed.renamedFrom } : {}),
  };
}

/**
 * Save (Db1–Db3): apply the ticked held calls of run `id`'s conversation in
 * the order the model made them, skip the unticked, and record each
 * decision. A call already decided, or not a held call of this
 * conversation, is `validation`; a run still live is `job_live`. Answers
 * the review as it now stands.
 */
export async function applyReview(
  id: string,
  decisions: readonly ReviewDecisionInput[],
  {
    ctx,
    dir = jobsDirectory(),
    testing,
    renameTaken,
  }: {
    ctx: CurationContext;
    dir?: string;
    /** Tests only (Ee6): their loopback pages; the route never passes it. */
    testing?: { allowHosts: readonly string[] };
    /** 54a: as `curatorReview`'s; unset, the setting decides. */
    renameTaken?: boolean;
  },
): Promise<CuratorReview> {
  /* One Save at a time in this process: a double click cannot apply twice. */
  return withReviewLock("curator-review", async () => {
    const { id: runId, records } = await agentRecords(id, dir);
    const working = await conversationLive(dir, runId);
    if (working) {
      throw withJob(
        new JobLiveError(
          `Run ${working} is still working: review its changes once it has ended.`,
        ),
        working,
      );
    }
    const calls = heldCalls(records);
    const byId = new Map(calls.map((call) => [call.id, call]));
    const decided = await readDecisions(dir, calls);
    const renames = renameTaken ?? (await readRenameTakenSlugs());
    /* 54a: the slugs pending imports before `call` would take (the run's
     * reserved map: an earlier pick of the same slug). */
    const reservedBefore = (call: HeldCall) => {
      const reserved = new Map<string, { name: string }>();
      for (const other of calls) {
        if (other.id === call.id) break;
        if (decided.has(other.id)) continue;
        const wanted = importSlugOf(other, other.input);
        if (wanted && !reserved.has(wanted)) {
          reserved.set(wanted, { name: other.held.name ?? wanted });
        }
      }
      return reserved;
    };
    /* Every decision is checked — its narrowing too — before anything
     * runs (48b review): a refusal never leaves earlier writes unrecorded. */
    const asked = new Map<
      string,
      {
        decision: ReviewDecisionInput;
        input: unknown;
        /** Place a taken slug at apply (the choice, a retry, the setting). */
        place: boolean;
        /** 54a: the taken slug "Import as …" moved it from. */
        renamedFrom?: string;
      }
    >();
    for (const decision of decisions) {
      const call = byId.get(decision.call);
      if (!call) {
        throw new ValidationError(
          `${decision.call} is not a held change of this run.`,
        );
      }
      const before = decided.get(call.id);
      /* 53b: a held import that failed on a taken slug may be tried again,
       * through the same path, which now lands it at e06's slug. */
      const retrying =
        (decision.retry === true || decision.suffix === true) &&
        decision.apply &&
        before?.state === "failed" &&
        call.tool === "recipe_import" &&
        isSlugConflict(before.error);
      if (decision.retry === true && !retrying) {
        throw new ValidationError(
          `${heldPhrase({ name: call.tool, input: call.input }, call.held)} can be tried again only after an import failed on a taken slug.`,
        );
      }
      if ((before && !retrying) || asked.has(call.id)) {
        throw new ValidationError(
          `${heldPhrase({ name: call.tool, input: call.input }, call.held)} was already reviewed.`,
        );
      }
      if (
        (decision.add !== undefined || decision.remove !== undefined) &&
        call.tool !== "term_assign"
      ) {
        throw new ValidationError(
          "Only a tagging change can be narrowed (add, remove).",
        );
      }
      let input = call.input;
      let renamedFrom: string | undefined;
      if (decision.suffix === true && !retrying) {
        /* 54a: "Import as <slug>-<site>" on a pending card whose slug is
         * taken now — by your recipe, or an earlier pending pick. */
        const placed =
          decision.apply && call.tool === "recipe_import"
            ? await placedImportInput(
                ctx,
                call,
                call.input,
                reservedBefore(call),
              )
            : undefined;
        if (!placed?.slug) {
          throw new ValidationError(
            `${heldPhrase({ name: call.tool, input: call.input }, call.held)} can be imported under another slug only when its slug is taken.`,
          );
        }
        input = placed.input;
        renamedFrom = placed.renamedFrom;
      }
      if (decision.apply && (decision.add || decision.remove)) {
        const base = isObject(call.input) ? call.input : {};
        const next: Record<string, unknown> = { ...base };
        for (const key of ["add", "remove"] as const) {
          const list = decision[key];
          if (list === undefined) continue;
          const narrowed = narrowedList(call.input, key, list);
          if ("problem" in narrowed)
            throw new ValidationError(narrowed.problem);
          next[key] = narrowed.list;
        }
        input = next;
      }
      asked.set(call.id, {
        decision,
        input,
        place: renames || retrying || decision.suffix === true,
        ...(renamedFrom ? { renamedFrom } : {}),
      });
    }

    const tools = heldCallTools(ctx, testing);
    const by = ctx.author?.email;
    /* Each decision is recorded as soon as its call returns (48b review):
     * a Save cut short — an error, a restart — never leaves a write that
     * landed looking pending, to be applied again. */
    const record = (call: HeldCall, decision: HeldDecision) =>
      recordDecisions(dir, call.job, { [call.id]: decision });

    /* In the model's order (Db2), whatever order the Save listed them in. */
    for (const call of calls) {
      const entry = asked.get(call.id);
      if (!entry) continue;
      const { decision, input, place } = entry;
      const stamp = { at: Date.now(), ...(by ? { by } : {}) };
      if (!decision.apply) {
        await record(call, { state: "discarded", ...stamp });
        continue;
      }
      if (
        call.tool === "term_assign" &&
        isObject(input) &&
        strings(input.add).length === 0 &&
        strings(input.remove).length === 0
      ) {
        /* Every recipe unticked: nothing left to write. */
        await record(call, { state: "discarded", ...stamp });
        continue;
      }
      const ran = await runHeldCall(call, input, { tools, ctx, place });
      const renamedFrom = ran.ok
        ? (entry.renamedFrom ?? ran.renamedFrom)
        : undefined;
      const changed = ran.input !== call.input ? { input: ran.input } : {};
      if (!ran.ok) {
        await record(call, {
          state: "failed",
          ...stamp,
          ...changed,
          error: ran.error,
        });
        continue;
      }
      await record(call, {
        state: "applied",
        ...stamp,
        ...changed,
        ...(ran.summary ? { summary: ran.summary } : {}),
        ...(renamedFrom ? { renamedFrom } : {}),
      });
    }
    return curatorReview(runId, {
      dir,
      contentDirectory: ctx.contentDirectory,
      renameTaken: renames,
    });
  });
}

/** What the approvals of held writes in `records` wrote (Db1), for "What changed". */
export async function appliedSummaries(
  records: readonly TranscriptRecord[],
  dir: string,
) {
  const calls = heldCalls(records);
  if (calls.length === 0) return [];
  const decisions = await readDecisions(dir, calls);
  return calls.flatMap((call) => {
    const decision = decisions.get(call.id);
    return decision?.state === "applied" && decision.summary
      ? [decision.summary]
      : [];
  });
}
