/**
 * How an intent's plan runs (51b): code decides the steps; the model is
 * asked small, schema-bound questions (`json`, `judge`); and every tool the
 * plan uses is a call in the conversation, run by the loop's own
 * `runToolCall` — so it is checked against its schema, capped, wrapped as
 * page text (E7), previewed when held (48b), and logged as a step named by
 * the tool, exactly as the model's calls are. Writes go through the same
 * held branch of the bridge (`hold`), so `/curator`'s review applies them.
 *
 * **The transcript is the loop's shape** (44c): the prompt as a user
 * message; one assistant message per tool call, carrying what the plan is
 * doing as its text; the call's result; a `turn` record for each model
 * call's numbers (48b's live budget); and a last assistant message, the
 * answer. `RunView`, the review panel, a follow-up's history and the
 * harness all read it unchanged.
 *
 * **Budgets.** The loop's wall time (20 minutes) and, for a priced Claude
 * model, the run's cost cap (46d) — checked before each model call, and
 * handed to the judge as what is left. A cancel stops at the next step.
 */
import { CHARS_PER_TOKEN, GpuFullError, LLM_NUM_CTX } from "../../llm/client";
import type {
  ChatJsonRequest,
  ChatJsonResult,
  LlmConfig,
} from "../../llm/client";
import { chatJson } from "../../llm/client";
import {
  claudeCostEstimate,
  costBudgetWords,
  dollarText,
} from "../../llm/cost";
import { judgeRecipes, type JudgeResult } from "../../llm/judge";
import { readerLabel } from "../../llm/readerLabel";
import { addUsage, emptyUsage } from "../../llm/tools";
import type { CurationContext } from "../../curation/context";
import type { JobContext } from "../../jobs/context";
import {
  CLAUDE_AGENT_CONTEXT_TOKENS,
  DEFAULT_AGENT_BUDGETS,
  StoppedWhileRunning,
  TOOL_RESULT_MIN_CHARS,
  TOOL_RESULT_SHARE,
  TOOL_SETTLE_GRACE_MS,
  UNKNOWN_OUTCOME,
  errorContent,
  runToolCall,
  type CallOutcome,
} from "../loop";
import type {
  AgentHeld,
  AgentMessage,
  AgentStopReason,
  AgentTool,
  AgentToolCall,
  AgentUsage,
} from "../types";
import type { OnlineAutoImport } from "../autoApprove";
import {
  searchBackendOf,
  searchSpendOf,
  type SearchSpend,
} from "../tools/claudeSearch";
import { WEB_SEARCH_TOOL } from "../tools/names";
import type { OnlineOutcome } from "./online";
import type { OnlineFollowUp, OnlineShown } from "./onlineFollow";
import type { Wish } from "../wishes";
import type { MyDays } from "../myDaysCheck";
import type { UsualWeek } from "recipe-website-common/util/usualWeek";
import type { HeldBefore, ThingsBefore } from "./before";
import type { PlanFollowUp } from "./planChain";
import type { ReadyOptions } from "../../curation/readyToCook";

/** The model call a plan makes: `chatJson`, or a test's stand-in. */
export type IntentChat = (request: ChatJsonRequest) => Promise<ChatJsonResult>;

export interface IntentRunOptions {
  ctx: CurationContext;
  /** The person's ask, checked. */
  prompt: string;
  config: LlmConfig;
  job: JobContext;
  /** The tools the plan may call (the bridge's, held when `hold`). */
  tools: AgentTool[];
  /** A local model's `num_ctx` for every call (the run's; no reload). */
  numCtx?: number;
  think?: boolean;
  /** The run's writes are held for review (48b). */
  hold: boolean;
  /** A priced Claude model's cap (46d). */
  maxCostUsd?: number;
  /** The model call; `chatJson` unless a test scripts one. */
  chat?: IntentChat;
  /** The preferred sites the online plan asks first (51g, b03). */
  preferredSites?: readonly string[];
  /**
   * 53b (w02): approve the online plan's held imports from the preferred
   * sources itself, at the end of the run (`autoApprove.ts`). Handed only to
   * a held plan run with the setting on, and called only by the online
   * plan — 57b (Db1): standalone, or as one part of an ask (`asPart`), at
   * the end of that part; absent, everything stays held.
   */
  autoApprove?: (
    proposed: OnlineOutcome["proposed"],
  ) => Promise<OnlineAutoImport[]>;
  /**
   * 54a: a taken slug is held at `<slug>-<site>` without asking (Settings ›
   * Tools › Advanced; 53b's Db12). Off or absent: held under its own slug,
   * and the card offers "Import as …".
   */
  renameTaken?: boolean;
  /**
   * 57d (Dd1): a follow-up to an online run — the conversation's first ask,
   * how it was read, the pages it was shown — which the online plan reads
   * with the follow-up's words, leaving those pages out.
   */
  followUp?: OnlineFollowUp;
  /**
   * 58e2: a follow-up to a whole-day plan — the plan before and where it
   * stands (saved or not) — which the plan intent reruns with the
   * follow-up's changes, keeping every meal they don't touch.
   */
  planFollowUp?: PlanFollowUp;
  /**
   * "Put them on my list" as a follow-up: the plan or the recipes the
   * conversation gave last.
   */
  before?: ThingsBefore;
  /**
   * 58e2: Settings › My days, when saved — what a days plan starts from
   * where its ask doesn't say. Absent: the planner's own defaults.
   */
  myDays?: MyDays;
  /** Settings › My days › Your usual week: what each weekday's dinner is. */
  usualWeek?: UsualWeek;
  /**
   * 57b (Db9): the pages a follow-up's conversation still holds (every
   * held `recipe_import` of the runs it continues), left out of a new
   * selection when the online plan runs with no `followUp` — a follow-up
   * asking `online` of a conversation that never searched, or its online
   * part — so it never picks (and imports itself) a page a card still
   * offers.
   */
  leaveOut?: readonly OnlineShown[];
  /**
   * 58d (D11, Dd4): the wishes the run was given (`spec.wishes`, checked):
   * the online plan uses them as written, never reading the ask's words for
   * them. Absent: read from the words.
   */
  wishes?: readonly Wish[];
  /** The recipes to compare, by slug (`compare`): the set, checked. */
  compare?: readonly string[];
  /**
   * 57d (Dd6): the `call_plan_<n>` ids the conversation used already; the
   * plan's own calls count on from the next.
   */
  callsBefore?: number;
  /**
   * **Tests only** (65i2): `readyToCook`'s stand-ins (its model steps), in
   * place of the run's own calls. The `agent` kind's handler never passes it.
   */
  readyStandIn?: ReadyOptions;
  now?: Date;
  /** The wall-time budget (the loop's default). */
  maxWallMs?: number;
  /** Each message the run adds, as it is added (the transcript). */
  onMessage: (message: AgentMessage) => void;
  /** Each model call's numbers as it ends (the transcript's `turn`). */
  onTurn: (turn: number, usage: AgentUsage, durationMs: number) => void;
}

/** A stop a plan cannot go on past: cancelled, or a budget. */
export class IntentStop extends Error {
  constructor(
    readonly stopReason: AgentStopReason,
    message?: string,
  ) {
    super(message ?? stopReason);
    this.name = "IntentStop";
  }
}

/** A tool's answer as a plan reads it. */
export interface ToolAnswer {
  /** The call's id in the conversation (`call_plan_<n>`). */
  call: string;
  /** The tool's answer, uncut (`undefined` for a call that failed outright). */
  raw: unknown;
  /** The call failed, or the tool answered `{error}`. */
  isError: boolean;
  /** The error's message, when there is one. */
  error?: string;
  /** The call was a write held for review. */
  held: boolean;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/** A tool answer's `{error: {message}}`, if it is one. */
function errorOf(raw: unknown): string | undefined {
  if (!isObject(raw) || !isObject(raw.error)) return undefined;
  return typeof raw.error.message === "string"
    ? raw.error.message
    : String(raw.error.code ?? "error");
}

/**
 * 57b: the `<n>` of a plan's call id (`call_plan_<n>`), or 0 for no id or
 * another kind of id (never one of a part's own).
 */
export function planCallNumber(id: string | undefined): number {
  const match = id ? /^call_plan_(\d+)$/.exec(id) : null;
  return match ? Number(match[1]) : 0;
}

/** A model call that failed or answered nothing usable: the plan goes on. */
export interface IntentProblem {
  task: string;
  problem: string;
}

/** The context a plan's results are capped to (as the loop's). */
function contextTokensOf(config: LlmConfig, numCtx?: number): number {
  return config.api === "anthropic"
    ? CLAUDE_AGENT_CONTEXT_TOKENS
    : (numCtx ?? LLM_NUM_CTX);
}

export class IntentRun {
  readonly ctx: CurationContext;
  /** The preferred sites the online plan asks first, in order (51g). */
  readonly preferredSites: readonly string[];
  /**
   * 53b: the curator's own approval of preferred-source imports, if on.
   * 57b (Db1, Roger's 56 b06, in place of 56b's Db10): while a part runs
   * (`asPart`) too, as a standalone run's — but handed only the imports
   * that part held itself (Db2: its own `call_plan_<n>`, from the part's
   * first call on), so no other part's call is ever approved.
   */
  get autoApprove(): IntentRunOptions["autoApprove"] {
    const approve = this.options.autoApprove;
    if (!approve || this.part === undefined) return approve;
    const from = this.partFrom;
    return (proposed) => {
      const own = proposed.filter((item) => planCallNumber(item.call) >= from);
      /* The rest say why they wait, as a standalone run's do. */
      for (const item of proposed) {
        if (own.includes(item)) continue;
        this.job.log.info(
          "agent.autoapprove",
          `held for you: ${item.name} (no held call of this part)`,
          { url: item.url, ...(item.call ? { call: item.call } : {}) },
        );
      }
      return approve(own);
    };
  }
  /** 54a: the advanced setting, "Rename taken slugs automatically". */
  readonly renameTaken: boolean;
  /** 57d: the online conversation a follow-up searches again in. */
  readonly followUp?: OnlineFollowUp;
  /** 57b (Db9): the conversation's held pages, left out of a new selection. */
  readonly leaveOut: readonly OnlineShown[];
  /**
   * 58d: the wishes the run was given — the whole ask's, so never while a
   * compound ask's part runs (a run given wishes is never split).
   */
  get wishes(): readonly Wish[] | undefined {
    return this.part === undefined ? this.options.wishes : undefined;
  }
  /** The recipes a comparison was given (never while a part runs). */
  get compare(): readonly string[] | undefined {
    return this.part === undefined ? this.options.compare : undefined;
  }
  /** 58e2: the whole-day plan a follow-up reruns (never while a part runs). */
  get planFollowUp(): PlanFollowUp | undefined {
    return this.part === undefined ? this.options.planFollowUp : undefined;
  }
  /** What a follow-up's "them" is (never a part's: `runCompound` says). */
  get before(): ThingsBefore | undefined {
    return this.part === undefined ? this.options.before : undefined;
  }
  /** 58e2: Settings › My days, when saved. */
  get myDays(): MyDays | undefined {
    return this.options.myDays;
  }

  /** Your usual week, when one is saved. */
  get usualWeek(): UsualWeek | undefined {
    return this.options.usualWeek;
  }
  /** 65i2, tests only: `readyToCook`'s stand-ins. */
  get readyStandIn(): ReadyOptions | undefined {
    return this.options.readyStandIn;
  }
  /**
   * The ask the plan reads: the person's, or (56b) while a compound ask's
   * part runs, that part's words (`asPart`).
   */
  get prompt(): string {
    return this.part ?? this.options.prompt;
  }
  readonly config: LlmConfig;
  readonly job: JobContext;
  readonly hold: boolean;
  readonly now: Date;
  readonly numCtx?: number;
  readonly local: boolean;
  usage: AgentUsage = emptyUsage();
  turns = 0;
  toolCalls = 0;
  readonly problems: IntentProblem[] = [];
  /** The writes held so far, for a part that points back at another's. */
  readonly heldWrites: HeldBefore[] = [];
  readonly signal: AbortSignal;

  private readonly options: IntentRunOptions;
  private readonly tools: Map<string, AgentTool>;
  private readonly chat: IntentChat;
  private readonly resultCap: number;
  private readonly wall = new AbortController();
  private readonly timer: ReturnType<typeof setTimeout>;
  private pending: string[] = [];
  private calls = 0;
  /** 56b: the words of the compound ask's part running now. */
  private part?: string;
  /** 57b: the number of the running part's first call (`call_plan_<n>`). */
  private partFrom = 0;
  private readonly started = Date.now();
  /** 65i2: a stop a task's model call met (`taskModel`, `afterTask`). */
  private taskStop: unknown;

  constructor(options: IntentRunOptions) {
    this.options = options;
    this.ctx = options.ctx;
    this.config = options.config;
    this.job = options.job;
    this.hold = options.hold;
    this.now = options.now ?? new Date();
    this.local = options.config.api !== "anthropic";
    if (this.local && options.numCtx) this.numCtx = options.numCtx;
    this.tools = new Map(options.tools.map((tool) => [tool.name, tool]));
    /* 61a review: the run counts its own calls (`count`), so they stay out
     * of the job's `meta.claude` — `/jobs` adds the two. */
    const chat = options.chat ?? chatJson;
    this.chat = (request) => chat({ ...request, countedByRun: true });
    this.preferredSites = options.preferredSites ?? [];
    this.renameTaken = options.renameTaken === true;
    if (options.followUp) this.followUp = options.followUp;
    this.leaveOut = options.leaveOut ?? [];
    this.calls = Math.max(0, Math.floor(options.callsBefore ?? 0));
    this.resultCap = Math.max(
      TOOL_RESULT_MIN_CHARS,
      Math.floor(
        contextTokensOf(options.config, options.numCtx) *
          CHARS_PER_TOKEN *
          TOOL_RESULT_SHARE,
      ),
    );
    const maxWallMs = options.maxWallMs ?? DEFAULT_AGENT_BUDGETS.maxWallMs;
    this.timer = setTimeout(() => this.wall.abort(), maxWallMs);
    this.signal = options.job.signal
      ? AbortSignal.any([options.job.signal, this.wall.signal])
      : this.wall.signal;
  }

  /**
   * 56b: run `fn` as one part of a compound ask — `prompt` is `words`, and
   * (57b, Db1) the curator approves only what an online part held itself,
   * as a standalone run does (D2) — and the ids of the tool calls it made
   * (`call_plan_<n>`), in order, with its result.
   */
  async asPart<T>(
    words: string,
    fn: () => Promise<T>,
  ): Promise<{ result: T; calls: string[] }> {
    const first = this.calls + 1;
    const before = this.part;
    const beforeFrom = this.partFrom;
    this.part = words;
    this.partFrom = first;
    try {
      const result = await fn();
      const calls: string[] = [];
      for (let n = first; n <= this.calls; n++) calls.push(`call_plan_${n}`);
      return { result, calls };
    } finally {
      this.part = before;
      this.partFrom = beforeFrom;
    }
  }

  /** The tool names the plan may call. */
  toolNames(): string[] {
    return [...this.tools.keys()];
  }

  has(name: string): boolean {
    return this.tools.has(name);
  }

  /**
   * 65a review: whether `web_search` answers a later results page — not
   * Claude's search with no SearXNG behind it (`AgentTool.pages`).
   */
  searchPages(): boolean {
    const search = this.tools.get("web_search");
    return !!search && search.pages !== false;
  }

  /** The job as the calls below hand it on: this run's signal. */
  private get run(): JobContext {
    return { ...this.job, signal: this.signal };
  }

  /** A line the next step's message carries (what the plan is doing). */
  say(text: string): void {
    if (text.trim()) this.pending.push(text.trim());
  }

  /** Why the run must stop now, if it must. */
  private stopNow(): IntentStop | undefined {
    if (!this.signal.aborted) return undefined;
    return this.job.signal?.aborted
      ? new IntentStop("cancelled")
      : new IntentStop(
          "budget:wall_time",
          `stopped: the wall-time budget (${Math.round((this.options.maxWallMs ?? DEFAULT_AGENT_BUDGETS.maxWallMs) / 1000)} s) ended`,
        );
  }

  check(): void {
    const stop = this.stopNow();
    if (stop) throw stop;
  }

  private add(message: AgentMessage): void {
    this.options.onMessage(message);
  }

  private result(call: AgentToolCall, outcome: CallOutcome): void {
    this.add({
      role: "tool",
      toolCallId: call.id,
      name: call.name,
      content: outcome.content,
      ...(outcome.isError ? { isError: true } : {}),
      ...(outcome.summary ? { summary: outcome.summary } : {}),
      ...(outcome.found ? { found: outcome.found } : {}),
      ...(outcome.held ? { held: outcome.held } : {}),
    });
  }

  /**
   * Call a tool as a step of the plan: an assistant message with the call
   * (and what was said since the last), then its result — as the loop
   * records a model's call.
   */
  async tool(
    name: string,
    input: Record<string, unknown>,
    /**
     * 56c: what the intent's code stamps on a held write (never a model's
     * call): `alternativeTo`, the earlier held call it is the other choice
     * to (the review saves one of the two at most); `afterPlan`, the held
     * plan a shopping add waits for; `expectItems`, a held
     * `group_set_items`' plan as it stood (review 1: the review refuses it
     * once the plan has changed); `name`, the plan's name for its phrase;
     * (58e2) `supersedes`, the earlier run's held plan this is a newer
     * version of; (63a) `tagsFromAsk`, a held import's tags are the ask's
     * own words; (65b) `tagsFromPage` and `tagNotes`, those read off the
     * page and what they rest on; (65i2) `expectRecipe`, a held
     * `recipe_update`'s recipe as it stood.
     */
    stamp: Pick<
      AgentHeld,
      | "alternativeTo"
      | "afterPlan"
      | "expectItems"
      | "expectRecipe"
      | "name"
      | "supersedes"
      | "tagsFromAsk"
      | "tagsFromPage"
      | "tagNotes"
    > = {},
  ): Promise<ToolAnswer> {
    this.check();
    /* 63g: a Claude run's search is priced (Claude's own), so the cost cap
     * is checked before it, as before a model call. */
    if (name === WEB_SEARCH_TOOL && !this.local) this.checkCost();
    this.calls += 1;
    const call: AgentToolCall = { id: `call_plan_${this.calls}`, name, input };
    this.add({
      role: "assistant",
      text: this.pending.join("\n\n"),
      toolCalls: [call],
    });
    this.pending = [];
    this.toolCalls += 1;
    let outcome: CallOutcome;
    try {
      outcome = await this.job.log.step(
        name,
        { id: call.id, plan: true },
        async (step) => {
          const ran = await runToolCall(call, this.tools, this.signal, {
            job: this.run,
            resultCap: this.resultCap,
            settleMs: TOOL_SETTLE_GRACE_MS,
            plan: true,
          });
          const failed = ran.isError
            ? ran.content
            : (errorOf(ran.raw) ?? undefined);
          if (failed) step.fail(failed.slice(0, 200));
          /* 63g (F15): the step says which search answered, and what a
           * Claude search cost — added to the run's usage and its cap. */
          if (name === WEB_SEARCH_TOOL) {
            const spent = searchSpendOf(ran.raw);
            step.set({
              backend:
                searchBackendOf(ran.raw) ?? (spent ? "claude" : "searxng"),
              ...(spent
                ? {
                    model: spent.model,
                    webSearchRequests: spent.webSearchRequests,
                    ...(spent.costEstimateUsd !== undefined
                      ? { costEstimateUsd: spent.costEstimateUsd }
                      : {}),
                  }
                : {}),
            });
            if (spent) this.spend(spent);
          }
          return ran;
        },
      );
    } catch (error) {
      if (error instanceof StoppedWhileRunning || this.signal.aborted) {
        this.result(
          call,
          error instanceof StoppedWhileRunning
            ? error.outcome
            : { content: errorContent(UNKNOWN_OUTCOME), isError: true },
        );
        throw this.stopNow() ?? new IntentStop("cancelled");
      }
      outcome = {
        content: errorContent(
          `${name} failed: ${(error as Error)?.message ?? String(error)}`,
        ),
        isError: true,
      };
    }
    const {
      alternativeTo,
      afterPlan,
      expectItems,
      expectRecipe,
      name: heldName,
      supersedes,
      tagsFromAsk,
      tagsFromPage,
      tagNotes,
    } = stamp;
    if (
      outcome.held &&
      (alternativeTo ||
        afterPlan ||
        expectItems ||
        expectRecipe ||
        heldName ||
        supersedes ||
        tagsFromAsk ||
        tagsFromPage?.length ||
        tagNotes?.length)
    ) {
      outcome = {
        ...outcome,
        held: {
          ...outcome.held,
          ...(alternativeTo ? { alternativeTo } : {}),
          ...(afterPlan ? { afterPlan } : {}),
          ...(expectItems ? { expectItems } : {}),
          ...(expectRecipe ? { expectRecipe } : {}),
          ...(heldName ? { name: heldName } : {}),
          ...(supersedes ? { supersedes } : {}),
          ...(tagsFromAsk ? { tagsFromAsk } : {}),
          ...(tagsFromPage?.length ? { tagsFromPage } : {}),
          ...(tagNotes?.length ? { tagNotes } : {}),
        },
      };
    }
    this.result(call, outcome);
    if (outcome.held) {
      this.heldWrites.push({
        id: call.id,
        tool: name,
        input,
        held: outcome.held,
      });
    }
    const error = outcome.isError ? outcome.content : errorOf(outcome.raw);
    return {
      call: call.id,
      raw: outcome.raw,
      isError: error !== undefined,
      ...(error !== undefined ? { error } : {}),
      held: outcome.held !== undefined,
    };
  }

  /** What is left of the cost cap, or `undefined` (no cap). */
  private costLeft(): number | undefined {
    const cap = this.options.maxCostUsd;
    if (cap === undefined) return undefined;
    return Math.max(0, cap - (this.usage.costEstimateUsd ?? 0));
  }

  /**
   * 65i2: the run's own model for a task's model steps (65i's ready parts):
   * its config — on a local run the local model, never a separate task
   * default — its signal (the wall time), and a call counted as the run's
   * own (`count`: its usage, the live budget, the $1 cap), checked against
   * the budgets before it runs. A stop it meets (a budget, a cancel, 62i's
   * full GPU) is kept for `afterTask`, which the caller runs once the task
   * returns: the task's own parts catch what they call.
   */
  taskModel(): {
    config: LlmConfig;
    chat: IntentChat;
    signal: AbortSignal;
    job: JobContext;
  } {
    const chat: IntentChat = async (request) => {
      try {
        this.check();
        this.checkCost();
        /* A local run's own context when the task's fits in it: one load. */
        const numCtx =
          this.numCtx && (request.numCtx ?? 0) <= this.numCtx
            ? this.numCtx
            : request.numCtx;
        const answer = await this.chat({
          ...request,
          config: this.config,
          ...(numCtx ? { numCtx } : {}),
          signal: this.signal,
          job: this.run,
        });
        this.count(
          answer.promptTokens,
          answer.outputTokens,
          answer.durationMs ?? 0,
        );
        return answer;
      } catch (error) {
        const stop =
          error instanceof IntentStop || error instanceof GpuFullError
            ? error
            : this.stopNow();
        if (stop && !this.taskStop) this.taskStop = stop;
        throw error;
      }
    };
    return { config: this.config, chat, signal: this.signal, job: this.run };
  }

  /** 65i2: rethrow a stop a task's calls met, then check the budgets. */
  afterTask(): void {
    const stop = this.taskStop;
    this.taskStop = undefined;
    if (stop) throw stop;
    this.check();
    this.checkCost();
  }

  /** The run's budgets, before a step that may call the model (65i2). */
  checkBudgets(): void {
    this.check();
    this.checkCost();
  }

  private checkCost(): void {
    const cap = this.options.maxCostUsd;
    const spent = this.usage.costEstimateUsd;
    if (cap !== undefined && spent !== undefined && spent >= cap) {
      throw new IntentStop(
        "budget:cost",
        `${costBudgetWords(cap)}: about ${dollarText(spent)} spent`,
      );
    }
  }

  /**
   * 63g: what a Claude web search spent (its tokens and the search, priced
   * on the search's own model), added to the run's usage — and written as a
   * `turn` record's numbers, so the live budget moves — without counting a
   * turn: the plan's turns stay its own model calls.
   */
  private spend({ model: _model, durationMs, ...usage }: SearchSpend): void {
    void _model;
    this.usage = addUsage(this.usage, usage);
    this.options.onTurn(this.turns, usage, durationMs);
  }

  private count(
    promptTokens: number | undefined,
    outputTokens: number | undefined,
    durationMs: number,
    calls = 1,
    cost?: number,
  ): void {
    const turn: AgentUsage = {
      ...emptyUsage(),
      inputTokens: promptTokens ?? 0,
      outputTokens: outputTokens ?? 0,
    };
    const priced =
      cost ??
      (this.local
        ? undefined
        : claudeCostEstimate(this.config.model, {
            inputTokens: turn.inputTokens,
            outputTokens: turn.outputTokens,
            cacheReadTokens: 0,
            cacheWriteTokens: 0,
            webSearchRequests: 0,
          }));
    if (priced !== undefined) turn.costEstimateUsd = priced;
    this.usage = addUsage(this.usage, turn);
    this.turns += calls;
    this.options.onTurn(this.turns, turn, durationMs);
  }

  /**
   * One schema-bound model call (`llm.intent`, `task` naming it): the parsed
   * answer — still to be checked by the caller — or `undefined` when the
   * call failed (said in the log and `problems`; the plan goes on with what
   * code can do). Throws only to stop (a cancel, a budget) — and (62i) on a
   * full GPU, which every later call would meet too: the run ends with its
   * message, to be picked up on Claude, rather than going on without the
   * model.
   */
  async json(
    task: string,
    request: {
      system: string;
      user: string;
      schema: Record<string, unknown>;
      schemaName: string;
    },
  ): Promise<unknown> {
    this.check();
    this.checkCost();
    try {
      const answer = await this.job.log.step(
        "llm.intent",
        { task, model: readerLabel(this.config) },
        (step) =>
          this.chat({
            ...request,
            step,
            config: this.config,
            ...(this.numCtx ? { numCtx: this.numCtx } : {}),
            ...(this.options.think ? { think: true } : {}),
            signal: this.signal,
            job: this.run,
          }),
      );
      this.count(
        answer.promptTokens,
        answer.outputTokens,
        answer.durationMs ?? 0,
      );
      return answer.data;
    } catch (error) {
      const stop = this.stopNow();
      if (stop) throw stop;
      if (error instanceof GpuFullError) throw error;
      const problem = error instanceof Error ? error.message : String(error);
      this.problems.push({ task, problem });
      this.job.log.warn(
        "intent",
        `${task}: the model call failed (${problem})`,
      );
      return undefined;
    }
  }

  /** `judgeRecipes` on this run's model, context, job and budget (51c). */
  async judge(
    criterion: string,
    slugs: readonly string[],
  ): Promise<JudgeResult> {
    this.check();
    this.checkCost();
    const left = this.costLeft();
    try {
      const result = await judgeRecipes(this.ctx, {
        criterion,
        slugs,
        model: this.config,
        job: this.run,
        ...(this.numCtx ? { numCtx: this.numCtx } : {}),
        ...(this.options.think ? { think: true } : {}),
        ...(left !== undefined ? { maxCostUsd: left } : {}),
        chat: this.chat,
      });
      if (result.calls > 0) {
        this.count(
          result.promptTokens,
          result.outputTokens,
          result.durationMs,
          result.calls,
          result.costEstimateUsd,
        );
      }
      return result;
    } catch (error) {
      throw this.stopNow() ?? error;
    }
  }

  /** The answer: the run's last message. */
  answer(text: string): void {
    const said = this.pending.join("\n\n");
    this.pending = [];
    this.add({
      role: "assistant",
      text: said ? `${said}\n\n${text}` : text,
      toolCalls: [],
    });
  }

  /** End the run's timer (always, however it ended). */
  close(): void {
    clearTimeout(this.timer);
  }

  get durationMs(): number {
    return Date.now() - this.started;
  }
}
