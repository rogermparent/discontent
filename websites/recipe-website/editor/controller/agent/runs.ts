/**
 * Agent runs as their surfaces see them (epic 44, 44c): `POST /api/agent`
 * and `GET /api/agent/<id>`, `recipes agent`, and 44d's curator page.
 *
 * - `startAgentRun` starts a run, or a follow-up of one (`runId`): the run
 *   must be an agent job that has ended — a continue while it (or another
 *   follow-up of it) is live is `job_live` (409), naming the live one —
 *   and must have a transcript no longer than `AGENT_TRANSCRIPT_MAX_BYTES`,
 *   recorded against this content directory. The check and the start are
 *   one step (44c review): in this process a set of runs being continued,
 *   across processes (the CLI beside the editor) a lock file per run
 *   (epic 37's `fileLock`), so two follow-ups of one run never both start.
 *   Answers at once with the new job's id; the work goes on in this
 *   process.
 * - `getAgentRunView` is `/api/jobs/<id>`'s view (the record, the step log
 *   from `from`) plus the transcript from its own byte offset
 *   (`transcriptFrom`, Ec4), Claude's raw blocks left out (`readableRecord`).
 *
 * Cancel is the jobs route's (`POST /api/jobs/<id>/cancel`): a run is a job.
 */
import path from "node:path";
import {
  LockTimeoutError,
  acquireLock,
  processIdentity,
  releaseLock,
  type LockRecord,
} from "@discontent/cms/git/fileLock";
import { ulid } from "@discontent/cms/util/ulid";
import type { CurationContext } from "../curation/context";
import {
  JobLiveError,
  NotFoundError,
  UsageError,
  ValidationError,
  withJob,
} from "../curation/errors";
import { corpusOf, resolvedDirectory, startSpec } from "../jobs/kinds";
import { jobsDirectory } from "../jobs/location";
import {
  LIVE_STATUSES,
  findJob,
  listJobs,
  settleOrphanedJob,
  type JobMeta,
} from "../jobs/store";
import { getJobView, requireJob } from "../jobs/views";
import type {
  AgentContinueOffer,
  AgentRunInput,
  AgentRunView,
  AgentStartResult,
} from "./follow";
import { DEFAULT_AGENT_BUDGETS } from "./loop";
import {
  agentAvailable,
  agentUnavailableMessage,
  checkAgentPrompt,
  CURATOR_CLAUDE_KEY_ENV,
  CURATOR_MODEL_IDS,
  curatorModelFor,
  curatorModels,
  type CuratorModelId,
  type CuratorModels,
} from "./job";
import { READ_ONLY_CLAUDE_WHY } from "../llm/aiModels";
import { readTranscript, readableRecord, transcriptSize } from "./transcript";
import { readReviewNotes } from "./reviewNoteStore";
import { intentAtStart, isAgentIntentChoice } from "./intents/guess";
import { listFollowAsk } from "./intents/listRef";
import { onlineChain } from "./intents/onlineFollow";
import { planChain } from "./intents/planChain";
import { followsPlanAsk } from "./intents/planFollowRead";
import { checkCompare } from "./compareGiven";
import { checkWishes, type Wish } from "./wishes";
import {
  checkBuilt,
  composeAsk,
  intentFor,
  PICKER_FOLLOW_UP,
  pickerTakes,
  type AskSpec,
} from "./askComposer";
import { webSearchConfigured } from "./tools/webSearch";
import { readClaudeSearch } from "./searchSetting";

export type {
  AgentContinueOffer,
  AgentRunInput,
  AgentRunOutcome,
  AgentRunView,
  AgentStartResult,
} from "./follow";

/** A whole number of turns, 1 to E3's default (Ec7: a caller may only lower it). */
export function checkMaxTurns(value: unknown): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > DEFAULT_AGENT_BUDGETS.maxTurns
  ) {
    throw new UsageError(
      `maxTurns is a whole number from 1 to ${DEFAULT_AGENT_BUDGETS.maxTurns}.`,
    );
  }
  return value;
}

/** A meta read as live is checked against its process first (37c review). */
async function stillLive(dir: string, meta: JobMeta): Promise<boolean> {
  if (!LIVE_STATUSES.includes(meta.status)) return false;
  const settled = await settleOrphanedJob(dir, meta).then(
    (result) => result.meta,
    () => meta,
  );
  return LIVE_STATUSES.includes(settled.status);
}

/** A live follow-up of `id`, if one runs. */
async function liveFollowUpOf(
  id: string,
  dir: string,
): Promise<JobMeta | undefined> {
  for (const meta of await listJobs(dir)) {
    if (meta.kind !== "agent") continue;
    if ((meta.spec as { continues?: unknown } | undefined)?.continues !== id) {
      continue;
    }
    if (await stillLive(dir, meta)) return meta;
  }
  return undefined;
}

/**
 * The longest conversation a follow-up continues (44c review): 2 MB of
 * transcript. Each follow-up copies the whole conversation (Ec3) and sends
 * it to the model again; past this it is time to start afresh.
 */
export const AGENT_TRANSCRIPT_MAX_BYTES = 2 * 1024 * 1024;

/**
 * A follow-up refused because the conversation is too long (Ec11):
 * `validation`, and 413 from `POST /api/agent`.
 */
export class ConversationTooLongError extends ValidationError {
  constructor(runId: string, bytes: number) {
    super(
      `This conversation is long (run ${runId}'s transcript is ${Math.round(bytes / 1024)} KB, over ${AGENT_TRANSCRIPT_MAX_BYTES / 1024 / 1024} MB) — start a new one.`,
    );
    this.name = "ConversationTooLongError";
  }
}

interface StartingGlobal {
  /** Per run, a follow-up being started in this process now (as Retry's guard). */
  __discontentAgentFollowUps?: Set<string>;
}

function followUpsStarting(): Set<string> {
  const global = globalThis as StartingGlobal;
  return (global.__discontentAgentFollowUps ??= new Set());
}

/** The lock record's id field. */
const CONTINUE_LOCK_ID = "continueId";
/** How long a follow-up waits for another process's check-and-start. */
export const CONTINUE_LOCK_WAIT_MS = 10_000;
/** A continue lock this old is a crashed holder's (a start takes well under it). */
const CONTINUE_LOCK_STALE_MS = 60_000;

/** `<run id>.continue.lock` in the job store: one per run being continued. */
export function continueLockPath(dir: string, runId: string): string {
  return path.join(dir, `${runId}.continue.lock`);
}

/**
 * Run `fn` holding the run's continue lock: the check-and-start across
 * processes. Another process's start in flight is waited for (it is short);
 * one that outlasts `waitMs` is `job_live`.
 */
async function withContinueLock<T>(
  dir: string,
  runId: string,
  waitMs: number,
  fn: () => Promise<T>,
): Promise<T> {
  const file = continueLockPath(dir, runId);
  const id = ulid();
  const record: LockRecord & Record<string, unknown> = {
    ...processIdentity(),
    [CONTINUE_LOCK_ID]: id,
    op: "agent follow-up",
  };
  try {
    await acquireLock(file, record, {
      idKey: CONTINUE_LOCK_ID,
      deadline: Date.now() + waitMs,
      staleMs: CONTINUE_LOCK_STALE_MS,
    });
  } catch (error) {
    if (error instanceof LockTimeoutError) {
      throw withJob(
        new JobLiveError(
          `Run ${runId} is being continued by another process: follow that one.`,
        ),
        runId,
      );
    }
    throw error;
  }
  try {
    return await fn();
  } finally {
    await releaseLock(file, CONTINUE_LOCK_ID, id).catch(() => undefined);
  }
}

/**
 * The run a follow-up continues, checked: an agent run, ended, recorded
 * against this content directory (as Retry checks, 37c), with a transcript
 * under the cap. Read afresh: the caller holds the run's continue guard.
 */
async function continuable(
  runId: string,
  dir: string,
  ctx: CurationContext,
): Promise<JobMeta> {
  const meta = await requireJob(runId, dir);
  if (meta.kind !== "agent") {
    throw new UsageError(
      `Job ${meta.id} is a ${meta.kind} job, not an agent run: only an agent run can be continued.`,
    );
  }
  /* 68s review (L2): a picker run is no conversation to go on with. */
  if (isPickerRun(meta)) throw new UsageError(PICKER_FOLLOW_UP);
  if (await stillLive(dir, meta)) {
    throw withJob(
      new JobLiveError(
        `Run ${meta.id} is still ${meta.status}: follow up once it has ended (or stop it first).`,
      ),
      meta.id,
    );
  }
  const live = await liveFollowUpOf(meta.id, dir);
  if (live) {
    throw withJob(
      new JobLiveError(
        `Run ${meta.id} is already being continued by ${live.id}: follow that one.`,
      ),
      live.id,
    );
  }
  const recorded = (meta.spec as { contentDirectory?: unknown } | undefined)
    ?.contentDirectory;
  if (typeof recorded === "string") {
    const [there, here] = await Promise.all([
      resolvedDirectory(recorded),
      resolvedDirectory(ctx.contentDirectory),
    ]);
    if (there !== here) {
      throw new UsageError(
        `Run ${meta.id} ran against ${recorded}, not this content directory (${ctx.contentDirectory}): follow it up from a process that uses that directory, or ask afresh here.`,
      );
    }
  }
  const bytes = await transcriptSize(dir, meta.id);
  if (bytes === undefined) {
    throw new UsageError(
      `Run ${meta.id} has no transcript to continue: ask again instead.`,
    );
  }
  if (bytes > AGENT_TRANSCRIPT_MAX_BYTES) {
    throw new ConversationTooLongError(meta.id, bytes);
  }
  return meta;
}

/**
 * 65a (Roger's g03): whether a plan run on `model` searches with Claude's
 * web search (`intentToolset`), as `runAgentJob` decides it: on the Claude
 * API with Settings' "Search with Claude on Claude runs" on — so with no
 * SearXNG (the Pi) the start answer names the online plan, not the loop.
 */
export async function claudePlanSearch(
  model: CuratorModelId | undefined,
): Promise<boolean> {
  let api: string;
  try {
    api = curatorModelFor(model).config.api;
  } catch {
    return false;
  }
  return api === "anthropic" && (await readClaudeSearch());
}

/** 68s: a run the no-AI picker made (`pickerRun.ts`). */
export function isPickerRun(meta: JobMeta): boolean {
  return (
    meta.kind === "agent" &&
    (meta.spec as { picker?: unknown } | undefined)?.picker === true
  );
}

/**
 * 68s (Roger's f02): with no model set up, the Build it panel's week of
 * dinners runs through the no-AI picker (`pickerRun.ts`): a new ask, held,
 * as `plan`, with the choices that wrote it (`built`) — exactly what the
 * page's no-model panel sends. Anything else is refused as before (no
 * model: `usage`).
 */
export async function startPickerRun(
  ctx: CurationContext,
  input: AgentRunInput,
  {
    dir = jobsDirectory(),
    background,
  }: {
    dir?: string;
    background?: (done: Promise<unknown>) => void;
  } = {},
): Promise<AgentStartResult & { done: Promise<unknown> }> {
  /* 68s review (L2): a follow-up to a picker run says so plainly. */
  if (input.runId !== undefined) {
    const earlier = await findJob(dir, input.runId).catch(() => undefined);
    if (earlier && isPickerRun(earlier)) {
      throw new UsageError(PICKER_FOLLOW_UP);
    }
  }
  const built = input.built === undefined ? undefined : checkBuilt(input.built);
  if (
    !pickerTakes(built) ||
    input.runId !== undefined ||
    input.pickUp === true ||
    input.wishes !== undefined ||
    input.compare !== undefined ||
    input.model !== undefined ||
    input.hold === false
  ) {
    throw new UsageError(
      `${agentUnavailableMessage()} Without one, only the Build it panel's week of dinners is picked (from your recipes' tags, times and ingredients): send its choices as built, with intent "plan".`,
    );
  }
  const prompt = checkAgentPrompt(input.prompt);
  const own = composeAsk(built);
  if (own.prompt !== prompt || input.intent !== "plan") {
    throw new UsageError(
      `built goes with the ask it composes: prompt "${own.prompt}" and intent "plan".`,
    );
  }
  const started = await startSpec(
    {
      kind: "agent",
      ...corpusOf(ctx),
      prompt,
      hold: true,
      intent: "plan",
      built,
      picker: true,
    },
    { ctx, dir },
  );
  background?.(started.done);
  return {
    job: started.job,
    status: "running",
    intent: { id: "plan", by: "asked" },
    done: started.done,
  };
}

/**
 * Start a run (or a follow-up) with `ctx` — the caller as author, the
 * editor's caches revalidated by its writes. `background` is handed the
 * run's outcome so the route can keep its revalidation alive (`after()`,
 * as Retry does); without it the caller may await `done`.
 *
 * A follow-up's run id is resolved first and marked as being continued
 * **before** any check (44c review: checks across awaits let a double-click
 * start two), in this process and — through the run's continue lock — in
 * every process sharing the store; the mark is held until the new job's
 * record is written (`startSpec` answers after it), so a later check sees
 * it as a live follow-up.
 */
export async function startAgentRun(
  ctx: CurationContext,
  input: AgentRunInput,
  {
    dir = jobsDirectory(),
    background,
    continueLockWaitMs = CONTINUE_LOCK_WAIT_MS,
  }: {
    dir?: string;
    background?: (done: Promise<unknown>) => void;
    /** How long to wait for another process's follow-up start (tests). */
    continueLockWaitMs?: number;
  } = {},
): Promise<AgentStartResult & { done: Promise<unknown> }> {
  /* 68s (f02): no model — only the panel's week of dinners, picked in code. */
  if (!agentAvailable()) {
    return startPickerRun(ctx, input, {
      dir,
      ...(background ? { background } : {}),
    });
  }
  if (input.pickUp !== undefined && typeof input.pickUp !== "boolean") {
    throw new UsageError("pickUp is true or false.");
  }
  /* 62i: a pick-up runs the stopped run's own ask, read from it below; an
   * ask sent with it must be that one. */
  const pickUp = input.pickUp === true;
  if (pickUp) checkPickUpInput(input);
  let prompt =
    pickUp && !input.prompt?.trim() ? "" : checkAgentPrompt(input.prompt);
  const maxTurns = checkMaxTurns(input.maxTurns);
  if (
    input.newerWebTools !== undefined &&
    typeof input.newerWebTools !== "boolean"
  ) {
    throw new UsageError("newerWebTools is true or false.");
  }
  if (input.hold !== undefined && typeof input.hold !== "boolean") {
    throw new UsageError("hold is true or false.");
  }
  /* 51d (Dd2): "import" too, as the route's schema takes it. */
  if (
    input.model !== undefined &&
    !(CURATOR_MODEL_IDS as readonly unknown[]).includes(input.model)
  ) {
    throw new UsageError('model is "local", "import" or "claude".');
  }
  if (input.intent !== undefined && !isAgentIntentChoice(input.intent)) {
    throw new UsageError(
      'intent is "online", "mine", "plan", "organize", "homepage", "pantry", "shopping", "ready", "compare", "any" or "auto".',
    );
  }
  /* 51b (Db2): a follow-up continues the open loop — or, 57d (Dd1), searches
   * online again: asked (`online`), or after an online run. */
  if (
    input.runId !== undefined &&
    input.intent !== undefined &&
    input.intent !== "any" &&
    input.intent !== "auto" &&
    input.intent !== "online" &&
    /* 58e2: "plan" continues a whole-day plan (checked below). */
    input.intent !== "plan"
  ) {
    throw new UsageError(
      `A follow-up continues the conversation in the open loop, searches online again, or plans a whole-day plan again (intent "plan"): intent "${input.intent}" applies to a new ask (leave runId out).`,
    );
  }
  /* 58d (Dd4): wishes to run with, checked (never trusted), for an online
   * search — and (58e1, De7) a plan. */
  let wishes: Wish[] | undefined;
  if (input.wishes !== undefined) {
    const checked = checkWishes(input.wishes);
    if (!checked.ok) throw new UsageError(checked.error);
    if (input.intent !== "online" && input.intent !== "plan") {
      throw new UsageError(
        'wishes go with a search online or a plan: send intent "online" or "plan" with them.',
      );
    }
    wishes = checked.wishes;
  }
  /* The recipes to compare: a new ask's, checked before it starts. */
  let compare: string[] | undefined;
  if (input.compare !== undefined) {
    const checked = checkCompare(input.compare);
    if (!checked.ok) throw new UsageError(checked.error);
    if (input.intent !== "compare" || input.runId !== undefined) {
      throw new UsageError(
        'compare goes with a new comparison: send intent "compare" with it, and leave runId out.',
      );
    }
    compare = checked.slugs;
  }
  /* 66e: the Build it panel's choices, kept with a new ask only. */
  let built: AskSpec | undefined;
  if (input.built !== undefined) {
    if (input.runId !== undefined || pickUp) {
      throw new UsageError(
        "built goes with a new ask, not a follow-up: leave runId out.",
      );
    }
    built = checkBuilt(input.built);
    if (!built) {
      throw new UsageError(
        "built is the Build it panel's choices: what, count, people, onHand, weeknight, wishes and kinds, each in its bounds.",
      );
    }
    /* Kept only as what wrote this very ask, as this kind: "Change and
     * run again" sets them back, so they must say what the run asked. */
    const own = composeAsk(built);
    if (own.prompt !== prompt.trim() || intentFor(built) !== input.intent) {
      throw new UsageError(
        `built goes with the ask it composes: prompt "${own.prompt}" and intent "${intentFor(built)}".`,
      );
    }
  }
  /* 51b: the intent as it stands now, for the page; `auto` the rules guess. */
  const intentNow = (
    followUp: boolean,
    followsOnline: boolean,
    followsPlan: boolean,
    asked: AgentRunInput["intent"] = input.intent,
    search = webSearchConfigured(),
  ) =>
    intentAtStart(asked, prompt, {
      followUp,
      search,
      followsOnline,
      followsPlan,
    });

  const start = async (
    continues: string | undefined,
    /** The conversation's setting: a follow-up keeps the newer web tools (46d). */
    inheritedNewer = false,
    /** 48b: a follow-up keeps its conversation's model. */
    inheritedModel?: CuratorModelId,
    /** 57d: the conversation searched online (`onlineChain`). */
    followsOnline = false,
    /** 58e2: the conversation made a whole-day plan (`planChain`). */
    followsPlan = false,
    /** 62i: a pick-up of `continues` on Claude (`pickUpOf`). */
    picked?: PickedUp,
  ) => {
    const newerWebTools =
      inheritedNewer || input.newerWebTools === true || picked?.newerWebTools;
    /* 62i: a conversation on a local model may go on with Claude when asked
     * (`--run <id> --claude`); one on Claude stays there (Ea4). */
    const model =
      picked || input.model === "claude"
        ? "claude"
        : (inheritedModel ?? input.model);
    /* 48b: a model this editor lacks is refused now, not in the job. */
    if (model) curatorModelFor(model);
    const turns = maxTurns ?? picked?.maxTurns;
    const intent = picked ? picked.intent : input.intent;
    const runWishes = picked ? picked.wishes : wishes;
    const hold = input.hold === true || picked?.hold === true;
    const started = await startSpec(
      {
        kind: "agent",
        ...corpusOf(ctx),
        prompt,
        ...(continues ? { continues } : {}),
        ...(turns ? { maxTurns: turns } : {}),
        ...(newerWebTools ? { newerWebTools: true } : {}),
        ...(hold ? { hold: true } : {}),
        ...(model ? { model } : {}),
        ...(intent !== undefined ? { intent } : {}),
        ...(runWishes ? { wishes: runWishes } : {}),
        ...((picked ? picked.compare : compare)
          ? { compare: picked ? picked.compare : compare }
          : {}),
        ...(built ? { built } : {}),
        ...(picked
          ? {
              pickUp: picked.follows ? { follows: picked.follows } : {},
            }
          : {}),
      },
      { ctx, dir },
    );
    background?.(started.done);
    return {
      job: started.job,
      status: "running" as const,
      ...(continues ? { continues } : {}),
      ...intentNow(
        picked ? picked.follows !== undefined : continues !== undefined,
        followsOnline,
        followsPlan,
        intent,
        webSearchConfigured() || (await claudePlanSearch(model)),
      ),
      done: started.done,
    };
  };

  if (input.runId === undefined) return start(undefined);

  const runId = (await requireJob(input.runId, dir)).id;
  const starting = followUpsStarting();
  if (starting.has(runId)) {
    throw withJob(
      new JobLiveError(
        `Run ${runId} is already being continued: follow that one.`,
      ),
      runId,
    );
  }
  starting.add(runId);
  try {
    return await withContinueLock(dir, runId, continueLockWaitMs, async () => {
      const earlier = await continuable(runId, dir, ctx);
      /* 62i: a pick-up asks what the stopped run asked, as it asked it —
       * so the follow-up rules read from the run *it* followed. */
      const picked = pickUp ? pickUpOf(earlier, prompt) : undefined;
      /* 62i review: one pick-up per stopped run — another only after the
       * last one ended in an error (a live one `continuable` refused). */
      if (picked) {
        const before = await latestPickUp(dir, runId);
        if (before && !pickUpFailed(before)) {
          throw withJob(
            new JobLiveError(
              `Run ${runId} was already continued with Claude in run ${before.id}: follow that one up instead.`,
            ),
            before.id,
          );
        }
      }
      if (picked) prompt = picked.prompt;
      const follows = picked ? picked.follows : runId;
      const asked = picked ? picked.intent : input.intent;
      const askedWishes = picked ? picked.wishes : wishes;
      /* 57d (Dd1): as the job will decide it (`runAgentJob`). */
      /* "Put them on my list" is the list's, never the search or the plan
       * again. */
      const listed =
        follows !== undefined &&
        (asked === undefined || asked === "auto" || asked === "shopping") &&
        listFollowAsk(prompt);
      const followsOnline =
        follows !== undefined &&
        !listed &&
        (asked === undefined || asked === "auto" || asked === "online")
          ? (await onlineChain(dir, follows)) !== undefined
          : false;
      /* 58e2: a follow-up to a whole-day plan plans it again — "plan" asks
       * for it, and is refused on any other conversation. */
      const planChained =
        follows !== undefined &&
        !followsOnline &&
        !listed &&
        (asked === undefined || asked === "auto" || asked === "plan")
          ? await planChain(dir, follows)
          : undefined;
      /* Review 1: as the job decides it — asked by name, its chips sent, or
       * a change to the plan read; else the open loop, said so now. */
      const followsPlan =
        planChained !== undefined &&
        followsPlanAsk(prompt, planChained.outcome.days, {
          ...(asked ? { intent: asked } : {}),
          wishes: askedWishes !== undefined,
        });
      if (!picked && input.intent === "plan" && !planChained) {
        throw new UsageError(
          `A follow-up plans again only after a whole-day plan: intent "plan" applies to a new ask here (leave runId out).`,
        );
      }
      return start(
        runId,
        (earlier.spec as { newerWebTools?: unknown } | undefined)
          ?.newerWebTools === true,
        conversationModel(earlier),
        followsOnline,
        followsPlan,
        picked,
      );
    });
  } finally {
    starting.delete(runId);
  }
}

/**
 * 62i: what a pick-up asks — the stopped run's own ask, intent, wishes,
 * turn budget and hold — and the run that one followed (`follows`), which
 * the follow-up rules read from as they did for it.
 */
export interface PickedUp {
  prompt: string;
  intent?: AgentRunInput["intent"];
  wishes?: Wish[];
  compare?: string[];
  maxTurns?: number;
  newerWebTools?: true;
  hold?: true;
  follows?: string;
}

/**
 * 62i: a pick-up's own fields, checked before anything is read: it needs
 * the run it picks up (`runId`), runs on Claude (`model` unset or
 * `claude`), and takes the stopped run's intent and wishes, never new ones.
 */
function checkPickUpInput(input: AgentRunInput): void {
  if (input.runId === undefined) {
    throw new UsageError(
      "pickUp continues a run that stopped on a full GPU: send its runId.",
    );
  }
  if (input.model !== undefined && input.model !== "claude") {
    throw new UsageError(
      `A pick-up runs on Claude: model "${input.model}" doesn't go with pickUp.`,
    );
  }
  if (
    input.intent !== undefined ||
    input.wishes !== undefined ||
    input.compare !== undefined
  ) {
    throw new UsageError(
      "A pick-up asks what the stopped run asked, with its intent and wishes: leave intent and wishes out.",
    );
  }
}

/** What `stoppedOnFullGpu` reads of a job: its meta or its record. */
type RunFacts = Pick<JobMeta, "kind" | "status"> & { result?: unknown };

/**
 * 62i: whether `meta` is a run "Continue with Claude" picks up — an agent
 * run on a local model that stopped because the GPU had no room for it
 * (62b's `GpuFullError`, its result's `gpuFull`).
 */
export function stoppedOnFullGpu(meta: RunFacts): boolean {
  if (meta.kind !== "agent") return false;
  const result = (meta.result ?? {}) as {
    gpuFull?: unknown;
    api?: unknown;
  };
  return result.gpuFull === true && result.api !== "anthropic";
}

/**
 * 62i: the pick-up of `earlier` (checked as continuable), or why not:
 * only a run that stopped on a full GPU, and an ask sent with it must be
 * that run's own.
 */
function pickUpOf(earlier: JobMeta, sent: string): PickedUp {
  if (!stoppedOnFullGpu(earlier)) {
    throw new UsageError(
      `Run ${earlier.id} didn't stop on a full GPU: follow it up instead (pickUp is for a local run the GPU had no room for).`,
    );
  }
  const spec = (earlier.spec ?? {}) as {
    prompt?: unknown;
    intent?: unknown;
    wishes?: unknown;
    compare?: unknown;
    maxTurns?: unknown;
    newerWebTools?: unknown;
    hold?: unknown;
    continues?: unknown;
  };
  const prompt = typeof spec.prompt === "string" ? spec.prompt.trim() : "";
  if (!prompt) {
    throw new UsageError(
      `Run ${earlier.id} has no ask to pick up: ask again instead.`,
    );
  }
  if (sent && sent !== prompt) {
    throw new UsageError(
      `A pick-up asks what run ${earlier.id} asked: leave the ask out (or send it as it was), or follow it up with new words instead.`,
    );
  }
  const wishes =
    spec.wishes !== undefined ? checkWishes(spec.wishes) : undefined;
  const compare =
    spec.compare !== undefined ? checkCompare(spec.compare) : undefined;
  return {
    prompt,
    ...(isAgentIntentChoice(spec.intent) ? { intent: spec.intent } : {}),
    ...(wishes?.ok ? { wishes: wishes.wishes } : {}),
    ...(compare?.ok ? { compare: compare.slugs } : {}),
    ...(typeof spec.maxTurns === "number" ? { maxTurns: spec.maxTurns } : {}),
    ...(spec.newerWebTools === true ? { newerWebTools: true as const } : {}),
    ...(spec.hold === true ? { hold: true as const } : {}),
    ...(typeof spec.continues === "string" ? { follows: spec.continues } : {}),
  };
}

/**
 * 62i: whether a run's page and `recipes agent` offer "Continue with
 * Claude" to this reader — `continueWith: "claude"` — or say why not
 * (`noContinueWhy`): only for a run that stopped on a full GPU, where this
 * editor has Claude set up and the reader may spend on it (never a
 * read-only API token, 61b's Db10). Nothing for any other run.
 */
export function continueOffer(
  meta: RunFacts,
  {
    scope,
    models = curatorModels(),
  }: { scope?: "read" | "write"; models?: CuratorModels } = {},
): AgentContinueOffer {
  if (!stoppedOnFullGpu(meta) || LIVE_STATUSES.includes(meta.status)) {
    return {};
  }
  if (!models.claude) {
    return {
      noContinueWhy: `There's no Claude API key in this editor to go on with (${CURATOR_CLAUDE_KEY_ENV} in editor/.env): ask again when the GPU is free.`,
    };
  }
  if (scope === "read") {
    return {
      noContinueWhy: `${capitalized(READ_ONLY_CLAUDE_WHY)}: continue it with Claude from the editor, or with a write token.`,
    };
  }
  return { continueWith: "claude" };
}

function capitalized(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * The model a conversation ran on (48b): its run's `model`, else — a run
 * from before 48b — the API its result names. Claude's raw blocks replay
 * only to Claude (Ea4), so a follow-up stays on it.
 */
function conversationModel(meta: JobMeta): CuratorModelId | undefined {
  const spec = (meta.spec ?? {}) as { model?: unknown };
  if (
    spec.model === "local" ||
    spec.model === "import" ||
    spec.model === "claude"
  ) {
    return spec.model;
  }
  const api = (meta.result as { api?: unknown } | undefined)?.api;
  if (api === "anthropic") return "claude";
  if (typeof api === "string") return "local";
  return undefined;
}

/**
 * One run: the job's view, and its transcript from `transcriptFrom` — and
 * (62i) "Continue with Claude" for a run that stopped on a full GPU, as
 * this reader (`scope`) may have it (`continueOffer`).
 */
export async function getAgentRunView(
  id: string,
  {
    from = 0,
    transcriptFrom = 0,
    dir = jobsDirectory(),
    scope,
  }: {
    from?: number;
    transcriptFrom?: number;
    dir?: string;
    /** The reader's token scope (a session: none, or `write`). */
    scope?: "read" | "write";
  } = {},
): Promise<AgentRunView> {
  const view = await getJobView(id, { from, dir });
  if (view.meta.kind !== "agent") {
    throw new NotFoundError(`Job ${view.job} is not an agent run.`);
  }
  const [{ records, next, more }, reviewNotes] = await Promise.all([
    readTranscript(dir, view.job, transcriptFrom),
    readReviewNotes(dir, view.job),
  ]);
  return {
    ...view,
    transcript: records.map(readableRecord),
    transcriptNext: next,
    ...(more ? { transcriptMore: true } : {}),
    /* 51e: the review notes, whole on every read (a few, small). */
    ...(reviewNotes.length > 0 ? { reviewNotes } : {}),
    /* 62i: the pick-up on Claude, or why there is none. */
    ...(await offerFor(view.meta, view.job, dir, scope)),
  };
}

/**
 * 62i: `continueOffer` for one run's view — none once a pick-up of it has
 * started (one is enough; the page moved on to it), said so.
 */
async function offerFor(
  meta: RunFacts,
  id: string,
  dir: string,
  scope: "read" | "write" | undefined,
): Promise<AgentContinueOffer> {
  const offer = continueOffer(meta, { scope });
  if (!offer.continueWith) return offer;
  const picked = await latestPickUp(dir, id);
  if (!picked) return offer;
  /* 62i review: a pick-up that stopped on an error leaves the way open —
   * the button again, with what stopped it. */
  if (pickUpFailed(picked)) {
    const why = (picked.result as { error?: unknown } | undefined)?.error;
    return {
      ...offer,
      continueNote: `The Claude run (${picked.id}) stopped: ${
        typeof why === "string" && why.trim() ? why.trim() : "on an error"
      } — try again.`,
    };
  }
  return { noContinueWhy: `Continued with Claude in run ${picked.id}.` };
}

/** 62i review: the newest pick-up of run `id` on Claude (`spec.pickUp`), if any. */
async function latestPickUp(
  dir: string,
  id: string,
): Promise<JobMeta | undefined> {
  const picks = (await listJobs(dir).catch(() => [])).filter((each) => {
    const spec = each.spec as
      { continues?: unknown; pickUp?: unknown } | undefined;
    return (
      each.kind === "agent" &&
      spec?.continues === id &&
      spec.pickUp !== undefined
    );
  });
  /* Job ids are ULIDs: the newest sorts last. */
  return picks.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).at(-1);
}

/** 62i review: whether a pick-up has ended in an error (a live one hasn't). */
function pickUpFailed(meta: JobMeta): boolean {
  if (LIVE_STATUSES.includes(meta.status)) return false;
  if (meta.status === "failed" || meta.status === "interrupted") return true;
  return (
    (meta.result as { stopReason?: unknown } | undefined)?.stopReason ===
    "error"
  );
}
