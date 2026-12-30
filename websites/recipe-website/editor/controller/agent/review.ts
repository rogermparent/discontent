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
 *   decision's `suffix`, at the `slug` the card showed or refused); a plain
 *   Import of it fails as the conflict it is, before its page is fetched,
 *   and offers the same (`retrySlug`). Only Settings › Tools › Advanced's
 *   "Rename taken slugs automatically" renames one without asking (53b's
 *   Db13, `renameTaken`).
 * - **Two choices for one change** (56c): a replace ask holds "Replace X"
 *   (a `group_set_items` the plan's code built — the model's loop never has
 *   the tool, 54b) and "Save as a new plan" (a `group_create`), the second
 *   marked `alternativeTo` the first. A Save that would apply both, or one
 *   whose other is already applied, is refused before anything runs.
 * - **A new plan named before it is saved** (57c, Roger's 56 c02): a held
 *   `group_create`'s decision may carry `name` — trimmed, at most
 *   `PLAN_NAME_MAX`, blank keeping the suggestion — and the plan is saved
 *   under it at a slug of its own, found free at apply time
 *   (`freeGroupSlug`), so it never overwrites a group. The review says
 *   where it went (`savedAs`). `name` on any other call is refused.
 * - **Queued Imports** (62k, Roger 2026-12-07: "click Import on multiple
 *   recipes, queue them, and walk away"): an Import decided with `queue` is
 *   recorded `queued` and runs as its own import job in the machine-wide
 *   queue, its outcome recorded when the job ends; the review reads the
 *   card's state from the decision and the job (`readQueued`), and settles
 *   one whose editor stopped before it was recorded. A failed Import may be
 *   tried again (`retry`) whatever failed it.
 * - **Set-aside pages** (Roger, 2026-12-30): "Import it anyway" on a page the
 *   run left out as close to one of yours queues it the same way, with
 *   `siteName` for its site's name on the end of its name. Such a page was
 *   never held, so the review lists it apart (`close`), counted nowhere
 *   (`closeImports.ts`).
 */
import { withWriteLock } from "@discontent/cms/git/writeLock";
import { getRecipeBySlug } from "recipe-website-common/controller/data/read";
import { tagSlug } from "recipe-website-common/controller/tagSlug";
import { fold } from "recipe-website-common/util/fold";
import { createLocalBackend } from "../../cli/backend/local";
import { placeLinkedSlug } from "../curation/linkedImport";
import type { CurationContext } from "../curation/context";
import { listGroups } from "../curation/groups";
import { readShoppingItems } from "../curation/shopping";
import {
  CurationError,
  JobLiveError,
  NotFoundError,
  ValidationError,
  withJob,
} from "../curation/errors";
import type { JobContext } from "../jobs/context";
import { jobsDirectory } from "../jobs/location";
import {
  LIVE_STATUSES,
  listJobs,
  readJobMeta,
  settleOrphanedJob,
  type JobMeta,
} from "../jobs/store";
import { describeWaiting } from "../jobs/timeline";
import { curatorTestAllowance } from "../urlGuard";
import { requireJob } from "../jobs/views";
import { readRenameTakenSlugs } from "./takenSlugs";
import { freeGroupSlug } from "./intents/plan";
import { planItemKeys, sameItemKeys } from "./intents/planDiff";
import { tagMisses, writeSummary } from "./changes";
import { recipeNames } from "./conversation";
import {
  closeCalls,
  closeOffers,
  isCloseCallId,
  type CloseCall,
  type CloseOffer,
} from "./closeImports";
import {
  alternativePairs,
  heldCalls,
  supersedeGroups,
  heldPhrase,
  narrowedList,
  PLAN_NAME_MAX,
  savedPlan,
  type HeldAutoApproval,
  type HeldCall,
  type HeldDecision,
  type HeldState,
  planSavedFor,
  type SavedPlan,
} from "./held";
import {
  readDecisions,
  recordDecisions,
  updateDecisions,
  withReviewLock,
} from "./reviewStore";
import { noteTrackRecord } from "./trackRecord";
import { AGENT_TOOL_NAMES, curatorOnlyTools, recipeAgentTools } from "./tools";
import {
  historyOf,
  readTranscriptText,
  transcriptRecords,
  type TranscriptRecord,
} from "./transcript";
import type {
  AgentHeld,
  AgentTool,
  AgentWriteRecipe,
  AgentWriteSummary,
} from "./types";
import { withClaudeRun } from "../llm/agentContext";
import { editModels } from "../llm/askEdit";

/**
 * 58h (Dh2): the runs of `records` that ran on the Claude API, by job id
 * (their start records): a Save of their held imports never loads a local
 * model either.
 */
export function claudeRunsIn(
  records: readonly TranscriptRecord[],
): Set<string> {
  return new Set(
    records.flatMap((record) =>
      record.type === "start" && record.api === "anthropic" ? [record.job] : [],
    ),
  );
}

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
  /**
   * 54a: applied under another slug because the person chose it ("Import
   * as …", or a retry) — not renamed by the curator or the setting. With
   * `taken`, what held the slug then.
   */
  chosen?: true;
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
  /**
   * 57c: an applied `group_create` — the name and slug the plan was saved
   * under (the person's name, when they gave one before saving).
   */
  savedAs?: SavedPlan;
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
  /**
   * 58e2 review 2: a held plan a later follow-up planned again — the run
   * and call of its newer version ("Older version — planned again below").
   * It keeps its Save; a review saves one of the two.
   */
  supersededBy?: { job: string; call: string };
  /**
   * A shopping add of a plan that is itself still held: the plan's own call,
   * to save first ("Save the plan first"). Gone once that plan is saved.
   */
  waitsFor?: { call: string; name?: string };
  /**
   * 62k: the import job a queued Import runs as — while `queued`, and kept
   * once it has ended (`applied` / `failed`).
   */
  importJob?: string;
  /** 62k: a queued Import whose job is importing now, past its queue waits. */
  importing?: true;
  /**
   * 62k: what a queued Import's job waits for in the machine-wide queue:
   * "waiting for the GPU — next in line" (`describeWaiting`).
   */
  waitingFor?: string;
}

/**
 * A page the run set aside as close to one of yours, and what "Import it
 * anyway" does with it: where it would be saved while it can be imported
 * (`offer`), or the recipe of yours it already is (`existing`).
 */
export interface CuratorReviewClose {
  url: string;
  call: CuratorReviewCall;
  offer?: CloseOffer;
  existing?: { slug: string; name: string };
  /** The name it was sent to be saved under, with its site's on the end. */
  savedName?: string;
}

export interface CuratorReview {
  calls: CuratorReviewCall[];
  /** Set aside as close to yours: importable, but never waiting (`pending`). */
  close?: CuratorReviewClose[];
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
  /** 65e: the job list, read once by a caller reviewing many runs. */
  jobs?: readonly JobMeta[],
): Promise<string | undefined> {
  if (await isLive(dir, id)) return id;
  const agents = (jobs ?? (await listJobs(dir))).filter(
    (meta) => meta.kind === "agent",
  );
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

/**
 * 58e2 review 2: the held calls of later runs continuing run `runId` (its
 * follow-ups, and theirs) that are newer versions of a plan — read when the
 * review of an earlier run must know of them (its Save of a plan whose
 * newer version is saved is refused). Bounded: `LATER_RUNS_MAX` runs.
 */
async function laterVersions(
  dir: string,
  runId: string,
  known: ReadonlySet<string>,
  jobs?: readonly JobMeta[],
): Promise<HeldCall[]> {
  const metas = jobs ?? (await listJobs(dir).catch(() => []));
  const children = new Map<string, string[]>();
  for (const meta of metas) {
    if (meta.kind !== "agent") continue;
    const parent = (meta.spec as { continues?: unknown } | undefined)
      ?.continues;
    if (typeof parent !== "string") continue;
    children.set(parent, [...(children.get(parent) ?? []), meta.id]);
  }
  const out: HeldCall[] = [];
  const queue = [...(children.get(runId) ?? [])];
  const seen = new Set<string>();
  while (queue.length > 0 && seen.size < LATER_RUNS_MAX) {
    const id = queue.shift()!;
    if (seen.has(id)) continue;
    seen.add(id);
    queue.push(...(children.get(id) ?? []));
    const text = await readTranscriptText(dir, id).catch(() => undefined);
    if (!text) continue;
    for (const call of heldCalls(transcriptRecords(text))) {
      if (call.job !== id || known.has(call.id) || !call.held.supersedes) {
        continue;
      }
      out.push(call);
    }
  }
  return out;
}

/** How many later runs `laterVersions` reads, at most. */
const LATER_RUNS_MAX = 50;

/* ------------------------------------------------------------------ */
/* 62k: queued Imports                                                  */
/* ------------------------------------------------------------------ */

/**
 * The longest a queued Import may take from its click (62k), its queue
 * waits included — several queued behind one another on the GPU line or a
 * site's polite gap wait their turn. Past it the job is cancelled and the
 * card says Failed, with Retry.
 */
export const QUEUED_CALL_TIMEOUT_MS = 60 * 60_000;

/**
 * 62k: a queued Import with no job named yet, and not running in this
 * process, this long after its click: the editor stopped before it started.
 */
export const QUEUED_START_GRACE_MS = 60_000;

interface QueuedImportsGlobal {
  __discontentQueuedImports?: Map<string, Promise<void>>;
}

/** The queued Imports running in this process, by run and call. */
function queuedHere(): Map<string, Promise<void>> {
  const global = globalThis as QueuedImportsGlobal;
  return (global.__discontentQueuedImports ??= new Map());
}

function queuedKey(call: Pick<HeldCall, "id" | "job">): string {
  return `${call.job}:${call.id}`;
}

/**
 * 62k: once every queued Import running in this process has ended and its
 * outcome is recorded (tests; a CLI that must not exit before them).
 */
export async function queuedImportsSettled(): Promise<void> {
  const running = queuedHere();
  while (running.size > 0) {
    await Promise.allSettled([...running.values()]);
  }
}

/** How a queued Import's job stands, read from its meta (62k). */
interface QueuedStanding {
  importing?: true;
  waitingFor?: string;
}

/**
 * 62k: a queued Import whose job ended with nothing recorded — the editor
 * stopped while it ran (its job is interrupted), or before it started — as
 * the job's own outcome says: `done` is applied, anything else failed (with
 * Retry on the card). Applied keeps what the queued decision carries — the
 * input it ran with and where it was placed (`renamedFrom`, the person's
 * choice: review finding 5); failed drops the placement, as a Save's
 * failure records none.
 */
function endedQueued(
  call: Pick<HeldCall, "tool" | "input">,
  decision: HeldDecision,
  meta: JobMeta | undefined,
): HeldDecision {
  if (meta?.status === "done") {
    const summary = writeSummary(
      call.tool,
      decision.input ?? call.input,
      meta.result,
    );
    return {
      ...decision,
      state: "applied",
      ...(summary ? { summary } : {}),
    };
  }
  return failedQueued(
    decision,
    meta?.error
      ? `${meta.error.code}: ${meta.error.message}`
      : meta
        ? `interrupted: the editor stopped while this import ran (job ${meta.id})`
        : "interrupted: the editor stopped before this import started",
  );
}

/** 62k: a queued Import's decision, failed with `error` (Retry on the card). */
function failedQueued(decision: HeldDecision, error: string): HeldDecision {
  const {
    renamedFrom: _renamedFrom,
    chosen: _chosen,
    takenBy: _takenBy,
    ...rest
  } = decision;
  return { ...rest, state: "failed", error };
}

/**
 * R34's record of how much of the curator's work was kept, for a queued
 * Import that ended. A page the run set aside is none of it: the curator
 * never proposed it, so "Import it anyway" doesn't count as kept.
 */
async function noteOwnRecord(dir: string, call: HeldCall): Promise<void> {
  if (!isCloseCallId(call.id)) await noteTrackRecord(dir, [call]);
}

/**
 * 62k: read each queued Import's job — importing, or what it waits for —
 * and settle one that ended with nothing recorded (`endedQueued`), writing
 * it to its run's review file and into `decisions`. One still running in
 * this process, or whose job is live, stays queued.
 */
async function readQueued(
  dir: string,
  calls: readonly HeldCall[],
  decisions: Map<string, HeldDecision>,
  now = Date.now(),
): Promise<Map<string, QueuedStanding>> {
  const out = new Map<string, QueuedStanding>();
  for (const call of calls) {
    const decision = decisions.get(call.id);
    if (decision?.state !== "queued") continue;
    const here = queuedHere().has(queuedKey(call));
    let meta = decision.job
      ? await readJobMeta(dir, decision.job).catch(() => undefined)
      : undefined;
    if (meta && !here && LIVE_STATUSES.includes(meta.status)) {
      const read = meta;
      meta = await settleOrphanedJob(dir, read).then(
        (result) => result.meta,
        () => read,
      );
    }
    const live = meta !== undefined && LIVE_STATUSES.includes(meta.status);
    if (
      here ||
      live ||
      (!decision.job && now - decision.at < QUEUED_START_GRACE_MS)
    ) {
      out.set(call.id, {
        ...(live && meta?.status === "running" && !meta.waiting
          ? { importing: true as const }
          : {}),
        ...(live && meta?.waiting
          ? { waitingFor: describeWaiting(meta.waiting) }
          : {}),
      });
      continue;
    }
    const settled = endedQueued(call, decision, meta);
    const written = await updateDecisions(dir, call.job, (current) => {
      const standing = current[call.id];
      return standing?.state === "queued" && standing.job === decision.job
        ? { [call.id]: settled }
        : undefined;
    });
    if (written) await noteOwnRecord(dir, call);
    const latest =
      written?.[call.id] ?? (await readDecisions(dir, [call])).get(call.id);
    if (latest) decisions.set(call.id, latest);
  }
  return out;
}

/**
 * 62k: whether a decision leaves its call open — pending, or a queued
 * Import not landed yet (it holds its slug as a pending pick does).
 */
function stillOpen(decision: HeldDecision | undefined): boolean {
  return decision === undefined || decision.state === "queued";
}

/** How a call stands, from its decision (none: it waits). */
function standingOf(
  decision: HeldDecision | undefined,
): Pick<
  CuratorReviewCall,
  | "state"
  | "decidedAt"
  | "error"
  | "auto"
  | "commit"
  | "renamedFrom"
  | "chosen"
  | "taken"
  | "appliedSlug"
  | "importJob"
> {
  if (!decision) return { state: "pending" };
  const landed = decision.summary?.recipes?.[0]?.slug;
  return {
    state: decision.state,
    decidedAt: decision.at,
    ...(decision.error ? { error: decision.error } : {}),
    ...(decision.auto ? { auto: decision.auto } : {}),
    ...(decision.commit ? { commit: decision.commit } : {}),
    ...(decision.renamedFrom ? { renamedFrom: decision.renamedFrom } : {}),
    ...(decision.state === "applied" && decision.chosen
      ? {
          chosen: true as const,
          ...(decision.takenBy ? { taken: decision.takenBy } : {}),
        }
      : {}),
    ...(decision.state === "applied" && landed ? { appliedSlug: landed } : {}),
    ...(decision.job ? { importJob: decision.job } : {}),
  };
}

/** The slugs of the queued Imports among `calls`: about to be taken. */
function queuedSlugs(
  calls: readonly HeldCall[],
  decisions: ReadonlyMap<string, HeldDecision>,
): Map<string, { name: string }> {
  return new Map(
    calls.flatMap((call) => {
      const decision = decisions.get(call.id);
      const slug =
        decision?.state === "queued"
          ? importSlugOf(call, decision.input ?? call.input)
          : undefined;
      return slug ? [[slug, { name: call.held.name ?? slug }] as const] : [];
    }),
  );
}

/** The name a decision's import was sent with, when it was given one. */
function sentName(decision: HeldDecision | undefined): string | undefined {
  const name = isObject(decision?.input) ? decision.input.name : undefined;
  return typeof name === "string" ? name : undefined;
}

/** The conversation's set-aside pages, each as "Import it anyway" stands. */
async function closeRows(
  dir: string,
  records: readonly TranscriptRecord[],
  {
    contentDirectory,
    jobs,
    offers,
    queued,
  }: {
    contentDirectory: string;
    jobs?: readonly JobMeta[];
    offers: boolean;
    /** The held Imports still on their way, by slug. */
    queued: ReadonlyMap<string, { name: string }>;
  },
): Promise<CuratorReviewClose[]> {
  const { calls, decisions } = await closeCalls(dir, records, jobs);
  if (calls.length === 0) return [];
  const standing = await readQueued(dir, calls, decisions);
  const open = calls.filter((call) => {
    const state = decisions.get(call.id)?.state;
    return state === undefined || state === "failed";
  });
  const offered = offers
    ? await closeOffers(
        { contentDirectory },
        open,
        new Map([...queued, ...queuedSlugs(calls, decisions)]),
      )
    : new Map<string, never>();
  return calls.map((call) => {
    const decision = decisions.get(call.id);
    const offer = offered.get(call.id);
    const savedName = sentName(decision);
    return {
      url: call.page.url,
      call: {
        id: call.id,
        job: call.job,
        tool: call.tool,
        phrase: heldPhrase({ name: call.tool, input: call.input }, call.held),
        input: call.input,
        held: call.held,
        ...standingOf(decision),
        ...standing.get(call.id),
      },
      ...(offer ? ("existing" in offer ? offer : { offer }) : {}),
      ...(savedName ? { savedName } : {}),
    };
  });
}

/** The review of run `id`'s conversation: its held calls and how each stands. */
export async function curatorReview(
  id: string,
  {
    dir = jobsDirectory(),
    contentDirectory,
    renameTaken,
    jobs,
    offers = true,
  }: {
    dir?: string;
    contentDirectory: string;
    /**
     * `false`: a caller listing many conversations wants the set-aside pages'
     * offers (a read of the recipe index) only where a change still waits.
     */
    offers?: boolean;
    /**
     * 65e: every job's record, read once by a caller reviewing many
     * conversations (`curatorWaiting`); read here when unset.
     */
    jobs?: readonly JobMeta[];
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
  /* 62k: queued Imports as their jobs stand (one that ended unrecorded
   * is settled here). */
  const queued = await readQueued(dir, calls, decisions);
  const renames = renameTaken ?? (await readRenameTakenSlugs());
  /* 54a: each pending import placed against the content as it is now and
   * the slugs earlier pending imports would take (an earlier pick) — 62k:
   * or a queued one, not landed yet. */
  const placements = renames
    ? new Map<string, Placement>()
    : await pendingPlacements({ contentDirectory }, calls, (call) =>
        stillOpen(decisions.get(call.id)),
      );
  const names = recipeNames(records);
  /* 58e2 review 2: a plan planned again — here, or in a later run. */
  const later = calls.some(
    (call) => call.tool === "group_create" && !decisions.has(call.id),
  )
    ? await laterVersions(
        dir,
        runId,
        new Set(calls.map((call) => call.id)),
        jobs,
      )
    : [];
  const newer = new Map<string, { job: string; call: string }>();
  for (const call of [...calls, ...later]) {
    const older = call.held.supersedes;
    if (older) newer.set(older.call, { job: call.job, call: call.id });
  }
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
    /* 57c: a plan saved — or tried — under the person's name is said by
     * that name. */
    const saved = savedPlan(call, decision);
    const row: CuratorReviewCall = {
      id: call.id,
      job: call.job,
      tool: call.tool,
      phrase: heldPhrase(
        {
          name: call.tool,
          input:
            call.tool === "group_create" && isObject(decision?.input)
              ? decision.input
              : call.input,
        },
        call.held,
        names,
      ),
      input: call.input,
      held: call.held,
      ...standingOf(decision),
      ...(saved ? { savedAs: saved } : {}),
      ...(newer.has(call.id) ? { supersededBy: newer.get(call.id)! } : {}),
      ...(!decision &&
      call.held.afterPlan &&
      !planSavedFor(call, calls, decisions)
        ? {
            waitsFor: {
              call: call.held.afterPlan.call,
              ...(call.held.name ? { name: call.held.name } : {}),
            },
          }
        : {}),
      ...queued.get(call.id),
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
    /* 54a: taken now — yours, or an earlier pending pick's — is offered
     * "Import as <slug>-<site>", never renamed without asking. */
    const placed = placements.get(call.id)?.placed;
    if (!decision && placed?.slug && placed.taken) {
      row.taken = placed.taken;
      row.offerSlug = placed.slug;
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
  const pending = out.filter((call) => call.state === "pending").length;
  const close = await closeRows(dir, records, {
    contentDirectory,
    ...(jobs ? { jobs } : {}),
    offers: offers || pending > 0,
    queued: queuedSlugs(calls, decisions),
  });
  return {
    calls: out,
    ...(close.length > 0 ? { close } : {}),
    pending,
    live: (await conversationLive(dir, runId, jobs)) !== undefined,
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
  /**
   * 54a: with `suffix` or `retry`, the slug the person was shown (the row's
   * `offerSlug` / `retrySlug`). When the editor would now save it elsewhere
   * (that slug was taken since), the Save is refused (409 `slug_conflict`)
   * and nothing is written: read the review again for the new offer.
   */
  slug?: string;
  /**
   * 57c: a held `group_create` saved under this name (the card's name
   * field, pre-filled with the suggestion): trimmed, at most
   * `PLAN_NAME_MAX`; blank keeps the suggestion. Its slug follows the name,
   * free at apply time. Refused on any other call, and on a skip.
   */
  name?: string;
  /**
   * 62k: an Import queued rather than waited for — recorded `queued` and
   * started as its own import job in the machine-wide queue, its outcome
   * recorded when that job ends; the Save answers at once. Only on an
   * applied `recipe_import` (with `retry` / `suffix` too); refused on
   * anything else.
   */
  queue?: boolean;
  /**
   * "Import it anyway" on a page the run set aside (the review's `close`):
   * saved with its site's name on the end of its name (the offer's `named`),
   * or without (`plain`). Unset: with it only where the two would clash; on
   * a `retry`, as it was sent before. Refused on any other call. `slug` is
   * the address the card showed, as with `suffix`.
   */
  siteName?: boolean;
}

/**
 * 57c: the name a decision gives a new plan, checked — never trusting the
 * client — or `undefined` for none (or blank: the suggestion stands).
 */
function planNameOf(
  call: HeldCall,
  decision: ReviewDecisionInput,
): string | undefined {
  const given: unknown = decision.name;
  if (given === undefined) return undefined;
  const what = heldPhrase({ name: call.tool, input: call.input }, call.held);
  if (call.tool !== "group_create") {
    throw new ValidationError(
      `Only a new plan is named before it is saved; ${what} takes no name.`,
    );
  }
  if (typeof given !== "string") {
    throw new ValidationError("A plan's name is text.");
  }
  if (!decision.apply) {
    throw new ValidationError(`A name is given only when ${what} is saved.`);
  }
  /* Invisible format characters (zero-width, bidi) go; control
   * characters and runs of whitespace become one space. */
  const name = given
    .replace(/\p{Cf}+/gu, "")
    .replace(/\p{Cc}+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  /* Review 1: the bound is the person's — a held suggestion saved as it
   * is (one made before 57c capped it) is never refused for its length. */
  if (name !== heldPlanName(call) && name.length > PLAN_NAME_MAX) {
    throw new ValidationError(
      `Keep the plan's name to ${PLAN_NAME_MAX} characters or fewer.`,
    );
  }
  return name || undefined;
}

/** 57c: a held `group_create`'s suggested name, as held. */
function heldPlanName(call: Pick<HeldCall, "input">): string | undefined {
  const input = isObject(call.input) ? call.input : {};
  const group = isObject(input.group) ? input.group : {};
  return typeof group.name === "string" ? group.name : undefined;
}

/**
 * 57c (Dc6): a new plan never takes the name of a plan you have — two
 * plans of one name would make "my X plan" ambiguous (55c, and 56c's
 * "(new)"). Folded as the plan finders fold (case, accents). A listing
 * that can't be read refuses nothing: the slug check still never
 * overwrites a group.
 */
async function refuseTakenPlanName(
  ctx: CurationContext,
  name: string,
): Promise<void> {
  const wanted = fold(name.trim());
  for (let offset = 0; ;) {
    const page = await listGroups(ctx, { limit: 500, offset }).catch(
      () => undefined,
    );
    if (!page) return;
    const hit = page.groups.find(
      (group) => fold((group.name ?? "").trim()) === wanted,
    );
    if (hit) {
      throw new CurationError(
        "slug_conflict",
        `You already have a plan called “${hit.name}”; pick another name.`,
        { groups: [hit.slug] },
      );
    }
    if (!page.more || page.groups.length === 0) return;
    offset += page.groups.length;
  }
}

/**
 * 57c: a held `group_create`'s input under the name a person gave it — the
 * slug the name's own, free now (`freeGroupSlug`: never a group that
 * exists), the rest as held. The same name at the same slug: as held.
 */
export async function namedPlanInput(
  ctx: CurationContext,
  input: unknown,
  name: string,
): Promise<unknown> {
  if (!isObject(input) || !isObject(input.group)) return input;
  const slug = await freeGroupSlug({ ctx }, name);
  if (input.group.name === name && input.group.slug === slug) return input;
  return { ...input, group: { ...input.group, name, slug } };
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
 * With none, 68r's `curatorTestAllowance()`, as the run's toolsets take it:
 * this server's own origin under `TEST_MODE`, nothing otherwise.
 */
export function heldCallTools(
  ctx: CurationContext,
  testing:
    | { allowHosts: readonly string[]; allowPathPrefix?: string }
    | undefined = curatorTestAllowance(),
): Map<string, AgentTool> {
  const backend = createLocalBackend({ ...ctx, inProcess: true });
  return new Map(
    [
      ...recipeAgentTools(backend, {
        /* All 45: a `group_set_items` held before 54b took it out of the
         * loop still saves when a person approves it. */
        only: AGENT_TOOL_NAMES,
        ...(testing
          ? {
              guard: {
                allowHosts: [...testing.allowHosts],
                ...(testing.allowPathPrefix !== undefined
                  ? { allowPathPrefix: testing.allowPathPrefix }
                  : {}),
              },
            }
          : {}),
      }),
      /* A list replaced, or saved as a new one: held by the plan's code. */
      ...curatorOnlyTools(ctx),
    ].map((tool) => [tool.name, tool] as const),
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

/** 54a: one pending import's placement, and the slugs reserved before it. */
interface Placement {
  reserved: ReadonlyMap<string, { name: string }>;
  /** Placed against the content now and `reserved` (imports it holds only). */
  placed?: Awaited<ReturnType<typeof placedImportInput>>;
}

/**
 * 54a (review finding 5): one rule for the slugs earlier imports reserve,
 * for the review and for its Save alike. Walking the calls in the model's
 * order, an import that `holds` (pending; in a Save, not skipped by it) is
 * placed against the content as it is now and the slugs reserved before
 * it, and reserves its own slug unless that slug is taken (it is offered
 * another then, and holds none).
 */
async function pendingPlacements(
  ctx: CurationContext,
  calls: readonly HeldCall[],
  holds: (call: HeldCall) => boolean,
): Promise<Map<string, Placement>> {
  const reserved = new Map<string, { name: string }>();
  const out = new Map<string, Placement>();
  for (const call of calls) {
    const before = new Map(reserved);
    if (!holds(call) || call.tool !== "recipe_import") {
      out.set(call.id, { reserved: before });
      continue;
    }
    const placed = await placedImportInput(ctx, call, call.input, before);
    out.set(call.id, { reserved: before, placed });
    const wanted = importSlugOf(call, call.input);
    if (wanted && !(placed.slug && placed.taken) && !reserved.has(wanted)) {
      reserved.set(wanted, { name: call.held.name ?? wanted });
    }
  }
  return out;
}

/**
 * 54a (finding 3): the slug the person was shown is not where the call
 * would land now — another recipe took it since — so nothing is written
 * (409). Its own slug free again is not this: it lands there, unrenamed.
 */
function movedOffer(call: HeldCall, shown: string, now: string): CurationError {
  const what = heldPhrase({ name: call.tool, input: call.input }, call.held);
  return new CurationError(
    "slug_conflict",
    `${what} would now be saved as “${now}”, not “${shown}”: another recipe took “${shown}”. Nothing was written; review it again.`,
    { slug: shown },
  );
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
    onJob,
    timeoutMs,
  }: {
    tools: Map<string, AgentTool>;
    job?: JobContext;
    ctx?: CurationContext;
    /**
     * 54a: place a held import's slug again when another recipe took it
     * (`<slug>-<site>`): Settings' "Rename taken slugs automatically" is on.
     * Off: the import runs as given (a person's "Import as …" is placed by
     * `applyReview` before it runs, at the slug the card showed), and a
     * taken slug fails as the conflict it is.
     */
    place?: boolean;
    /**
     * 62k: told the id of the import job it starts (a queued Import), with
     * the input it runs with and the slug it was moved from (placed).
     */
    onJob?: (
      job: string,
      placed: { input: unknown; renamedFrom?: string },
    ) => void;
    /** 62k: its bound; `REVIEW_CALL_TIMEOUT_MS` unless given. */
    timeoutMs?: number;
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
  const timeout = AbortSignal.timeout(timeoutMs ?? REVIEW_CALL_TIMEOUT_MS);
  const signal = job?.signal ? AbortSignal.any([job.signal, timeout]) : timeout;
  let result: unknown;
  try {
    result = await tool.run(input, {
      signal,
      ...(job ? { job: { ...job, signal } } : {}),
      ...(onJob ? { onJob: (id: string) => onJob(id, placed) } : {}),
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
 * 56c review 1: why a held Replace (`group_set_items` stamped with
 * `expectItems`) must not run — the plan's items differ from those it was
 * held against, or the plan can't be read — or `undefined` to run it.
 */
export async function replacedPlanChanged(
  call: Pick<HeldCall, "tool" | "held">,
  input: unknown,
  tools: Map<string, AgentTool>,
): Promise<string | undefined> {
  const expected = call.held.expectItems;
  if (call.tool !== "group_set_items" || !expected) return undefined;
  const slug = isObject(input) ? input.group : undefined;
  const read = tools.get("group_get");
  if (typeof slug !== "string" || !read) {
    return "The plan to replace could not be read again, so nothing was written; ask again.";
  }
  let result: unknown;
  try {
    result = await read.run(
      { slug },
      { signal: AbortSignal.timeout(REVIEW_CALL_TIMEOUT_MS) },
    );
  } catch (error) {
    result = {
      error: {
        message: error instanceof Error ? error.message : String(error),
      },
    };
  }
  const failure = errorMessage(result);
  if (failure) {
    return `The plan ${slug} could not be read again (${failure}), so nothing was written; ask again.`;
  }
  const items = isObject(result) ? result.items : undefined;
  const now = planItemKeys(items);
  if (sameItemKeys(now, expected)) return undefined;
  const names = Array.isArray(items)
    ? items.flatMap((each): string[] => {
        if (!isObject(each)) return [];
        const slugOf =
          typeof each.group === "string" ? each.group : each.recipe;
        if (typeof slugOf !== "string") return [];
        return [
          typeof each.name === "string" && each.name ? each.name : slugOf,
        ];
      })
    : [];
  const shown =
    names.length === 0
      ? "no dishes"
      : names.length > 8
        ? `${names.slice(0, 8).join(", ")} and ${names.length - 8} more`
        : names.join(", ");
  return `The plan changed since this run (now: ${shown}), so nothing was written; ask again.`;
}

/**
 * 65i2: why a held ready update (`recipe_update` stamped with
 * `expectRecipe`) must not run — its recipe changed since the run, or is
 * gone — or `undefined` to run it (the 56c rule, for a recipe).
 */
export async function readyChanged(
  ctx: CurationContext,
  call: Pick<HeldCall, "tool" | "held">,
  input: unknown,
): Promise<string | undefined> {
  const expected = call.held.expectRecipe;
  if (call.tool !== "recipe_update" || !expected) return undefined;
  const slug = isObject(input) ? input.slug : undefined;
  if (typeof slug !== "string") {
    return "The recipe to update could not be read again, so nothing was written; ask again.";
  }
  const { readyRecipeChanged } = await import("./readyStamp");
  return readyRecipeChanged(ctx, slug, expected);
}

/**
 * The decision an applied call's run records: `failed` with its error, or
 * `applied` with what it wrote — and, for an import placed elsewhere, the
 * slug it was held at (54a: `chosen`, with what held it, when the person
 * picked the other slug).
 */
function ranDecision(
  call: Pick<HeldCall, "input">,
  entry: { renamedFrom?: string; takenBy?: TakenSlug },
  ran: HeldCallRun,
  stamp: { at: number; by?: string },
): HeldDecision {
  const changed = ran.input !== call.input ? { input: ran.input } : {};
  if (!ran.ok) {
    return { state: "failed", ...stamp, ...changed, error: ran.error };
  }
  const renamedFrom = entry.renamedFrom ?? ran.renamedFrom;
  return {
    state: "applied",
    ...stamp,
    ...changed,
    ...(ran.summary ? { summary: ran.summary } : {}),
    ...(renamedFrom ? { renamedFrom } : {}),
    /* 54a: the person chose the other slug (finding 4's words). */
    ...(entry.renamedFrom ? { chosen: true as const } : {}),
    ...(entry.renamedFrom && entry.takenBy ? { takenBy: entry.takenBy } : {}),
  };
}

/**
 * 62k (review finding 5): the recipe already imported from a held
 * single-page import's URL (`recipeBySource`, by `sourceUrlKey`), as a
 * write summary's row — or nothing: a batch, a paste, no recipe index.
 */
async function importedFrom(
  ctx: CurationContext,
  call: Pick<HeldCall, "tool" | "held">,
  input: unknown,
): Promise<AgentWriteRecipe | undefined> {
  if (call.tool !== "recipe_import" || !isObject(input)) return undefined;
  const url = input.url;
  if (typeof url !== "string" || input.pick !== undefined) return undefined;
  if (input.all !== undefined || (call.held.recipes?.length ?? 0) > 1) {
    return undefined;
  }
  const { recipeBySource } = await import("../curation/importList");
  const found = await recipeBySource(ctx, url).catch(() => undefined);
  return found
    ? {
        slug: found.slug,
        ...(found.recipe.name ? { name: found.recipe.name } : {}),
        change: "imported",
      }
    : undefined;
}

/**
 * 62k: run a queued Import in the background — its own import job, which
 * waits in the machine-wide queue (the GPU line, a site's polite gap) as
 * any import does — and record its outcome (`finish`) when it ends, with
 * the job's id, named to the decision as soon as the job exists. Nothing
 * here waits for it: the person may leave the page, and the review reads
 * the card's state from the decision and the job.
 */
function startQueuedImport(
  call: HeldCall,
  input: unknown,
  {
    dir,
    tools,
    ctx,
    place,
    claude,
    finish,
    background,
    revalidate,
  }: {
    dir: string;
    tools: Map<string, AgentTool>;
    ctx: CurationContext;
    place: boolean;
    /** 58h (Dh2): a Claude run's import reads with Claude, or with none. */
    claude: boolean;
    finish: (ran: HeldCallRun) => HeldDecision;
    /** 67r: handed the job's outcome (`applyReview`'s). */
    background?: (done: Promise<unknown>) => void;
    /** 67r: called as the import lands (`applyReview`'s). */
    revalidate?: () => Promise<void> | void;
  },
): void {
  const key = queuedKey(call);
  /* The job named as soon as it exists — and, when the setting placed a
   * taken slug elsewhere (53b), the input it runs with and where it was
   * held, so a job settled after a restart keeps them (review finding 5). */
  const onJob = (
    job: string,
    placed: { input: unknown; renamedFrom?: string },
  ) => {
    void updateDecisions(dir, call.job, (current) => {
      const standing = current[call.id];
      return standing?.state === "queued" && !standing.job
        ? {
            [call.id]: {
              ...standing,
              job,
              ...(placed.renamedFrom
                ? {
                    input: placed.input,
                    renamedFrom: standing.renamedFrom ?? placed.renamedFrom,
                  }
                : {}),
            },
          }
        : undefined;
    }).catch(() => undefined);
  };
  const running = () =>
    runHeldCall(call, input, {
      tools,
      ctx,
      place,
      onJob,
      timeoutMs: QUEUED_CALL_TIMEOUT_MS,
    });
  const work = (async () => {
    const ran = claude
      ? await withClaudeRun(editModels().claude, running)
      : await running();
    const decision = finish(ran);
    await updateDecisions(dir, call.job, (current) => {
      const standing = current[call.id];
      if (standing?.state !== "queued") return undefined;
      return {
        [call.id]: {
          ...decision,
          ...(standing.job ? { job: standing.job } : {}),
        },
      };
    });
    await noteOwnRecord(dir, call);
    /* 67r: this import's pages, now — not when the last of the Save's
     * queued imports ends (`after()` flushes once, for all of them). */
    if (decision.state === "applied") {
      /* Best effort: the import landed and is recorded either way. */
      await Promise.resolve()
        .then(revalidate)
        .catch(() => undefined);
    }
  })()
    .catch(async (error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      console.warn(
        `[review ${call.job}] a queued import (${call.id}) could not record its outcome: ${message}`,
      );
      /* Review finding 3: thrown before its job was named (placement, the
       * model's setup, a write): failed with the real error, not left for
       * the start grace to call a restart. A named job is settled from its
       * meta on the next read instead. */
      await updateDecisions(dir, call.job, (current) => {
        const standing = current[call.id];
        return standing?.state === "queued" && !standing.job
          ? { [call.id]: failedQueued(standing, message) }
          : undefined;
      }).catch(() => undefined);
    })
    .finally(() => {
      queuedHere().delete(key);
    });
  queuedHere().set(key, work);
  /* 67r: the route keeps the job's revalidation alive (`after()`), or the
   * tags its write queues are dropped once the Save has answered (37-T26). */
  background?.(work);
}

/** One "Import it anyway", checked and placed, ready to run. */
interface CloseAsk {
  call: CloseCall;
  input: unknown;
  queue: boolean;
  /** Its page is already this recipe: nothing to import. */
  existing?: { slug: string; name: string };
  /** The address its name makes, when a recipe of yours holds it. */
  renamedFrom?: string;
  takenBy?: TakenSlug;
}

/**
 * The set-aside pages a Save imports, each checked and placed before
 * anything runs, as the held calls are: one not of this conversation, on
 * its way or imported already is refused, and so is one that would land
 * elsewhere than its card showed.
 */
async function readCloseAsks(
  ctx: CurationContext,
  dir: string,
  records: readonly TranscriptRecord[],
  asks: readonly ReviewDecisionInput[],
): Promise<CloseAsk[]> {
  if (asks.length === 0) return [];
  const { calls, decisions } = await closeCalls(dir, records);
  await readQueued(dir, calls, decisions);
  const held = heldCalls(records);
  const reserved = new Map([
    ...queuedSlugs(held, await readDecisions(dir, held)),
    ...queuedSlugs(calls, decisions),
  ]);
  const out: CloseAsk[] = [];
  for (const ask of asks) {
    const call = calls.find((each) => each.id === ask.call);
    if (!call) {
      throw new ValidationError(
        `${ask.call} is not a page this run set aside.`,
      );
    }
    const before = decisions.get(call.id);
    const what = heldPhrase({ name: call.tool, input: call.input }, call.held);
    if (
      !ask.apply ||
      [ask.add, ask.remove, ask.suffix, ask.name].some(
        (value) => value !== undefined,
      )
    ) {
      throw new ValidationError(
        `${what} was set aside, not held: it can only be imported, with its site's name or without.`,
      );
    }
    if (out.some((each) => each.call.id === call.id)) {
      throw new ValidationError(`${what} is asked for twice.`);
    }
    if (before && before.state !== "failed") {
      throw new ValidationError(
        before.state === "queued"
          ? `${what} is already queued.`
          : `${what} is already imported.`,
      );
    }
    const offer = (await closeOffers(ctx, [call], reserved)).get(call.id)!;
    const queue = ask.queue === true;
    if ("existing" in offer) {
      out.push({ call, input: call.input, queue, existing: offer.existing });
      continue;
    }
    const withSite =
      ask.siteName ?? (before ? sentName(before) !== undefined : offer.clash);
    const place = withSite ? offer.named : offer.plain;
    if (ask.slug && ask.slug !== place.slug) {
      throw movedOffer(call, ask.slug, place.slug);
    }
    const { taken } = offer.plain;
    out.push({
      call,
      queue,
      input: {
        ...(call.input as Record<string, unknown>),
        slug: place.slug,
        ...(withSite ? { name: place.name } : {}),
      },
      ...(!withSite && taken
        ? { renamedFrom: taken.slug, takenBy: taken }
        : {}),
    });
    reserved.set(place.slug, { name: place.name });
  }
  return out;
}

/** Whether a plan has lines on the list a held add is for. */
async function planOnList(
  ctx: CurationContext,
  plan: string,
  input: unknown,
): Promise<boolean> {
  const list = isObject(input) ? input.list : undefined;
  const items = await readShoppingItems(
    typeof list === "string" ? { ...ctx, shoppingList: list } : ctx,
  );
  return items.some((item) => item.via?.[0] === plan);
}

/**
 * Save (Db1–Db3): apply the ticked held calls of run `id`'s conversation in
 * the order the model made them, skip the unticked, and record each
 * decision. A call already decided, or not a held call of this
 * conversation, is `validation`; a run still live is `job_live`. Answers
 * the review as it now stands. 62k: an Import with `queue` is recorded
 * `queued` and started as its own job (`startQueuedImport`) — the Save
 * answers without waiting for it, and a second Import of it is refused
 * ("already queued") until it has ended.
 */
export async function applyReview(
  id: string,
  every: readonly ReviewDecisionInput[],
  {
    ctx,
    dir = jobsDirectory(),
    testing,
    renameTaken,
    background,
    revalidate,
  }: {
    ctx: CurationContext;
    dir?: string;
    /** Tests only (Ee6): their loopback pages; the route never passes it. */
    testing?: { allowHosts: readonly string[] };
    /** 54a: as `curatorReview`'s; unset, the setting decides. */
    renameTaken?: boolean;
    /**
     * 67r: handed each queued Import's outcome, as `startAgentRun`'s
     * `background` is a run's: the route passes `after()`, so the tags the
     * import's write queues are executed when it ends (37-T26) rather than
     * dropped with the request that answered "queued".
     */
    background?: (done: Promise<unknown>) => void;
    /**
     * 67r: called as each queued Import lands, in a request context of its
     * own (the route's loopback refresh, `refreshEditor`): `after()` runs
     * the request's revalidations once, when the **last** of its callbacks
     * settles, so six queued imports would reach the cached pages only
     * after the sixth — and none at all after a restart. `background`
     * stays the backstop.
     */
    revalidate?: () => Promise<void> | void;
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
    const closeAsks = await readCloseAsks(
      ctx,
      dir,
      records,
      every.filter((decision) => isCloseCallId(decision.call)),
    );
    const decisions = every.filter((decision) => !isCloseCallId(decision.call));
    const decided = await readDecisions(dir, calls);
    /* 62k: a queued Import that ended unrecorded is settled first (failed,
     * it may be tried again). */
    await readQueued(dir, calls, decided);
    const renames = renameTaken ?? (await readRenameTakenSlugs());
    /* 54a: the placements behind a choice of slug ("Import as …"), read
     * only when one is asked for. `shown`: as the review shows them (every
     * pending import holds its slug). `saved`: as this Save leaves them —
     * an earlier pick it skips holds nothing (finding 5). */
    const choosing = decisions.some(
      (decision) => decision.suffix === true || decision.retry === true,
    );
    const asks = new Map(
      decisions.map((decision) => [decision.call, decision]),
    );
    const shown = choosing
      ? await pendingPlacements(ctx, calls, (call) =>
          stillOpen(decided.get(call.id)),
        )
      : new Map<string, Placement>();
    const saved = choosing
      ? await pendingPlacements(
          ctx,
          calls,
          (call) =>
            stillOpen(decided.get(call.id)) &&
            asks.get(call.id)?.apply !== false,
        )
      : new Map<string, Placement>();
    /* Every decision is checked — its narrowing too — before anything
     * runs (48b review): a refusal never leaves earlier writes unrecorded. */
    const asked = new Map<
      string,
      {
        decision: ReviewDecisionInput;
        input: unknown;
        /** Place a taken slug at apply (the setting; a choice is placed here). */
        place: boolean;
        /** 54a: the taken slug "Import as …" moved it from. */
        renamedFrom?: string;
        /** 54a: what held it, when the person chose the other slug. */
        takenBy?: TakenSlug;
        /** 57c: the name a new plan is saved under (checked). */
        name?: string;
        /** 62k: queued, not waited for. */
        queue: boolean;
        /** 62k: a failed import tried again (`retry`, or "Import as …"). */
        retried: boolean;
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
      const what = heldPhrase(
        { name: call.tool, input: call.input },
        call.held,
      );
      /* 53b: a held import that failed on a taken slug may be tried again,
       * through the same path, which now lands it at e06's slug. 62k: so
       * may one that failed any other way (`retry`), as it was held. */
      const failedImport =
        decision.apply &&
        before?.state === "failed" &&
        call.tool === "recipe_import";
      const conflict = failedImport && isSlugConflict(before?.error);
      const retrying =
        failedImport &&
        (decision.retry === true || (decision.suffix === true && conflict));
      if (decision.retry === true && !retrying) {
        throw new ValidationError(
          `${what} can be tried again only after its import failed.`,
        );
      }
      if (before?.state === "queued" || asked.has(call.id)) {
        throw new ValidationError(
          before?.state === "queued"
            ? `${what} is already queued.`
            : `${what} was already reviewed.`,
        );
      }
      if (before && !retrying) {
        throw new ValidationError(`${what} was already reviewed.`);
      }
      /* 62k: only an Import is queued. */
      if (
        decision.queue === true &&
        (!decision.apply || call.tool !== "recipe_import")
      ) {
        throw new ValidationError(
          `Only an import is queued; ${what} is ${decision.apply ? "not one" : "skipped"}.`,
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
      if (decision.siteName !== undefined) {
        throw new ValidationError(
          "A site's name is added only to a page set aside as close to yours (“Import it anyway”).",
        );
      }
      if (
        decision.slug !== undefined &&
        decision.suffix !== true &&
        decision.retry !== true
      ) {
        throw new ValidationError(
          "A slug is chosen only with suffix or retry (“Import as …”).",
        );
      }
      /* 57c: checked before anything runs, like every other choice — a
       * name sent (blank: the suggestion's) that another plan has is 409. */
      const name = planNameOf(call, decision);
      if (decision.name !== undefined) {
        const named = name ?? heldPlanName(call);
        if (named) await refuseTakenPlanName(ctx, named);
      }
      let input = call.input;
      let renamedFrom: string | undefined;
      let takenBy: TakenSlug | undefined;
      if (decision.suffix === true && !retrying) {
        /* 54a: "Import as <slug>-<site>" on a pending card whose slug is
         * taken now — by your recipe, or an earlier pending pick. */
        const offered =
          decision.apply && call.tool === "recipe_import"
            ? shown.get(call.id)?.placed
            : undefined;
        if (!offered?.slug) {
          throw new ValidationError(
            `${heldPhrase({ name: call.tool, input: call.input }, call.held)} can be imported under another slug only when its slug is taken.`,
          );
        }
        /* As this Save leaves the others: an earlier pick it skips frees
         * the slug, which is then the call's own again (finding 5). */
        const now = saved.get(call.id)?.placed;
        if (now?.slug && decision.slug && now.slug !== decision.slug) {
          throw movedOffer(call, decision.slug, now.slug);
        }
        if (now?.slug) {
          input = now.input;
          renamedFrom = now.renamedFrom;
          takenBy = now.taken;
        }
      }
      if (retrying && conflict) {
        /* 53b's retry, placed here (54a, finding 3): the slug written is
         * the one the card showed (`retrySlug`), or the Save is refused.
         * 62k: another failure's is tried as held — a slug taken since
         * fails as the conflict, with its offer, never renamed unasked. */
        const now = await placedImportInput(ctx, call, call.input);
        if (now.slug && decision.slug && now.slug !== decision.slug) {
          throw movedOffer(call, decision.slug, now.slug);
        }
        input = now.input;
        renamedFrom = now.renamedFrom;
        takenBy = now.taken;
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
        /* A choice is placed above; only the setting re-places at apply. */
        place: renames,
        ...(renamedFrom ? { renamedFrom } : {}),
        ...(renamedFrom && takenBy ? { takenBy } : {}),
        ...(name ? { name } : {}),
        queue: decision.queue === true,
        retried: retrying,
      });
    }

    /* 56c: two held choices — "Replace X" or "Save as a new plan" — save
     * one at most, in this Save or across Saves; nothing runs otherwise. */
    const pairs = alternativePairs(calls);
    for (const decision of decisions) {
      const other = pairs.get(decision.call);
      if (!decision.apply || !other) continue;
      if (
        asks.get(other)?.apply === true ||
        decided.get(other)?.state === "applied"
      ) {
        const call = byId.get(decision.call)!;
        const pair = byId.get(other)!;
        throw new ValidationError(
          `${heldPhrase({ name: call.tool, input: call.input }, call.held)} and ${heldPhrase({ name: pair.tool, input: pair.input }, pair.held)} are two choices for one change: save one of them, not both.`,
        );
      }
    }

    /* 58e2 review 2: two versions of one plan (a follow-up planned it
     * again) — here, or one in a later run — save one at most, in this
     * Save or across Saves; nothing runs otherwise. */
    if (
      decisions.some(
        (decision) =>
          decision.apply && byId.get(decision.call)?.tool === "group_create",
      )
    ) {
      const later = await laterVersions(
        dir,
        runId,
        new Set(calls.map((call) => call.id)),
      );
      const all = [...calls, ...later];
      const laterDecided =
        later.length > 0
          ? await readDecisions(dir, later)
          : new Map<string, HeldDecision>();
      const versions = supersedeGroups(all);
      for (const decision of decisions) {
        const others = versions.get(decision.call);
        if (!decision.apply || !others) continue;
        const savedOne = others.find(
          (other) =>
            asks.get(other)?.apply === true ||
            decided.get(other)?.state === "applied" ||
            laterDecided.get(other)?.state === "applied",
        );
        if (!savedOne) continue;
        const call = byId.get(decision.call)!;
        const other = all.find((each) => each.id === savedOne)!;
        throw new ValidationError(
          `${heldPhrase({ name: call.tool, input: call.input }, call.held)} and ${heldPhrase({ name: other.tool, input: other.input }, other.held)} are two versions of one plan (a follow-up planned it again): save one of them, not both.`,
        );
      }
    }

    /* A shopping add of a plan still held saves only once that plan has:
     * in this Save (it is applied first, in order) or an earlier one. */
    for (const decision of decisions) {
      const call = byId.get(decision.call)!;
      const plan = call.held.afterPlan?.call;
      if (!decision.apply || !plan) continue;
      const versions = [plan, ...(supersedeGroups(calls).get(plan) ?? [])];
      if (
        !versions.some((id) => asks.get(id)?.apply === true) &&
        !planSavedFor(call, calls, decided)
      ) {
        throw new ValidationError(
          `Save the plan${call.held.name ? ` “${call.held.name}”` : ""} first: it can go on the shopping list once it is saved.`,
        );
      }
    }

    const tools = heldCallTools(ctx, testing);
    const claudeRuns = claudeRunsIn(records);
    const by = ctx.author?.email;
    /* Each decision is recorded as soon as its call returns (48b review):
     * a Save cut short — an error, a restart — never leaves a write that
     * landed looking pending, to be applied again. */
    const record = (call: HeldCall, decision: HeldDecision) => {
      /* What this Save decided so far, for a call that waits on another. */
      decided.set(call.id, decision);
      return recordDecisions(dir, call.job, { [call.id]: decision });
    };

    /* In the model's order (Db2), whatever order the Save listed them in. */
    for (const call of calls) {
      const entry = asked.get(call.id);
      if (!entry) continue;
      const { decision, place } = entry;
      /* 57c: the slug follows the name, found free now — after any plan
       * this Save made before it — so it never overwrites a group. */
      let input = entry.name
        ? await namedPlanInput(ctx, entry.input, entry.name)
        : entry.input;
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
      if (call.held.afterPlan) {
        /* The plan's own address, as it was saved (a name given to it moved
         * it); a plan that failed to save leaves nothing to add. */
        const saved = planSavedFor(call, calls, decided);
        if (!saved) {
          await record(call, {
            state: "failed",
            ...stamp,
            error:
              "The plan was not saved, so nothing went on the shopping list. Save it, then add it from its page.",
          });
          continue;
        }
        input = { ...(isObject(input) ? input : {}), group: saved.slug };
        /* It may have gone on from the plan's own page, or a follow-up's
         * card, since the run looked: a second add doubles every line. */
        if (await planOnList(ctx, saved.slug, input)) {
          await record(call, {
            state: "failed",
            ...stamp,
            error:
              "This plan is already on that list, so nothing was added twice.",
          });
          continue;
        }
      }
      if (entry.retried) {
        /* 62k (review finding 5): an import tried again whose page is
         * already a recipe — its job wrote it, then the editor stopped
         * before the outcome was recorded — is that recipe, never a second
         * copy at another slug. */
        const landed = await importedFrom(ctx, call, input);
        if (landed) {
          await record(call, {
            state: "applied",
            ...stamp,
            ...(input !== call.input ? { input } : {}),
            summary: { commits: 0, recipes: [landed] },
          });
          continue;
        }
      }
      if (!place && !entry.renamedFrom && call.tool === "recipe_import") {
        /* 54a (finding 2): a plain Import of a slug another recipe holds
         * now fails as the conflict before the page is fetched or a model
         * reads it — the tool would fail the same way, only later. */
        const placed = await placedImportInput(ctx, call, input);
        if (placed.taken) {
          await record(call, {
            state: "failed",
            ...stamp,
            error: `slug_conflict: Content with slug "${placed.taken.slug}" already exists`,
          });
          continue;
        }
      }
      /* 56c review 1: Replace was held against the plan as it stood; a
       * plan changed since (an item added, taken off, moved) is not
       * overwritten — the call fails and nothing is written. 65i2: so is a
       * ready update of a recipe changed since. Both are checked and run
       * under the content's write lock (re-entrant: the tool's own write
       * takes it again), so no write lands between the check and the
       * write. */
      const guarded =
        (call.tool === "group_set_items" && !!call.held.expectItems) ||
        (call.tool === "recipe_update" && !!call.held.expectRecipe);
      /* 58h (Dh2): a Claude run's import reads with Claude, or with none. */
      const claude = claudeRuns.has(call.job);
      if (guarded) {
        const checked = await withWriteLock(
          ctx.contentDirectory,
          `curator: ${call.tool} ${call.id}`,
          async () => {
            const stale =
              (await replacedPlanChanged(call, input, tools)) ??
              (await readyChanged(ctx, call, input));
            if (stale) return { stale };
            return {
              ran: await runHeldCall(call, input, { tools, ctx, place }),
            };
          },
        );
        if ("stale" in checked) {
          await record(call, {
            state: "failed",
            ...stamp,
            error: checked.stale,
          });
        } else {
          await record(call, ranDecision(call, entry, checked.ran, stamp));
        }
        continue;
      }
      if (entry.queue) {
        /* 62k: recorded queued, then started as its own import job; its
         * outcome is recorded when that job ends. */
        await record(call, {
          state: "queued",
          ...stamp,
          ...(input !== call.input ? { input } : {}),
          /* The person's "Import as …", kept should the job be settled
           * after a restart (review finding 5). */
          ...(entry.renamedFrom
            ? {
                renamedFrom: entry.renamedFrom,
                chosen: true as const,
                ...(entry.takenBy ? { takenBy: entry.takenBy } : {}),
              }
            : {}),
        });
        startQueuedImport(call, input, {
          dir,
          tools,
          ctx,
          place,
          claude,
          finish: (ran) => ranDecision(call, entry, ran, stamp),
          background,
          revalidate,
        });
        continue;
      }
      const running = () => runHeldCall(call, input, { tools, ctx, place });
      const ran = claude
        ? await withClaudeRun(editModels().claude, running)
        : await running();
      await record(call, ranDecision(call, entry, ran, stamp));
    }
    for (const each of closeAsks) {
      const { call, input, existing, renamedFrom, takenBy, queue } = each;
      const stamp = { at: Date.now(), ...(by ? { by } : {}) };
      if (existing) {
        /* Its page is one of your recipes by now: that one, not a second. */
        await record(call, {
          state: "applied",
          ...stamp,
          summary: {
            commits: 0,
            recipes: [{ ...existing, change: "imported" }],
          },
        });
        continue;
      }
      const entry = {
        ...(renamedFrom ? { renamedFrom } : {}),
        ...(takenBy ? { takenBy } : {}),
      };
      const claude = claudeRuns.has(call.job);
      const finish = (ran: HeldCallRun) => ranDecision(call, entry, ran, stamp);
      if (queue) {
        await record(call, {
          state: "queued",
          ...stamp,
          input,
          ...entry,
          ...(renamedFrom ? { chosen: true as const } : {}),
        });
        startQueuedImport(call, input, {
          dir,
          tools,
          ctx,
          place: false,
          claude,
          finish,
          background,
          revalidate,
        });
        continue;
      }
      const running = () => runHeldCall(call, input, { tools, ctx });
      await record(
        call,
        finish(
          claude
            ? await withClaudeRun(editModels().claude, running)
            : await running(),
        ),
      );
    }
    /* R34: how much of the curator's work was kept. */
    await noteTrackRecord(dir, calls);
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
  const held = heldCalls(records);
  const close = await closeCalls(dir, records);
  const calls = [...held, ...close.calls];
  if (calls.length === 0) return [];
  const decisions = new Map([
    ...(await readDecisions(dir, held)),
    ...close.decisions,
  ]);
  return calls.flatMap((call) => {
    const decision = decisions.get(call.id);
    return decision?.state === "applied" && decision.summary
      ? [decision.summary]
      : [];
  });
}
