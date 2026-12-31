/**
 * 58e2: a follow-up to a whole-day plan, read in code (no model call) —
 * kept light (no planner, no nutrition seed), as `job.ts` and `runs.ts`
 * read it before any plan runs: whether the follow-up asks anything of the
 * plan at all decides whether it plans again (`followsPlanAsk`) or goes on
 * as before (an online search's, or the open loop, 51b's Db2).
 *
 * Each clause is a change to the wishes (added, dropped, or one replacing
 * an earlier wish of the same nutrient, meal, people, days or leftovers)
 * or an edit of meals: a swap, two meals traded, a day (or a meal) made
 * something, a meal skipped on its day, a cook eaten once more. A clause
 * naming a day is about that day only — never the whole plan. A clause it
 * can't read holds nothing and is named (57a's rule), never a guess.
 */
import { fold } from "recipe-website-common/util/fold";
import { sameDish } from "recipe-website-common/util/dishNames";
import type { PlanCell, PlanTarget } from "recipe-website-common/util/planDays";
import { activeWishes, readWish, wishKey, type Wish } from "../wishes";
import { asksUseUp } from "./useUpAsk";
import { readPlanKind } from "recipe-website-common/util/planKinds";
import { wishesToUseUp } from "recipe-website-common/util/planUseUp";
import type { PlanDaysOutcome } from "./planDays";

/** What a follow-up asks of the plan (58e2). */
export interface PlanFollowRead {
  /** Wish words to add, each replacing an earlier wish of its subject. */
  wishes: string[];
  /** Earlier wishes' ids dropped. */
  drops: string[];
  /** Meals to plan again, a dish swapped out (`want`: what instead). */
  swaps: { cells: PlanCell[]; want?: string }[];
  /** Two meals traded ("swap Mon and Tue dinners"). */
  trades: { a: PlanCell; b: PlanCell }[];
  /** Meals made something ("make Thursday vegetarian", "no meat on Monday"). */
  makes: { cells: PlanCell[]; want: string }[];
  /** Meals left out on their day. */
  skips: PlanCell[];
  /** A cook eaten at `meals` more meals. */
  more: { cook: string; meals: number }[];
  /**
   * 63f: a kind of dish asked for once more ("one more fish dinner"), as
   * one meal of it ("a fish dinner"): the run counts the plan's own and
   * asks for one past them.
   */
  kindMore: string[];
  /** Clauses it couldn't read, as written. */
  unread: string[];
  /** Why, where the reader knows ("a target holds for every day"). */
  hints: string[];
}

const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DAY_WORD =
  "(?:sun|mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?)(?:day)?(?:'?s)?";
const SPAN_WORD = "(?:week ?ends?|week ?days?)(?:'?s)?";
const DAYISH = `(?:${DAY_WORD}|${SPAN_WORD})(?![-\\w])`;
const MEAL_WORDS: Readonly<Record<string, string>> = {
  breakfast: "breakfast",
  breakfasts: "breakfast",
  brunch: "brunch",
  brunches: "brunch",
  lunch: "lunch",
  lunches: "lunch",
  dinner: "dinner",
  dinners: "dinner",
  supper: "dinner",
  suppers: "dinner",
  snack: "snack",
  snacks: "snack",
  night: "dinner",
};
const MEAL_WORD = `(?:${Object.keys(MEAL_WORDS).join("|")})`;
const MEAL_RE = new RegExp(`\\b(${MEAL_WORD})\\b`);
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
    .replace(/[^a-z0-9%,.'&\s-]+/g, " ")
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

/**
 * Days named together stay one clause: "Friday or Saturday", "Mon and Tue
 * dinners", "Monday's dinner and Tuesday's" are joined with "&" before the
 * follow-up is cut at "and".
 */
const JOINED_DAYS = new RegExp(
  `\\b(${DAYISH}(?:\\s+${MEAL_WORD})?)\\s*(?:,|\\band\\b|\\bor\\b|&|/)\\s*(?=${DAYISH})`,
  "g",
);

/** The follow-up cut into clauses (as the ask's are; "2,000" keeps its comma). */
export function followClauses(text: string): string[] {
  let joined = text.toLowerCase().replace(/[’‘]/g, "'");
  for (let pass = 0; pass < 6; pass++) {
    const next = joined.replace(JOINED_DAYS, "$1 & ");
    if (next === joined) break;
    joined = next;
  }
  return joined
    .split(/[.;!?\n]+|,(?!\d{3})|\s+(?:and|but|also|plus|then)\s+/i)
    .map(cleanClause)
    .filter(Boolean);
}

/** The weekdays the words name ("Friday", "weekends", "weekdays"). */
function weekdaysIn(text: string): Set<string> {
  const out = new Set<string>();
  for (const match of text.matchAll(new RegExp(`\\b${DAYISH}`, "g"))) {
    const word = match[0].replace(/'?s$/, "").replace(/\s+/g, "");
    if (/^weekend/.test(word)) {
      out.add("Sat");
      out.add("Sun");
    } else if (/^weekday/.test(word)) {
      for (const day of ["Mon", "Tue", "Wed", "Thu", "Fri"]) out.add(day);
    } else {
      const short = WEEKDAY_SHORT.find((name) =>
        name.toLowerCase().startsWith(word.slice(0, 3)),
      );
      if (short) out.add(short);
    }
  }
  return out;
}

/** The plan's days that fall on every weekday the words name. */
function daysNamed(text: string, plan: PlanDaysOutcome): number[] {
  const weekdays = weekdaysIn(text);
  if (weekdays.size === 0) return [];
  return plan.days
    .filter((day) => weekdays.has(day.weekday))
    .map((day) => day.day);
}

/** The meal a part of the words names ("dinner"), if one. */
function mealIn(text: string): string | undefined {
  const meal = MEAL_RE.exec(text);
  return meal ? MEAL_WORDS[meal[1]] : undefined;
}

/**
 * The plan's meals the words name, part by part ("Friday lunch & Saturday
 * dinner"): a part's days with its meal — or, with none, the meal of the
 * part after it ("Mon & Tue dinners"), else before it ("lunch on Friday &
 * Saturday"), else the whole day.
 */
function partCells(text: string, plan: PlanDaysOutcome): PlanCell[][] {
  const parts = text.split(/\s*&\s*/).map((part) => ({
    days: daysNamed(part, plan),
    meal: mealIn(part),
  }));
  for (let i = parts.length - 1; i >= 0; i--) {
    if (!parts[i].meal && parts[i + 1]?.meal) parts[i].meal = parts[i + 1].meal;
  }
  for (let i = 0; i < parts.length; i++) {
    if (!parts[i].meal && parts[i - 1]?.meal) parts[i].meal = parts[i - 1].meal;
  }
  return parts.map((part) =>
    plan.days
      .filter((day) => part.days.includes(day.day))
      .flatMap((day) =>
        day.meals
          .filter((each) => !part.meal || each.meal.toLowerCase() === part.meal)
          .map((each) => ({ day: day.day, meal: each.meal })),
      ),
  );
}

/** Every meal the words name (`partCells`), each once. */
function cellsNamed(text: string, plan: PlanDaysOutcome): PlanCell[] {
  const seen = new Set<string>();
  return partCells(text, plan)
    .flat()
    .filter((cell) => {
      const key = `${cell.day}:${cell.meal}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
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

/** Words that are only days and meals ("Thursday", "Tue dinner", "lunch"). */
function onlyDaysAndMeals(words: string): boolean {
  const rest = words
    .replace(new RegExp(`\\b${DAYISH}`, "g"), " ")
    .replace(new RegExp(`\\b${MEAL_WORD}\\b`, "g"), " ")
    .replace(
      /\b(?:on|the|my|at|for|of|every|each|&|and|or|one|ones?)\b|&/g,
      " ",
    )
    .trim();
  return rest === "" && words.trim() !== "";
}

/**
 * "something vegetarian" is "vegetarian"; "something else" is nothing — and
 * so is a weekday or a meal ("change Tuesday to Thursday" is no dish).
 */
function wantOf(words: string | undefined): string | undefined {
  if (!words || onlyDaysAndMeals(words)) return undefined;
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

/** The words of a day-scoped clause without its days and meals ("no meat"). */
function withoutDays(clause: string): string {
  return clause
    .replace(new RegExp(`\\b${DAYISH}`, "g"), " ")
    .replace(new RegExp(`\\b${MEAL_WORD}\\b`, "g"), " ")
    .replace(/&/g, " ")
    .replace(/\b(?:on|for|at|every|each|the|my|this|next|only|just)\b/g, " ")
    .replace(/^\s*(?:make|keep|have|go|do)\b/, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * What a meal of a day-scoped clause must be (58e2 review 4): a diet
 * ("vegetarian on Thursday") or something left out ("no meat on Monday" →
 * "made without meat") — a judge's question about one meal's dishes.
 */
function dayWant(words: string): string | undefined {
  if (!words) return undefined;
  const read = readWish(words);
  const item = read.value?.item?.trim();
  if (read.about === "diet" && read.value?.op === "is" && item) return item;
  if (
    (read.about === "diet" || read.about === "ingredient") &&
    read.value?.op === "not" &&
    item
  ) {
    return `made without ${item}`;
  }
  return undefined;
}

/** The order of two meals in the plan (day, then the meal's place). */
const SLOT_RANK = ["breakfast", "brunch", "lunch", "dinner", "snack"];
export function cellOrder(a: PlanCell, b: PlanCell): number {
  const rank = (meal: string) => {
    const at = SLOT_RANK.indexOf(meal.toLowerCase());
    return at >= 0 ? at : SLOT_RANK.length;
  };
  return a.day - b.day || rank(a.meal) - rank(b.meal);
}

/**
 * Two parts' meals paired for a trade: one meal each ("Mon dinner & Tue
 * lunch"), or each meal both days have ("swap Monday and Tuesday").
 */
function tradePairs(
  a: readonly PlanCell[],
  b: readonly PlanCell[],
): { a: PlanCell; b: PlanCell }[] | undefined {
  if (a.length === 0 || b.length === 0) return undefined;
  if (a.length === 1 && b.length === 1) {
    return a[0].day === b[0].day && a[0].meal === b[0].meal
      ? undefined
      : [{ a: a[0], b: b[0] }];
  }
  const pairs = a.flatMap((one) => {
    const other = b.find(
      (each) => each.meal === one.meal && each.day !== one.day,
    );
    return other ? [{ a: one, b: other }] : [];
  });
  return pairs.length > 0 ? pairs : undefined;
}

const TRADE_VERB = /^(?:swap|switch|trade|exchange|flip)$/;
const MOVE_HINT =
  "I can't move a day's meals to another day. To trade two meals, say “swap Monday's and Tuesday's dinners”; to plan one again, “swap Tuesday's dinner”.";
const DAY_TARGET_HINT =
  "A target holds for every day, so I can't set one for a single day: say it without the day (“less sodium”) to change it for the whole plan.";

/** "… for one more meal", "… in two more lunches": more of a cook. */
const MORE_MEALS =
  /\bmore\s+(?:meals?|lunch(?:es)?|dinners?|breakfasts?|days?|times?)\b/;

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
    trades: [],
    makes: [],
    skips: [],
    more: [],
    kindMore: [],
    unread: [],
    hints: [],
  };
  const hint = (words: string) => {
    if (!out.hints.includes(words)) out.hints.push(words);
  };
  const wishes = activeWishes(plan.wishes);
  const targets = plan.targets;
  /* R15: "use up the spinach and the yogurt too", read before the clauses are
   * cut — never a cook of the plan's own ("use up the chili in two more
   * lunches" is more of it). */
  const asked = asksUseUp(text);
  const moreOfIt = asked?.foods.some((food) =>
    plan.cooks.some((cook) => sameDish(cook.name, food)),
  );
  const useUp = moreOfIt || MORE_MEALS.test(fold(text)) ? undefined : asked;
  if (useUp) out.wishes.push(...wishesToUseUp(useUp));
  for (const clause of followClauses(useUp ? useUp.rest : text)) {
    if (FILLER.test(clause) || (useUp && /^(?:too|also|as well)$/.test(clause)))
      continue;
    const named = daysNamed(clause, plan);
    const saysDay = weekdaysIn(clause).size > 0;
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
    if (drop && !saysDay) {
      const wish = wishNamed(drop[1], wishes);
      if (wish) {
        out.drops.push(wish.id);
        continue;
      }
    }
    /* "I'm skipping lunch on Friday", "no lunch on Friday or Saturday",
     * "skip breakfast on weekends", "eating out Saturday night". */
    if (
      /\b(?:skip|skipping|skips|won'?t (?:need|have|eat)|don'?t need|eating out|eat out|out for|no|drop|remove)\b/.test(
        clause,
      ) &&
      MEAL_RE.test(clause) &&
      named.length > 0
    ) {
      const cells = cellsNamed(clause, plan);
      if (cells.length > 0) {
        out.skips.push(...cells);
        continue;
      }
    }
    /* "swap Tuesday's dinner (for something vegetarian)", "replace the bo
     * ssam", "swap Mon and Tue dinners" (a trade). */
    const swap =
      /^(swap|switch|change|replace|sub(?:stitute)?|trade|exchange|flip)(?:\s+out)?\s+(.+?)(?:\s+(?:for|with|to|into)\s+(.+))?$/.exec(
        clause,
      );
    if (swap) {
      const trading = TRADE_VERB.test(swap[1]);
      const what = swap[2];
      const instead = swap[3];
      /* "… for Thursday", "… with Tuesday's lunch": a meal, not a dish. */
      if (instead && onlyDaysAndMeals(instead)) {
        const a = cellsNamed(what, plan);
        const meal = mealIn(what);
        const b = cellsNamed(
          mealIn(instead) || !meal ? instead : `${instead} ${meal}`,
          plan,
        );
        const pairs = trading ? tradePairs(a, b) : undefined;
        if (pairs) {
          out.trades.push(...pairs);
          continue;
        }
        out.unread.push(clause);
        hint(MOVE_HINT);
        continue;
      }
      const parts = partCells(what, plan);
      if (trading && !instead && parts.length === 2) {
        const pairs = tradePairs(parts[0], parts[1]);
        if (pairs) {
          out.trades.push(...pairs);
          continue;
        }
      }
      const cells = cellsNamed(what, plan);
      const found = cells.length > 0 ? cells : cellsCooking(what, plan);
      if (found.length > 0) {
        const want = wantOf(instead);
        out.swaps.push({ cells: found, ...(want ? { want } : {}) });
        continue;
      }
    }
    /* "make Thursday vegetarian", "make Friday's dinner lighter". */
    const make = new RegExp(
      `^make\\s+(?:the\\s+|my\\s+)?((?:${DAYISH}\\s*&?\\s*)+(?:\\s+${MEAL_WORD})?)\\s+(?:all\\s+)?(.+)$`,
    ).exec(clause);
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
    /* 58e2 review 4: a clause naming a day is about that day — "no meat on
     * Monday" makes Monday's meals meatless; never a wish for every day. */
    if (saysDay) {
      const cells = cellsNamed(clause, plan);
      const rest = withoutDays(clause);
      const want = dayWant(rest);
      if (cells.length > 0 && want) {
        out.makes.push({ cells, want });
        continue;
      }
      out.unread.push(clause);
      if (readWish(rest).about === "nutrient" || nudgeWish(rest, targets)) {
        hint(DAY_TARGET_HINT);
      } else if (cells.length === 0 && rest) {
        hint(
          "The plan has no such day or meal: name one of its days (“Tuesday's dinner”).",
        );
      }
      continue;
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
    /* 63f: a kind-of-dish wish — "fish twice", "make it fish 3 times",
     * "lots of greens" — and "one more fish dinner", one past the plan's. */
    const kindWords = clause.replace(
      /^(?:(?:and|also|please|then)\s+)*(?:make (?:it|that|them)|i want|i'?d like|we want|we'?d like|add|include|with|give (?:me|us)|have|let'?s have|let'?s do|can (?:i|we) have)\s+/,
      "",
    );
    const oneMore =
      /^(?:one more|another|an extra|one extra|an additional)\s+(.+)$/.exec(
        kindWords,
      );
    if (oneMore && readPlanKind(`a ${oneMore[1]}`)) {
      out.kindMore.push(`a ${oneMore[1]}`.slice(0, 80));
      continue;
    }
    if (readPlanKind(kindWords)) {
      out.wishes.push(kindWords.slice(0, 80));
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

/** How many changes a follow-up's read asks of the plan. */
export function planFollowChanges(read: PlanFollowRead): number {
  return (
    read.wishes.length +
    read.drops.length +
    read.swaps.length +
    read.trades.length +
    read.makes.length +
    read.skips.length +
    read.more.length +
    read.kindMore.length
  );
}

/**
 * 58e2 review 1: whether a follow-up to a whole-day plan plans it again —
 * it asked for the plan by name (`intent: "plan"`), carries the plan's
 * chips (`wishes`), or reads as at least one change to it. Anything else
 * ("thanks", "now find soups online") goes on as a follow-up did before
 * 58e2: the open loop (51b's Db2). `job.ts` and `runs.ts` both ask this,
 * so the page never says "Planned again" while the loop runs.
 */
export function followsPlanAsk(
  prompt: string,
  plan: PlanDaysOutcome,
  { intent, wishes }: { intent?: string; wishes: boolean },
): boolean {
  if (intent === "plan" || wishes) return true;
  return planFollowChanges(readPlanFollow(prompt, plan)) > 0;
}

/**
 * What to say for a follow-up it couldn't read (57a's rule: hold nothing).
 * A mixed one (De2-2) — part read, part not — says which part, and to send
 * it on its own.
 */
export function unreadAnswer(
  unread: readonly string[],
  { read = 0, hints = [] }: { read?: number; hints?: readonly string[] } = {},
): string {
  const quoted = unread.map((clause) => `“${clause}”`).join(", ");
  const lines =
    unread.length > 0 && read > 0
      ? [
          `I read part of that as a change to the plan, but not ${quoted}, so I changed nothing and held nothing.`,
          "",
          `Send ${quoted} on its own — as its own line or its own ask — and the plan's change again without it.`,
        ]
      : [
          unread.length > 0
            ? `I couldn't read ${quoted} as a change to the plan, so I changed nothing and held nothing.`
            : "I couldn't read a change to the plan in that, so I changed nothing and held nothing.",
        ];
  return [
    ...lines,
    ...(hints.length > 0 ? ["", ...hints] : []),
    "",
    "Say what to change — “swap Tuesday's dinner”, “swap Monday's and Tuesday's dinners”, “make Thursday vegetarian”, “no meat on Monday”, “no fish”, “less sodium”, “add snacks”, “I'm skipping lunch on Friday”, “use the chili for one more meal”, “for 2 now” — or change a wish on the plan and run it again.",
  ].join("\n");
}
