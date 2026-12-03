/**
 * A follow-up to a whole-day plan reruns the plan (58e2; as 57d did for
 * online): "less sodium", "no fish", "swap Tuesday's dinner", "make
 * Thursday vegetarian", "add snacks", "I'm skipping lunch on Friday", "use
 * the chili for one more meal", "for 2 now".
 *
 * - **Which conversations** (`planChain`): walking up from the run it
 *   continues, a run that only carried the conversation on is passed over;
 *   the first that took an intent of its own decides — a plan whose outcome
 *   has days. Where that plan stands is read too: saved (its held
 *   `group_create` applied, or a follow-up's Replace) or still held.
 * - **The follow-up, read in code** (`readPlanFollow`, no model call): each
 *   clause is a change to the wishes (added, dropped, or one replacing an
 *   earlier wish of the same nutrient, meal, people, days or leftovers) or
 *   an edit of meals (a swap, a day made something, a meal skipped on its
 *   day, a cook eaten once more). A clause it can't read holds nothing and
 *   is named (57a's rule), never a guess.
 * - **The rerun** (`runPlanFollowUp`): the wishes merged as proposals
 *   (`mergeWishes`, so the chips show what the follow-up changed), every
 *   meal it doesn't touch pinned into the planner (`planDays`' `pinned`), a
 *   swapped dish kept out, a meal's own list judged ("for something
 *   vegetarian"). A new diet unpins the meals whose dishes it judges out; a
 *   changed target unpins the days that would miss it.
 * - **The answer**: what changed, a line a meal ("Tue dinner: Bo Ssam →
 *   Chicken Tinga"), and the new days. One held `group_create` — or, when
 *   the plan before was already saved, 56c's Replace (a `group_set_items`
 *   that fails if the plan changed since) and Save as a new plan.
 */
import { fold } from "recipe-website-common/util/fold";
import {
  DEFAULT_SLOTS,
  planDays,
  sameDish,
  slotRoles,
  type DaysInput,
  type DaysPlan,
  type PlanCell,
  type PlanOnly,
  type PlanPin,
  type PlanTarget,
  type PoolDish,
} from "recipe-website-common/util/planDays";
import type { SavedPlan } from "../held";
import {
  activeWishes,
  mergeWishes,
  readWish,
  wishKey,
  type Wish,
} from "../wishes";
import type { DaysPlanOutcome, PlanFollowUp } from "./planChain";
import {
  freeGroupSlug,
  type PlanOutcome,
  type PlanReplaced,
  type PlanRowNow,
} from "./plan";
import {
  askSeed,
  daysAnswer,
  daysOutcome,
  daysPool,
  dietPool,
  dietWishes,
  holdDaysPlan,
  PLAN_DAYS_JUDGE_MAX,
  wishTargets,
  type DaysBasis,
  type PlanDaysOutcome,
} from "./planDays";
import { planItemKeys } from "./planDiff";
import { newPlanName, rowsNow } from "./planReplace";
import type { IntentRun } from "./runner";
import { readAllRecipeRows } from "../../curation/recipes";
import { rawObject } from "./lists";

/* ------------------------------------------------------------------ */
/* Reading the follow-up, in code                                       */
/* ------------------------------------------------------------------ */

/** What a follow-up asks of the plan (58e2). */
export interface PlanFollowRead {
  /** Wish words to add, each replacing an earlier wish of its subject. */
  wishes: string[];
  /** Earlier wishes' ids dropped. */
  drops: string[];
  /** Meals to plan again, a dish swapped out (`want`: what instead). */
  swaps: { cells: PlanCell[]; want?: string }[];
  /** Meals made something ("make Thursday vegetarian"). */
  makes: { cells: PlanCell[]; want: string }[];
  /** Meals left out on their day. */
  skips: PlanCell[];
  /** A cook eaten at `meals` more meals. */
  more: { cook: string; meals: number }[];
  /** Clauses it couldn't read, as written. */
  unread: string[];
}

const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WEEKDAY_RE =
  /\b(sun|mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?)(?:day)?(?:'?s)?\b/;
const MEAL_WORDS: Readonly<Record<string, string>> = {
  breakfast: "breakfast",
  breakfasts: "breakfast",
  brunch: "brunch",
  lunch: "lunch",
  lunches: "lunch",
  dinner: "dinner",
  dinners: "dinner",
  supper: "dinner",
  snack: "snack",
  snacks: "snack",
};
const MEAL_RE = new RegExp(`\\b(${Object.keys(MEAL_WORDS).join("|")})\\b`);
const NUMBERS: Readonly<Record<string, number>> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
};
const numberOf = (word: string) =>
  /^\d+$/.test(word) ? Number(word) : (NUMBERS[word] ?? 1);

/** Words a follow-up says that ask nothing ("thanks", "looks good"). */
const FILLER =
  /^(?:thanks?(?: you)?|thx|great|perfect|nice|good|looks good|ok(?:ay)?|cool|awesome|love it|lovely|yes|yep|sure|please|hmm+)$/;

/** A clause as the readers take it: folded, its lead-in and "please" off. */
function cleanClause(raw: string): string {
  return fold(raw)
    .replace(/[’‘]/g, "'")
    .replace(/[^a-z0-9%,.'\s-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.,]+$/, "")
    .replace(
      /^(?:(?:please|pls|ok(?:ay)?|so|now|also|then|and|but|actually|hey|great|thanks|can you|could you|would you|will you|let'?s|i'?d like (?:to|you to)?|i want (?:to|you to)?|i'm|i am|we're|we are)\s+)+/,
      "",
    )
    .replace(/\s+(?:please|instead|too|as well)$/, "")
    .trim();
}

/** The follow-up cut into clauses (as the ask's are; "2,000" keeps its comma). */
export function followClauses(text: string): string[] {
  return text
    .split(/[.;!?\n]+|,(?!\d{3})|\s+(?:and|but|also|plus|then)\s+/i)
    .map(cleanClause)
    .filter(Boolean);
}

/** The plan's days that fall on the weekday the words name. */
function daysNamed(text: string, plan: PlanDaysOutcome): number[] {
  const match = WEEKDAY_RE.exec(text);
  if (!match) return [];
  const short = WEEKDAY_SHORT.find((name) =>
    name.toLowerCase().startsWith(match[1].slice(0, 3)),
  );
  return plan.days.filter((day) => day.weekday === short).map((d) => d.day);
}

/** The plan's meals the words name: a weekday and a meal, or a day's all. */
function cellsNamed(text: string, plan: PlanDaysOutcome): PlanCell[] {
  const days = daysNamed(text, plan);
  if (days.length === 0) return [];
  const meal = MEAL_RE.exec(text);
  const slot = meal ? MEAL_WORDS[meal[1]] : undefined;
  return plan.days
    .filter((day) => days.includes(day.day))
    .flatMap((day) =>
      day.meals
        .filter((each) => !slot || each.meal.toLowerCase() === slot)
        .map((each) => ({ day: day.day, meal: each.meal })),
    );
}

/** The meals a dish the words name is cooked at (its main or side). */
function cellsCooking(text: string, plan: PlanDaysOutcome): PlanCell[] {
  const words = text.replace(/^(?:the|my|that|this)\s+/, "");
  if (!words) return [];
  return plan.days.flatMap((day) =>
    day.meals
      .filter((meal) =>
        meal.dishes.some(
          (dish) =>
            dish.cook !== undefined &&
            (sameDish(dish.name, words) ||
              fold(dish.name).includes(words) ||
              (words.length > 3 && fold(dish.name).split(" ").includes(words))),
        ),
      )
      .map((meal) => ({ day: day.day, meal: meal.meal })),
  );
}

/** "something vegetarian" is "vegetarian"; "something else" is nothing. */
function wantOf(words: string | undefined): string | undefined {
  if (!words) return undefined;
  const want = words
    .replace(/^(?:something|anything|a|an|one|another|some)\s+/, "")
    .replace(/\s*\belse\b\s*/, " ")
    .replace(/^(?:different|new|other)\s*/, "")
    .trim();
  return want && want !== "something" ? want : undefined;
}

/** An earlier wish the words are about ("the protein target"), if one. */
function wishNamed(words: string, wishes: readonly Wish[]): Wish | undefined {
  const read = readWish(words);
  const key = wishKey(words);
  return (
    (read.value?.nutrient
      ? wishes.find(
          (wish) =>
            wish.about === "nutrient" &&
            wish.value?.nutrient === read.value?.nutrient,
        )
      : undefined) ??
    wishes.find((wish) => {
      const each = wishKey(wish.text);
      return key.length > 2 && (each.includes(key) || key.includes(each));
    })
  );
}

/**
 * "less sodium" → "at most 1,840 mg sodium" (a fifth under the target it
 * had) or "low sodium" (the label's daily value, De6); "more protein" →
 * "at least 144 g protein" or "high protein"; "fewer calories" moves a
 * calorie range a tenth down. `undefined` when the words are no such ask.
 */
function nudgeWish(
  words: string,
  targets: readonly PlanTarget[],
): string | undefined {
  const match =
    /^(?:(less|lower|fewer|reduce|reduced|cut(?: down)?(?: on)?(?: the)?|lighter on)|(more|higher|extra|increase|bump up|boost))\s+(.+)$/.exec(
      words,
    );
  if (!match) return undefined;
  const down = match[1] !== undefined;
  const subject = match[3].replace(/^(?:the|my)\s+/, "");
  const read = readWish(`high ${subject}`);
  const nutrient = read.value?.nutrient;
  if (read.about !== "nutrient" || !nutrient) return undefined;
  const key =
    nutrient === "sugar"
      ? "sugars"
      : nutrient === "addedSugar"
        ? "addedSugars"
        : nutrient;
  const target = targets.find(
    (each) => each.nutrient === key && each.per === "day",
  );
  const unit =
    nutrient === "kcal"
      ? "kcal"
      : ["sodium", "cholesterol", "potassium", "calcium", "iron"].includes(
            nutrient,
          )
        ? "mg"
        : "g";
  const amount = (value: number) =>
    `${Math.round(value).toLocaleString("en-US")} ${unit} ${subject}`;
  if (nutrient === "kcal" && target?.min !== undefined) {
    const factor = down ? 0.9 : 1.1;
    const low = Math.round((target.min * factor) / 10) * 10;
    const high =
      target.max !== undefined
        ? Math.round((target.max * factor) / 10) * 10
        : undefined;
    return high !== undefined
      ? `between ${low.toLocaleString("en-US")} and ${high.toLocaleString("en-US")} kcal a day`
      : `at least ${low.toLocaleString("en-US")} kcal a day`;
  }
  if (down) {
    if (target?.max !== undefined) return `at most ${amount(target.max * 0.8)}`;
    if (target?.min !== undefined)
      return `at least ${amount(target.min * 0.8)}`;
    return `low ${subject}`;
  }
  if (target?.min !== undefined) return `at least ${amount(target.min * 1.2)}`;
  if (target?.max !== undefined) return `at most ${amount(target.max * 1.2)}`;
  return `high ${subject}`;
}

/**
 * A follow-up to a days plan, read in code (58e2): each clause a change to
 * the wishes or an edit of meals, else unread. Pure.
 */
export function readPlanFollow(
  text: string,
  plan: PlanDaysOutcome,
): PlanFollowRead {
  const out: PlanFollowRead = {
    wishes: [],
    drops: [],
    swaps: [],
    makes: [],
    skips: [],
    more: [],
    unread: [],
  };
  const wishes = activeWishes(plan.wishes);
  const targets = plan.targets;
  for (const clause of followClauses(text)) {
    if (FILLER.test(clause)) continue;
    /* "for 2 now", "it's 3 of us now". */
    const people =
      /^(?:make it |cook )?for (\d{1,2}|one|two|three|four|five|six)(?: (?:people|persons|of us|adults))?(?: now)?$/.exec(
        clause,
      ) ??
      /^(?:it'?s|there are|there'?ll be|now) (\d{1,2}|one|two|three|four|five|six)(?: of us| people)?(?: now)?$/.exec(
        clause,
      );
    if (people) {
      out.wishes.push(`for ${numberOf(people[1])}`);
      continue;
    }
    /* "drop the protein target", "forget the sodium". */
    const drop =
      /^(?:drop|forget|ignore|remove|never mind|no need for|scrap|lose)\s+(?:the\s+|my\s+|that\s+)?(.+?)(?:\s+(?:target|limit|goal|wish|rule))?$/.exec(
        clause,
      );
    if (drop) {
      const wish = wishNamed(drop[1], wishes);
      if (wish) {
        out.drops.push(wish.id);
        continue;
      }
    }
    /* "I'm skipping lunch on Friday", "no dinner on Saturday", "eating out
     * Saturday night". */
    if (
      /\b(?:skip|skipping|skips|won'?t (?:need|have|eat)|don'?t need|eating out|eat out|out for|no|drop|remove)\b/.test(
        clause,
      ) &&
      MEAL_RE.test(clause) &&
      daysNamed(clause, plan).length > 0
    ) {
      const cells = cellsNamed(clause, plan);
      if (cells.length > 0) {
        out.skips.push(...cells);
        continue;
      }
    }
    /* "swap Tuesday's dinner (for something vegetarian)", "replace the bo ssam". */
    const swap =
      /^(?:swap|switch|change|replace|sub(?:stitute)?)(?:\s+out)?\s+(.+?)(?:\s+(?:for|with|to|into)\s+(.+))?$/.exec(
        clause,
      );
    if (swap) {
      const cells = cellsNamed(swap[1], plan);
      const found = cells.length > 0 ? cells : cellsCooking(swap[1], plan);
      if (found.length > 0) {
        const want = wantOf(swap[2]);
        out.swaps.push({ cells: found, ...(want ? { want } : {}) });
        continue;
      }
    }
    /* "make Thursday vegetarian", "make Friday's dinner lighter". */
    const make =
      /^make\s+(?:the\s+|my\s+)?((?:sun|mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?)(?:day)?(?:'?s)?(?:\s+(?:breakfast|brunch|lunch|dinner|supper|snack)s?)?)\s+(?:all\s+)?(.+)$/.exec(
        clause,
      );
    if (make) {
      const cells = cellsNamed(make[1], plan);
      const want = wantOf(make[2]);
      if (cells.length > 0 && want) {
        out.makes.push({ cells, want });
        continue;
      }
    }
    /* "use the chili for one more meal", "stretch the chili to two more lunches". */
    const more =
      /^(?:use|stretch|eat|have)\s+(?:the\s+|my\s+|that\s+|up the\s+)?(.+?)\s+(?:for|in|across|to|over)\s+(\d|a|an|one|two|three)\s+more\s+(?:meals?|lunch(?:es)?|dinners?|days?|times?)$/.exec(
        clause,
      );
    if (more) {
      const words = more[1];
      const cook = plan.cooks.find(
        (each) => sameDish(each.name, words) || fold(each.name).includes(words),
      );
      if (cook) {
        out.more.push({ cook: cook.id, meals: numberOf(more[2]) });
        continue;
      }
    }
    /* "add snacks", "give me breakfasts too". */
    const add =
      /^(?:add|include|put in|plus|give me|bring back|i want|i'?d like)\s+(?:back\s+)?(?:some\s+|a\s+|the\s+)?(breakfasts?|brunch(?:es)?|lunch(?:es)?|dinners?|snacks?)(?:\s+back)?(?:\s+(?:every day|each day|daily))?$/.exec(
        clause,
      );
    if (add) {
      const slot = MEAL_WORDS[add[1]] ?? add[1].replace(/e?s$/, "");
      out.wishes.push(`${slot} every day`);
      continue;
    }
    /* "less sodium", "more protein". */
    const nudged = nudgeWish(clause, targets);
    if (nudged) {
      out.wishes.push(nudged);
      continue;
    }
    /* Any other wish: a nutrient, a diet, an ingredient left out, a meal
     * skipped every day, leftovers, the days, the people. */
    const read = readWish(clause);
    if (
      ["nutrient", "diet", "slot", "leftovers", "days", "people"].includes(
        read.about,
      ) ||
      (read.about === "ingredient" && read.value?.op === "not")
    ) {
      out.wishes.push(clause.slice(0, 80));
      continue;
    }
    out.unread.push(clause);
  }
  return out;
}

/** Whether `wish` and words of `about`/`value` say the same thing differently. */
function sameSubject(wish: Wish, read: ReturnType<typeof readWish>): boolean {
  if (wish.about !== read.about) return false;
  switch (wish.about) {
    case "nutrient":
      return wish.value?.nutrient === read.value?.nutrient;
    case "slot":
      /* "no snacks" and "snack every day" are opposites, not a rewording:
       * the new one is added and the old dropped (below). */
      return (
        wish.value?.item !== undefined &&
        wish.value.item === read.value?.item &&
        wish.value.op === read.value?.op
      );
    case "people":
    case "days":
    case "leftovers":
      return true;
    default:
      return false;
  }
}

/**
 * The wishes a follow-up's rerun uses (58e2), as proposals beside the
 * earlier ones (`mergeWishes`): each new wish replacing an earlier one of
 * its subject is `proposed-change` (was → now); a new one `proposed-add`; a
 * dropped one `proposed-drop`. The rest as they were (from My days too).
 */
export function planWishChanges(
  earlier: readonly Wish[],
  read: Pick<PlanFollowRead, "wishes" | "drops">,
): Wish[] {
  const before = activeWishes(earlier);
  const drops = new Set(read.drops);
  const replaced = new Map<string, string>();
  const added: string[] = [];
  for (const text of read.wishes) {
    const words = readWish(text);
    const old = before.find(
      (wish) =>
        !drops.has(wish.id) &&
        !replaced.has(wish.id) &&
        sameSubject(wish, words),
    );
    if (old) {
      if (wishKey(old.text) !== wishKey(text)) replaced.set(old.id, text);
      continue;
    }
    if (before.some((wish) => wishKey(wish.text) === wishKey(text))) continue;
    if (added.some((each) => wishKey(each) === wishKey(text))) continue;
    added.push(text);
  }
  /* "add snacks" takes "no snacks" away: a skip of that meal every day. */
  for (const text of read.wishes) {
    const words = readWish(text);
    if (words.about !== "slot" || words.value?.op !== "is") continue;
    for (const wish of before) {
      if (
        wish.about === "slot" &&
        wish.value?.op === "not" &&
        wish.value.item === words.value.item
      ) {
        drops.add(wish.id);
        replaced.delete(wish.id);
      }
    }
  }
  const kept = before.filter(
    (wish) => !drops.has(wish.id) && !replaced.has(wish.id),
  );
  const changedTexts = [...replaced.values()];
  const constraints = [
    ...kept.map((wish) => wish.text),
    ...changedTexts,
    ...added,
  ];
  const must = [
    ...kept.filter((wish) => wish.kind === "must").map((wish) => wish.text),
    ...changedTexts,
    ...added,
  ];
  const merged = mergeWishes(before, {
    constraints,
    added: [...changedTexts, ...added],
    wishes: must,
  });
  /* A replacement shows as a change of its earlier wish (was → now). */
  let out = merged;
  for (const [id, text] of replaced) {
    const old = before.find((wish) => wish.id === id)!;
    const add = out.find(
      (wish) =>
        wish.state === "proposed-add" && wishKey(wish.text) === wishKey(text),
    );
    if (!add) continue;
    out = out
      .filter((wish) => !(wish.id === id && wish.state === "proposed-drop"))
      .map((wish) =>
        wish === add
          ? {
              ...wish,
              id: old.id,
              state: "proposed-change" as const,
              was: old.text,
            }
          : wish,
      );
  }
  /* Kept wishes keep their kind (a nice one stays nice). */
  return out.map((wish) => {
    const old = kept.find((each) => each.id === wish.id);
    return old && !wish.state ? { ...wish, kind: old.kind, by: old.by } : wish;
  });
}

/* ------------------------------------------------------------------ */
/* The plan's structure, and its pins                                  */
/* ------------------------------------------------------------------ */

const SLOT_ORDER = ["breakfast", "brunch", "lunch", "dinner", "snack"];

function orderSlots(list: readonly string[]): string[] {
  const rank = (slot: string) => {
    const at = SLOT_ORDER.indexOf(slot);
    return at >= 0 ? at : SLOT_ORDER.length;
  };
  return [...new Set(list)].sort((a, b) => rank(a) - rank(b));
}

const NO_LEFTOVERS =
  /\b(?:no|without|skip(?:ping)?|hate|don'?t (?:do|want|like|eat)) left ?overs?\b|\bcook (?:every|each) (?:meal|day) fresh\b/;

/**
 * 58e2: the plan's days, slots, people and leftovers as the wishes now
 * stand, from the plan before (`basis`): each wish the earlier list
 * didn't hold applies ("snack every day" adds the snack, "no snacks" takes
 * it off, "for 2" sets the people), and each it held that is gone is
 * undone ("no snacks" removed puts the snack back).
 */
export function structureFrom(
  basis: DaysBasis,
  earlier: readonly Wish[],
  now: readonly Wish[],
): Pick<DaysBasis, "days" | "slots" | "weekendSlots" | "people" | "leftovers"> {
  const key = (wish: Wish) => wishKey(wish.text);
  const was = activeWishes(earlier);
  const is = activeWishes(now);
  const wasKeys = new Set(was.map(key));
  const isKeys = new Set(is.map(key));
  const gone = was.filter((wish) => !isKeys.has(key(wish)));
  const fresh = is.filter((wish) => !wasKeys.has(key(wish)));
  let slots = [...basis.slots];
  let weekend = basis.weekendSlots ? [...basis.weekendSlots] : undefined;
  const add = (slot: string) => {
    slots = orderSlots([...slots, slot]);
    if (weekend && slot !== "breakfast" && slot !== "lunch") {
      weekend = orderSlots([...weekend, slot]);
    }
  };
  const remove = (slot: string) => {
    slots = slots.filter((each) => each !== slot);
    weekend = weekend?.filter((each) => each !== slot);
  };
  for (const wish of gone) {
    if (wish.about !== "slot" || !wish.value?.item) continue;
    if (wish.value.op === "not") add(wish.value.item);
    else remove(wish.value.item);
  }
  let people = basis.people;
  let leftovers = basis.leftovers;
  let days = basis.days;
  for (const wish of gone) {
    if (wish.about === "leftovers") {
      leftovers = NO_LEFTOVERS.test(fold(wish.text)) ? true : leftovers;
    }
  }
  for (const wish of fresh) {
    const value = wish.value;
    if (wish.about === "slot") {
      if (value?.unit === "meals" && value.amount !== undefined) {
        const n = value.amount;
        slots =
          n <= 1
            ? ["dinner"]
            : n === 2
              ? ["lunch", "dinner"]
              : n === 3
                ? ["breakfast", "lunch", "dinner"]
                : [...DEFAULT_SLOTS];
      } else if (value?.item) {
        if (value.op === "not") remove(value.item);
        else add(value.item);
      }
    } else if (wish.about === "people" && value?.amount) {
      people = Math.max(1, Math.min(48, Math.floor(value.amount)));
    } else if (wish.about === "leftovers") {
      leftovers = !NO_LEFTOVERS.test(fold(wish.text));
    } else if (wish.about === "days" && value?.amount) {
      days = Math.max(1, Math.min(14, Math.floor(value.amount)));
    }
  }
  if (slots.length === 0) slots = ["dinner"];
  return {
    days,
    slots,
    ...(weekend && weekend.length > 0 ? { weekendSlots: weekend } : {}),
    people,
    leftovers,
  };
}

const cellKey = (cell: PlanCell) => `${cell.day}:${cell.meal.toLowerCase()}`;

/**
 * Every meal of a days plan as the planner pins it (58e2): its main — a
 * cook, leftovers of the meal its cook is at, or a component's user — and
 * its side. Before 58e2 a dish had no `part`: a meal's first dish is its
 * main and the next its side.
 */
export function pinsOf(plan: PlanDaysOutcome): PlanPin[] {
  const cooks = new Map(plan.cooks.map((cook) => [cook.id, cook]));
  const out: PlanPin[] = [];
  for (const day of plan.days) {
    for (const meal of day.meals) {
      const parted = meal.dishes.some((dish) => dish.part !== undefined);
      const main = parted
        ? meal.dishes.find((dish) => dish.part !== "side")
        : meal.dishes[0];
      if (!main) continue;
      const side = parted
        ? meal.dishes.find((dish) => dish.part === "side")
        : meal.dishes[1];
      const from = main.from ? cooks.get(main.from) : undefined;
      let pinned: PlanPin["main"] | undefined;
      if (from && !main.cook && from.slug === main.slug) {
        pinned = { leftoverOf: { day: from.day, meal: from.meal } };
      } else if (from && main.cook) {
        pinned = { user: main.slug, of: { day: from.day, meal: from.meal } };
      } else if (main.cook) {
        pinned = {
          cook: main.slug,
          ...(cooks.get(main.cook)?.component ? { component: true } : {}),
        };
      }
      if (!pinned) continue;
      out.push({
        day: day.day,
        meal: meal.meal,
        main: pinned,
        ...(side && side.cook ? { side: side.slug } : {}),
      });
    }
  }
  return out;
}

/** The slugs a pin keeps in the plan (its cook, user and side). */
function pinSlugs(pin: PlanPin): string[] {
  return [
    ...("cook" in pin.main ? [pin.main.cook] : []),
    ...("user" in pin.main ? [pin.main.user] : []),
    ...(pin.side ? [pin.side] : []),
  ];
}

/** The meal a pin eats from, when it eats from another. */
function pinSource(pin: PlanPin): PlanCell | undefined {
  return "leftoverOf" in pin.main
    ? pin.main.leftoverOf
    : "of" in pin.main
      ? pin.main.of
      : undefined;
}

/**
 * What changed from one days plan to the next (58e2), a line a meal, in
 * the plan's order: "Tue dinner: Bo Ssam → Chicken Tinga", "Fri lunch:
 * Bo Ssam → skipped", "Mon snack: added Spider Deviled Eggs". The people
 * first, when they changed.
 */
export function planDaysDiff(
  before: PlanDaysOutcome,
  after: PlanDaysOutcome,
): string[] {
  const lines: string[] = [];
  if (before.people !== after.people) {
    lines.push(
      `For ${after.people} now (was ${before.people}): every cook is scaled to match.`,
    );
  }
  const meals = (plan: PlanDaysOutcome) => {
    const map = new Map<string, { label: string; words: string }>();
    for (const day of plan.days) {
      for (const meal of day.meals) {
        if (meal.dishes.length === 0) continue;
        map.set(cellKey({ day: day.day, meal: meal.meal }), {
          label: `${day.weekday} ${meal.meal}`,
          words: meal.dishes.map((dish) => dish.name).join(" + "),
        });
      }
    }
    return map;
  };
  const was = meals(before);
  const now = meals(after);
  const order = [...new Set([...was.keys(), ...now.keys()])].sort((a, b) => {
    const [da, ma] = a.split(":");
    const [db, mb] = b.split(":");
    const rank = (meal: string) => {
      const at = SLOT_ORDER.indexOf(meal);
      return at >= 0 ? at : SLOT_ORDER.length;
    };
    return Number(da) - Number(db) || rank(ma) - rank(mb);
  });
  for (const key of order) {
    const a = was.get(key);
    const b = now.get(key);
    if (a && b) {
      if (a.words !== b.words)
        lines.push(`${b.label}: ${a.words} → ${b.words}`);
    } else if (a) lines.push(`${a.label}: ${a.words} → skipped`);
    else if (b) lines.push(`${b.label}: added ${b.words}`);
  }
  return lines;
}

/* ------------------------------------------------------------------ */
/* The rerun                                                            */
/* ------------------------------------------------------------------ */

/** What to say for a follow-up it couldn't read (57a's rule: hold nothing). */
export function unreadAnswer(unread: readonly string[]): string {
  return [
    unread.length > 0
      ? `I couldn't read ${unread.map((clause) => `“${clause}”`).join(", ")} as a change to the plan, so I changed nothing and held nothing.`
      : "I couldn't read a change to the plan in that, so I changed nothing and held nothing.",
    "",
    "Say what to change — “swap Tuesday's dinner”, “make Thursday vegetarian”, “no fish”, “less sodium”, “add snacks”, “I'm skipping lunch on Friday”, “use the chili for one more meal”, “for 2 now” — or change a wish on the plan and run it again.",
  ].join("\n");
}

/** Judge `slugs` against `want`, keeping all but a "no" (bounded). */
async function judged(
  run: IntentRun,
  want: string,
  slugs: readonly string[],
): Promise<Set<string>> {
  if (slugs.length === 0) return new Set();
  const result = await run.judge(`A dish that is ${want}.`, slugs);
  return new Set(
    result.verdicts
      .filter((verdict) => verdict.verdict !== "no")
      .map((verdict) => verdict.slug),
  );
}

/** A meal's candidates for its own list: its roles' (and a dinner's sides). */
function cellCandidates(
  cell: PlanCell,
  pool: readonly PoolDish[],
  seed: number,
  exclude: ReadonlySet<string>,
): string[] {
  const roles = [
    ...slotRoles(cell.meal),
    ...(cell.meal.toLowerCase() === "dinner" ? ["side" as const] : []),
  ];
  const out: string[] = [];
  for (const role of roles) {
    const list = pool
      .filter(
        (dish) =>
          dish.roles.includes(role) && dish.counted && !exclude.has(dish.slug),
      )
      .sort(
        (a, b) =>
          (askSeed(`${seed}${a.slug}`) % 1000) -
            (askSeed(`${seed}${b.slug}`) % 1000) || (a.slug < b.slug ? -1 : 1),
      )
      .slice(0, PLAN_DAYS_JUDGE_MAX);
    out.push(...list.map((dish) => dish.slug));
  }
  return [...new Set(out)];
}

/**
 * Rerun a whole-day plan with a follow-up's changes (58e2): see the module
 * note. One held write (or two alternatives when the plan was saved).
 */
export async function runPlanFollowUp(
  run: IntentRun,
  follow: PlanFollowUp,
): Promise<{ text: string; outcome: PlanOutcome }> {
  const earlier = follow.outcome;
  const before = earlier.days;
  const basis: DaysBasis = before.basis ?? {
    ask: "",
    days: before.days.length,
    start: before.start,
    slots: before.slots,
    people: before.people,
    leftovers: true,
    leftoverDays: 4,
    desserts: false,
    components: [],
  };
  run.say("Reading what your follow-up changes.");
  const read = readPlanFollow(run.prompt, before);
  const given = run.wishes;
  const nothing =
    read.wishes.length +
      read.drops.length +
      read.swaps.length +
      read.makes.length +
      read.skips.length +
      read.more.length ===
      0 && !given;
  if (read.unread.length > 0 || nothing) {
    const outcome: PlanOutcome = {
      kind: "plan",
      name: earlier.name,
      slug: "",
      tags: [],
      items: [],
      unresolved: [],
      ambiguous: [],
      empty: [],
      proposed: false,
    };
    return { text: unreadAnswer(read.unread), outcome };
  }

  /* The wishes: as given (Run again), else the follow-up's merged in. */
  const wishes = given ? [...given] : planWishChanges(before.wishes, read);
  const active = activeWishes(wishes);
  const shape = structureFrom(basis, before.wishes, active);
  const targets = wishTargets(active);

  /* The meals kept: every one the follow-up doesn't touch. */
  let pins = pinsOf(before).filter((pin) => pin.day <= shape.days);
  const touched = new Set<string>();
  const exclude = new Set<string>();
  const cookAt = new Map(
    before.days.flatMap((day) =>
      day.meals.map((meal) => [
        cellKey({ day: day.day, meal: meal.meal }),
        meal.dishes,
      ]),
    ),
  );
  for (const swap of read.swaps) {
    for (const cell of swap.cells) {
      touched.add(cellKey(cell));
      for (const dish of cookAt.get(cellKey(cell)) ?? []) {
        if (dish.cook) exclude.add(dish.slug);
      }
    }
  }
  for (const make of read.makes) {
    for (const cell of make.cells) touched.add(cellKey(cell));
  }
  for (const cell of read.skips) touched.add(cellKey(cell));
  if (!shape.leftovers) {
    pins = pins.filter((pin) => !("leftoverOf" in pin.main));
  }
  pins = pins.filter((pin) => !touched.has(cellKey(pin)));
  /* A meal that ate from one skipped is planned again. */
  const skipped = new Set(read.skips.map(cellKey));
  pins = pins.filter((pin) => {
    const source = pinSource(pin);
    return !source || !skipped.has(cellKey(source));
  });
  /* "Use the chili for one more meal": the next lunch or dinner after its
   * last meal, inside the window, eats it too. */
  const heads: string[] = [];
  for (const more of read.more) {
    const cook = before.cooks.find((each) => each.id === more.cook);
    if (!cook) continue;
    const at = { day: cook.day, meal: cook.meal };
    const eating = new Set(
      pins
        .filter((pin) => {
          const source = pinSource(pin);
          return source && cellKey(source) === cellKey(at);
        })
        .map((pin) => pin.day),
    );
    const last = Math.max(cook.day, ...eating);
    let left = more.meals;
    for (const day of before.days) {
      if (left <= 0) break;
      if (day.day <= last || day.day - cook.day > basis.leftoverDays) continue;
      for (const meal of day.meals) {
        if (left <= 0) break;
        const kind = meal.meal.toLowerCase();
        if (kind !== "lunch" && kind !== "dinner") continue;
        const cell = { day: day.day, meal: meal.meal };
        const key = cellKey(cell);
        if (touched.has(key) || skipped.has(key)) continue;
        pins = pins.filter((pin) => cellKey(pin) !== key);
        pins.push({ ...cell, main: { leftoverOf: at } });
        touched.add(key);
        left--;
      }
    }
    if (left > 0) {
      heads.push(
        `${cook.name} keeps ${basis.leftoverDays} days, and no free lunch or dinner is left in them, so it is eaten ${more.meals - left} more time${more.meals - left === 1 ? "" : "s"}, not ${more.meals}.`,
      );
    }
  }

  /* The pool: the kept meals' dishes whatever their tags. */
  const rows = await readAllRecipeRows(run.ctx);
  const pool3 = await daysPool(run, {
    components: basis.components.map((each) => ({
      slug: each.slug,
      names: each.names,
    })),
    found: [],
    keep: [...new Set(pins.flatMap(pinSlugs))],
    rows,
    desserts: basis.desserts,
  });
  const seed = askSeed(`${basis.ask}\n${run.prompt}`);

  /* A new diet judges the kept dishes: one it rules out is planned again. */
  const newDiets = dietWishes(active).filter(
    (wish) =>
      !activeWishes(before.wishes).some(
        (old) => wishKey(old.text) === wishKey(wish.text),
      ),
  );
  if (newDiets.length > 0) {
    const kept = [...new Set(pins.flatMap(pinSlugs))];
    const fits = await judged(
      run,
      newDiets.map((wish) => wish.text).join(" and "),
      kept,
    );
    const out = new Set(kept.filter((slug) => !fits.has(slug)));
    for (const slug of out) exclude.add(slug);
    pins = pins.filter((pin) => !pinSlugs(pin).some((slug) => out.has(slug)));
  }
  const pool = await dietPool(
    run,
    pool3.pool,
    dietWishes(active),
    seed,
    new Set([
      ...pins.flatMap(pinSlugs),
      ...basis.components.map((each) => each.slug),
    ]),
  );

  /* A meal's own list: "for something vegetarian", "make Thursday …". */
  const only: PlanOnly[] = [];
  for (const edit of [
    ...read.swaps.filter((swap) => swap.want),
    ...read.makes,
  ]) {
    for (const cell of edit.cells) {
      const fits = await judged(
        run,
        edit.want!,
        cellCandidates(cell, pool, seed, exclude),
      );
      only.push({ ...cell, slugs: [...fits] });
    }
  }

  const input = (pinned: PlanPin[], iterations?: number): DaysInput => ({
    days: shape.days,
    start: basis.start,
    slots: shape.slots,
    ...(shape.weekendSlots ? { weekendSlots: shape.weekendSlots } : {}),
    people: shape.people,
    targets,
    fixed: [],
    components: basis.components.map(({ names: _names, ...rest }) => rest),
    leftovers: shape.leftovers,
    leftoverDays: basis.leftoverDays,
    ...(basis.cookBudget ? { cookBudget: basis.cookBudget } : {}),
    noRepeatDays: Math.min(7, shape.days),
    seed,
    pinned,
    exclude: [...exclude],
    only,
    skip: read.skips,
    ...(iterations !== undefined ? { iterations } : {}),
  });
  /* A changed target: a day that would miss it with its kept meals is
   * planned again (its component's cook stays). */
  const targetsChanged =
    JSON.stringify(
      before.targets.map(({ id: _id, text: _text, ...rest }) => rest),
    ) !==
    JSON.stringify(targets.map(({ id: _id, text: _text, ...rest }) => rest));
  if (targetsChanged && targets.length > 0) {
    const trial: DaysPlan = planDays(input(pins, 0), pool);
    const missing = new Set(
      trial.days
        .filter((day) => Object.values(day.meets).some((met) => !met))
        .map((day) => day.day),
    );
    pins = pins.filter(
      (pin) =>
        !missing.has(pin.day) ||
        ("cook" in pin.main && pin.main.component === true),
    );
  }
  run.say(
    `Planning again: ${pins.length} meal${pins.length === 1 ? "" : "s"} kept as they were.`,
  );
  const plan = planDays(input(pins), pool);

  const { outcome, items } = daysOutcome({
    plan,
    pool,
    read: { start: basis.start, people: shape.people, slots: shape.slots },
    wishes,
    targets,
    unresolved: [],
    assumed: [...heads, ...pool3.warnings],
    basis: { ...basis, ...shape },
    name: follow.saved?.name ?? earlier.name,
  });
  outcome.days.changes = planDaysDiff(before, outcome.days);

  /* The plan before was saved: Replace it, or keep this beside it (56c). */
  if (follow.saved) return holdReplace(run, outcome, items, follow.saved);
  return holdDaysPlan(
    run,
    outcome,
    items,
    plan.cooks.length,
    shape.days,
    "I planned it again with your changes, keeping every other meal as it was.",
  );
}

/**
 * 56c's two alternatives for a saved plan (58e2): Replace — its items set
 * to the new days, held against the items it has now — or Save as a new
 * plan beside it. A run that writes as it goes holds neither, and says so.
 */
async function holdReplace(
  run: IntentRun,
  outcome: DaysPlanOutcome,
  items: Parameters<typeof holdDaysPlan>[2],
  saved: SavedPlan,
): Promise<{ text: string; outcome: PlanOutcome }> {
  const lead = (words: string) =>
    `Your plan “${saved.name}” is saved, ${words}`;
  if (!run.hold || !run.has("group_set_items")) {
    return {
      text: daysAnswer(
        outcome,
        run.hold,
        undefined,
        lead(
          "so I changed nothing and made no plan: replacing a plan waits for your OK on the curator page. Here it is with your changes.",
        ),
      ),
      outcome,
    };
  }
  run.say(`Reading the plan “${saved.name}”.`);
  const got = await run.tool("group_get", { slug: saved.slug });
  if (got.isError) {
    /* It is gone: hold the new plan as a plan of its own. */
    return holdDaysPlan(
      run,
      outcome,
      items,
      outcome.days.cooks.length,
      outcome.days.days.length,
      `I couldn't read your plan “${saved.name}”, so this is a new plan with your changes.`,
    );
  }
  const before: PlanRowNow[] = rowsNow(got.raw);
  const expectItems = planItemKeys(rawObject(got.raw).items);
  const replaces: PlanReplaced = {
    slug: saved.slug,
    name: saved.name,
    how: "name",
    before,
  };
  outcome.replaces = replaces;
  outcome.name = newPlanName(saved.name);
  run.say(`Holding the change to “${saved.name}”.`);
  const set = await run.tool(
    "group_set_items",
    { group: saved.slug, items },
    { expectItems, name: saved.name },
  );
  if (set.held && !set.isError) replaces.call = set.call;
  outcome.slug = await freeGroupSlug(run, outcome.name);
  run.say("Holding the other choice: the new days as a plan of their own.");
  const created = await run.tool(
    "group_create",
    {
      group: {
        name: outcome.name,
        slug: outcome.slug,
        kind: "meal-plan",
        date: outcome.date,
        items,
      },
    },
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
    text: daysAnswer(
      outcome,
      run.hold,
      failed.length > 0 ? failed.join(" ") : undefined,
      lead(
        "so nothing has changed yet: **Replace** sets its meals to these, held against the plan as it is now; **Save as a new plan** keeps it beside them.",
      ),
    ),
    outcome,
  };
}
