/**
 * `web_search` for an intent's plan on a Claude run (63g, F15): Anthropic's
 * web search in place of SearXNG. Roger, 2026-12-09: "Use Claude where
 * possible for recipe AI curation/searching" — that week SearXNG's Brave,
 * DuckDuckGo and Google were down and Bing answered a query's first word.
 *
 * The plan's code asks the searches (51b), so there is no model turn to
 * hang Anthropic's server tool on, as the open loop does (44b). Each search
 * is therefore one small Messages request of its own: a cheap model
 * (`CLAUDE_SEARCH_MODEL`, or `RECIPE_SEARCH_CLAUDE_MODEL`) told to call the
 * basic `web_search` tool once (`max_uses: 1`) with the query as given and
 * say "done". The rows are the `web_search_tool_result` block's — `url`,
 * `title` and `page_age`; the API gives no snippet in clear (its
 * `encrypted_content` is the model's to read), so a row has none. The
 * model's words are never read.
 *
 * - **`site`** is the tool's `allowed_domains`, not a `site:` term.
 * - **`page`** (53g's later results page) is SearXNG's alone: Anthropic's
 *   search has no paging. With SearXNG configured a later page is asked of
 *   it; without, it answers no rows and spends nothing.
 * - **Cost.** The request's tokens and its search ($10 per 1,000) are
 *   priced on the search model and answered as `spent`; the plan's runner
 *   adds them to the run's usage and checks its cost cap before each search
 *   (`IntentRun.tool`, 46d).
 * - **Fallback.** An API error (after `postClaude`'s one retry), a search
 *   error block (`too_many_requests`, `unavailable`…) or no search at all
 *   falls back to SearXNG when it is configured, saying why (`fellBack`);
 *   otherwise it is a `search_failed` tool error.
 * - **The step log** says which backend answered, the model and the cost.
 *
 * Its results are the web's words, as SearXNG's are: `untrusted` (E7).
 * Tests stub `fetch`; nothing here is called with a real key by a test.
 */
import type { z } from "zod";
import {
  LlmError,
  assertSecureClaude,
  postClaude,
  takesEffort,
  type LlmConfig,
} from "../../llm/client";
import { claudeCostEstimate } from "../../llm/cost";
import {
  ANTHROPIC_WEB_SEARCH_TOOL_TYPE,
  SERVER_TOOL_NAMES,
  claudeUsage,
} from "../../llm/tools";
import type { AgentTool, AgentToolContext, AgentUsage } from "../types";
import { WEB_SEARCH_TOOL } from "./names";
import {
  parseToolInput,
  toolError,
  toolInputSchema,
  type ToolErrorObject,
} from "./schema";
import {
  CallSchema,
  DESCRIPTION,
  InputSchema,
  WEB_SEARCH_MAX_RESULTS,
  clean,
  unreachableHost,
  webSearch,
  type WebSearchOptions,
  type WebSearchResult,
} from "./webSearch";

/** The model that drives one search: the cheapest that has the tool. */
export const CLAUDE_SEARCH_MODEL = "claude-haiku-5-5";
/** Room for the call and "done" (and a little thinking), never an essay. */
export const CLAUDE_SEARCH_MAX_TOKENS = 1024;
export const CLAUDE_SEARCH_TIMEOUT_MS = 60_000;

/** `RECIPE_SEARCH_CLAUDE_MODEL`, or `CLAUDE_SEARCH_MODEL`. */
export function claudeSearchModel(
  env: NodeJS.ProcessEnv = process.env,
): string {
  return env.RECIPE_SEARCH_CLAUDE_MODEL?.trim() || CLAUDE_SEARCH_MODEL;
}

export const CLAUDE_SEARCH_SYSTEM =
  "You run one web search for a program that reads the search results itself. " +
  "Call web_search exactly once, with the query you are given, word for word. " +
  "Then reply with the single word: done. Do not answer, summarize or search again.";

/** Which service answered a plan's search. */
export type SearchBackend = "claude" | "searxng";

/** What one Claude search cost: its usage, priced on the search model. */
export interface SearchSpend extends AgentUsage {
  model: string;
  durationMs: number;
}

/** A plan search's answer: SearXNG's shape, and who answered. */
export interface PlanSearchResult extends WebSearchResult {
  backend: SearchBackend;
  /** Claude's search failed, or found nothing, and SearXNG answered: why. */
  fellBack?: string;
  /** …and it was no failure: Claude's search answered, with no rows. */
  emptyFellBack?: true;
  /** The query the search model ran, when it is not the plan's (review 5). */
  asked?: string;
  /** The Claude request's tokens and search, also when it then fell back. */
  spent?: SearchSpend;
}

export interface ClaudeSearchOptions {
  /** The run's Claude API config: its URL and key; the model is the search's. */
  config: LlmConfig;
  /** Default `claudeSearchModel()`. */
  model?: string;
  maxResults?: number;
  timeoutMs?: number;
  /** SearXNG, when configured: the fallback, and later pages. */
  fallback?: WebSearchOptions & { searchUrl: string };
}

/**
 * A run's breaker (review 3): how many Claude searches failed in a row,
 * and — after a refused request or key (400, 401, 403), or
 * `CLAUDE_SEARCH_MAX_FAILURES` in a row — why the rest of the run's
 * searches go straight to SearXNG (or fail at once, without it).
 */
export interface ClaudeSearchState {
  failures: number;
  off?: string;
}

/** Failures in a row before the run stops asking Claude's search. */
export const CLAUDE_SEARCH_MAX_FAILURES = 2;

/** Whether two queries are one but for case and spacing. */
function sameQuery(a: string, b: string): boolean {
  const flat = (text: string) => text.replace(/\s+/g, " ").trim().toLowerCase();
  return flat(a) === flat(b);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/** `https://www.example.com/x` → `www.example.com`: an `allowed_domains` entry. */
function siteDomain(site: string): string {
  return site
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/.*$/, "");
}

/** The Messages request for one search. Exported for tests. */
export function claudeSearchBody(
  input: { query: string; site?: string },
  model: string,
): Record<string, unknown> {
  const domain = input.site ? siteDomain(input.site) : "";
  return {
    model,
    max_tokens: CLAUDE_SEARCH_MAX_TOKENS,
    system: CLAUDE_SEARCH_SYSTEM,
    messages: [{ role: "user", content: `Search the web for: ${input.query}` }],
    tools: [
      {
        type: ANTHROPIC_WEB_SEARCH_TOOL_TYPE,
        name: SERVER_TOOL_NAMES.web_search,
        max_uses: 1,
        ...(domain ? { allowed_domains: [domain] } : {}),
      },
    ],
    ...(takesEffort(model) ? { output_config: { effort: "low" } } : {}),
  };
}

/**
 * A response's search rows — every `web_search_tool_result` block's
 * results, http(s) only, each URL once, at most `maxResults` — or the
 * search's error code, or `none` when the model never searched. Exported
 * for tests.
 */
export function readSearchBlocks(
  content: unknown,
  maxResults = WEB_SEARCH_MAX_RESULTS,
):
  | { results: WebSearchResult["results"]; asked?: string }
  | { errorCode: string } {
  const results: WebSearchResult["results"] = [];
  const seen = new Set<string>();
  let searched = false;
  let errorCode: string | undefined;
  let asked: string | undefined;
  for (const block of Array.isArray(content) ? content : []) {
    if (!isObject(block)) continue;
    if (block.type === "server_tool_use" && isObject(block.input)) {
      asked ??= clean(block.input.query);
      continue;
    }
    if (block.type !== "web_search_tool_result") continue;
    if (!Array.isArray(block.content)) {
      /* An error is one object, not a list (the docs' "Errors"). */
      errorCode ??=
        isObject(block.content) && typeof block.content.error_code === "string"
          ? block.content.error_code
          : "unreadable";
      continue;
    }
    searched = true;
    for (const row of block.content) {
      if (!isObject(row) || results.length >= maxResults) continue;
      const link = clean(row.url);
      if (!link || !URL.canParse(link)) continue;
      const parsed = new URL(link);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") continue;
      if (unreachableHost(parsed) || seen.has(parsed.href)) continue;
      seen.add(parsed.href);
      const pageAge = clean(row.page_age)?.slice(0, 60);
      results.push({
        title: clean(row.title) ?? parsed.hostname,
        url: parsed.href,
        ...(pageAge ? { pageAge } : {}),
      });
    }
  }
  if (searched) return { results, ...(asked ? { asked } : {}) };
  return { errorCode: errorCode ?? "none" };
}

/** A search error code, in words. */
function errorWords(code: string): string {
  switch (code) {
    case "none":
      return "the model did not search";
    case "too_many_requests":
      return "its rate limit was reached (too_many_requests)";
    case "unavailable":
      return "it was unavailable";
    default:
      return `it answered ${code}`;
  }
}

/**
 * One plan search through Claude. Exported for tests; the tool is
 * `claudeSearchTool`.
 */
export async function claudeWebSearch(
  input: { query: string; site?: string; page?: number },
  ctx: AgentToolContext,
  options: ClaudeSearchOptions,
  state?: ClaudeSearchState,
): Promise<PlanSearchResult | ToolErrorObject> {
  const { fallback } = options;
  const searxng = async (
    fellBack?: string,
    spent?: SearchSpend,
    empty = false,
  ): Promise<PlanSearchResult | ToolErrorObject> => {
    const answer = await webSearch(input, ctx, fallback!);
    if ("error" in answer) {
      /* Review 4: both failed — Claude's reason and its spend are kept. */
      if (answer.error.code === "cancelled" || (!fellBack && !spent)) {
        return answer;
      }
      /* Claude answered, with nothing: SearXNG failing too leaves that
       * answer standing — an empty search, not a failed one. */
      if (empty) {
        return {
          query: input.query,
          results: [],
          backend: "claude",
          ...(spent ? { spent } : {}),
        };
      }
      return toolError(
        answer.error.code,
        fellBack
          ? `${fellBack}; SearXNG: ${answer.error.message}`
          : answer.error.message,
        {
          ...(answer.error.status !== undefined
            ? { status: answer.error.status }
            : {}),
          ...(spent ? { spent } : {}),
        },
      );
    }
    return {
      ...answer,
      backend: "searxng",
      ...(fellBack ? { fellBack } : {}),
      ...(empty ? { emptyFellBack: true as const } : {}),
      ...(spent ? { spent } : {}),
    };
  };

  /* A later results page: SearXNG's, or nothing (no request, no cost). */
  if (input.page && input.page > 1) {
    if (fallback) return searxng();
    return {
      query: input.query,
      page: input.page,
      results: [],
      backend: "claude",
    };
  }

  const model = options.model ?? claudeSearchModel();
  /* Review 3: Claude's search is off for the rest of the run. */
  if (state?.off) {
    if (fallback) return searxng(state.off);
    return toolError("search_failed", state.off);
  }
  const config: LlmConfig = { ...options.config, model };
  const started = Date.now();
  let spent: SearchSpend | undefined;
  let failed: string;
  /* A failure no later search would get past: a refused request or key. */
  let final = false;
  try {
    assertSecureClaude(config);
    const body = await postClaude(
      config,
      JSON.stringify(claudeSearchBody(input, model)),
      {
        timeoutMs: options.timeoutMs ?? CLAUDE_SEARCH_TIMEOUT_MS,
        signal: ctx.signal,
      },
    );
    const usage = claudeUsage(body.usage);
    const cost = claudeCostEstimate(model, usage);
    spent = {
      ...usage,
      ...(cost !== undefined ? { costEstimateUsd: cost } : {}),
      model,
      durationMs: Date.now() - started,
    };
    const read = readSearchBlocks(body.content, options.maxResults);
    if ("results" in read) {
      if (state) state.failures = 0;
      /* Review 5: the query Haiku ran, when it is not the plan's. */
      const rewritten =
        read.asked !== undefined && !sameQuery(read.asked, input.query)
          ? read.asked
          : undefined;
      ctx.job?.log.info(
        WEB_SEARCH_TOOL,
        `Claude's web search answered: ${read.results.length} result${read.results.length === 1 ? "" : "s"}`,
        {
          backend: "claude",
          model,
          results: read.results.length,
          ...(rewritten ? { asked: rewritten } : {}),
          inputTokens: usage.inputTokens,
          outputTokens: usage.outputTokens,
          webSearchRequests: usage.webSearchRequests,
          ...(cost !== undefined ? { costEstimateUsd: cost } : {}),
        },
      );
      /* Review 2: nothing found — a preferred site Anthropic's index does
       * not hold, or a query it has nothing for — is asked of SearXNG. */
      if (read.results.length === 0 && fallback) {
        const why = `Claude's web search found nothing for “${input.query}”${input.site ? ` on ${siteDomain(input.site)}` : ""}`;
        ctx.job?.log.info(WEB_SEARCH_TOOL, `${why} — asking SearXNG too`, {
          backend: "searxng",
          model,
          fellBack: true,
          empty: true,
        });
        return searxng(why, spent, true);
      }
      return {
        query: input.query,
        results: read.results,
        backend: "claude",
        ...(rewritten ? { asked: rewritten } : {}),
        spent,
      };
    }
    failed =
      read.errorCode === "none" &&
      typeof body.stop_reason === "string" &&
      body.stop_reason !== "end_turn"
        ? `${errorWords("none")} (it stopped with ${body.stop_reason})`
        : errorWords(read.errorCode);
  } catch (error) {
    if (ctx.signal.aborted)
      return toolError("cancelled", "The run was stopped");
    if (!(error instanceof LlmError)) throw error;
    failed = error.message;
    final =
      error.kind === "unconfigured" ||
      error.status === 400 ||
      error.status === 401 ||
      error.status === 403;
  }
  if (ctx.signal.aborted) return toolError("cancelled", "The run was stopped");
  const why = `Claude's web search failed: ${failed}`.slice(0, 300);
  /* Review 3: a refused request or key, or two failures in a row, and the
   * rest of the run's searches skip Claude — said once, here. */
  if (state) {
    state.failures += 1;
    if (final || state.failures >= CLAUDE_SEARCH_MAX_FAILURES) {
      state.off =
        `Claude's web search is off for the rest of this run (${failed})`.slice(
          0,
          300,
        );
      ctx.job?.log.warn(WEB_SEARCH_TOOL, state.off, {
        backend: fallback ? "searxng" : "claude",
        model,
        off: true,
      });
    }
  }
  if (!fallback) {
    ctx.job?.log.warn(WEB_SEARCH_TOOL, why, { backend: "claude", model });
    return toolError("search_failed", why, spent ? { spent } : {});
  }
  ctx.job?.log.warn(WEB_SEARCH_TOOL, `${why} — asking SearXNG instead`, {
    backend: "searxng",
    model,
    fellBack: true,
  });
  return searxng(why, spent);
}

/**
 * The plan's `web_search` on a Claude run: Anthropic's search, SearXNG
 * behind it when `fallback` is given. One tool is one run's: its breaker
 * (`ClaudeSearchState`) lasts as long as it does.
 */
export function claudeSearchTool(options: ClaudeSearchOptions): AgentTool {
  const state: ClaudeSearchState = { failures: 0 };
  return {
    name: WEB_SEARCH_TOOL,
    /* 65a review: no SearXNG, no later results page — the plan asks none. */
    ...(options.fallback ? {} : { pages: false as const }),
    description: DESCRIPTION,
    inputSchema: toolInputSchema(InputSchema),
    untrusted: true,
    async run(input, ctx) {
      if (ctx.signal.aborted) {
        return toolError("cancelled", "The run was stopped");
      }
      const parsed = await parseToolInput(WEB_SEARCH_TOOL, CallSchema, input);
      if (!parsed.ok) return parsed.error;
      return claudeWebSearch(
        parsed.data as z.output<typeof CallSchema>,
        ctx,
        options,
        state,
      );
    },
  };
}

/** A tool answer's `backend`, if it says one. */
export function searchBackendOf(raw: unknown): SearchBackend | undefined {
  if (!isObject(raw)) return undefined;
  return raw.backend === "claude" || raw.backend === "searxng"
    ? raw.backend
    : undefined;
}

/**
 * A tool answer's `spent` (a result's, or a failed search's error's), as
 * usage the run can add; `undefined` when it carries none.
 */
export function searchSpendOf(raw: unknown): SearchSpend | undefined {
  if (!isObject(raw)) return undefined;
  const spent = isObject(raw.spent)
    ? raw.spent
    : isObject(raw.error) && isObject(raw.error.spent)
      ? raw.error.spent
      : undefined;
  if (!spent) return undefined;
  const count = (value: unknown) =>
    typeof value === "number" && Number.isFinite(value) && value > 0
      ? value
      : 0;
  return {
    inputTokens: count(spent.inputTokens),
    outputTokens: count(spent.outputTokens),
    cacheReadTokens: count(spent.cacheReadTokens),
    cacheWriteTokens: count(spent.cacheWriteTokens),
    webSearchRequests: count(spent.webSearchRequests),
    webFetchRequests: count(spent.webFetchRequests),
    ...(typeof spent.costEstimateUsd === "number" &&
    Number.isFinite(spent.costEstimateUsd)
      ? { costEstimateUsd: spent.costEstimateUsd }
      : {}),
    model: typeof spent.model === "string" ? spent.model : "",
    durationMs: count(spent.durationMs),
  };
}
