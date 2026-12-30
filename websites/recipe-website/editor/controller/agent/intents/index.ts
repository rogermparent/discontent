/**
 * An intent's plan, run (51b): `online`, `mine` or `plan` — and since 54c
 * `homepage`, `pantry` and `shopping`, and since 65i2 `ready`
 * (`PLANNED_INTENTS`) — in code, through `IntentRun` — the prompt, each step's tool call and
 * result, each model call's numbers, the answer — and how it ended, in the
 * loop's own terms (`AgentStopReason`), so `runAgentJob` records it exactly
 * as it records a loop run. `organize` and `any` are the loop's.
 */
import { recipeIndexExists } from "../../curation/importList";
import { GpuFullError, LlmError } from "../../llm/client";
import type { AgentStopReason, AgentUsage } from "../types";
import {
  linesAnswer,
  runCompound,
  splitAsk,
  type AskPart,
  type LineUnread,
  type PartContext,
  type PartRun,
  type PartsOutcome,
} from "./compound";
import type { AgentIntent } from "./guess";
import { runCompare, type CompareOutcome } from "./compare";
import { runHomepage } from "./homepage";
import { changesAnswer, type ChangesOutcome } from "./lists";
import { runMine, type MineOutcome } from "./mine";
import { runOnline, type OnlineOutcome } from "./online";
import { runPantry } from "./pantry";
import { runReady, type ReadyOutcome } from "./ready";
import { runPlan, type PlanOutcome } from "./plan";
import {
  looksLikeRemoval,
  removalAsk,
  runPlanRemove,
  runRemovalUnclear,
} from "./planRemove";
import { replaceAsk, runPlanReplace } from "./planReplace";
import { runPlanFollowUp } from "./planFollow";
import { runShopping } from "./shopping";
import { IntentRun, IntentStop, type IntentRunOptions } from "./runner";

export type IntentOutcome =
  | OnlineOutcome
  | MineOutcome
  | PlanOutcome
  | ChangesOutcome
  | ReadyOutcome
  | CompareOutcome
  | PartsOutcome;

export type PlannedIntent = Extract<
  AgentIntent,
  | "online"
  | "mine"
  | "plan"
  | "homepage"
  | "pantry"
  | "shopping"
  | "ready"
  | "compare"
>;

export interface IntentPlanResult {
  text: string;
  stopReason: AgentStopReason;
  error?: string;
  /** 62i: the `error` was a full GPU (a `GpuFullError`). */
  gpuFull?: true;
  usage: AgentUsage;
  turns: number;
  toolCalls: number;
  durationMs: number;
  outcome?: IntentOutcome;
  /** Model calls that failed and that the plan went on without. */
  problems: { task: string; problem: string }[];
}

const PLANS: Record<
  PlannedIntent,
  (run: IntentRun) => Promise<{ text: string; outcome: IntentOutcome }>
> = {
  online: runOnline,
  mine: runMine,
  /* 55c: "take the pernil off my Christmas plan" takes a dish off a named
   * plan (one held `group_remove_item`); every other ask makes a plan. */
  plan: (run): Promise<{ text: string; outcome: IntentOutcome }> => {
    const removal = removalAsk(run.prompt);
    if (removal) return runPlanRemove(run, removal);
    /* 56c: "replace my Christmas plan with …" holds Replace (one
     * `group_set_items`, built here) and Save as a new plan, as choices. */
    const replace = replaceAsk(run.prompt);
    if (replace) return runPlanReplace(run, replace);
    /* 58e2: a follow-up to a whole-day plan plans it again with its
     * changes, keeping every meal they don't touch. */
    const follow = run.planFollowUp;
    if (follow) return runPlanFollowUp(run, follow);
    /* Review 1: a removal it can't read holds nothing — never a new plan
     * with the dish on it, the opposite of the ask. */
    if (looksLikeRemoval(run.prompt)) return runRemovalUnclear(run);
    return runPlan(run);
  },
  homepage: runHomepage,
  pantry: runPantry,
  shopping: runShopping,
  /* 65i2: "get the pernil ready to cook": one held recipe_update each. */
  ready: runReady,
  /* "Compare my millionaire shortbreads": reads only. */
  compare: runCompare,
};

/** The web search an online part needs, and isn't here (56b). */
const NO_WEB_SEARCH =
  "it finds recipes on the web, and there is no web search here (RECIPE_SEARCH_URL)";

/**
 * One part of a compound ask (56b), through its own intent: a removal by
 * 55c's path; a new plan with what an earlier part carried; any other by
 * its intent's plan, reading the part's words (`IntentRun.asPart`).
 */
async function runPart(
  run: IntentRun,
  part: AskPart,
  context: PartContext,
): Promise<PartRun> {
  if (part.removal) return runPlanRemove(run, part.removal);
  /* 56c's replace, as a part: Replace or Save as a new plan, held. */
  if (part.replace) return runPlanReplace(run, part.replace);
  if (part.intent === "plan") {
    return runPlan(run, context);
  }
  /* "Put them on my list": what an earlier part gave. */
  if (part.intent === "shopping") {
    return runShopping(run, {
      ...(context.before ? { before: context.before } : {}),
    });
  }
  return (await PLANS[part.intent](run)) as PartRun;
}

/**
 * 57a (D4): an ask of several lines that holds nothing — a line it couldn't
 * read or run, or too many — answered in general terms ("I read 3 asks;
 * line 2 (“…”) I couldn't read, so I changed nothing"), as a note on an
 * empty change list, as 55c's unclear removal is.
 */
function linesUnread(
  run: IntentRun,
  unread: LineUnread,
): { text: string; outcome: ChangesOutcome } {
  const outcome: ChangesOutcome = {
    kind: "plan",
    changes: [],
    notes: [linesAnswer(unread)],
    lines: unread.lines,
  };
  return { text: changesAnswer(outcome, run.hold), outcome };
}

/**
 * The plan for `intent`'s ask — 56b first: a removal (or 56c's replace)
 * that goes on is split into parts, each run through its own intent and
 * held on its own, whatever intent the whole ask guessed ("…, then put the
 * pernil on the shopping list" guesses the list's). One the split can't
 * read holds nothing and says what it couldn't: 55c's Dc2-2 for a removal,
 * 56c's Dc11 for a replace. 57a: an ask of several lines is split by its
 * lines; one line it can't read holds nothing and is named (`linesUnread`).
 */
async function runAsked(
  intent: PlannedIntent,
  run: IntentRun,
): Promise<{ text: string; outcome: IntentOutcome }> {
  /* 57d (Dd1): a follow-up to an online run is one new search, unsplit —
   * 58d (Dd4): and so is an online ask given its wishes (Run again), and
   * (58e1, De7) a plan ask given them. */
  if (
    run.followUp ||
    /* 58e2: a follow-up to a whole-day plan, one rerun. */
    (intent === "plan" && run.planFollowUp) ||
    ((intent === "online" || intent === "plan") && run.wishes) ||
    /* The recipes to compare are given: the words only name the dish. */
    (intent === "compare" && run.compare)
  ) {
    return PLANS[intent](run);
  }
  const split = splitAsk(run.prompt);
  if (split) {
    /* 57a (D4): an ask of several lines, one of them unread: nothing held,
     * the line named. */
    if ("lineUnread" in split) return linesUnread(run, split.lineUnread);
    /* Nothing held: what it couldn't read, or run here, said. */
    const unread = (text: string, why?: string) => {
      const removal = removalAsk(run.prompt);
      if (removal) {
        return runPlanRemove(run, {
          ...removal,
          unread: { text, ...(why ? { why } : {}) },
        });
      }
      const replace = replaceAsk(run.prompt);
      if (!replace) {
        /* "Find three soups online and put them on my list", with no web. */
        const outcome: ChangesOutcome = {
          kind: "shopping",
          changes: [],
          notes: [
            `“${text}” can't run here${why ? `, as ${why}` : ""}, so I changed nothing.`,
          ],
        };
        return Promise.resolve({
          text: changesAnswer(outcome, run.hold),
          outcome,
        });
      }
      return runPlanReplace(run, {
        ...replace,
        unread: { text, ...(why ? { why } : {}) },
      });
    };
    if ("unsure" in split) return unread(split.unsure.unread);
    const offline = split.parts.find(
      (part) => part.intent === "online" && !run.has("web_search"),
    );
    if (offline) {
      return split.lines !== undefined && offline.line !== undefined
        ? linesUnread(run, {
            lines: split.lines,
            line: offline.line,
            text: offline.text,
            why: "offline",
          })
        : unread(offline.text, NO_WEB_SEARCH);
    }
    return runCompound(run, split.parts, (part, context) =>
      runPart(run, part, context),
    );
  }
  return PLANS[intent](run);
}

/**
 * The answer when the recipe index is not built (51b review 3): every plan
 * reads it to know what you have, and an unbuilt one reads as empty — so
 * online would propose what you already have, mine find nothing and plan
 * resolve nothing. Stop and say so instead.
 */
export const NO_INDEX_ANSWER =
  "I can't tell what you already have: the recipe index isn't built here, so I stopped before searching. Reindex (`recipes reindex`, or restart the editor) and ask again.";

/** Run `intent`'s plan. Never throws: the result says how it ended. */
export async function runIntentPlan(
  intent: PlannedIntent,
  options: IntentRunOptions,
): Promise<IntentPlanResult> {
  const run = new IntentRun(options);
  options.onMessage({ role: "user", text: options.prompt });
  const ended = (
    stopReason: AgentStopReason,
    extra: {
      text?: string;
      error?: string;
      gpuFull?: true;
      outcome?: IntentOutcome;
    } = {},
  ): IntentPlanResult => ({
    text: extra.text ?? "",
    stopReason,
    ...(extra.error ? { error: extra.error } : {}),
    ...(extra.gpuFull ? { gpuFull: true as const } : {}),
    usage: run.usage,
    turns: run.turns,
    toolCalls: run.toolCalls,
    durationMs: run.durationMs,
    ...(extra.outcome ? { outcome: extra.outcome } : {}),
    problems: run.problems,
  });
  try {
    if (!(await recipeIndexExists(options.ctx))) {
      options.job.log.warn("intent", "the recipe index is not built");
      run.answer(NO_INDEX_ANSWER);
      return ended("done", { text: NO_INDEX_ANSWER });
    }
    const { text, outcome } = await runAsked(intent, run);
    run.answer(text);
    return ended("done", { text, outcome });
  } catch (error) {
    if (error instanceof IntentStop) {
      return ended(
        error.stopReason,
        error.stopReason === "cancelled" ? {} : { error: error.message },
      );
    }
    if (run.signal.aborted && options.job.signal?.aborted) {
      return ended("cancelled");
    }
    const message =
      error instanceof LlmError
        ? error.message
        : `the ${intent} plan failed: ${(error as Error)?.message ?? String(error)}`;
    return ended("error", {
      error: message,
      /* 62i: a full GPU's stop can be picked up on Claude. */
      ...(error instanceof GpuFullError ? { gpuFull: true as const } : {}),
    });
  } finally {
    run.close();
  }
}

export { IntentRun, IntentStop } from "./runner";
export type { IntentChat, IntentRunOptions } from "./runner";
