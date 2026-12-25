/**
 * The Build it panel without a model (68s, Roger's f02: "Should the
 * editor's /curator builder fall back to this picker when no model is
 * set up?" — OK). Where `curatorSetup()` finds no model, `/curator` shows
 * the panel's A week of dinners, and Start runs this: 67b's no-AI picker
 * (`suggestPicker.ts`, the export's Suggestions) over the book's tags,
 * times and ingredient lines, in code — and holds its picks as one
 * `group_create`, exactly as a plan run holds its plan. So the run's view,
 * its plan card, Save, "Waiting on you" and "Change and run again" are the
 * curator's own: nothing saves without a click.
 *
 * - **What it takes:** a week of dinners from the panel (`built`, checked;
 *   `pickerTakes`): how many dinners, for how many people, and the kinds
 *   ("fish twice" a quota, "lots of greens" a weight). Whole days, a few
 *   new dishes online and Tonight need a model, so the panel offers none
 *   of them here.
 * - **The plan:** "Dinner 1" … in the picker's order, each scaled from its
 *   yield to the people by the one rule (`servingsScale`; counted pieces made
 *   whole), with the servings as its note — as the plan intent writes.
 * - **Your usual week**, when one is saved (`usualWeek.ts`): the dinners are
 *   the days from tomorrow, as the plan intent counts them, each labelled by
 *   its weekday. A night with a line takes a dish that fits it; a night out
 *   cooks nothing; a leftovers night is an earlier dinner made twice over.
 * - **The transcript is the plan intent's shape** (`runner.ts`): the ask,
 *   one assistant message with the held call, its result, the answer;
 *   the start record says `picker`, so the page shows no model steps and
 *   offers no follow-up (a follow-up needs a model).
 *
 * No model is called, and none need be set up.
 */
import { readAllRecipeRows, getRecipe } from "../curation/recipes";
import { listTerms } from "../curation/terms";
import {
  markRecent,
  readRecentDishes,
  recentNotes,
} from "../curation/recentDishes";
import { recipeIndexExists } from "../curation/importList";
import { UsageError } from "../curation/errors";
import type { CurationContext } from "../curation/context";
import type { JobContext } from "../jobs/context";
import { createLocalBackend } from "../../cli/backend/local";
import { emptyUsage } from "../llm/tools";
import type { LlmConfig } from "../llm/client";
import {
  newSeed,
  readBook,
  suggest,
  type SuggestBook,
  type SuggestKindReport,
  type SuggestOptions,
  type SuggestPick,
  type SuggestResult,
} from "recipe-website-common/util/suggestPicker";
import {
  PLAN_DAYS_MAX,
  dayDate,
  type PlanUsualNight,
  type PlanUsualReport,
} from "recipe-website-common/util/planDays";
import {
  usualReportLine,
  type UsualWeek,
} from "recipe-website-common/util/usualWeek";
import {
  countedPieces,
  yieldReading,
} from "recipe-website-common/util/servings";
import { servingsScale } from "recipe-website-common/util/servingsScale";
import {
  PICKER_LEAD,
  checkBuilt,
  composeAsk,
  pickerTakes,
  type AskSpec,
} from "./askComposer";
import type { AgentJobResult, AgentJobSpec } from "./job";
import { NO_INDEX_ANSWER } from "./intents";
import { IntentRun, IntentStop } from "./intents/runner";
import {
  freeGroupSlug,
  planAnswer,
  planGroupInput,
  type PlanItem,
  type PlanOutcome,
} from "./intents/plan";
import { cleanText } from "./intents/text";
import { usualNights, withUsualDishes } from "./intents/usualNights";
import type { IntentChoice } from "./intents/guess";
import { recipeAgentTools } from "./tools";
import { transcriptWriter } from "./transcript";
import type { AgentStopReason } from "./types";

/** Who answered, as the run's view names it ("Run · …", "suggested by …"). */
export const PICKER_MODEL = "the no-AI picker";

/** The answer when the book has no dinner to pick. */
export const PICKER_NOTHING =
  "I found no dinner in your recipes to pick: a dinner is a main, a soup, a pizza or a sandwich, a savory pie, an egg dish, a salad with a main ingredient, or a recipe with no course.";

/** The intent a picker run says it took: the plan, as asked. */
const PICKER_INTENT: IntentChoice = { id: "plan", by: "asked" };

/** The one tool it holds. */
const PICKER_TOOLS = ["group_create"] as const;

/** "fish twice: 2 of 2 dinners", "lots of greens: in 1", "… left out". */
export function pickerKindLine(report: SuggestKindReport): string {
  if (report.over) {
    return `${report.kind}: needs ${report.needs} dinners, more than the plan has, so left out`;
  }
  if (report.needs !== undefined) {
    return `${report.kind}: ${report.met} of ${report.needs} dinner${report.needs === 1 ? "" : "s"}${report.ok ? "" : " (short: the book has too few)"}`;
  }
  return report.met > 0
    ? `${report.kind}: in ${report.met} dinner${report.met === 1 ? "" : "s"}`
    : `${report.kind}: in none (the book has none to pick)`;
}

/**
 * The plan's name by the dinners it holds: "5 dinners for 2", "1 dinner
 * for 4" (68s review: never a count the book couldn't fill).
 */
export function pickerPlanName(count: number, people: number): string {
  return `${count} dinner${count === 1 ? "" : "s"} for ${people}`;
}

/** "3 of 5: only 3 fit" — fewer dinners in the book than asked for. */
export function pickerShortfall(picked: number, asked: number): string {
  return `${picked} of ${asked}: only ${picked} fit.`;
}

/** One dinner of the plan: a pick, its label, and how many it is made for. */
interface PickedDinner {
  pick: SuggestPick;
  label: string;
  servings: number;
}

/** A usual week's dinners, and each usual night as it came out. */
interface UsualPicks {
  result: SuggestResult;
  dinners: PickedDinner[];
  nights: PlanUsualReport[];
  /** The nights out, for the saved plan's own line. */
  description?: string;
}

/** A leftovers night eats a dinner cooked at most this many days before. */
const LEFTOVER_DAYS = 4;

/**
 * `count` days of dinners from `start` on your usual week: a night out picks
 * nothing, a leftovers night doubles an earlier dinner (never fish, which
 * keeps poorly), a dish night takes one of its own, and the rest are picked
 * as ever.
 */
export function pickUsualWeek(
  book: SuggestBook,
  options: SuggestOptions,
  usual: readonly PlanUsualNight[],
  { start, people }: { start: string; people: number },
): UsualPicks {
  const on = new Map(usual.map((night) => [night.day, night]));
  const days = Array.from({ length: options.count }, (_, index) => index + 1);
  const weekday = (day: number) => dayDate(start, day).weekday;
  const cooks = days.filter(
    (day) => on.get(day)?.is !== "out" && on.get(day)?.is !== "leftovers",
  );
  const dishNights = cooks.filter((day) => on.get(day)?.is === "dish");
  const seafood = new Set(
    book
      .filter((entry) => entry.kinds.includes("seafood"))
      .map((entry) => entry.recipe.slug),
  );
  /* Leftovers nights with nothing to eat again cook too: the picks before
   * them stay the same, so each try only adds to the last. */
  let extra: number[] = [];
  for (;;) {
    const cooking = [...cooks, ...extra].sort((a, b) => a - b);
    const result: SuggestResult =
      cooking.length > 0
        ? suggest(book, {
            ...options,
            count: cooking.length,
            nights: dishNights.map((day) => new Set(on.get(day)!.slugs)),
          })
        : { picks: [], kinds: [], wishes: [], pool: 0 };
    const at = new Map<number, SuggestPick>();
    for (const pick of result.picks) {
      if (pick.night !== undefined) at.set(dishNights[pick.night], pick);
    }
    const free = result.picks.filter((pick) => pick.night === undefined);
    for (const day of cooking) {
      if (!at.has(day) && free.length > 0) at.set(day, free.shift()!);
    }
    const again = new Map<number, number>();
    const short: number[] = [];
    for (const day of days) {
      if (on.get(day)?.is !== "leftovers" || extra.includes(day)) continue;
      const from = cooking
        .filter(
          (cook) =>
            cook < day &&
            day - cook <= LEFTOVER_DAYS &&
            at.has(cook) &&
            !seafood.has(at.get(cook)!.slug) &&
            ![...again.values()].includes(cook),
        )
        .at(-1);
      if (from === undefined) short.push(day);
      else again.set(day, from);
    }
    if (short.length > 0) {
      extra = [...extra, ...short];
      continue;
    }
    const twice = new Set(again.values());
    const out = days.filter((day) => on.get(day)?.is === "out");
    return {
      result,
      dinners: cooking.flatMap((day) => {
        const pick = at.get(day);
        return pick
          ? [
              {
                pick,
                label: `${weekday(day)} · Dinner`,
                servings: twice.has(day) ? people * 2 : people,
              },
            ]
          : [];
      }),
      nights: usual.map(({ day, meal, text, is, slugs }): PlanUsualReport => {
        const pick = at.get(again.get(day) ?? day);
        const said = {
          day,
          meal,
          text,
          weekday: weekday(day),
          ...(pick ? { dish: pick.name } : {}),
        };
        if (is === "out") return { ...said, how: "out" };
        const met =
          is === "leftovers"
            ? again.has(day)
            : pick !== undefined && slugs?.includes(pick.slug) === true;
        return met
          ? { ...said, how: "met" }
          : {
              ...said,
              how: "short",
              why:
                is === "leftovers"
                  ? "No dinner before it can be eaten again."
                  : slugs?.length
                    ? "The recipes that fit it are on other nights."
                    : "None of your dinners fits it.",
            };
      }),
      ...(out.length > 0
        ? {
            description: `Eating out: ${out.map((day) => `${weekday(day)} dinner`).join(", ")}.`,
          }
        : {}),
    };
  }
}

/** The day after `now`, on this machine's calendar. */
function tomorrow(now: Date): string {
  const today = new Date(
    Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()),
  );
  return dayDate(today.toISOString().slice(0, 10), 2).date;
}

/** The plan picked and held (`run.tool` holds the write). */
async function pickAndHold(
  run: IntentRun,
  built: AskSpec & { what: "week" },
  seed: number,
  week: UsualWeek,
): Promise<{ text: string; outcome: PlanOutcome }> {
  const [rows, terms, lately] = await Promise.all([
    readAllRecipeRows(run.ctx),
    listTerms(run.ctx).then((list) => list.terms),
    readRecentDishes(run.ctx, {
      start: run.now.toISOString().slice(0, 10),
      days: PLAN_DAYS_MAX,
    }),
  ]);
  /* 72a: what was had lately, picked only when too few others fit. */
  const marked = markRecent(
    rows,
    lately.recent,
    new Map(rows.map((row) => [row.slug, row.name])),
  ).filter((row) => row.recent !== undefined);
  const book = readBook(rows, terms);
  const options: SuggestOptions = {
    what: "week",
    count: built.count,
    kinds: built.kinds,
    weeknight: false,
    wishes: [],
    seed,
    recent: new Map(marked.map((row) => [row.slug, row.recent!.weight])),
  };
  const start = tomorrow(run.now);
  const nights = withUsualDishes(
    usualNights({ days: built.count, start }, week, { none: false, days: {} }),
    book,
  );
  const usual =
    nights.length > 0
      ? pickUsualWeek(book, options, nights, { start, people: built.people })
      : undefined;
  const result = usual?.result ?? suggest(book, options);
  const picked: PickedDinner[] =
    usual?.dinners ??
    result.picks.map((pick, index) => ({
      pick,
      label: `Dinner ${index + 1}`,
      servings: built.people,
    }));
  /* How many it set out to cook: the nights out and of leftovers aside. */
  const wanted = usual
    ? built.count -
      usual.nights.filter(
        (night, index) =>
          night.how === "out" ||
          (nights[index].is === "leftovers" && night.how === "met"),
      ).length
    : built.count;
  run.job.log.info(
    "picker",
    `${result.picks.length} of ${wanted} dinners from ${result.pool} that fit (seed ${seed})`,
    { seed, picks: result.picks.length, pool: result.pool },
  );
  const items: PlanItem[] = [];
  for (const { pick, label, servings } of picked) {
    run.check();
    const recipe = await getRecipe(run.ctx, pick.slug).then(
      (detail) => detail.recipe,
      () => undefined,
    );
    const reading = yieldReading(recipe?.recipeYield);
    const written = reading ? undefined : cleanText(recipe?.recipeYield, 40);
    /* 68s (f03): the one scale rule — counted pieces made whole. */
    const scale = servingsScale(servings, reading?.count, {
      pieces: countedPieces(reading),
    });
    const why = pick.why.join(" · ");
    items.push({
      slug: pick.slug,
      name: pick.name,
      label,
      how: "picked",
      ...(why ? { why } : {}),
      servings,
      ...(reading ? { yields: reading.count } : {}),
      ...(reading?.how ? { yieldHow: cleanText(reading.how, 80) } : {}),
      ...(reading?.estimate ? { yieldEstimate: true as const } : {}),
      ...(written ? { yieldText: written } : {}),
      ...(scale ? { scale } : {}),
    });
  }
  const name = pickerPlanName(items.length, built.people);
  const outcome: PlanOutcome = {
    kind: "plan",
    name,
    slug: "",
    tags: [],
    ...(usual ? { date: start } : {}),
    items: items.map((item) => ({
      slug: item.slug,
      label: item.label,
      ...(item.scale ? { scale: item.scale } : {}),
      name: item.name,
      how: item.how,
      ...(item.why ? { why: item.why } : {}),
      ...(item.servings ? { servings: item.servings } : {}),
      ...(item.yields ? { yields: item.yields } : {}),
      ...(item.yieldText ? { yieldText: item.yieldText } : {}),
      ...(item.yieldHow ? { yieldHow: item.yieldHow } : {}),
      ...(item.yieldEstimate ? { yieldEstimate: true as const } : {}),
    })),
    unresolved: [],
    ambiguous: [],
    empty: [],
    proposed: false,
  };
  const kinds = result.kinds.map(pickerKindLine);
  const dinners = new Set(
    book.filter((entry) => entry.dinner).map((entry) => entry.recipe.slug),
  );
  /* Each its own paragraph after the answer. */
  const asked = [
    ...(items.length > 0 && items.length < wanted
      ? [pickerShortfall(items.length, wanted)]
      : []),
    ...(usual
      ? [
          `**Your usual week** (Settings › My days):\n${usual.nights
            .map((night) => `- ${usualReportLine(night)}`)
            .join("\n")}`,
        ]
      : []),
    ...(kinds.length > 0 ? [`**You asked for:** ${kinds.join("; ")}.`] : []),
    ...lately.warnings,
    ...recentNotes(
      marked.filter((row) => dinners.has(row.slug)),
      items.map((item) => item.slug),
    ),
  ]
    .map((line) => `\n\n${line}`)
    .join("");
  if (items.length === 0) {
    const nothing =
      usual && wanted === 0
        ? "Every one of these nights is out, so there is nothing to cook."
        : PICKER_NOTHING;
    return { text: `${PICKER_LEAD}\n\n${nothing}${asked}`, outcome };
  }
  outcome.slug = await freeGroupSlug(run, name);
  run.say(
    `Holding the plan “${name}” with ${items.length} dinner${items.length === 1 ? "" : "s"}, picked from your recipes.`,
  );
  const created = await run.tool("group_create", {
    group: {
      ...planGroupInput(outcome, items),
      ...(usual?.description ? { description: usual.description } : {}),
    },
  });
  outcome.proposed = !created.isError;
  const text = planAnswer(
    outcome,
    items,
    true,
    created.isError ? created.error : undefined,
    undefined,
    PICKER_LEAD,
  );
  return { text: `${text}${asked}`, outcome };
}

/**
 * Run a picker job (`AgentJobSpec.picker`): never a model, writes held.
 * Never throws for what the book holds; a spec it can't take is `usage`.
 * `seed` is the draw's (a test pins it; else a new one each run, so "Change
 * and run again" draws again).
 */
export async function runPickerJob(
  spec: AgentJobSpec,
  {
    ctx,
    job,
    dir,
    seed = newSeed(),
    usualWeek = {},
  }: {
    ctx: CurationContext;
    job: JobContext;
    dir: string;
    seed?: number;
    /** Your usual week (Settings › My days), when one is saved. */
    usualWeek?: UsualWeek;
  },
): Promise<AgentJobResult> {
  const built = checkBuilt(spec.built);
  if (!pickerTakes(built) || spec.continues || spec.pickUp) {
    throw new UsageError(
      "The picker takes a new ask built as a week of dinners (built, what: week); whole days, online and tonight need a model.",
    );
  }
  const prompt = composeAsk(built).prompt;
  const jobId = job.jobId ?? "";
  const writer = transcriptWriter(dir, job.jobId);
  /* No model: the run's `config` is a name for its view, never called
   * ("ollama": a free, on-the-machine run, for the views that price it). */
  const config: LlmConfig = { url: "", model: PICKER_MODEL, api: "ollama" };
  const backend = createLocalBackend({ ...ctx, inProcess: true });
  const tools = recipeAgentTools(backend, {
    only: [...PICKER_TOOLS],
    hold: true,
  });
  writer.write({
    type: "start",
    job: jobId,
    model: PICKER_MODEL,
    api: "ollama",
    tools: tools.map((tool) => tool.name),
    hold: true,
    picker: true,
    intent: PICKER_INTENT,
  });
  job.log.info("agent.start", `${PICKER_MODEL}: no model set up`, {
    model: PICKER_MODEL,
    picker: true,
    tools: tools.length,
  });
  const run = new IntentRun({
    ctx,
    prompt,
    config,
    job,
    tools,
    hold: true,
    chat: () =>
      Promise.reject(new Error("the picker calls no model (68s, f02)")),
    onMessage: (message) =>
      writer.write({ type: "message", job: jobId, message }),
    onTurn: () => {},
  });
  let stopReason: AgentStopReason = "done";
  let text = "";
  let error: string | undefined;
  let outcome: PlanOutcome | undefined;
  writer.write({
    type: "message",
    job: jobId,
    message: { role: "user", text: prompt },
  });
  try {
    if (!recipeIndexExists(ctx)) {
      text = NO_INDEX_ANSWER;
    } else {
      ({ text, outcome } = await pickAndHold(run, built, seed, usualWeek));
    }
    run.answer(text);
  } catch (caught) {
    if (caught instanceof IntentStop) {
      stopReason = caught.stopReason;
      if (stopReason !== "cancelled") error = caught.message;
    } else if (run.signal.aborted && job.signal?.aborted) {
      stopReason = "cancelled";
    } else {
      stopReason = "error";
      error = `the picker failed: ${(caught as Error)?.message ?? String(caught)}`;
    }
  } finally {
    run.close();
  }
  const usage = emptyUsage();
  writer.write({
    type: "end",
    job: jobId,
    stop: stopReason,
    ...(error ? { error } : {}),
    usage,
    model: PICKER_MODEL,
    api: "ollama",
    turns: 0,
    toolCalls: run.toolCalls,
    trimmed: 0,
    durationMs: run.durationMs,
  });
  return {
    text,
    stopReason,
    ...(error ? { error } : {}),
    usage,
    turns: 0,
    toolCalls: run.toolCalls,
    trimmed: 0,
    durationMs: run.durationMs,
    model: PICKER_MODEL,
    api: "ollama",
    hold: true,
    intent: PICKER_INTENT,
    ...(outcome ? { outcome } : {}),
  };
}
