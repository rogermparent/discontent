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
  MEALS_PER_COOK_MAX,
  kindWishCovers,
  planDays,
  slotRoles,
  type DaysInput,
  type DaysPlan,
  type PlanCell,
  type PlanOnly,
  type PlanPin,
  type PlanUsualNight,
  type PoolDish,
} from "recipe-website-common/util/planDays";
import {
  dishKinds,
  kindFamily,
  readPlanKind,
} from "recipe-website-common/util/planKinds";
import { readUseUp } from "recipe-website-common/util/planUseUp";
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
  mealsPerCookIn,
  niceDiets,
  pageNotes,
  planKindWishes,
  recentLast,
  PLAN_DAYS_JUDGE_MAX,
  wishTargets,
  unweighedNiceWords,
  usualBasis,
  wordsKind,
  type DaysBasis,
  type PlanDaysOutcome,
} from "./planDays";
import {
  usualNights,
  usualOnlyDishes,
  usualPool,
  usualSlugs,
  withUsualDishes,
} from "./usualNights";
import { usualBook } from "../usualWeek";
import { planRoles } from "recipe-website-common/util/planPool";
import { planItemKeys } from "./planDiff";
import { newPlanName, rowsNow } from "./planReplace";
import type { IntentRun } from "./runner";
import { readUseUpFoods } from "./useUp";
import { readAllRecipeRows } from "../../curation/recipes";
import { markRecent, readRecentDishes } from "../../curation/recentDishes";
import { rawObject } from "./lists";

import {
  cellOrder,
  planFollowChanges,
  readPlanFollow,
  unreadAnswer,
  type PlanFollowRead,
} from "./planFollowRead";

export {
  followClauses,
  followsPlanAsk,
  planFollowChanges,
  readPlanFollow,
  unreadAnswer,
  type PlanFollowRead,
} from "./planFollowRead";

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
    /* 63f: kind wishes of one family are one subject: "fish 3 times"
     * replaces "fish twice". */
    const kind = readPlanKind(text);
    const families = new Set((kind?.kinds ?? []).map(kindFamily));
    /* R15: a food to use up replaces nothing but itself. */
    const useUp = readUseUp(text) !== undefined;
    const sameKind = (wish: Wish) =>
      (readPlanKind(wish.text)?.kinds ?? []).some((each) =>
        families.has(kindFamily(each)),
      );
    const old = before.find(
      (wish) =>
        !drops.has(wish.id) &&
        !replaced.has(wish.id) &&
        (kind
          ? sameKind(wish)
          : !useUp &&
            readUseUp(wish.text) === undefined &&
            sameSubject(wish, words)),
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
  /* 59c review 5 (Dc6): a follow-up's new words take the kind the ask's
   * would — a nutrient with a number a must (Dh1), "make it high protein"
   * nice to have, every other wish a must. */
  const must = [
    ...kept.filter((wish) => wish.kind === "must").map((wish) => wish.text),
    ...[...changedTexts, ...added].filter((text) => wordsKind(text) === "must"),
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
  /** 60a: the cap when a chip that set one is gone (My days', else the planner's). */
  myCap?: number,
): Pick<
  DaysBasis,
  "days" | "slots" | "weekendSlots" | "people" | "leftovers" | "mealsPerCook"
> {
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
  let mealsPerCook = basis.mealsPerCook;
  for (const wish of gone) {
    if (wish.about === "leftovers") {
      leftovers = NO_LEFTOVERS.test(fold(wish.text)) ? true : leftovers;
      /* 60a: a cap's chip taken off — back to My days' (or the planner's). */
      if (mealsPerCookIn(wish.text)) mealsPerCook = myCap;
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
      /* 60a: "each cook should last 2 meals" sets the cap. */
      const cap = mealsPerCookIn(wish.text)?.meals;
      if (cap !== undefined) {
        mealsPerCook = Math.min(MEALS_PER_COOK_MAX, Math.max(2, cap));
      }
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
    ...(mealsPerCook !== undefined ? { mealsPerCook } : {}),
  };
}

const cellKey = (cell: PlanCell) => `${cell.day}:${cell.meal.toLowerCase()}`;

/**
 * Every meal of a days plan as the planner pins it (58e2): its main — a
 * cook, leftovers of the meal its cook is at, or a component's user — and
 * its side (and, 65c, a light main's starch: its second side). Before
 * 58e2 a dish had no `part`: a meal's first dish is its main and the next
 * its side.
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
      /* 65c: a light main's starch is its second side. */
      const starch = parted
        ? meal.dishes.filter((dish) => dish.part === "side")[1]
        : undefined;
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
        ...(starch && starch.cook ? { starch: starch.slug } : {}),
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
    ...(pin.starch ? [pin.starch] : []),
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
          recentLast(a, b) ||
          (askSeed(`${seed}${a.slug}`) % 1000) -
            (askSeed(`${seed}${b.slug}`) % 1000) ||
          (a.slug < b.slug ? -1 : 1),
      )
      .slice(0, PLAN_DAYS_JUDGE_MAX);
    out.push(...list.map((dish) => dish.slug));
  }
  return [...new Set(out)];
}

/** Each meal once, in the order first said. */
function uniqueCells(cells: readonly PlanCell[]): PlanCell[] {
  const seen = new Set<string>();
  return cells.filter((cell) => {
    const key = cellKey(cell);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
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
  const changes = planFollowChanges(read);
  /* 57a's rule, and De2-2: a clause it can't read — alone, or beside
   * one it could — holds nothing, and is named. */
  if (read.unread.length > 0 || (changes === 0 && !given)) {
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
    return {
      text: unreadAnswer(read.unread, { read: changes, hints: read.hints }),
      outcome,
    };
  }

  /* 63f: "one more fish dinner" is one past the fish dinners the plan
   * cooks now, counted on the recipes' own tags. */
  const asked = [...read.wishes];
  if (read.kindMore.length > 0) {
    const tagged = new Map(
      (await readAllRecipeRows(run.ctx)).map((row) => [row.slug, row]),
    );
    for (const text of read.kindMore) {
      const kind = readPlanKind(text);
      if (!kind) continue;
      const cooked = new Set<string>();
      for (const day of before.days) {
        for (const meal of day.meals) {
          if (!kindWishCovers(kind, meal.meal)) continue;
          for (const dish of meal.dishes) {
            const row = tagged.get(dish.slug);
            if (!dish.cook || !row) continue;
            if (kind.part !== "any" && dish.part === "side") continue;
            const kinds = dishKinds({
              name: row.name,
              ...(row.tags ? { tags: row.tags } : {}),
            });
            if (kind.kinds.some((each) => kinds.includes(each))) {
              cooked.add(dish.slug);
            }
          }
        }
      }
      const count = cooked.size + 1;
      asked.push(
        kind.meal
          ? `${count} ${kind.label} ${kind.meal}s`
          : `${kind.label} ${count} time${count === 1 ? "" : "s"}`,
      );
    }
  }
  /* The wishes: as given (Run again), else the follow-up's merged in. */
  const wishes = given
    ? [...given]
    : planWishChanges(before.wishes, { ...read, wishes: asked });
  const active = activeWishes(wishes);
  const shape = structureFrom(
    basis,
    before.wishes,
    active,
    run.myDays?.mealsPerCook,
  );
  const targets = wishTargets(active);
  const weekdayOf = (day: number) =>
    before.days.find((each) => each.day === day)?.weekday ?? `day ${day}`;
  const said = (cell: PlanCell) => `${weekdayOf(cell.day)} ${cell.meal}`;

  /* The meals kept: every one the follow-up doesn't touch. */
  let pins = pinsOf(before).filter((pin) => pin.day <= shape.days);
  const touched = new Set<string>();
  /* Kept out this run only: a dish a new diet rules out. */
  const exclude = new Set<string>();
  /* 58e2 review 3: a dish swapped out stays out on every later follow-up. */
  const swapped = new Set(basis.exclude ?? []);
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
        if (dish.cook) swapped.add(dish.slug);
      }
    }
  }
  for (const make of read.makes) {
    for (const cell of make.cells) touched.add(cellKey(cell));
  }
  /* 58e2 review 3: a meal skipped before stays skipped — the skips are
   * the plan's (its basis), each follow-up's added to them. */
  const skips = uniqueCells([...(basis.skip ?? []), ...read.skips]).filter(
    (cell) => cell.day <= shape.days,
  );
  const skipped = new Set(skips.map(cellKey));
  for (const cell of read.skips) touched.add(cellKey(cell));
  if (!shape.leftovers) {
    pins = pins.filter((pin) => !("leftoverOf" in pin.main));
  }
  pins = pins.filter((pin) => !touched.has(cellKey(pin)));
  /* A meal that ate from one skipped is planned again. */
  pins = pins.filter((pin) => {
    const source = pinSource(pin);
    return !source || !skipped.has(cellKey(source));
  });
  const heads: string[] = [];

  /* 58e2 review 7: two meals traded ("swap Mon and Tue dinners"): each
   * kept meal moved to the other's place, its side with it. */
  const traded = new Set<string>();
  for (const trade of read.trades) {
    const a = cellKey(trade.a);
    const b = cellKey(trade.b);
    const pinA = pins.find((pin) => cellKey(pin) === a);
    const pinB = pins.find((pin) => cellKey(pin) === b);
    traded.add(a);
    traded.add(b);
    if (!pinA || !pinB) {
      heads.push(
        `${said(trade.a)} and ${said(trade.b)} could not be traded as they were, so both are planned again.`,
      );
      pins = pins.filter((pin) => cellKey(pin) !== a && cellKey(pin) !== b);
      continue;
    }
    const fromA = pinSource(pinA);
    const fromB = pinSource(pinB);
    if ((fromA && cellKey(fromA) === b) || (fromB && cellKey(fromB) === a)) {
      heads.push(
        `${said(trade.a)} and ${said(trade.b)} are one cook eaten twice, so trading them changes nothing.`,
      );
      continue;
    }
    const movedA: PlanPin = { ...pinA, day: trade.b.day, meal: trade.b.meal };
    const movedB: PlanPin = { ...pinB, day: trade.a.day, meal: trade.a.meal };
    /* A meal that eats from another never comes before it. */
    if (
      (fromA && cellOrder(fromA, movedA) >= 0) ||
      (fromB && cellOrder(fromB, movedB) >= 0)
    ) {
      heads.push(
        `Traded, ${said(trade.a)} or ${said(trade.b)} would eat a meal before it is cooked, so both are planned again.`,
      );
      pins = pins.filter((pin) => cellKey(pin) !== a && cellKey(pin) !== b);
      continue;
    }
    pins = [
      ...pins.filter((pin) => cellKey(pin) !== a && cellKey(pin) !== b),
      movedA,
      movedB,
    ];
  }
  if (traded.size > 0) {
    /* A meal eating from a traded one follows what is cooked there now —
     * planned again when nothing is (a meal of leftovers moved in). */
    const cooked = new Set(
      pins.filter((pin) => "cook" in pin.main).map(cellKey),
    );
    pins = pins.filter((pin) => {
      const source = pinSource(pin);
      if (!source || !traded.has(cellKey(source))) return true;
      if (traded.has(cellKey(pin))) return true;
      return cooked.has(cellKey(source));
    });
    for (const key of traded) touched.add(key);
  }

  /* "Use the chili for one more meal": the next lunch or dinner after its
   * last meal, inside the window, eats it too. */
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
  /* Your usual week as the plan before had it, and as it is saved for the
   * days added since. A meal traded, or made something, is no usual night
   * any more; nor is one skipped. */
  const setAside = new Set([
    ...read.trades.flatMap((trade) => [cellKey(trade.a), cellKey(trade.b)]),
    ...[...read.swaps.filter((swap) => swap.want), ...read.makes].flatMap(
      (edit) => edit.cells.map(cellKey),
    ),
    ...skipped,
  ]);
  const planned: PlanUsualNight[] = [
    ...(basis.usual ?? []),
    ...usualNights(
      { days: shape.days, start: basis.start },
      run.usualWeek ?? {},
      { none: false, days: {} },
    ).filter((night) => night.day > basis.days),
  ].filter(
    (night) =>
      night.day <= shape.days &&
      !setAside.has(cellKey(night)) &&
      (shape.leftovers || night.is !== "leftovers"),
  );
  const usual = planned.some((night) => night.is === "dish")
    ? withUsualDishes(planned, await usualBook(run.ctx, rows))
    : planned;
  const nightSlugs = usualSlugs(usual);
  const [pool3, lately] = await Promise.all([
    daysPool(run, {
      components: basis.components.map((each) => ({
        slug: each.slug,
        names: each.names,
      })),
      found: [],
      keep: [...new Set([...pins.flatMap(pinSlugs), ...nightSlugs])],
      rows,
      desserts: basis.desserts,
    }),
    /* 72a: what was had lately — not this plan's own dishes. */
    readRecentDishes(run.ctx, {
      start: basis.start,
      days: shape.days,
      leaveOut: follow.saved ? [follow.saved.slug] : [],
    }),
  ]);
  /* R15: the foods to use up, the shelf as it is now. */
  const useUp = await readUseUpFoods(run.ctx, active);
  const candidates = markRecent(
    usualOnlyDishes(
      useUp.mark(pool3.pool),
      nightSlugs,
      (slug) =>
        basis.components.some((each) => each.slug === slug) ||
        planRoles(rows.find((row) => row.slug === slug)?.tags, {
          desserts: basis.desserts,
        }).length > 0,
    ),
    lately.recent,
    new Map(rows.map((row) => [row.slug, row.name])),
  );
  const seed = askSeed(`${basis.ask}\n${run.prompt}`);

  /* A new must diet judges the kept dishes: one it rules out is planned
   * again (59c: a nice one only weighs the meals planned again). */
  const newDiets = dietWishes(active, shape).filter(
    (wish) =>
      wish.kind !== "nice" &&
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
  const diets = dietWishes(active, shape);
  const eating = await dietPool(
    run,
    candidates,
    diets,
    seed,
    new Set([
      ...pins.flatMap(pinSlugs),
      ...basis.components.map((each) => each.slug),
    ]),
  );
  const pool =
    diets.length > 0
      ? await usualPool(usual, candidates, eating, (dishes) =>
          dietPool(run, dishes, diets, seed, new Set()),
        )
      : eating;
  const out = new Set([...exclude, ...swapped]);

  /* A meal's own list: "for something vegetarian", "make Thursday …",
   * "no meat on Monday". */
  const only: PlanOnly[] = [];
  const edited: NonNullable<PlanDaysOutcome["edited"]> = [];
  for (const edit of [
    ...read.swaps.filter((swap) => swap.want),
    ...read.makes,
  ]) {
    for (const cell of edit.cells) {
      if (skipped.has(cellKey(cell))) continue;
      const fits = [
        ...(await judged(
          run,
          edit.want!,
          cellCandidates(cell, pool, seed, out),
        )),
      ];
      only.push({ ...cell, slugs: fits });
      edited.push({ ...cell, want: edit.want!, slugs: fits });
    }
  }
  /* 58e2 review 3: a meal made something before stays so when it is
   * planned again; a new edit of it replaces that. */
  const edits = new Set(only.map(cellKey));
  const allOnly = [
    ...(basis.only ?? []).filter(
      (each) =>
        each.day <= shape.days &&
        !edits.has(cellKey(each)) &&
        !skipped.has(cellKey(each)),
    ),
    ...only,
  ];

  const kindsNow = [...planKindWishes(active, shape), ...useUp.wishes];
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
    ...(shape.mealsPerCook !== undefined
      ? { mealsPerCook: shape.mealsPerCook }
      : {}),
    noRepeatDays: Math.min(7, shape.days),
    seed,
    nice: niceDiets(active),
    /* 63f: the kind-of-dish wishes, counted over kept meals too. */
    kinds: kindsNow,
    pinned,
    exclude: [...out],
    only: allOnly,
    skip: skips,
    ...(usual.length > 0 ? { usual } : {}),
    ...(iterations !== undefined ? { iterations } : {}),
  });
  /* 63f: a kind wish that is new, changed or newly a must, and short
   * with the kept meals, frees as many of them as it is short — a meal of
   * leftovers first, then a cook nothing eats from, then a cook and the
   * meals eating it; never one the follow-up placed, a component's, or one
   * that counts toward it. (A kind wish as it was frees nothing: what the
   * collection couldn't meet before, it can't now.) */
  const earlierWishes = activeWishes(before.wishes);
  const changedKinds = kindsNow.filter((wish) => {
    if (wish.kind === "nice") return false;
    const now = active.find((each) => each.id === (wish.food?.wish ?? wish.id));
    return !earlierWishes.some(
      (old) =>
        wishKey(old.text) === wishKey(now?.text ?? wish.text) &&
        old.kind === now?.kind,
    );
  });
  if (changedKinds.length > 0) {
    const trial = planDays(input(pins, 0), pool);
    for (const wish of changedKinds) {
      const report = trial.kinds?.find((each) => each.id === wish.id);
      if (!report || report.ok) continue;
      let need = (report.wanted ?? report.of) - report.met;
      const counted = new Set(report.cells.map(cellKey));
      const eaters = (pin: PlanPin) =>
        pins.filter((other) => {
          const source = pinSource(other);
          return source !== undefined && cellKey(source) === cellKey(pin);
        });
      const rank = (pin: PlanPin) =>
        "leftoverOf" in pin.main ? 0 : eaters(pin).length === 0 ? 1 : 2;
      const free = pins
        .filter(
          (pin) =>
            kindWishCovers(wish, pin.meal) &&
            !counted.has(cellKey(pin)) &&
            !touched.has(cellKey(pin)) &&
            !("user" in pin.main) &&
            !("cook" in pin.main && pin.main.component === true),
        )
        .sort((a, b) => rank(a) - rank(b) || b.day - a.day);
      for (const pin of free) {
        if (need <= 0) break;
        if (!pins.includes(pin)) continue;
        const gone = new Set([cellKey(pin), ...eaters(pin).map(cellKey)]);
        pins = pins.filter((each) => !gone.has(cellKey(each)));
        need--;
      }
    }
  }
  /* A changed target: a day that would miss it with its kept meals is
   * planned again (its component's cook stays). */
  /* 60a review: who set it (`by`) is no change to the target. */
  const targetsChanged =
    JSON.stringify(
      before.targets.map(({ id: _id, text: _text, by: _by, ...rest }) => rest),
    ) !==
    JSON.stringify(
      targets.map(({ id: _id, text: _text, by: _by, ...rest }) => rest),
    );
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
    assumed: [
      ...heads,
      ...useUp.notes,
      ...pool3.warnings,
      ...lately.warnings,
      ...unweighedNiceWords(wishes),
      ...(plan.kindNotes ?? []),
      ...pageNotes(plan, pool),
    ],
    basis: {
      ...basis,
      ...shape,
      ...(skips.length > 0 ? { skip: skips } : {}),
      ...(swapped.size > 0 ? { exclude: [...swapped] } : {}),
      ...(allOnly.length > 0 ? { only: allOnly } : {}),
      usual: usual.length > 0 ? usualBasis(usual) : undefined,
    },
    name: follow.saved?.name ?? follow.pending?.name ?? earlier.name,
  });
  outcome.days.changes = planDaysDiff(before, outcome.days);
  if (edited.length > 0) outcome.days.edited = edited;

  /* The plan before was saved: Replace it, or keep this beside it (56c). */
  if (follow.saved) return holdReplace(run, outcome, items, follow.saved);
  /* 58e2 review 2: the plan before is still held — this is a newer
   * version of it, under its name and slug; a review saves one of them. */
  const older = follow.pending;
  return holdDaysPlan(
    run,
    outcome,
    items,
    plan.cooks.length,
    shape.days,
    older
      ? "I planned it again with your changes, keeping every other meal as it was. It is a newer version of the plan held before, under the same name: save one of them."
      : "I planned it again with your changes, keeping every other meal as it was.",
    older
      ? {
          slug: older.slug,
          supersedes: { job: older.job, call: older.call },
        }
      : {},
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
