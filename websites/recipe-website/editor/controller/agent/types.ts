/**
 * The agent's shared types (epic 44). The first block is the doc's
 * **Interfaces** block verbatim — 44b builds the tool bridge against it.
 * Everything after it is 44a's, additive (Ea1): the neutral conversation
 * `chatTools` maps to each wire format and `runAgent` keeps as the
 * transcript (44c stores it as `transcript.jsonl`), the budgets, the
 * events and the result.
 *
 * Types only: no runtime code, so the model layer (`controller/llm/`) and
 * the tools (`controller/agent/tools/`) can both import it freely.
 */
import type { JobContext } from "../jobs/context";
import type { LlmApi } from "../llm/client";

/**
 * The run's job as a tool sees it (Ea1): the epic 37 `JobContext` — the
 * log for nested steps, the signal, the tier — as 44b defines it too. The
 * doc's Interfaces block names it `JobHandle`; there was no such type
 * before epic 44.
 */
export type JobHandle = JobContext;

/* ------------------------------------------------------------------ */
/* The Interfaces block (agent-epic-44.md)                              */
/* ------------------------------------------------------------------ */

/** A tool the agent may call. `inputSchema` is JSON Schema (an object). */
export interface AgentTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  /** Untrusted page text (E7): wrapped before the model sees it. */
  untrusted?: boolean;
  run(input: unknown, ctx: AgentToolContext): Promise<unknown>;
  /**
   * 48b, additive: whether this one result is page text (E7) though the
   * tool's usually are not — a held import's dry run carries the page's
   * recipe. Wrapped like an `untrusted` tool's.
   */
  untrustedResult?(result: unknown): boolean;
  /**
   * 65a review: `web_search` only — `false` when it answers no later
   * results page (53g's `page`): Claude's search with no SearXNG behind it
   * (the Pi). A plan then never asks one, so no empty answer counts.
   */
  pages?: false;
}
export interface AgentToolContext {
  signal: AbortSignal;
  /** The run's job, for nested steps (an import inside a tool call). */
  job?: JobHandle;
  /**
   * The call is a step of an intent's plan (51b), made in code, not a
   * model's (53g review): `web_search` reads its `page` only then.
   */
  plan?: true;
  /**
   * 62k: a held call applied outside a run (no `job`) — told the id of the
   * import job its seat starts, as soon as that job's record exists.
   */
  onJob?: (job: string) => void;
}
/** A provider-side tool (Claude's web_search): declared, not run by us. */
export interface ServerTool {
  kind: "web_search" | "web_fetch";
  maxUses?: number;
  allowedDomains?: string[];
}

/* ------------------------------------------------------------------ */
/* 44a, additive: the neutral conversation                              */
/* ------------------------------------------------------------------ */

/** What a model is told about a tool: an `AgentTool` without `run`. */
export type ToolSpec = Pick<AgentTool, "name" | "description" | "inputSchema">;

/** One tool call the model asked for. */
export interface AgentToolCall {
  /**
   * The call's id: the API's (`toolu_…`, `call_…`), or one made up for
   * Ollama, which sends none (`call_<n>`). Matches `[A-Za-z0-9_-]+`, so a
   * transcript can move to the Claude API.
   */
  id: string;
  name: string;
  /** The arguments, parsed; `{}` when they could not be (`malformed`). */
  input: unknown;
  /**
   * Why the arguments could not be read (bad JSON, not an object): the
   * loop answers the call with a tool error and never runs it.
   */
  malformed?: string;
  /** The arguments as sent, when they arrived as a string that is not JSON. */
  rawArguments?: string;
}

/** A server tool's call and result inside a Claude turn (E6), as shown. */
export interface ServerToolUse {
  id: string;
  /** `web_search` or `web_fetch` (the server tool's `name`). */
  name: string;
  input: unknown;
  /** Absent until its result block arrives (a deferred call, or a pause). */
  result?: {
    ok: boolean;
    /** The API's `error_code`, when `ok` is false. */
    errorCode?: string;
    /** The pages found (search) or fetched (fetch). */
    pages?: { url: string; title?: string }[];
  };
}

export interface AgentUserMessage {
  role: "user";
  text: string;
}

export interface AgentAssistantMessage {
  role: "assistant";
  /** The answer's text (every text block, a leading `<think>` block removed). */
  text: string;
  toolCalls: AgentToolCall[];
  /** Claude's server-tool calls in this turn (E6). */
  serverToolUses?: ServerToolUse[];
  /**
   * The Claude API's content blocks exactly as they came (Ea4): thinking
   * blocks with their signatures, `server_tool_use` and the results with
   * their `encrypted_content`, which the API requires back unchanged on
   * later turns. Replayed verbatim to the same API; ignored by the others.
   */
  raw?: {
    api: LlmApi;
    content: unknown[];
    /**
     * The code-execution container the turn ran in (46d: the newer web
     * tools' dynamic filtering), sent back on the run's later requests.
     */
    container?: string;
    /**
     * When that container expires (the API's `container.expires_at`): a
     * later turn after it starts without one (46d).
     */
    containerExpiresAt?: string;
  };
}

export interface AgentToolResultMessage {
  role: "tool";
  /** The `AgentToolCall.id` this answers. */
  toolCallId: string;
  /** The tool's name (Ollama's `tool_name`). */
  name: string;
  /** What the model is sent: compact JSON, or E7's wrapped page text. */
  content: string;
  isError?: boolean;
  /**
   * Trimmed for context (Ea6): the model is sent a short stub instead of
   * `content`, which stays here whole for the transcript.
   */
  trimmed?: boolean;
  /**
   * What a write call wrote (44d), taken by the loop from the **uncut**
   * result — `content` may be cut (Ea6) and no longer parse — so the
   * curator's "What changed" never loses a write. Only on a write that
   * wrote; never sent to the model (the wire mappers pick their fields).
   */
  summary?: AgentWriteSummary;
  /**
   * What a `recipe_search` found (48a), from the **uncut** result as the
   * summary is: its rows' slug, name and tags (capped, `FOUND_MAX`) and its
   * total — for the tagging post-check (`changes.ts`), which lists what a
   * run's search found and its `term_assign` left out. Never sent to the
   * model.
   */
  found?: AgentFound;
  /**
   * The call was a write **held for the person's review** (48b, Db1):
   * nothing was written, and `content` told the model so (with a dry run's
   * answer where the tool has one). What the review shows of it, from the
   * uncut result; never sent to the model. The curator page applies it,
   * exactly as asked or narrowed, when the person saves it.
   */
  held?: AgentHeld;
  /**
   * 52a: the call's arguments the loop unwrapped from JSON text before it
   * ran (`coerceInput`), as paths (`recipe`, `sections[0].lines`). The call
   * keeps the model's own input; a held write's review unwraps the same
   * paths (`heldCalls`) so it applies what ran. Never sent to the model.
   */
  coerced?: string[];
}

/**
 * A held write as the review shows it (48b, `held.ts`): what its dry run,
 * or a read of the recipes it names, said it would do. Every field is
 * optional: a tool with no dry run says only that it was held.
 */
export interface AgentHeld {
  /** The slug a create or a single import would write (its dry run's). */
  slug?: string;
  /** The recipe's name (a create's input, an import's dry run). */
  name?: string;
  /** Something already lives at `slug` (a create's dry run). */
  conflict?: true;
  /** The page an import reads. */
  url?: string;
  /** A batch import's or a roundup's recipes, as the dry run listed them. */
  recipes?: { name: string; slug?: string; status?: string }[];
  /**
   * The dry run left the page's notes unread (a curator plan's, 51b Db4):
   * the import reads them when it is approved (51b review 7).
   */
  notesOnApproval?: true;
  /**
   * A `term_assign`'s `add`s as the content stood when it was held: those it
   * would tag, those already tagged, and those that are not recipes (yet:
   * a held import or create may make them).
   */
  wouldAdd?: string[];
  alreadyTagged?: string[];
  missing?: string[];
  /**
   * 56c: this held call and the one named (its id in the conversation) are
   * alternatives — "Replace Christmas Baking" or "Save as a new plan" — so
   * a review saves one at most (`applyReview` refuses the second). Set only
   * by an intent's code (`IntentRun.tool`), never by a model's call.
   */
  alternativeTo?: string;
  /**
   * This held `shopping_add` puts a plan on the list that is itself still
   * held ("plan three dinners", then "put them on my list"): the plan's
   * `group_create`, by its id in the conversation. It saves once that plan is
   * saved, under whatever name and address the plan was given. Set only by an
   * intent's code.
   */
  afterPlan?: { call: string };
  /**
   * 58e2 review 2: this held `group_create` is a newer version of a plan
   * an earlier run of the conversation holds still (a follow-up planned it
   * again): that run and its call. A review saves one of the versions at
   * most, in one Save or across Saves (`supersedeGroups`). Set only by an
   * intent's code.
   */
  supersedes?: { job: string; call: string };
  /**
   * 56c review 1: a held `group_set_items` (Replace)'s plan as it stood when
   * it was held — each item's key in order, a recipe's slug or
   * `group:<slug>` (`planItemKeys`). The review reads the plan again and
   * fails the call, writing nothing, when they differ. Set only by an
   * intent's code.
   */
  expectItems?: string[];
  /**
   * 65i2: a held `recipe_update` (Get ready to cook)'s recipe as it stood
   * when it was held — a digest of the fields its patch replaces
   * (`readyFingerprint`: ingredients, instructions, prep and cook time).
   * The review reads the recipe again and fails the call, writing nothing,
   * when it differs. Set only by an intent's code.
   */
  expectRecipe?: string;
  /**
   * 63a (F1): a held import's `tags` are the course and main ingredient the
   * ask's own words state (`askTags`), read in code — so the card says where
   * they came from. Set only by an intent's code, never by a model's call.
   */
  tagsFromAsk?: true;
  /**
   * 65b (a03): those of a held import's `tags` read off its page's own
   * category ("Main Course" → main) because the ask's words named no
   * course. Set only by an intent's code.
   */
  tagsFromPage?: string[];
  /**
   * 65b: what a held import's page-read tags rest on, in words — "main from
   * the page's category “Main Course”", "vegetarian if you take the
   * meatless choice: “chicken or vegetable broth” leaves a vegetarian
   * choice", "quick: the page's 25 min". Set only by an intent's code.
   */
  tagNotes?: string[];
}

/** One `recipe_search` answer, as the tagging post-check reads it (48a). */
export interface AgentFound {
  /** Every match, beyond the rows returned. */
  total: number;
  recipes: { slug: string; name?: string; tags?: string[] }[];
}

/** A recipe a write touched, and how (44d, `changes.ts`). */
export interface AgentWriteRecipe {
  slug: string;
  name?: string;
  change: "created" | "imported" | "updated";
}

/**
 * One write call's changes (44d): its commits (exact), and what it touched —
 * each list capped (`WRITE_SUMMARY_MAX_ITEMS`), empty lists left out.
 */
export interface AgentWriteSummary {
  commits: number;
  recipes?: AgentWriteRecipe[];
  terms?: string[];
  groups?: string[];
  places?: ("featured" | "inventory" | "shopping")[];
  /**
   * A `term_assign`'s counts (46d), from its result: the recipes (or plans)
   * it put the term on, and those that already carried it — so "What
   * changed" and the model's reply can say "added 3, already tagged 2"
   * rather than claim them all.
   */
  assigned?: AgentTermAssigned[];
}

/** One term's assignment counts in a write summary (46d). */
export interface AgentTermAssigned {
  term: string;
  added: number;
  alreadyTagged: number;
}

export type AgentMessage =
  AgentUserMessage | AgentAssistantMessage | AgentToolResultMessage;

/** Token counts (and, for Claude, the estimated cost) of a turn or a run. */
export interface AgentUsage {
  inputTokens: number;
  outputTokens: number;
  /** Claude's prompt cache: tokens read from it, and written to it. */
  cacheReadTokens: number;
  cacheWriteTokens: number;
  /** Claude's server tools (E6): searches billed, fetches made. */
  webSearchRequests: number;
  webFetchRequests: number;
  /**
   * The Claude API's cost in USD, estimated from
   * `CLAUDE_PRICE_ESTIMATE_USD_PER_MTOK` (Ea7); absent for a local model
   * and for a Claude model the table does not list.
   */
  costEstimateUsd?: number;
}

/* ------------------------------------------------------------------ */
/* 44a, additive: the run                                               */
/* ------------------------------------------------------------------ */

/** E3's caps; each has a default (`DEFAULT_AGENT_BUDGETS`). */
export interface AgentBudgets {
  /** Model calls (default 40). */
  maxTurns?: number;
  /** Tool calls run (not counting Claude's server tools). */
  maxToolCalls?: number;
  /** Wall time of the run, model calls and tools included. */
  maxWallMs?: number;
  /** Input tokens over the run, cache reads and writes included. */
  maxInputTokens?: number;
  /** Output tokens over the run. */
  maxOutputTokens?: number;
  /**
   * The run's estimated cost in USD (46d, Ea9's follow-up): checked before
   * each model call against `AgentUsage.costEstimateUsd`. No cap when unset,
   * and none for a model with no price (a local model, an unlisted Claude
   * model), whose usage carries no estimate.
   */
  maxCostUsd?: number;
}

/**
 * Which budget ended a run. `context` is not a cap the caller sets: the
 * prompt would not fit the model's context even with every old result
 * trimmed (Ea6).
 */
export type AgentBudgetName =
  "turns" | "tool_calls" | "wall_time" | "tokens" | "cost" | "context";

export type AgentStopReason =
  "done" | `budget:${AgentBudgetName}` | "cancelled" | "error";

/** What `onEvent` hears, in order. */
export type AgentEvent =
  /**
   * A message the run added to the transcript — the prompt, each assistant
   * turn, each tool result, a "not run" answer a stop left (44c, Ec2) — as it
   * is added, so a caller can keep the conversation as it happens.
   */
  | { type: "message"; message: AgentMessage }
  | { type: "turn.start"; turn: number }
  | {
      type: "turn.end";
      turn: number;
      text: string;
      toolCalls: AgentToolCall[];
      serverToolUses: ServerToolUse[];
      /** This turn's numbers. */
      usage: AgentUsage;
      /** The API's stop reason, normalised (`ChatToolsStop`). */
      stop: string;
      durationMs: number;
    }
  | { type: "tool.start"; turn: number; call: AgentToolCall }
  | {
      type: "tool.end";
      turn: number;
      call: AgentToolCall;
      isError: boolean;
      /** What the model is sent (capped; E7-wrapped when untrusted). */
      content: string;
      durationMs: number;
    }
  | {
      type: "trim";
      turn: number;
      /** Tool results trimmed before this turn. */
      trimmed: number;
      /** The estimated prompt, in tokens, before and after. */
      before: number;
      after: number;
      /** The context the run is fitted to. */
      contextTokens: number;
    }
  | {
      type: "stop";
      stopReason: AgentStopReason;
      error?: string;
    };

export interface AgentResult {
  /** The last answer's text ("" when the run ended before one). */
  text: string;
  stopReason: AgentStopReason;
  /** Why, for `error` (and the budget that ended it, in words). */
  error?: string;
  /**
   * 62i: the `error` was a local model the GPU had no room for (62b's
   * `GpuFullError`): the run can be picked up on Claude.
   */
  gpuFull?: true;
  usage: AgentUsage;
  turns: number;
  toolCalls: number;
  /** Tool results trimmed over the run (Ea6). */
  trimmed: number;
  durationMs: number;
  /**
   * The whole conversation in the neutral shape — the history passed in,
   * the prompt, and every turn and result since. Every tool call in it has
   * its result (a call a stop left unrun is answered "not run"), so it can
   * be continued as it is.
   */
  transcript: AgentMessage[];
}
