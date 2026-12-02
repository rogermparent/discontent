/**
 * "Replace my Christmas plan with …" (56c, Roger's 54 b01): the plan
 * intent's replace path. 54b keeps `group_set_items` out of the model's
 * loop, so a whole-list change is never the model's call; Roger asked for
 * the intent to be said, the two lists shown side by side, and a choice
 * between replacing the plan and keeping the new list as a plan of its own.
 *
 * 1. **The ask, in code** (`replaceAsk`, D3): a replace verb aimed at a
 *    named plan — "replace <plan> with …", "swap (out) <plan> for …",
 *    "start <plan> over with …", and only in their whole-list forms (review
 *    4) "redo <plan> as / from scratch with …" and "make <plan> just / only
 *    … (instead)". The plan phrase must end in "plan" or "menu" (or be "the
 *    plan for X") with no "on", "in", "from" … before it, so "replace the
 *    pernil on my plan with the ham" is no replace. A new list that goes on
 *    ("… but drop the cookies", "… and take the turkey off …", "everything
 *    except …") holds nothing (review 2, 55c's Dc2-2 until 56b). No model
 *    call.
 * 2. **The plan, as 55c finds one** (`weekAsked`/`weekPlan`, `planName`,
 *    `plansNamed`; a plan not found by its own name is named first, Dc2-3).
 *    None: an ordinary new plan, the answer saying none was found. Several:
 *    nothing held, the answer names them.
 * 3. **Its items now** (`group_get`): the card's Before.
 * 4. **The new list, as a new plan is built** (`buildPlan`, the same
 *    reading, menu, judge and scale), from the ask's new list: the After.
 * 5. **Two held writes, alternatives** (`alternativeTo`): "Replace <plan>",
 *    one `group_set_items` on it, built here — never the model's — and
 *    "Save as a new plan", the `group_create` a plan holds. The review saves
 *    one at most. `group_set_items` is in the plan's tools only on a held
 *    run (`intentToolset`): a run that writes as it goes (the CLI) holds
 *    neither and says so.
 */
import { fold } from "recipe-website-common/util/fold";
import { holidayList, type HolidayListRow } from "../../curation/holidays";
import type { IntentRun } from "./runner";
import {
  changesAnswer,
  namesWords,
  plainAsk,
  rawObject,
  readThingBank,
  thingLink,
} from "./lists";
import {
  buildPlan,
  freeGroupSlug,
  planGroupInput,
  planGroupItems,
  planHeads,
  planItemLine,
  runPlan,
  type PlanItem,
  type PlanOutcome,
  type PlanReplaced,
  type PlanRowNow,
} from "./plan";
import { diffWords, planDiff, planItemKeys } from "./planDiff";
import {
  plansNamed,
  REMOVAL_WORDS,
  tookWords,
  type NamedPlan,
  type PlanChangesOutcome,
} from "./planRemove";
import { planName, weekAsked, weekPlan } from "./shopping";
import { cleanText } from "./text";
import { PLAN_NAME_MAX } from "../held";

/**
 * "<plan> (new)", the suggested name of Save as a new plan — its plan's
 * name shortened so the whole stays within `PLAN_NAME_MAX` (57c review 1:
 * the name field's bound) with " (new)" still showing.
 */
export function newPlanName(name: string): string {
  const suffix = " (new)";
  const base = cleanText(name, PLAN_NAME_MAX - suffix.length) ?? name;
  return `${base}${suffix}`;
}

/** What a replace ask names: the plan, in its words, and the new list. */
export interface ReplaceAsk {
  plan: string;
  /** The new list, in the ask's words ("the pernil, a side and a dessert"). */
  list: string;
  /**
   * 56c review 2: where the ask goes on past the new list ("but drop the
   * cookies", "except the gingerbread"): nothing is held.
   */
  rest?: string;
  /**
   * 56b: the part of `rest` the split couldn't read as an ask of its own,
   * or (with `why`) couldn't run here, said in the answer.
   */
  unread?: { text: string; why?: string };
}

/** Words that may lead an ask and are no part of it (as 55c's). */
const LEAD =
  "(?:(?:please|pls|ok|okay|hey|so|now|also|actually|can you|could you|would you|will you|i want to|i'?d like to|let'?s)[\\s,]+)*";

/**
 * A word of a plan's name: never a word that puts a dish on a plan ("the
 * pernil on / in / from my plan") — but "of" may ("Week of May 4").
 */
const NAME_WORD =
  "(?:(?!(?:on|in|from|off|with|into|onto|instead)\\s)[a-z0-9'&-]+\\s+)";

/**
 * A plan phrase: "my Christmas plan", "this week's menu", "the soup and
 * salad meal plan" — "my", "the", "our", "this" or "that", up to five
 * words, then "plan" or "menu" — or "the plan for Christmas". "A plan" is
 * no plan of yours ("make a plan for Christmas instead").
 */
const PLAN = `((?:my|the|our|this|that|your)\\s+${NAME_WORD}{0,5}?(?:meal\\s+)?(?:plan|menu)|(?:my|the|our)\\s+(?:meal\\s+)?(?:plan|menu)\\s+for\\s+${NAME_WORD}{0,3}?[a-z0-9'&-]+)`;

/** The replace shapes (56c), each: the plan phrase, then the new list. */
const REPLACES: readonly RegExp[] = [
  /* "replace my Christmas plan with …", "replace everything on my plan with …" */
  new RegExp(
    `^${LEAD}replace\\s+(?:(?:everything|all|what'?s|what\\s+is)\\s+(?:on|in)\\s+)?${PLAN}\\s+with\\s+(.+)$`,
  ),
  /* "redo the Thanksgiving plan as …", "redo my plan from scratch with …"
   * — whole-list forms only (review 4): "redo my Christmas menu with a
   * lighter dessert" is one tweak, an ordinary plan's ask. */
  new RegExp(
    `^${LEAD}(?:redo|re-do|remake|rework|rebuild)\\s+${PLAN}\\s+(?:from\\s+scratch\\s*(?:with|as|:|,)|as)\\s+(.+)$`,
  ),
  /* "swap out my Christmas plan for …", "swap my Christmas plan out for …" */
  new RegExp(`^${LEAD}swap\\s+(?:out\\s+)?${PLAN}\\s+(?:out\\s+)?for\\s+(.+)$`),
  /* "start the Christmas plan over with …", "start over on my plan with …" */
  new RegExp(`^${LEAD}start\\s+${PLAN}\\s+over\\s+(?:with|as)\\s+(.+)$`),
  new RegExp(
    `^${LEAD}start\\s+over\\s+(?:on\\s+|with\\s+)?${PLAN}\\s*(?:,|:|with|as)\\s*(.+)$`,
  ),
  /* "make my Christmas plan just the pernil and a pie (instead)", "make my
   * plan from scratch with …" — whole-list forms only (review 4): "make my
   * Christmas menu a lighter dessert instead" is a tweak. */
  new RegExp(
    `^${LEAD}make\\s+${PLAN}\\s+(?:into\\s+|be\\s+)?(?:just|only)\\s+(.+?)(?:\\s+instead)?$`,
  ),
  new RegExp(
    `^${LEAD}make\\s+${PLAN}\\s+(?:over\\s+)?from\\s+scratch\\s*(?:with|as|:|,)\\s+(.+)$`,
  ),
];

/**
 * 56c review 2: a new list that goes on — a second clause ("and take …",
 * ", then add …") or an exception ("but", "except", "without") — is two
 * asks, or a list with a dish taken out. Either way the read could pick the
 * very dish it says to leave out, so nothing is held (Dc2-2, until 56b).
 */
const TAIL =
  /\b(?:but|except|without|minus|other\s+than|apart\s+from|aside\s+from|instead\s+of|leaving\s+out|leave\s+out|not\s+the)\b|(?:\band|\bthen|\balso|[,;])\s+(?:then\s+|also\s+)?(?:take|add|put|remove|drop|delete|move|swap|replace|make|give|plan|get|leave|keep|switch|change|feature|tag|shop|buy|tell|show|list|find|import)\b/;

/** Where a new list goes on (`TAIL`, or a removal's words), if it does. */
function tailAt(list: string): number | undefined {
  const at = [TAIL.exec(list)?.index, REMOVAL_WORDS.exec(list)?.index].filter(
    (index): index is number => index !== undefined,
  );
  return at.length > 0 ? Math.min(...at) : undefined;
}

/** What may close an ask: "please", "thanks", "instead", punctuation. */
const CLOSE = /[\s,]*(?:please|thanks|thank you)?[\s.!?]*$/;

/**
 * The plan and the new list a replace ask names (56c), or `undefined` when
 * the ask is not one: the whole ask is the replacement, its verb first, and
 * the plan a plan phrase (`PLAN`). "Plan Christmas like last year's plan"
 * only mentions a plan; "replace the pernil on my plan with the ham" swaps a
 * dish, not the plan — neither is a replace.
 */
export function replaceAsk(prompt: string): ReplaceAsk | undefined {
  const words = plainAsk(prompt).replace(CLOSE, "");
  for (const shape of REPLACES) {
    const match = shape.exec(words);
    if (!match) continue;
    const plan = match[1].trim();
    const list = match[2]
      .replace(/^[\s:,;-]+/, "")
      .replace(/[\s,]+instead$/, "")
      .trim();
    if (!plan || !list) return undefined;
    const at = tailAt(list);
    if (at === undefined) return { plan, list };
    const head = list
      .slice(0, at)
      .replace(/[\s,;:-]+$/, "")
      .trim();
    const rest = list
      .slice(at)
      .replace(/^[\s,;]+/, "")
      .trim();
    return { plan, list: head || list, rest };
  }
  return undefined;
}

/** The ask's example, for a note that asks for a plan's name. */
const NAME_IT = "(“replace my Christmas plan with the pernil and a dessert”)";

/** 56c review 2: what a replace ask that goes on says, holding nothing. */
export function goesOnWords(ask: ReplaceAsk): string {
  return `I read this as replacing “${ask.plan}” with “${ask.list}”, but the ask goes on (“${ask.rest}”), so I changed nothing and made no plan${ask.unread ? (ask.unread.why ? `: “${ask.unread.text}” can't run here, as ${ask.unread.why}.` : `: I couldn't tell what “${ask.unread.text}” asks for on its own.`) : ": the list could take in the very dish you want left out."} Ask for the whole new list ${NAME_IT}, then the rest.`;
}

/**
 * 56c review 3: a dish kept from the plan keeps its row's label, scale and
 * note. Every label a plan's code gives is a default ("Dish", "Main"), so
 * the row's own wins; the ask's servings, when it said how many, win over
 * the row's scale and note.
 */
export function carryKept(
  items: readonly PlanItem[],
  before: readonly PlanRowNow[],
): PlanItem[] {
  const rows = new Map<string, PlanRowNow>();
  for (const row of before) {
    if (!row.sub && !rows.has(row.slug)) rows.set(row.slug, row);
  }
  return items.map((item) => {
    const row = rows.get(item.slug);
    if (!row) return item;
    return {
      ...item,
      ...(row.label ? { label: row.label } : {}),
      ...(!item.servings && row.scale ? { scale: row.scale } : {}),
      ...(!item.servings && row.note ? { note: row.note } : {}),
    };
  });
}

/** A plan's rows now, from `group_get`'s answer (56c's Before). */
export function rowsNow(raw: unknown): PlanRowNow[] {
  const items = rawObject(raw).items;
  if (!Array.isArray(items)) return [];
  return items.flatMap((each): PlanRowNow[] => {
    const item = rawObject(each);
    const sub = typeof item.group === "string";
    const slug = sub ? item.group : item.recipe;
    if (typeof slug !== "string" || !slug) return [];
    return [
      {
        slug,
        name:
          typeof item.name === "string" && item.name
            ? item.name
            : slug.replace(/-/g, " "),
        ...(typeof item.label === "string" && item.label
          ? { label: item.label }
          : {}),
        ...(typeof item.scale === "string" && item.scale
          ? { scale: item.scale }
          : {}),
        ...(typeof item.note === "string" && item.note
          ? { note: item.note }
          : {}),
        ...(sub ? { sub: true as const } : {}),
        ...(item.missing === true ? { missing: true as const } : {}),
      },
    ];
  });
}

/**
 * What the plan reads for the new list: "Plan <the plan's name>: <list>"
 * — the name keeps a holiday's menu and date ("Christmas"), the list is
 * what goes on it; the replace verb is left out.
 */
export function newListAsk(called: string, list: string): string {
  return `Plan ${called}: ${list}`;
}

export async function runPlanReplace(
  run: IntentRun,
  ask: ReplaceAsk,
): Promise<{ text: string; outcome: PlanOutcome | PlanChangesOutcome }> {
  /* Nothing held: what was found, said. */
  const nothing = (note: string, lead?: string) => {
    const outcome: PlanChangesOutcome = {
      kind: "plan",
      changes: [],
      notes: [note],
    };
    return { text: changesAnswer(outcome, run.hold, lead), outcome };
  };

  /* Review 2: a new list that goes on holds nothing (Dc2-2, until 56b). */
  if (ask.rest) return nothing(goesOnWords(ask));

  /* 2. The plan, as 55c finds one. */
  run.say("Finding the plan you named.");
  const bank = await readThingBank(run, { terms: false });
  const week = weekAsked(ask.plan);
  let candidates: NamedPlan[];
  let called: string;
  if (week) {
    called = `${week} week's plan`;
    const found = weekPlan(bank, week);
    candidates = found
      ? [{ type: "group", slug: found.slug, name: found.name, how: "name" }]
      : [];
  } else {
    called = planName(ask.plan);
    if (!called) {
      return nothing(
        `Which meal plan should I replace? Name it ${NAME_IT}; I changed nothing and made no plan.`,
      );
    }
    const holidays = await holidayList(run.ctx).then(
      (list) => list.holidays,
      () => [] as HolidayListRow[],
    );
    candidates = plansNamed(called, bank, holidays);
  }
  const reading = newListAsk(week ? `${week} week` : called, ask.list);

  if (candidates.length === 0) {
    /* No such plan: the new list is an ordinary new plan, said so. */
    return runPlan(run, {
      ask: reading,
      lead: `I couldn't find a meal plan called “${called}”, so there was nothing to replace: this is a new plan instead.`,
    });
  }
  if (candidates.length > 1) {
    return nothing(
      `“${called}” could be more than one plan: ${namesWords(candidates.map((plan) => thingLink(plan)))}. Name the one to replace; I changed nothing and made no plan.`,
    );
  }
  const [plan] = candidates;
  const lead = tookWords(called, plan);

  /* 3. Its items now. */
  run.say(`Reading the plan “${plan.name}”.`);
  const got = await run.tool("group_get", { slug: plan.slug });
  if (got.isError) {
    return nothing(
      `I couldn't read the plan ${thingLink(plan)}, so I changed nothing and made no plan.`,
      lead,
    );
  }
  const before = rowsNow(got.raw);
  /* Review 1: what Replace is held against, read again at the review. */
  const expectItems = planItemKeys(rawObject(got.raw).items);

  /* 4. The new list, as a new plan is built. */
  const built = await buildPlan(run, {
    ask: reading,
    name: newPlanName(plan.name),
  });
  const { names } = built;
  const outcome: PlanOutcome = built.outcome;
  /* Review 3: a kept dish keeps its row's label, scale and note. */
  const items = carryKept(built.items, before);
  outcome.items = outcome.items.map((row, index) => {
    const item = items[index];
    return {
      ...row,
      label: item.label,
      ...(item.scale ? { scale: item.scale } : {}),
      ...(item.note ? { note: item.note } : {}),
    };
  });
  /* Two plans of one name would answer "my X plan" twice. */
  if (fold(outcome.name) === fold(plan.name)) {
    outcome.name = newPlanName(plan.name);
  }
  const replaces: PlanReplaced = {
    slug: plan.slug,
    name: plan.name,
    how: plan.how,
    ...(plan.holiday ? { holiday: plan.holiday } : {}),
    before,
  };
  outcome.replaces = replaces;
  if (items.length === 0) {
    return {
      text: replaceAnswer(outcome, items, { lead, names }),
      outcome,
    };
  }

  /* 5. Two held writes, alternatives — or none on a run that writes. */
  if (!run.hold || !run.has("group_set_items")) {
    return {
      text: replaceAnswer(outcome, items, { lead, names }),
      outcome,
    };
  }
  run.say(
    `Holding the replacement: ${items.length} dish${items.length === 1 ? "" : "es"} in place of “${plan.name}”'s ${before.length}.`,
  );
  const set = await run.tool(
    "group_set_items",
    { group: plan.slug, items: planGroupItems(items) },
    { expectItems, name: plan.name },
  );
  if (set.held && !set.isError) replaces.call = set.call;
  outcome.slug = await freeGroupSlug(run, outcome.name);
  run.say(`Holding the other choice: the new list as a plan of its own.`);
  const created = await run.tool(
    "group_create",
    { group: planGroupInput(outcome, items) },
    replaces.call ? { alternativeTo: replaces.call } : {},
  );
  if (created.held && !created.isError) replaces.createCall = created.call;
  outcome.proposed = !created.isError;
  const failed = [
    set.isError ? `Replacing it could not be held: ${set.error}` : "",
    created.isError
      ? `Saving it as a new plan could not be held: ${created.error}`
      : "",
  ].filter(Boolean);
  return {
    text: replaceAnswer(outcome, items, { lead, names, failed }),
    outcome,
  };
}

/**
 * The replace answer (56c): the plan exists and nothing has changed yet;
 * its dishes now and the new list, what is kept, added and dropped; and
 * what each choice does.
 */
export function replaceAnswer(
  outcome: PlanOutcome,
  items: readonly PlanItem[],
  {
    lead,
    names,
    failed = [],
  }: {
    lead?: string;
    names?: ReadonlyMap<string, string>;
    failed?: string[];
  },
): string {
  const replaced = outcome.replaces!;
  const plan = thingLink({
    type: "group",
    slug: replaced.slug,
    name: replaced.name,
  });
  const lines: string[] = [];
  if (lead) lines.push(lead, "");
  const heads = [...failed, ...planHeads(outcome, items, undefined, names)];
  if (items.length === 0) {
    lines.push(
      `${plan} is already a meal plan, and I found nothing to put in its place, so nothing has changed and nothing is held.`,
    );
  } else {
    const held =
      replaced.call !== undefined || replaced.createCall !== undefined;
    const diff = planDiff(
      replaced.before.map((row) => ({ slug: row.slug, sub: row.sub })),
      items.map((item) => ({ slug: item.slug })),
    );
    lines.push(
      held
        ? `${plan} is already a meal plan, so nothing has changed yet: here it is now and as you asked, held for your OK.`
        : `${plan} is already a meal plan, and this run writes as it goes, so I changed nothing and made no plan: replacing a plan waits for your OK on the curator page. Here it is now and as you asked.`,
      "",
      `**Now** (${replaced.before.length}): ${
        replaced.before.length
          ? replaced.before
              .map(
                (row) =>
                  `${row.label ? `${row.label}: ` : ""}${row.name}${row.scale ? ` ×${row.scale}` : ""}${row.note ? ` (“${row.note}”)` : ""}`,
              )
              .join("; ")
          : "no dishes"
      }.`,
      "",
      `**As you asked** (${items.length}), ${diffWords(diff)}:`,
      "",
      ...items.map(planItemLine),
    );
    if (held) {
      lines.push("");
      if (replaced.call) {
        lines.push(
          `- **Replace ${replaced.name}** sets its dishes to the new list. Its name, date and tags stay as they are.`,
        );
      }
      if (replaced.createCall) {
        lines.push(
          `- **Save as a new plan** makes “${outcome.name}”${outcome.tags.length ? ` (tagged ${outcome.tags.join(", ")})` : ""} beside it, and leaves ${replaced.name} as it is.`,
        );
      }
      lines.push("- **Skip** changes nothing.");
    }
  }
  if (heads.length > 0) lines.push("", `**Heads up:** ${heads.join(" ")}`);
  return lines.join("\n");
}
