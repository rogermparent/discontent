/**
 * An intent's plan as `/curator` shows it (51d): the steps the plan takes,
 * in words — before an ask (what it will do) and while it runs (where it
 * is), read from the job's top-level step lines.
 *
 * A plan's tools are steps named by the tool (`recipe_search`, `web_search`,
 * `page_inspect`, `recipe_import`, `holiday_get`, `group_create`, each with
 * `plan: true`), its model calls are `llm.intent` steps whose `task` names
 * them (51b), and the judge's chunks are `llm.judge` steps with a `judge`
 * note that tallies them (51c). Each step of the page's list matches some
 * of those lines; a step that logs nothing (code deciding, "Skip what you
 * have") is done once a later step has started.
 *
 * Pure and browser-safe (types only from the job log).
 */
import type { JobLine } from "../jobs/log";
import { PLANNED_INTENTS, type AgentIntent } from "./intents/guess";

/** Who does a step: code, the model, or a web search. */
export type PlanStepWho = "code" | "model" | "web";

export const PLAN_STEP_WHO_WORDS: Readonly<Record<PlanStepWho, string>> = {
  code: "code",
  model: "the model",
  web: "web search",
};

interface StepDef {
  key: string;
  title: string;
  /** What it does, in a few words (the page's preview, before an ask). */
  about: string;
  who: PlanStepWho;
  /** Which top-level started steps are this one's; none: code, unlogged. */
  match?: (step: string, data: Record<string, unknown>) => boolean;
  /** A step the plan may not need ("Pick the best" when few are left). */
  optional?: boolean;
  /**
   * 53b: a step shown only once it has run (the curator's own imports from
   * preferred sources): never in the preview, never "not needed".
   */
  quiet?: boolean;
  /** Its detail from what ran: "3 searches", "4 pages read, 1 failed". */
  detail?: (stats: StepStats) => string | undefined;
}

/** What ran of one step of the list. */
export interface StepStats {
  started: number;
  ok: number;
  failed: number;
  open: number;
  /** The judge's tally note ("5 fit, 1 maybe, 12 no"), when it logged one. */
  tally?: string;
}

const tool =
  (...names: string[]) =>
  (step: string): boolean =>
    names.includes(step);
const task =
  (name: string) =>
  (step: string, data: Record<string, unknown>): boolean =>
    step === "llm.intent" && data.task === name;
const judge = (step: string): boolean => step === "llm.judge";

function count(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

function withFailed(text: string, stats: StepStats): string {
  return stats.failed > 0 ? `${text}, ${stats.failed} failed` : text;
}

/** The classify call, before the plan: only when the model decides (51b). */
const CLASSIFY: StepDef = {
  key: "classify",
  title: "Decide what kind of ask it is",
  about: "the words didn't say, so the model picks",
  who: "model",
  match: task("classify"),
};

/**
 * 56b: a compound ask read as parts, before the parts run: only when the
 * ask was split (`intent.split`, logged by `runCompound`).
 */
const SPLIT: StepDef = {
  key: "split",
  title: "Read the ask as its parts",
  about: "each part runs through its own plan, held on its own",
  who: "code",
  match: tool("intent.split"),
};

/**
 * The intents a compound ask's parts take, from its `intent.split` step
 * (56b): none when it wasn't split.
 */
function splitIntents(
  started: Iterable<{ step: string; data: Record<string, unknown> }>,
): AgentIntent[] | undefined {
  for (const { step, data } of started) {
    if (step !== "intent.split" || !Array.isArray(data.intents)) continue;
    return data.intents.filter(
      (each): each is AgentIntent =>
        typeof each === "string" && PLANNED_INTENTS.has(each as AgentIntent),
    );
  }
  return undefined;
}

/**
 * The plans, step by step (the mock-up's "What it will do", true to
 * `online.ts`, `mine.ts` and `plan.ts`). `organize` and `any` are the open
 * loop: the model chooses its tools, so their steps are a preview only.
 */
const PLANS: Readonly<Record<AgentIntent, readonly StepDef[]>> = {
  online: [
    {
      key: "read",
      title: "Read the ask",
      about: "what you want, how many, and any conditions",
      who: "model",
      match: task("read the ask"),
    },
    {
      key: "have",
      title: "Check what you have",
      about: "your recipes on the subject, and every name you have",
      who: "code",
      match: tool("recipe_search"),
    },
    {
      key: "web",
      title: "Search the web",
      about: "Sally's Baking Addiction first, then the rest",
      who: "web",
      match: tool("web_search"),
      detail: (stats) =>
        withFailed(count(stats.started, "search", "searches"), stats),
    },
    {
      key: "skip",
      title: "Skip what you have",
      about:
        "the same page, or a name close to one of yours, is marked rather than counted",
      who: "code",
    },
    {
      key: "pages",
      title: "Read the best pages",
      about: "up to 6 that look like real recipes, one at a time",
      who: "code",
      match: tool("page_inspect"),
      detail: (stats) => withFailed(count(stats.ok, "page") + " read", stats),
    },
    {
      key: "pick",
      title: "Pick the best",
      about: "when more are left than you asked for, each with a reason",
      who: "model",
      match: task("pick the recipes"),
      optional: true,
    },
    {
      key: "hold",
      title: "Hold them for your OK",
      about: "each import waits as a card: Import, or Skip",
      who: "code",
      match: tool("recipe_import"),
      detail: (stats) => withFailed(`${stats.ok} held`, stats),
    },
    {
      key: "auto",
      title: "Import from your preferred sources",
      about:
        "a pick from a site in Settings › Preferred sources is imported, marked as approved by the curator",
      who: "code",
      match: tool("agent.autoapprove"),
      quiet: true,
      detail: (stats) => withFailed(`${stats.ok} imported`, stats),
    },
  ],
  mine: [
    {
      key: "read",
      title: "Widen the search",
      about: "what suits the ask, and what a fitting recipe would say",
      who: "model",
      match: task("widen the search"),
    },
    {
      key: "gather",
      title: "Gather candidates",
      about: "up to 30 of your recipes, steps and notes searched too",
      who: "code",
      match: tool("recipe_search"),
      detail: (stats) => count(stats.started, "search", "searches"),
    },
    {
      key: "judge",
      title: "Judge each one",
      about: "reads ingredients, steps and yield against the ask",
      who: "model",
      match: judge,
      detail: (stats) =>
        stats.tally ??
        (stats.started > 1
          ? `${stats.ok} of ${stats.started} parts`
          : undefined),
    },
    {
      key: "sort",
      title: "Sort them",
      about: "the fits, the maybes and the near misses, each with why",
      who: "code",
    },
  ],
  plan: [
    /* 55c: "take the pernil off my Christmas plan", 56c: "replace my
     * Christmas plan with …" — shown once run, first, as it runs first. */
    {
      key: "named",
      title: "Read the plan you named",
      about: "its dishes as they are now",
      who: "code",
      match: tool("group_get"),
      quiet: true,
    },
    {
      key: "read",
      title: "Read the ask",
      about: "the holiday or dates, the dishes you named, who's eating",
      who: "model",
      match: task("read the ask"),
    },
    {
      key: "menu",
      title: "Read the holiday's menu",
      about: "its dishes by course",
      who: "code",
      match: tool("holiday_get"),
      optional: true,
    },
    {
      key: "find",
      title: "Find a dish per course",
      about: "the dishes you named by name, then the menu's or your recipes",
      who: "code",
      match: tool("recipe_search"),
      optional: true,
      detail: (stats) =>
        stats.started > 0
          ? count(stats.started, "search", "searches")
          : undefined,
    },
    {
      key: "judge",
      title: "Judge the picks",
      about: "which candidate suits each course",
      who: "model",
      match: judge,
      optional: true,
      detail: (stats) => stats.tally,
    },
    /* 56c: "replace my Christmas plan with …" — shown once run, before the
     * plan's own hold, as Replace is held before Save as a new plan. */
    {
      key: "replace",
      title: "Hold the replacement for your OK",
      about: "Replace the plan, or save the new list as a plan of its own",
      who: "code",
      match: tool("group_set_items"),
      quiet: true,
    },
    {
      key: "hold",
      title: "Hold the plan for your OK",
      about: "one meal plan, scaled to the servings: Approve, or Skip",
      who: "code",
      match: tool("group_create"),
    },
    {
      key: "remove",
      title: "Hold the change for your OK",
      about: "the dish off the plan waits as a card: Save, or Skip",
      who: "code",
      match: tool("group_remove_item"),
      quiet: true,
    },
  ],
  /* "Compare my shortbreads" finds the set; the recipes given, it compares
   * them. Each run shows the half it took. */
  compare: [
    {
      key: "names",
      title: "Think of its other names",
      about: "what else the dish is called",
      who: "model",
      match: task("other names"),
      quiet: true,
    },
    {
      key: "find",
      title: "Look through your recipes",
      about: "by name, by its other names and by what they're made of",
      who: "code",
      match: tool("compare.find"),
      quiet: true,
    },
    {
      key: "judge",
      title: "Check the doubtful ones",
      about: "whether each is the same dish under another name",
      who: "model",
      match: judge,
      quiet: true,
      detail: (stats) => stats.tally,
    },
    {
      key: "read",
      title: "Set them side by side",
      about: "amounts, times, heat and steps, brought to one size",
      who: "code",
      match: tool("compare.read"),
      quiet: true,
    },
    {
      key: "each",
      title: "Say what sets each apart",
      about: "each sentence with the line it rests on",
      who: "model",
      match: task("what sets each apart"),
      quiet: true,
      detail: (stats) =>
        stats.started > 1
          ? withFailed(`${stats.ok} of ${stats.started} parts`, stats)
          : undefined,
    },
    {
      key: "overall",
      title: "Say what they share",
      about: "and the ways of making it they split into",
      who: "model",
      match: task("what they share"),
      quiet: true,
    },
  ],
  /* 54c: the homepage, what's on hand and the shopping list (`homepage.ts`,
   * `pantry.ts`, `shopping.ts`). */
  homepage: [
    {
      key: "read",
      title: "Read the ask",
      about: "what to put on the homepage",
      who: "model",
      match: task("read the ask"),
    },
    {
      key: "find",
      title: "Find it",
      about: "a collection, a meal plan or a recipe, by its name",
      who: "code",
    },
    {
      key: "strip",
      title: "Check the homepage",
      about: "what's already there is left as it is",
      who: "code",
      match: tool("featured_list"),
      optional: true,
    },
    {
      key: "hold",
      title: "Hold it for your OK",
      about: "the feature waits as a card: Save, or Skip",
      who: "code",
      match: tool("feature"),
      optional: true,
    },
  ],
  pantry: [
    {
      key: "read",
      title: "Read the ask",
      about: "bought, run out of, or what you can make — and the items",
      who: "model",
      match: task("read the ask"),
    },
    {
      key: "hand",
      title: "Read what's on hand",
      about: "the shared list, so nothing is added twice",
      who: "code",
      match: tool("inventory_get"),
      optional: true,
    },
    {
      key: "make",
      title: "Judge what you can make",
      about: "the same rules as What can I make?",
      who: "code",
      match: tool("inventory_makeable"),
      optional: true,
    },
    {
      key: "hold",
      title: "Hold the change for your OK",
      about:
        "what you bought is ticked on the shopping list, or added to what's on hand: Save, or Skip",
      who: "code",
      match: tool("inventory_add", "inventory_remove", "shopping_check"),
      optional: true,
      detail: (stats) =>
        stats.started > 1 ? withFailed(`${stats.ok} held`, stats) : undefined,
    },
  ],
  shopping: [
    {
      key: "read",
      title: "Read the ask",
      about: "add, tick or take off — and the recipes, plans or things",
      who: "model",
      match: task("read the ask"),
    },
    {
      key: "list",
      title: "Read the shopping list",
      about: "its lists, and what's on it already",
      who: "code",
      match: tool("shopping_get"),
    },
    {
      key: "find",
      title: "Find each one",
      about: "a recipe or a meal plan by its name; what came from it",
      who: "code",
    },
    {
      key: "hold",
      title: "Hold the changes for your OK",
      about: "each waits as a card: Save, or Skip",
      who: "code",
      match: tool(
        "shopping_add",
        "shopping_check",
        "shopping_remove",
        "shopping_replace",
        "shopping_list_new",
        "inventory_add",
      ),
      optional: true,
      detail: (stats) =>
        stats.started > 0 ? withFailed(`${stats.ok} held`, stats) : undefined,
    },
  ],
  /* 65i2: "get the pernil ready to cook": 65i's three parts, then one
   * held update per recipe. */
  ready: [
    {
      key: "find",
      title: "Find the recipe",
      about: "by its name, in code; already ready is said and left",
      who: "code",
    },
    {
      key: "groups",
      title: "Group it into parts",
      about:
        "the page's recipe card, or the recipe's own steps (code first, then the model)",
      who: "model",
      match: tool("ready.groups"),
      optional: true,
    },
    {
      key: "uses",
      title: "Read what each step uses",
      about: "only when some step doesn't know its ingredients",
      who: "model",
      match: tool("ready.uses"),
      optional: true,
    },
    {
      key: "times",
      title: "Estimate the empty times",
      about: "prep and cook, marked estimated",
      who: "model",
      match: tool("ready.times"),
      optional: true,
    },
    {
      key: "hold",
      title: "Hold the update for your OK",
      about:
        "one card per recipe, before and after: Save, or Skip — it fails if the recipe changed since",
      who: "code",
      match: tool("recipe_update"),
      optional: true,
      detail: (stats) =>
        stats.started > 1 ? withFailed(`${stats.ok} held`, stats) : undefined,
    },
  ],
  organize: [
    {
      key: "find",
      title: "Find what to change",
      about: "the model searches and reads your recipes",
      who: "model",
    },
    {
      key: "show",
      title: "Show each change",
      about: "every tag or collection change, recipe by recipe",
      who: "code",
    },
    {
      key: "hold",
      title: "Hold the writes for your OK",
      about: "nothing is written until you save",
      who: "code",
    },
  ],
  any: [
    {
      key: "loop",
      title: "The open loop",
      about: "the model chooses its own tools; best with Claude",
      who: "model",
    },
    {
      key: "hold",
      title: "Hold the writes for your OK",
      about: "nothing is written until you save",
      who: "code",
    },
  ],
};

/** One step as the page draws it. */
export interface PlanStepView {
  key: string;
  title: string;
  about: string;
  who: PlanStepWho;
  /**
   * `todo` not reached yet; `current` running now; `done`; `failed` (every
   * call of it failed); `skipped` (not needed, or never reached once the run
   * ended — `note` says which).
   */
  state: "todo" | "current" | "done" | "failed" | "skipped";
  detail?: string;
  note?: string;
}

/** The steps an intent's plan will take, before it runs. */
export function planPreview(intent: AgentIntent): PlanStepView[] {
  return PLANS[intent]
    .filter((def) => !def.quiet)
    .map((def) => ({
      key: def.key,
      title: def.title,
      about: def.about,
      who: def.who,
      state: "todo",
    }));
}

/** Whether an intent's run follows a plan in code (and logs its steps). */
export function hasLivePlan(intent: AgentIntent): boolean {
  return PLANNED_INTENTS.has(intent);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/**
 * The `n` of the job's own root step (`runJob`'s `job`), from `lines`.
 */
function jobRoot(lines: readonly JobLine[]): number | undefined {
  return lines.find(
    (line) =>
      line.step === "job" &&
      line.phase === "start" &&
      line.parent === undefined,
  )?.n;
}

/**
 * The lines a plan's steps are read from (51d; fixed in 53b): the job's top
 * level — every line `runJob` logs under its `job` root step, which encloses
 * the whole run, and anything outside it — never a step nested inside a
 * tool call (an import's own fetch). Before 53b only lines with no parent
 * counted, and in a real job every plan step's parent is the root, so the
 * live steps counted nothing (the specs' stubbed logs had no root). `earlier`
 * is what was read before (a poll reads the log in parts; the root comes
 * first).
 */
export function planLines(
  lines: readonly JobLine[],
  earlier: readonly JobLine[] = [],
): JobLine[] {
  const root = jobRoot(earlier) ?? jobRoot(lines);
  return lines.filter(
    (line) =>
      line.parent === undefined || (root !== undefined && line.parent === root),
  );
}

/**
 * The plan's steps as they stand, from the job's top-level lines. `ended`:
 * the run is over (`done`: it finished, rather than stopped or failed).
 */
export function planProgress(
  intent: AgentIntent,
  lines: readonly JobLine[],
  { ended, done }: { ended: boolean; done: boolean },
): PlanStepView[] {
  /* The steps started, by their number, with their name and data. */
  const started = new Map<
    number,
    { step: string; data: Record<string, unknown> }
  >();
  const ends = new Map<number, boolean>();
  const tallies: string[] = [];
  for (const line of planLines(lines)) {
    if (line.phase === "start" && line.n !== undefined) {
      started.set(line.n, {
        step: line.step,
        data: isObject(line.data) ? line.data : {},
      });
    } else if (line.phase === "end" && line.n !== undefined) {
      ends.set(line.n, line.ok !== false);
    } else if (
      line.phase === "note" &&
      line.step === "judge" &&
      isObject(line.data) &&
      typeof line.data.fit === "number" &&
      line.msg
    ) {
      tallies.push(line.msg);
    }
  }
  /* 56b: a compound ask's parts may take other intents: each one's steps
   * once, in the parts' order, a step of another intent than the run's
   * keyed by its intent. */
  const parts = splitIntents(started.values());
  const order = parts?.length ? [...new Set(parts)] : [intent];
  const defs = [
    ...([...started.values()].some(({ step, data }) =>
      CLASSIFY.match?.(step, data),
    )
      ? [CLASSIFY]
      : []),
    ...(parts ? [SPLIT] : []),
    ...order.flatMap((each) =>
      each === intent
        ? PLANS[each]
        : PLANS[each].map((def) => ({ ...def, key: `${each}-${def.key}` })),
    ),
  ];
  /* Each started step goes to the first of the list's steps it matches. */
  const stats: StepStats[] = defs.map(() => ({
    started: 0,
    ok: 0,
    failed: 0,
    open: 0,
  }));
  for (const [n, { step, data }] of [...started.entries()].sort(
    (a, b) => a[0] - b[0],
  )) {
    const index = defs.findIndex((def) => def.match?.(step, data));
    if (index < 0) continue;
    const each = stats[index];
    each.started += 1;
    const ok = ends.get(n);
    if (ok === undefined) each.open += 1;
    else if (ok) each.ok += 1;
    else each.failed += 1;
  }
  /* The judge's tally: mine's one judge says it; a plan judges per course. */
  defs.forEach((def, index) => {
    if (def.match === judge && tallies.length > 0) {
      stats[index].tally =
        tallies.length === 1 ? tallies[0] : `${tallies.length} judged`;
    }
  });
  let lastActive = -1;
  stats.forEach((each, index) => {
    if (each.started > 0) lastActive = index;
  });
  const views = defs.map((def, index): PlanStepView => {
    const each = stats[index];
    const base = {
      key: def.key,
      title: def.title,
      about: def.about,
      who: def.who,
    };
    const detail = def.detail?.(each);
    const withDetail = detail ? { detail } : {};
    if (each.open > 0 && !ended) {
      return { ...base, ...withDetail, state: "current" };
    }
    if (each.started > 0) {
      if (each.ok === 0 && each.failed > 0 && (ended || index < lastActive)) {
        return { ...base, ...withDetail, state: "failed" };
      }
      if (!ended && index === lastActive) {
        return { ...base, ...withDetail, state: "current" };
      }
      return { ...base, ...withDetail, state: "done" };
    }
    /* Nothing logged for it. */
    if (!def.match) {
      if (index < lastActive || (ended && done)) {
        return { ...base, state: "done" };
      }
      if (ended) return { ...base, state: "skipped", note: "not reached" };
      return { ...base, state: "todo" };
    }
    if (index < lastActive || (ended && done)) {
      return { ...base, state: "skipped", note: "not needed" };
    }
    if (ended) return { ...base, state: "skipped", note: "not reached" };
    return { ...base, state: "todo" };
  });
  /* 53b: a quiet step shows only once it has run. */
  return views.filter(
    (_, index) => !defs[index].quiet || stats[index].started > 0,
  );
}

/** The step running now, for the one polite line that says it. */
export function currentStep(
  steps: readonly PlanStepView[],
): PlanStepView | undefined {
  return steps.find((step) => step.state === "current");
}
