/**
 * "Take the pernil off my Christmas plan" (55c): the plan intent's remove
 * path. 54c sends that ask to the plan intent, which only made plans, so it
 * held a brand-new Christmas plan with the pernil on it. Now the ask is
 * read in code, and it never makes a plan:
 *
 * 1. **The ask** (`removalAsk`) — the whole ask is "take X off / out of
 *    <plan>", "take off X from <plan>", "remove / drop / delete / get rid
 *    of X from (off, on) <plan>" or "I don't want X on <plan>". "Plan
 *    Christmas without the pernil" still makes a plan. An ask that goes on
 *    ("… and give me a plan for 8") holds nothing and asks for one thing at
 *    a time; one that has a removal's words and a plan's but none of these
 *    shapes holds nothing either (`looksLikeRemoval`, the dispatch in
 *    `index.ts`): a removal ask never makes a plan. No model call.
 * 2. **The plan, in code**, by 54c's rules (Dc7-2): this, next or last
 *    week's plan by its week's date (`weekAsked`, `weekPlan`); any other by
 *    its own name (`planName`: "my Christmas plan" is "Christmas"), found
 *    as `resolveThing` finds a meal plan (the name, then its words); and a
 *    holiday the name says, by the holiday's label or an alias
 *    (`holidayIn`), adds the plans tagged with that holiday. Several
 *    plans: the one that has the dish. "My meal plan" with no name asks
 *    which.
 * 3. **The dish, among that plan's items** (`group_get`): its slug, else
 *    `resolveDish` over the items' names (the name, every word of it, a
 *    close name). Two or more that answer it equally are said, not picked.
 *    56a: several dishes ("the turkey, the stuffing and the rolls") are
 *    split in code (`dishList`, `dishesOnPlan`) unless the whole is one
 *    dish on the plan ("mac and cheese").
 * 4. **One held `group_remove_item` per dish** — never `group_set_items`
 *    (54b) — each a card to Save or Skip (56a: and "Save all").
 *
 * When the plan isn't found, the dish isn't on it, or the dish could be
 * more than one, nothing is held and the answer says what was found ("“Christmas
 * Baking” has no “pernil”. It has: …"). Of several dishes, one that isn't
 * on the plan or could be more than one is said the same way, and the
 * others are still held (56a).
 */
import slugify from "@sindresorhus/slugify";
import { nameWords } from "recipe-website-common/util/closeRecipeName";
import { holidayList, type HolidayListRow } from "../../curation/holidays";
import { holidayIn } from "./plan";
import type { IntentRun } from "./runner";
import {
  changeOf,
  changesAnswer,
  namesWords,
  plainAsk,
  rawObject,
  readThingBank,
  resolveThing,
  thingLink,
  type ChangesOutcome,
  type ThingBank,
  type ThingRef,
} from "./lists";
import { planName, weekAsked, weekPlan } from "./shopping";
import { resolveDish, type NamedRecipe } from "./text";

export type PlanChangesOutcome = ChangesOutcome & { kind: "plan" };

/** What a removal ask names: the dish and the plan, in its words. */
export interface RemovalAsk {
  dish: string;
  plan: string;
  /** What the ask goes on to say after the plan ("and add the ham"). */
  rest?: string;
}

/** Words that may lead an ask and are no part of it. */
const LEAD =
  "(?:(?:please|pls|ok|okay|hey|so|now|also|actually|can you|could you|would you|will you|i want to|i'?d like to|let'?s)[\\s,]+)*";

/** The removal verbs other than "take": "remove", "get rid of", … */
const REMOVE_VERB = "(?:remove|drop|delete|cut|scrap|nix|get\\s+rid\\s+of)";

/**
 * The removal shapes, tried in order (55c; review 1 added the first, the
 * last two and "get rid of"). A dish's own "in" or "on" ("the chicken in
 * mushroom sauce") is read as the place only when no "from" or "off" is.
 */
const REMOVALS: readonly RegExp[] = [
  /* "take off / take out the pernil from (of, on, in) my Christmas plan" */
  new RegExp(
    `^${LEAD}take\\s+(?:off|out)\\s+(.+?)\\s+(?:from|of|on|in)\\s+(.+)$`,
  ),
  /* "take the pernil off / off of / out of my Christmas plan" */
  new RegExp(`^${LEAD}take\\s+(.+?)\\s+(?:off(?:\\s+of)?|out\\s+of)\\s+(.+)$`),
  /* "remove / drop / get rid of the pernil from (off, out of) <plan>" */
  new RegExp(
    `^${LEAD}${REMOVE_VERB}\\s+(.+?)\\s+(?:from|off(?:\\s+of)?|out\\s+of)\\s+(.+)$`,
  ),
  /* "remove the pernil on (in) my Christmas plan" */
  new RegExp(`^${LEAD}${REMOVE_VERB}\\s+(.+?)\\s+(?:on|in)\\s+(.+)$`),
  /* "I don't want the pernil on (in) my Christmas plan" */
  new RegExp(
    `^${LEAD}(?:i|we)\\s+(?:don'?t|do\\s+not)\\s+want\\s+(.+?)\\s+(?:on|in)\\s+(.+)$`,
  ),
];

/** What may close an ask: "please", "thanks", punctuation. */
const CLOSE = /[\s,]*(?:please|thanks|thank you)?[\s.!?]*$/;

/**
 * Where a clause may start after the plan: ", and …", "and then …", "then
 * …", "but …", "also …" (review 2: any clause, not a list of verbs, so
 * "… and give me a plan for 8" is one).
 */
const CLAUSE =
  /(?:\s*[,;]\s*|\s+)(?:and\s+(?:then\s+)?|then\s+|but\s+|also\s+)(?=\S)/g;

/** A plan's words: what the plan phrase before a clause must say. */
const PLAN_WORD = /\b(?:plan|menu)s?\b|\bweek\b/;

/**
 * The plan phrase and what the ask goes on to say: the first clause that
 * follows a phrase saying "plan" or "menu" ("the thanksgiving menu" + "and
 * give me a plan for 8"). An "and" before any plan word is the plan's own
 * name ("my soup and salad plan").
 */
function splitClause(phrase: string): { plan: string; rest?: string } {
  for (const clause of phrase.matchAll(CLAUSE)) {
    const plan = phrase.slice(0, clause.index).trim();
    if (PLAN_WORD.test(plan)) {
      return {
        plan,
        rest: phrase.slice(clause.index).replace(/^[\s,;]+/, ""),
      };
    }
  }
  return { plan: phrase };
}

/** A leading article on a dish: "the pernil" is "pernil". */
const DISH_LEAD = /^(?:the|my|our|a|an|that|this|those|these)\s+/;

/**
 * The dish and the plan a removal ask names (55c), or `undefined` when the
 * ask is not one: the whole ask must be the removal, its verb first ("take
 * the pernil off my Christmas plan", "please remove the pernil from this
 * week's plan"). "Take" goes with "off" or "out of" only, so "take dishes
 * from the Thanksgiving menu and make a plan" is no removal.
 */
export function removalAsk(prompt: string): RemovalAsk | undefined {
  const words = plainAsk(prompt).replace(CLOSE, "");
  let match: RegExpExecArray | null = null;
  for (const shape of REMOVALS) {
    match = shape.exec(words);
    if (match) break;
  }
  if (!match) return undefined;
  const dish = match[1].replace(DISH_LEAD, "").trim();
  const { plan, rest } = splitClause(match[2].trim());
  if (!dish || !plan) return undefined;
  return { dish, plan, ...(rest ? { rest } : {}) };
}

/** A removal's words anywhere in an ask (the backstop, review 1). */
const REMOVAL_WORDS =
  /\btake\s+(?:\S+\s+){0,6}?(?:off|out)\b|\bremove\b|\bdrop\b(?!-)|\bdelete\b|\bget\s+rid\s+of\b|\b(?:don'?t|do\s+not)\s+want\b/;

/**
 * Whether an ask `removalAsk` can't read still asks to take something off
 * a plan (55c review 1): a removal's words and a plan's ("I really don't
 * want the pernil anywhere near my Christmas plan"). Such an ask holds
 * nothing and asks to be put plainly: making a plan from it would hold
 * the opposite of the ask.
 */
export function looksLikeRemoval(prompt: string): boolean {
  const words = plainAsk(prompt);
  return REMOVAL_WORDS.test(words) && /\b(?:plan|menu)s?\b/.test(words);
}

/** What the plan intent says to a removal ask it couldn't read. */
export const REMOVAL_UNCLEAR =
  "I couldn't tell which dish comes off which plan, so I changed nothing and made no plan. Say it as “take the pernil off the Christmas plan”.";

/** The backstop's run: nothing held, `REMOVAL_UNCLEAR` said. */
export async function runRemovalUnclear(
  run: IntentRun,
): Promise<{ text: string; outcome: PlanChangesOutcome }> {
  const outcome: PlanChangesOutcome = {
    kind: "plan",
    changes: [],
    notes: [REMOVAL_UNCLEAR],
  };
  return { text: changesAnswer(outcome, run.hold), outcome };
}

/** One row of a plan, as the dish is looked for among them. */
export interface PlanRow extends NamedRecipe {
  /** A nested plan's row (`subgroup`), not a recipe's. */
  sub: boolean;
}

/** A plan's rows from `group_get`'s answer, one per recipe or nested plan. */
function planRows(raw: unknown): PlanRow[] {
  const items = rawObject(raw).items;
  if (!Array.isArray(items)) return [];
  const rows = new Map<string, PlanRow>();
  for (const each of items) {
    const item = rawObject(each);
    const sub = typeof item.group === "string";
    const slug = sub ? item.group : item.recipe;
    if (typeof slug !== "string" || !slug) continue;
    const at = `${sub ? "group" : "recipe"}:${slug}`;
    if (rows.has(at)) continue;
    rows.set(at, {
      slug,
      name:
        typeof item.name === "string" && item.name
          ? item.name
          : slug.replace(/-/g, " "),
      sub,
    });
  }
  return [...rows.values()];
}

/**
 * The row of `rows` that `dish` is (55c): its slug, else `resolveDish`
 * over the rows' names. `ambiguous` when two or more answer it and nothing
 * settles which.
 */
export function dishOnPlan(
  dish: string,
  rows: readonly PlanRow[],
): { row: PlanRow } | { ambiguous: PlanRow[] } | undefined {
  const slug = slugify(dish);
  const bySlug = rows.filter((row) => row.slug === slug);
  if (bySlug.length === 1) return { row: bySlug[0] };
  /* Review 4: a recipe and a nested plan of one slug. */
  if (bySlug.length > 1) return { ambiguous: bySlug };
  const found = resolveDish(dish, rows);
  if (!found) return undefined;
  const pick = rows.find((row) => row.slug === found.slug)!;
  if (found.others?.length) {
    return {
      ambiguous: [
        pick,
        ...found.others.flatMap(
          (other) => rows.find((row) => row.slug === other.slug) ?? [],
        ),
      ],
    };
  }
  return { row: pick };
}

/** What may lead one dish of a list and is no part of it ("both the …"). */
const LIST_LEAD = /^(?:both|either)\s+/;

/**
 * The dishes a removal names (56a), read in code (D3): split at commas (an
 * Oxford comma's "and" too), then each part at "and", "&" and "plus".
 * Each comma's part is a list of its "and" pieces, so a run of them can be
 * read again as one dish ("mac and cheese"). "Turkey and the stuffing" is
 * `[["turkey", "stuffing"]]`; "rolls, the gravy, and the pie" is
 * `[["rolls"], ["gravy"], ["pie"]]`.
 */
export function dishList(dish: string): string[][] {
  return dish
    .split(/\s*[,;]\s*/)
    .map((part) =>
      part
        .replace(/^(?:and|&|plus)\s+/, "")
        .split(/\s+(?:and|plus)\s+|\s*[&+]\s*/)
        .map((piece) =>
          piece
            .replace(/^["“”']+|["“”']+$/g, "")
            .trim()
            .replace(LIST_LEAD, "")
            .replace(DISH_LEAD, "")
            .trim(),
        )
        .filter(Boolean),
    )
    .filter((part) => part.length > 0);
}

/** A dish as the ask named it, and the plan's row it is, if any. */
export interface DishReading {
  dish: string;
  found: ReturnType<typeof dishOnPlan>;
}

/**
 * The dishes a removal names, each with its row of the plan (56a). One
 * dish, or a whole that is one row of the plan ("mac and cheese", 55c's
 * reading), is one reading. Otherwise the ask's list (`dishList`) is read
 * piece by piece: the longest run of "and" pieces that is one row of the
 * plan is that dish ("the mac and cheese and the rolls" is two), and a
 * piece that is none is read on its own (found, ambiguous or not there).
 */
export function dishesOnPlan(
  dish: string,
  rows: readonly PlanRow[],
): DishReading[] {
  const whole = dishOnPlan(dish, rows);
  const parts = dishList(dish);
  if (parts.flat().length <= 1 || (whole && "row" in whole)) {
    return [{ dish, found: whole }];
  }
  const out: DishReading[] = [];
  for (const pieces of parts) {
    let at = 0;
    while (at < pieces.length) {
      let reading: DishReading | undefined;
      let end = pieces.length;
      for (; end > at + 1; end -= 1) {
        const run = pieces.slice(at, end).join(" and ");
        const found = dishOnPlan(run, rows);
        if (found && "row" in found) {
          reading = { dish: run, found };
          break;
        }
      }
      if (!reading) {
        end = at + 1;
        reading = { dish: pieces[at], found: dishOnPlan(pieces[at], rows) };
      }
      out.push(reading);
      at = end;
    }
  }
  return out;
}

/** The most dishes or plans a note names before "and N more". */
const LISTED_MAX = 12;

function listed(names: readonly string[]): string {
  const shown = names.slice(0, LISTED_MAX);
  const more = names.length - shown.length;
  return more > 0 ? `${shown.join(", ")} and ${more} more` : shown.join(", ");
}

/** The ask's example, for a note that asks for a plan's name. */
const NAME_IT = "(“take the pernil off the Christmas plan”)";

/** A plan the ask's name answers to, and how (review 3: said when not by name). */
export type NamedPlan = ThingRef & {
  how: "name" | "words" | "holiday";
  /** The holiday's label, for a plan found by its tag. */
  holiday?: string;
};

/**
 * Words a plan's name may add to a holiday's and still mean its plan
 * ("Christmas dinner"), as `nameWords` reads them. Any other word ("the
 * thanksgiving menu and give me a plan for 8") is no holiday's plan
 * (review 2).
 */
const HOLIDAY_PLAN_WORDS = new Set([
  "dinner",
  "lunch",
  "brunch",
  "breakfast",
  "supper",
  "meal",
  "feast",
  "party",
  "menu",
  "plan",
  "day",
  "holiday",
  "baking",
  "cooking",
  "food",
  "spread",
  "year",
  "this",
  "our",
]);

/**
 * The plans the ask's plan name answers to (55c): the plan itself by name,
 * else by its words — every one that does — and the plans tagged with a
 * holiday the name says (its label or an alias), when the name says
 * nothing but the holiday and a plan's words.
 */
export function plansNamed(
  name: string,
  bank: ThingBank,
  holidays: readonly Pick<HolidayListRow, "slug" | "label" | "aliases">[],
): NamedPlan[] {
  const out = new Map<string, NamedPlan>();
  const found = resolveThing(name, bank, ["group"]);
  if (found) {
    const how = found.how === "name" ? "name" : "words";
    out.set(found.slug, {
      type: "group",
      slug: found.slug,
      name: found.name,
      how,
    });
    for (const other of found.others ?? []) {
      out.set(other.slug, { ...other, how });
    }
  }
  /* An exact name is the plan: "Christmas" is not also every Christmas plan. */
  if (found?.how === "name") return [...out.values()];
  const slug = holidayIn(name, holidays);
  const holiday = holidays.find((each) => each.slug === slug);
  if (holiday) {
    const own = new Set(
      [holiday.label, holiday.slug, ...(holiday.aliases ?? [])].flatMap(
        (each) => nameWords(each.replace(/-/g, " ")),
      ),
    );
    const extra = nameWords(name).filter(
      (word) => !own.has(word) && !HOLIDAY_PLAN_WORDS.has(word),
    );
    if (extra.length > 0) return [...out.values()];
    for (const group of bank.groups) {
      if (group.tags?.includes(holiday.slug) && !out.has(group.slug)) {
        out.set(group.slug, {
          type: "group",
          slug: group.slug,
          name: group.name,
          how: "holiday",
          holiday: holiday.label,
        });
      }
    }
  }
  return [...out.values()];
}

export async function runPlanRemove(
  run: IntentRun,
  ask: RemovalAsk,
): Promise<{ text: string; outcome: PlanChangesOutcome }> {
  const outcome: PlanChangesOutcome = { kind: "plan", changes: [], notes: [] };
  /* Review 3: a plan not found by its own name is named first. */
  let lead: string | undefined;
  const done = () => ({
    text: changesAnswer(outcome, run.hold, lead),
    outcome,
  });
  const dish = ask.dish;

  /* Review 2: an ask that goes on ("… and give me a plan for 8") does two
   * things. Taking the dish off and dropping the rest, or making a plan
   * with it, would each do only half: hold nothing and ask for each. */
  if (ask.rest) {
    outcome.notes.push(
      `That ask does more than take “${dish}” off a plan (“${ask.rest}”), so I changed nothing and made no plan. Ask for one thing at a time: ${NAME_IT.slice(1, -1)}, then the rest.`,
    );
    return done();
  }

  /* 2. The plan, in code. */
  run.say("Finding the plan you named.");
  const bank = await readThingBank(run, { terms: false });
  const plans = bank.groups;
  const week = weekAsked(ask.plan);
  let candidates: NamedPlan[];
  let called: string;
  if (week) {
    const found = weekPlan(bank, week);
    if (!found) {
      outcome.notes.push(
        `I couldn't tell which meal plan is ${week} week's, so I changed nothing: name it ${NAME_IT}.`,
      );
      return done();
    }
    candidates = [
      { type: "group", slug: found.slug, name: found.name, how: "name" },
    ];
    called = `${week} week's plan`;
  } else {
    called = planName(ask.plan);
    if (!called) {
      outcome.notes.push(
        `Which meal plan should “${dish}” come off? Name it ${NAME_IT}; I changed nothing.`,
      );
      return done();
    }
    const holidays = await holidayList(run.ctx).then(
      (list) => list.holidays,
      () => [] as HolidayListRow[],
    );
    candidates = plansNamed(called, bank, holidays);
  }
  if (candidates.length === 0) {
    const newest = [...plans]
      .sort((a, b) => (b.date ?? 0) - (a.date ?? 0))
      .map((plan) => plan.name);
    outcome.notes.push(
      `I couldn't find a meal plan called “${called}”, so I changed nothing. ${newest.length ? `Your plans: ${listed(newest)}.` : "You have no meal plans yet."}`,
    );
    return done();
  }

  /* 3. The dish, among each plan's items. */
  const read: { plan: NamedPlan; rows: PlanRow[] }[] = [];
  for (const plan of candidates.slice(0, 6)) {
    run.say(`Reading the plan “${plan.name}”.`);
    const got = await run.tool("group_get", { slug: plan.slug });
    if (got.isError) continue;
    read.push({ plan, rows: planRows(got.raw) });
  }
  if (read.length === 0) {
    outcome.notes.push(
      `I couldn't read the plan “${candidates[0].name}”, so I changed nothing.`,
    );
    return done();
  }
  /* 56a: "the turkey and the stuffing" is read as each dish on each plan,
   * unless the whole is one dish there ("mac and cheese"). */
  const answers = read.map((each) => ({
    ...each,
    dishes: dishesOnPlan(dish, each.rows),
  }));
  const has = (each: (typeof answers)[number]) =>
    each.dishes.some((reading) => reading.found !== undefined);
  const having = answers.filter(has);
  /* What the ask named, for a note: the dish, or each of a list's. */
  const asked = quotedOr(
    answers.reduce((most, each) =>
      each.dishes.length > most.dishes.length ? each : most,
    ).dishes.length > 1
      ? dishList(dish).flat()
      : [dish],
  );

  if (having.length === 0) {
    /* Not on the plan: say so, and what it has. */
    if (answers.length === 1) {
      const { plan, rows } = answers[0];
      outcome.target = refOf(plan);
      lead = tookWords(called, plan);
      outcome.notes.push(
        rows.length === 0
          ? `${thingLink(plan)} has no dishes, so there's nothing to take off.`
          : `${thingLink(plan)} has no ${asked}, so I changed nothing. It has: ${listed(rows.map((row) => row.name))}.`,
      );
    } else {
      outcome.notes.push(
        `None of the plans called “${called}” has ${asked}, so I changed nothing: ${answers
          .map(
            ({ plan, rows }) =>
              `${thingLink(plan)} has ${rows.length ? listed(rows.map((row) => row.name)) : "no dishes"}`,
          )
          .join("; ")}.`,
      );
    }
    return done();
  }
  /* 56a: of several plans with some of the dishes, the one plan that has
   * every one of them; else it's said, never picked. */
  const whole = having.filter((each) =>
    each.dishes.every((reading) => reading.found !== undefined),
  );
  const taken =
    having.length === 1 ? having[0] : whole.length === 1 ? whole[0] : undefined;
  if (!taken) {
    outcome.notes.push(
      `${having.some((each) => each.dishes.length > 1) ? `The dishes you named are` : `“${dish}” is`} on more than one plan called “${called}”: ${namesWords(having.map(({ plan }) => thingLink(plan)))}. Name the one to change; I changed nothing.`,
    );
    return done();
  }
  const { plan, rows, dishes } = taken;
  outcome.target = refOf(plan);
  lead = tookWords(called, plan);
  if (dishes.length > 1) {
    await holdRemovals(run, outcome, plan, rows, dishes);
    return done();
  }
  const [{ found }] = dishes;
  if (found && "ambiguous" in found) {
    outcome.notes.push(
      `“${dish}” could be more than one dish on ${thingLink(plan)}: ${namesWords(found.ambiguous.map((row) => row.name))}. Name the one to take off; I changed nothing.`,
    );
    return done();
  }
  /* 4. One held group_remove_item. */
  await holdRemoval(run, outcome, plan, found!.row);
  return done();
}

/** One held `group_remove_item` for `row` off `plan`, as a change card. */
async function holdRemoval(
  run: IntentRun,
  outcome: PlanChangesOutcome,
  plan: NamedPlan,
  row: PlanRow,
): Promise<void> {
  run.say(
    `${run.hold ? "Holding" : "Making"} the change: ${row.name} off “${plan.name}”.`,
  );
  const removed = await run.tool("group_remove_item", {
    group: plan.slug,
    ...(row.sub ? { subgroup: row.slug } : { recipe: row.slug }),
  });
  outcome.changes.push(
    changeOf(removed, {
      tool: "group_remove_item",
      words: `Take ${row.name} off the plan “${plan.name}”`,
      items: [row.name],
      href: `/group/${plan.slug}`,
      hrefWords: "Open the plan",
    }),
  );
}

/**
 * Several dishes off one plan (56a): one held `group_remove_item` per row
 * found, in the ask's order, a row named twice held once. A dish the plan
 * hasn't got, or that could be more than one of its rows, is said and
 * never guessed; the rest are still held.
 */
async function holdRemovals(
  run: IntentRun,
  outcome: PlanChangesOutcome,
  plan: NamedPlan,
  rows: readonly PlanRow[],
  dishes: readonly DishReading[],
): Promise<void> {
  const found = new Map<string, PlanRow>();
  const missing: string[] = [];
  const unclear: { dish: string; rows: PlanRow[] }[] = [];
  for (const { dish, found: answer } of dishes) {
    if (!answer) missing.push(dish);
    else if ("ambiguous" in answer) {
      unclear.push({ dish, rows: answer.ambiguous });
    } else {
      const at = `${answer.row.sub ? "group" : "recipe"}:${answer.row.slug}`;
      if (!found.has(at)) found.set(at, answer.row);
    }
  }
  for (const row of found.values()) {
    await holdRemoval(run, outcome, plan, row);
  }
  if (missing.length > 0) {
    outcome.notes.push(
      `${thingLink(plan)} has no ${quotedOr(missing)}, so there was nothing to take off for ${missing.length === 1 ? "it" : "them"}. It has: ${listed(rows.map((row) => row.name))}.`,
    );
  }
  for (const { dish, rows: could } of unclear) {
    outcome.notes.push(
      `“${dish}” could be more than one dish on ${thingLink(plan)}: ${namesWords(could.map((row) => row.name))}. Name the one to take off; I held nothing for it.`,
    );
  }
}

/** “a”, “b” or “c”: the names, quoted, for a note. */
function quotedOr(names: readonly string[]): string {
  const quoted = names.map((name) => `“${name}”`);
  if (quoted.length <= 1) return quoted[0] ?? "";
  return `${quoted.slice(0, -1).join(", ")} or ${quoted[quoted.length - 1]}`;
}

/** A plan as the outcome names it. */
function refOf(plan: NamedPlan): ThingRef {
  return { type: plan.type, slug: plan.slug, name: plan.name };
}

/**
 * The answer's first sentence when the plan was found by its words or a
 * holiday's tag, not by its own name (review 3): "I took “christmas” to be
 * Christmas Baking (tagged Christmas)." `undefined` for an exact name.
 */
export function tookWords(called: string, plan: NamedPlan): string | undefined {
  if (plan.how === "name") return undefined;
  return `I took “${called}” to be the plan ${thingLink(plan)}${plan.how === "holiday" && plan.holiday ? ` (tagged ${plan.holiday})` : ""}.`;
}
