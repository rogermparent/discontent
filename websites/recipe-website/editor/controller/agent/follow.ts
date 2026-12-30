/**
 * Following an agent run to its end (epic 44, 44c): what `recipes agent`
 * does through either backend — the local one reads this machine's store,
 * the HTTP one `GET /api/agent/<id>` — and the shapes they share.
 *
 * Light on purpose (types and a loop): the HTTP backend loads it without the
 * job store, the loop or the tools.
 */
import type { JobView } from "../jobs/views";
import type { AgentIntentChoice, IntentChoice } from "./intents/guess";
import type { AgentJobResult } from "./job";
import type { ReviewNote } from "./reviewNotes";
import type { TranscriptRecord } from "./transcript";

/** The longest ask the agent takes (Ec7): a prompt, not a document. */
export const AGENT_PROMPT_MAX = 4_000;

export interface AgentRunInput {
  prompt: string;
  /**
   * 66e: the Build it panel's choices that wrote `prompt` — checked
   * (`checkBuilt`) and kept with a new ask's run, read by nothing that
   * runs it: "Change and run again" sets the panel back from them.
   */
  built?: unknown;
  /** The run to continue (a follow-up). */
  runId?: string;
  /** A lower turn budget than E3's 40. */
  maxTurns?: number;
  /**
   * Claude's newer server web tools (46d): dynamic filtering. Off by
   * default; a follow-up of a run that had them keeps them. Ignored for a
   * local model.
   */
  newerWebTools?: boolean;
  /**
   * Hold the run's writes for the person's review (48b, Db1): the curator
   * page's runs (`POST /api/agent` holds unless told not to). Off for the
   * CLI, which writes as Claude Code does.
   */
  hold?: boolean;
  /**
   * Who answers (48b, Db5): `claude` or `local`, where the editor has both
   * — or `import` (51d, Dd2), the import model beside the curator's own. A
   * follow-up keeps its conversation's model.
   */
  model?: "local" | "import" | "claude";
  /**
   * What the ask is for (51b, D1): `online`, `mine`, `plan`, `organize`,
   * `any`, or `auto` for a guess. Unset: the open loop, as before. A
   * follow-up takes `any` or `auto` only (it continues the loop).
   */
  intent?: AgentIntentChoice;
  /**
   * 58d (D11, Dd4): the wishes to run with, as written (the page's chips,
   * the CLI's `--wish`) — with `intent: "online"` only. Checked by
   * `checkWishes` (never trusted): a bad list is refused (`usage`, 400).
   * A follow-up (`runId`) given wishes searches again with them.
   */
  wishes?: unknown;
  /**
   * The recipes to compare, by slug (with `intent: "compare"`, a new ask
   * only): 2 to 24. Checked on the server (`checkCompare`).
   */
  compare?: unknown;
  /**
   * 62i: "Continue with Claude" — pick up `runId`, a run on a local model
   * that stopped because the GPU was full: its own ask, intent and wishes
   * again, on Claude (its $1 cap as usual), its conversation carried as a
   * follow-up's is and its writes held as it held them. `prompt` may be
   * empty (the run's own ask is used) or that ask; `model` unset or
   * `claude`; no `intent` or `wishes` of its own. A run that didn't stop
   * on a full GPU is `usage`.
   */
  pickUp?: boolean;
}

/**
 * 62i: "Continue with Claude" for a run that stopped on a full GPU, as the
 * reader may have it: offered (`continueWith`), or why not
 * (`noContinueWhy`: no Claude here, a read-only token). Neither for any
 * other run.
 */
export interface AgentContinueOffer {
  continueWith?: "claude";
  noContinueWhy?: string;
  /**
   * 62i review: beside `continueWith` when an earlier pick-up of the run
   * stopped on an error — "The Claude run (<id>) stopped: … — try again."
   */
  continueNote?: string;
}

export interface AgentStartResult {
  /** The new run's job id. */
  job: string;
  status: "running";
  /** The run it continues. */
  continues?: string;
  /**
   * 51b: the intent as it stands at the start — asked, or the rules' guess —
   * for the page to show (and the person to change). Absent with
   * `intentPending` when the rules could not place it: the run's model
   * classifies it, and the run's start record says what it chose.
   */
  intent?: IntentChoice;
  intentPending?: true;
}

export interface AgentRunView extends JobView, AgentContinueOffer {
  /** The transcript's records from `transcriptFrom` on (raw blocks left out). */
  transcript: TranscriptRecord[];
  /** The offset to ask the transcript from next. */
  transcriptNext: number;
  /** The read was cut at its size cap: ask again at once for the rest. */
  transcriptMore?: boolean;
  /**
   * 51e: the review notes on this run (Claude Code's or the person's),
   * oldest first, whole on every read; absent when there are none. Plain
   * text: shown as text only.
   */
  reviewNotes?: ReviewNote[];
}

/** How a run ended, as `recipes agent --json` prints it. */
export interface AgentRunOutcome
  extends Partial<AgentJobResult>, AgentContinueOffer {
  job: string;
  status: JobView["meta"]["status"];
  /** The job's own error when it failed outright (no model, a bad run id…). */
  failure?: { code: string; message: string };
}

export interface FollowOptions {
  /** Hears each read: the new step lines and transcript records. */
  onProgress?: (view: AgentRunView) => void;
  /**
   * Waits between reads; answers false to stop following (a Ctrl-C on a
   * remote run: the run goes on in the editor).
   */
  wait: () => Promise<boolean>;
}

/**
 * How often a followed run is read: a second, or `RECIPE_JOBS_FOLLOW_MS`
 * (as `jobs log --follow`; tests).
 */
export function agentFollowMs(env: NodeJS.ProcessEnv = process.env): number {
  const set = Number(env.RECIPE_JOBS_FOLLOW_MS);
  return Number.isFinite(set) && set > 0 ? set : 1_000;
}

/**
 * A view's run as it ended: its result's fields, or the job's failure —
 * and (62i) its "Continue with Claude" offer.
 */
export function agentOutcome(
  view: JobView & AgentContinueOffer,
): AgentRunOutcome {
  const result = (view.meta.result ?? {}) as Partial<AgentJobResult>;
  return {
    job: view.job,
    status: view.meta.status,
    ...result,
    ...(view.continueWith ? { continueWith: view.continueWith } : {}),
    ...(view.noContinueWhy ? { noContinueWhy: view.noContinueWhy } : {}),
    ...(view.continueNote ? { continueNote: view.continueNote } : {}),
    ...(view.meta.error && result.stopReason === undefined
      ? {
          failure: {
            code: view.meta.error.code,
            message: view.meta.error.message,
          },
        }
      : {}),
  };
}

/**
 * Read a run from the start until it is no longer live, handing each read
 * to `onProgress`, and answer how it ended — or how it stood when `wait`
 * said stop.
 */
export async function followAgentRun(
  read: (from: number, transcriptFrom: number) => Promise<AgentRunView>,
  { onProgress, wait }: FollowOptions,
): Promise<AgentRunOutcome> {
  let from = 0;
  let transcriptFrom = 0;
  for (;;) {
    const view = await read(from, transcriptFrom);
    from = view.next;
    transcriptFrom = view.transcriptNext;
    onProgress?.(view);
    /* A long transcript comes a megabyte a read: catch up before waiting. */
    if (view.transcriptMore) continue;
    if (!view.live || !(await wait())) return agentOutcome(view);
  }
}
