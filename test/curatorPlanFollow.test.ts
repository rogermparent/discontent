// @vitest-environment node
//
// 58e2: the whole-day plan on /curator's follow-ups and My days — the
// planner's pinned meals (`pinned`, `exclude`, `only`, `skip`), a
// follow-up read in code (`readPlanFollow`), its wishes as proposals
// (`planWishChanges`), the plan's shape from them (`structureFrom`), what
// changed (`planDaysDiff`), My days' check and its place in the read, and
// a follow-up end to end through `runAgentJob` with a stand-in model
// (never a real one): only the meal it names changes, and a saved plan is
// offered Replace.

import { mkdtemp, rm, writeFile } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";

import {
  planDays,
  type DaysInput,
  type PoolDish,
} from "../websites/recipe-website/common/util/planDays";
import {
  runAgentJob,
  type AgentJobResult,
  type AgentJobSpec,
} from "../websites/recipe-website/editor/controller/agent/job";
import {
  followUpIntent,
  intentAtStart,
  type AgentIntentChoice,
} from "../websites/recipe-website/editor/controller/agent/intents/guess";
import type { PlanOutcome } from "../websites/recipe-website/editor/controller/agent/intents/plan";
import {
  daysOutcome,
  planChips,
  readDaysWords,
  withMyDaysTargets,
  type DaysBasis,
  type PlanDaysOutcome,
} from "../websites/recipe-website/editor/controller/agent/intents/planDays";
import {
  pinsOf,
  planDaysDiff,
  planWishChanges,
  structureFrom,
} from "../websites/recipe-website/editor/controller/agent/intents/planFollow";
import {
  followsPlanAsk,
  readPlanFollow,
} from "../websites/recipe-website/editor/controller/agent/intents/planFollowRead";
import {
  cookBudgetFor,
  parseMyDays,
  targetProblem,
} from "../websites/recipe-website/editor/controller/agent/myDaysCheck";
import {
  readMyDays,
  writeMyDays,
} from "../websites/recipe-website/editor/controller/agent/myDays";
import {
  checkWishes,
  makeWish,
  readWish,
  type Wish,
} from "../websites/recipe-website/editor/controller/agent/wishes";
import { heldCalls } from "../websites/recipe-website/editor/controller/agent/held";
import {
  applyReview,
  curatorReview,
} from "../websites/recipe-website/editor/controller/agent/review";
import {
  readDecisions,
  recordDecisions,
} from "../websites/recipe-website/editor/controller/agent/reviewStore";
import {
  historyOf,
  readTranscriptText,
  transcriptRecords,
  type TranscriptRecord,
} from "../websites/recipe-website/editor/controller/agent/transcript";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import {
  createGroup,
  removeItem,
} from "../websites/recipe-website/editor/controller/curation/groups";
import { createRecipe } from "../websites/recipe-website/editor/controller/curation/recipes";
import {
  jobLabel,
  jobResources,
  jobTier,
} from "../websites/recipe-website/editor/controller/jobs/kinds";
import { runJob } from "../websites/recipe-website/editor/controller/jobs/run";
import type {
  ChatJsonRequest,
  ChatJsonResult,
} from "../websites/recipe-website/editor/controller/llm/client";
import type {
  ChatToolsRequest,
  ChatToolsResult,
} from "../websites/recipe-website/editor/controller/llm/tools";
import { setFetchGuardTesting } from "../websites/recipe-website/editor/controller/urlGuard";
import {
  callRecords,
  changedMeals,
  editedOf,
} from "../websites/recipe-website/editor/scripts/agentMeasure";

/* A Thursday, as 58e1's tests are. */
const THURSDAY = new Date(2026, 11, 3, 10);

/* ------------------------------------------------------------------ */
/* A small plan, planned in code                                        */
/* ------------------------------------------------------------------ */

const dish = (
  slug: string,
  roles: PoolDish["roles"],
  kcal: number,
  protein: number,
): PoolDish => ({
  slug,
  name: slug
    .split("-")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" "),
  roles,
  per: { kcal, protein },
  counted: true,
  coverage: 1,
  servings: 4,
});

const POOL: PoolDish[] = [
  dish("bo-ssam", ["dinner", "lunch"], 820, 52),
  dish("beef-bowls", ["dinner", "lunch"], 700, 45),
  dish("salmon-bake", ["dinner", "lunch"], 640, 42),
  dish("chicken-rice", ["dinner", "lunch"], 690, 48),
  dish("lentil-curry", ["dinner", "lunch"], 610, 24),
  dish("tofu-stir-fry", ["dinner", "lunch"], 560, 26),
  dish("greek-yogurt-bowl", ["snack"], 210, 18),
  dish("spiced-nuts", ["snack"], 260, 8),
];

const INPUT: DaysInput = {
  days: 3,
  start: "2026-12-07",
  slots: ["lunch", "dinner", "snack"],
  people: 1,
  targets: [],
  fixed: [],
  components: [],
  leftovers: true,
  leftoverDays: 4,
  noRepeatDays: 3,
  seed: 7,
};

const BASIS: DaysBasis = {
  ask: "plan 3 days",
  days: 3,
  start: "2026-12-07",
  slots: ["lunch", "dinner", "snack"],
  people: 1,
  leftovers: true,
  leftoverDays: 4,
  desserts: false,
  components: [],
};

/** The plan as its outcome carries it. */
function daysOf(
  input: DaysInput = INPUT,
  wishes: Wish[] = [],
  pool: PoolDish[] = POOL,
): PlanDaysOutcome {
  const plan = planDays(input, pool);
  return daysOutcome({
    plan,
    pool,
    read: input,
    wishes,
    targets: input.targets,
    unresolved: [],
    assumed: [],
    basis: { ...BASIS, people: input.people, slots: input.slots },
    name: "3 days from Dec 7",
  }).outcome.days;
}

/** Each meal's dishes, by "day:meal". */
function meals(days: PlanDaysOutcome): Map<string, string> {
  return new Map(
    days.days.flatMap((day) =>
      day.meals.map((meal) => [
        `${day.day}:${meal.meal}`,
        meal.dishes.map((each) => each.slug).join("+"),
      ]),
    ),
  );
}

describe("the planner's pinned meals (58e2)", () => {
  it("keeps every pinned meal, plans the one let go again without its dish, and a kept leftover follows its dinner", () => {
    const before = daysOf();
    const was = meals(before);
    const tuesday = before.days[1].meals.find(
      (meal) => meal.meal === "dinner",
    )!;
    const swapped = tuesday.dishes[0].slug;
    const pins = pinsOf(before).filter(
      (pin) => !(pin.day === 2 && pin.meal === "dinner"),
    );
    expect(pins.length).toBe(before.days.flatMap((d) => d.meals).length - 1);
    const after = daysOf({ ...INPUT, pinned: pins, exclude: [swapped] });
    const now = meals(after);
    const newDinner = now.get("2:dinner")!.split("+")[0];
    expect(newDinner).not.toBe(swapped);
    /* A meal that ate Tuesday's dinner eats the new one; nothing else moved. */
    const followers = new Set(
      before.days.flatMap((day) =>
        day.meals
          .filter((meal) =>
            meal.dishes.some(
              (each) =>
                each.from !== undefined &&
                !each.cook &&
                before.cooks.find((cook) => cook.id === each.from)?.day === 2 &&
                before.cooks.find((cook) => cook.id === each.from)?.meal ===
                  "dinner",
            ),
          )
          .map((meal) => `${day.day}:${meal.meal}`),
      ),
    );
    for (const [cell, slugs] of was) {
      if (cell === "2:dinner") continue;
      if (followers.has(cell)) {
        expect(now.get(cell), cell).toBe(newDinner);
        continue;
      }
      expect(now.get(cell), cell).toBe(slugs);
    }
  });

  it("limits a meal to its own list, and leaves a skipped meal out", () => {
    const only = daysOf({
      ...INPUT,
      only: [
        { day: 2, meal: "dinner", slugs: ["lentil-curry", "tofu-stir-fry"] },
      ],
    });
    const dinner = meals(only).get("2:dinner")!.split("+");
    expect(["lentil-curry", "tofu-stir-fry"]).toContain(dinner[0]);
    const skipped = daysOf({ ...INPUT, skip: [{ day: 3, meal: "lunch" }] });
    expect(skipped.days[2].meals.map((meal) => meal.meal)).toEqual([
      "dinner",
      "snack",
    ]);
  });

  it("leaves a kept leftover of a meal that no longer exists empty, never pointing at nothing", () => {
    const before = daysOf();
    /* Every pin, but the dinners' meals gone from the day. */
    const after = daysOf({
      ...INPUT,
      slots: ["lunch", "snack"],
      pinned: pinsOf(before),
    });
    for (const day of after.days) {
      for (const meal of day.meals) {
        for (const each of meal.dishes) {
          if (each.from) {
            expect(after.cooks.some((cook) => cook.id === each.from)).toBe(
              true,
            );
          }
        }
      }
    }
  });
});

/* ------------------------------------------------------------------ */
/* The follow-up, read in code                                          */
/* ------------------------------------------------------------------ */

const W_WISHES: Wish[] = [
  makeWish("about 2,000 calories a day", { id: "w1", kind: "must", by: "ask" }),
  makeWish("at least 120 g protein", { id: "w2", kind: "must", by: "ask" }),
  makeWish("at most 2,300 mg sodium", {
    id: "w3",
    kind: "must",
    by: "settings",
  }),
  makeWish("no snacks", { id: "w4", kind: "must", by: "ask" }),
];

function withTargets(days: PlanDaysOutcome): PlanDaysOutcome {
  return {
    ...days,
    wishes: W_WISHES,
    targets: [
      {
        id: "w1",
        text: "about 2,000 calories a day",
        nutrient: "kcal",
        min: 1900,
        max: 2100,
        per: "day",
      },
      {
        id: "w2",
        text: "at least 120 g protein",
        nutrient: "protein",
        min: 120,
        per: "day",
      },
      {
        id: "w3",
        text: "at most 2,300 mg sodium",
        nutrient: "sodium",
        max: 2300,
        per: "day",
      },
    ],
  };
}

describe("a follow-up to a days plan, read in code (58e2)", () => {
  const days = withTargets(daysOf());

  it("reads the brief's follow-ups: wishes, swaps, a day made something, skips, one more meal, people", () => {
    const read = readPlanFollow(
      "Swap Tuesday's dinner for something vegetarian. Make Wednesday vegetarian, less sodium, no fish and add snacks. I'm skipping lunch on Wednesday. Use the bo ssam for one more meal. For 2 now. Thanks!",
      days,
    );
    expect(read.unread).toEqual([]);
    expect(read.swaps).toEqual([
      { cells: [{ day: 2, meal: "dinner" }], want: "vegetarian" },
    ]);
    expect(read.makes).toEqual([
      {
        cells: days.days[2].meals.map((meal) => ({ day: 3, meal: meal.meal })),
        want: "vegetarian",
      },
    ]);
    expect(read.skips).toEqual([{ day: 3, meal: "lunch" }]);
    expect(read.wishes).toEqual([
      "at most 1,840 mg sodium",
      "no fish",
      "snack every day",
      "for 2",
    ]);
    const bo = days.cooks.find((cook) => cook.slug === "bo-ssam");
    expect(read.more).toEqual(bo ? [{ cook: bo.id, meals: 1 }] : []);
  });

  it("swaps a dish by its name, drops a target, and says what it can't read", () => {
    const tuesday = days.days[1].meals.find((meal) => meal.meal === "dinner")!;
    const name = tuesday.dishes[0].name;
    expect(
      readPlanFollow(`replace the ${name}`, days).swaps[0].cells,
    ).toContainEqual({
      day: 2,
      meal: "dinner",
    });
    expect(readPlanFollow("drop the protein target", days).drops).toEqual([
      "w2",
    ]);
    expect(readPlanFollow("more protein", days).wishes).toEqual([
      "at least 144 g protein",
    ]);
    expect(readPlanFollow("fewer calories", days).wishes).toEqual([
      "between 1,710 and 1,890 kcal a day",
    ]);
    expect(readPlanFollow("make it spicier somehow", days).unread).toEqual([
      "make it spicier somehow",
    ]);
    /* 60a review: "one pot meals" is no leftovers wish (no cap said), so
     * it stays unread and is said, not a quiet no-op. */
    const onePot = readPlanFollow("make them one pot meals", days);
    expect(onePot.wishes).toEqual([]);
    expect(onePot.unread).toEqual(["make them one pot meals"]);
  });

  it("merges the follow-up's wishes as proposals: a change, an add, a drop, My days' kept", () => {
    const merged = planWishChanges(W_WISHES, {
      wishes: ["at most 1,840 mg sodium", "no fish", "snack every day"],
      drops: ["w2"],
    });
    const by = (text: string) => merged.find((wish) => wish.text === text);
    expect(by("at most 1,840 mg sodium")).toMatchObject({
      id: "w3",
      state: "proposed-change",
      was: "at most 2,300 mg sodium",
    });
    expect(by("no fish")).toMatchObject({
      state: "proposed-add",
      kind: "must",
    });
    expect(by("snack every day")).toMatchObject({ state: "proposed-add" });
    /* "Add snacks" takes "no snacks" away; the dropped protein shows struck. */
    expect(by("no snacks")).toMatchObject({ state: "proposed-drop" });
    expect(by("at least 120 g protein")).toMatchObject({
      state: "proposed-drop",
    });
    expect(by("about 2,000 calories a day")).toMatchObject({ by: "ask" });
    expect(by("about 2,000 calories a day")?.state).toBeUndefined();
    /* 59c review 5 (Dc6): a follow-up's words take the ask's kinds — a
     * number a must (Dh1), "high protein" nice to have, a diet a must. */
    const kinds = planWishChanges(W_WISHES, {
      wishes: ["high protein", "at most 1,840 mg sodium", "vegetarian"],
      drops: [],
    });
    const kindOf = (text: string) =>
      kinds.find((wish) => wish.text === text)?.kind;
    expect(kindOf("high protein")).toBe("nice");
    expect(kindOf("at most 1,840 mg sodium")).toBe("must");
    expect(kindOf("vegetarian")).toBe("must");
  });

  it("works out the plan's meals, people and leftovers from the wishes as they now stand", () => {
    const base = { ...BASIS, slots: ["lunch", "dinner"] };
    const now = planWishChanges(W_WISHES, {
      wishes: ["snack every day", "for 2", "no leftovers"],
      drops: [],
    });
    expect(structureFrom(base, W_WISHES, now)).toEqual({
      days: 3,
      slots: ["lunch", "dinner", "snack"],
      people: 2,
      leftovers: false,
    });
    /* A chip removed is undone: "no snacks" gone puts the snack back. */
    expect(
      structureFrom(
        base,
        W_WISHES,
        W_WISHES.filter((wish) => wish.id !== "w4"),
      ).slots,
    ).toEqual(["lunch", "dinner", "snack"]);
  });

  it("says what changed, a line a meal", () => {
    const before = daysOf();
    const after = structuredClone(before);
    const tuesday = after.days[1].meals.find((meal) => meal.meal === "dinner")!;
    const was = tuesday.dishes[0].name;
    tuesday.dishes = [
      { ...tuesday.dishes[0], slug: "x", name: "Chicken Tinga" },
    ];
    after.days[2].meals = after.days[2].meals.filter(
      (meal) => meal.meal !== "lunch",
    );
    expect(planDaysDiff(before, { ...after, people: 2 })).toEqual([
      "For 2 now (was 1): every cook is scaled to match.",
      `Tue dinner: ${was} → Chicken Tinga`,
      `Wed lunch: ${before.days[2].meals
        .find((m) => m.meal === "lunch")!
        .dishes.map((d) => d.name)
        .join(" + ")} → skipped`,
    ]);
  });

  /* A week from Monday Dec 7, with breakfasts, so a weekend is in it. */
  const week = daysOf(
    {
      ...INPUT,
      days: 7,
      slots: ["breakfast", "lunch", "dinner"],
      noRepeatDays: 7,
    },
    [],
    [
      ...POOL,
      dish("oat-bowl", ["breakfast"], 350, 12),
      dish("egg-cups", ["breakfast"], 300, 20),
    ],
  );
  const dayOf = (weekday: string) =>
    week.days.find((day) => day.weekday === weekday)!.day;

  it("keeps a clause that names a day to that day, never the whole plan (review 4, 5)", () => {
    const monday = dayOf("Mon");
    const meat = readPlanFollow("No meat on Monday", week);
    expect(meat.wishes).toEqual([]);
    expect(meat.makes).toEqual([
      {
        cells: ["breakfast", "lunch", "dinner"].map((meal) => ({
          day: monday,
          meal,
        })),
        want: "made without meat",
      },
    ]);
    expect(readPlanFollow("no fish on friday", week)).toMatchObject({
      wishes: [],
      makes: [{ want: "made without fish" }],
    });
    expect(readPlanFollow("no fish on friday", week).makes[0].cells).toEqual(
      ["breakfast", "lunch", "dinner"].map((meal) => ({
        day: dayOf("Fri"),
        meal,
      })),
    );
    /* A meal skipped on the weekend, not every day. */
    expect(readPlanFollow("skip breakfast on weekends", week)).toMatchObject({
      wishes: [],
      skips: [
        { day: dayOf("Sat"), meal: "breakfast" },
        { day: dayOf("Sun"), meal: "breakfast" },
      ],
    });
    /* Every day named, not the first. */
    expect(
      readPlanFollow("no lunch on Friday or Saturday", week).skips,
    ).toEqual([
      { day: dayOf("Fri"), meal: "lunch" },
      { day: dayOf("Sat"), meal: "lunch" },
    ]);
    expect(
      readPlanFollow("skip Friday lunch and Saturday dinner", week).skips,
    ).toEqual([
      { day: dayOf("Fri"), meal: "lunch" },
      { day: dayOf("Sat"), meal: "dinner" },
    ]);
    /* A target for one day is no such thing: unread, and why. */
    const sodium = readPlanFollow("less sodium on Friday", week);
    expect(sodium.wishes).toEqual([]);
    expect(sodium.unread).toEqual(["less sodium on friday"]);
    expect(sodium.hints.join(" ")).toMatch(/holds for every day/);
  });

  it("refuses a day as what instead, and trades two named meals (review 6, 7)", () => {
    const tuesday = readPlanFollow("change Tuesday to Thursday", week);
    expect(tuesday.swaps).toEqual([]);
    expect(tuesday.unread).toEqual(["change tuesday to thursday"]);
    expect(tuesday.hints.join(" ")).toMatch(/can't move a day's meals/);
    expect(
      readPlanFollow("swap Tuesday's dinner for lunch", week).swaps,
    ).toEqual([]);
    const trade = {
      a: { day: dayOf("Mon"), meal: "dinner" },
      b: { day: dayOf("Tue"), meal: "dinner" },
    };
    expect(readPlanFollow("swap Mon and Tue dinners", week)).toMatchObject({
      trades: [trade],
      swaps: [],
      unread: [],
    });
    expect(
      readPlanFollow("swap Monday's dinner with Tuesday's", week).trades,
    ).toEqual([trade]);
    /* "Replace" both is two meals planned again, not a trade. */
    expect(
      readPlanFollow("replace Mon and Tue dinners", week).swaps[0].cells,
    ).toEqual([trade.a, trade.b]);
  });

  it("plans again only when the follow-up asks something of the plan (review 1)", () => {
    const ask = (text: string, intent?: string, wishes = false) =>
      followsPlanAsk(text, week, { ...(intent ? { intent } : {}), wishes });
    expect(ask("now find soups online")).toBe(false);
    expect(ask("thanks")).toBe(false);
    expect(ask("Thanks!", "auto")).toBe(false);
    expect(ask("swap Tuesday's dinner")).toBe(true);
    /* Asked by name, or its chips sent: always the plan. */
    expect(ask("thanks", "plan")).toBe(true);
    expect(ask("Plan my week", undefined, true)).toBe(true);
    /* De2-2: one part read, one not, is the plan's — which holds nothing. */
    expect(ask("less sodium and find soups online")).toBe(true);
    expect(
      readPlanFollow("less sodium and find soups online", week).unread,
    ).toEqual(["find soups online"]);
  });
});

/* ------------------------------------------------------------------ */
/* My days                                                              */
/* ------------------------------------------------------------------ */

describe("Settings › My days (58e2)", () => {
  it("checks a value, filling the defaults", () => {
    expect(parseMyDays({})).toEqual({
      slots: ["breakfast", "lunch", "dinner", "snack"],
      people: 1,
      targets: [],
      /* 59c (Dc6, Dc3): targets nice, and the 2,000 kcal default on. */
      targetsMust: false,
      calorieDefault: true,
      leftovers: true,
      leftoverDays: 4,
      /* 60a (Da3): one cook feeds up to 3 meals, the planner's own. */
      mealsPerCook: 3,
    });
    expect(
      parseMyDays({
        slots: ["Lunches", "dinner", "Pre-workout", "supper"],
        people: 2,
        targets: ["about 2,000 calories a day", "  ", "high fiber"],
        targetsMust: true,
        calorieDefault: false,
        leftovers: false,
        leftoverDays: 3,
        cooksPerWeek: 4,
        mealsPerCook: 2,
      }),
    ).toEqual({
      slots: ["lunch", "dinner", "pre-workout"],
      people: 2,
      targets: ["about 2,000 calories a day", "high fiber"],
      targetsMust: true,
      calorieDefault: false,
      leftovers: false,
      leftoverDays: 3,
      cooksPerWeek: 4,
      mealsPerCook: 2,
    });
    expect(cookBudgetFor({ cooksPerWeek: 4 }, 5)).toBe(3);
    expect(cookBudgetFor({}, 5)).toBeUndefined();
  });

  it("refuses what isn't a setting, naming it", () => {
    const bad: [unknown, RegExp][] = [
      [[], /is an object/],
      [{ colour: "red" }, /Unknown setting “colour”/],
      [{ slots: [] }, /at least one meal/],
      [{ slots: ["a", "b", "c", "d", "e", "f", "g"] }, /At most 6 meals/],
      [{ slots: ["brunch!"] }, /letters, digits/],
      [{ people: 0 }, /People is a whole number from 1 to 12/],
      [{ people: 2.5 }, /People is a whole number/],
      [{ targets: ["vegetarian"] }, /names no nutrient/],
      [{ targets: ["high iron"] }, /says no amount/],
      [{ targets: ["a\u0007b"] }, /control character/],
      [{ leftovers: "yes" }, /on or off/],
      [{ targetsMust: "yes" }, /Targets as musts is on or off/],
      [{ calorieDefault: 1 }, /About 2,000 kcal by default is on or off/],
      [{ leftoverDays: 9 }, /from 1 to 7/],
      [{ cooksPerWeek: 0 }, /Cooks a week/],
      /* 60a: 2, 3 or 4 meals a cook, checked on the server too. */
      [
        { mealsPerCook: 1 },
        /Meals one cook feeds is a whole number from 2 to 4/,
      ],
      [{ mealsPerCook: 5 }, /from 2 to 4/],
      [{ mealsPerCook: 2.5 }, /Meals one cook feeds/],
      [{ mealsPerCook: "3" }, /Meals one cook feeds/],
    ];
    for (const [value, error] of bad) {
      expect(() => parseMyDays(value), JSON.stringify(value)).toThrow(error);
    }
    expect(targetProblem("low sodium")).toBeUndefined();
    expect(targetProblem("between 1,800 and 2,000 calories")).toBeUndefined();
  });

  it("reads a My days saved before 59c — targets, no musts flag — as musts, as they were (59c review 8)", async () => {
    /* No flag and no targets: off, the new default. */
    expect(parseMyDays({ slots: ["lunch", "dinner"] }).targetsMust).toBe(false);
    expect(
      parseMyDays({ targets: ["at least 120 g protein"] }).targetsMust,
    ).toBe(true);
    const settings = await mkdtemp(join(tmpdir(), "my-days-old-"));
    vi.stubEnv("SETTINGS_DIRECTORY", settings);
    try {
      /* A settings file as 58e2 wrote it: no `targetsMust`, no `calorieDefault`. */
      await writeFile(
        join(settings, "settings.json"),
        JSON.stringify({
          myDays: {
            slots: ["lunch", "dinner"],
            people: 2,
            targets: ["at least 120 g protein"],
            leftovers: true,
            leftoverDays: 4,
          },
        }),
      );
      const old = await readMyDays();
      expect(old.saved).toBe(true);
      expect(old.myDays).toMatchObject({
        targets: ["at least 120 g protein"],
        targetsMust: true,
        calorieDefault: true,
        /* 60a: no cap saved reads as the planner's own 3. */
        mealsPerCook: 3,
      });
      /* Its targets are chips as musts, as 58e2 laid them on. */
      const read = readDaysWords(
        "plan my week",
        THURSDAY,
        undefined,
        old.myDays,
      );
      expect(
        withMyDaysTargets(read, old.myDays.targets, {
          must: old.myDays.targetsMust,
        }).wishes.at(-1),
      ).toMatchObject({ kind: "must", by: "settings" });
      /* Saved again as the form saves (the flag written), it stays must;
       * targets saved with the flag off are nice from then on. */
      expect((await writeMyDays(old.myDays)).targetsMust).toBe(true);
      await writeMyDays({ ...old.myDays, targetsMust: false });
      expect((await readMyDays()).myDays.targetsMust).toBe(false);
    } finally {
      await rm(settings, { recursive: true, force: true });
    }
  });

  it("stands in for what the ask doesn't say, and its targets are chips from My days", () => {
    const mine = {
      slots: ["lunch", "dinner"],
      people: 2,
      leftovers: false,
      leftoverDays: 3,
      cooksPerWeek: 4,
    };
    const read = readDaysWords("plan my week", THURSDAY, undefined, mine);
    expect(read).toMatchObject({
      days: 7,
      slots: ["lunch", "dinner"],
      people: 2,
      peopleSaid: false,
      leftovers: false,
      leftoverDays: 3,
      cookBudget: 4,
      fromMyDays: ["slots", "leftovers", "budget", "people"],
    });
    /* The ask's own words still win. */
    expect(
      readDaysWords(
        "plan my week for 3, I skip lunch",
        THURSDAY,
        undefined,
        mine,
      ),
    ).toMatchObject({ people: 3, slots: ["dinner"] });
    const targeted = withMyDaysTargets(read, ["about 2,000 calories a day"]);
    /* 59c (Dc6): nice to have, unless My days holds them as musts. */
    expect(targeted.wishes.at(-1)).toMatchObject({
      text: "about 2,000 calories a day",
      about: "nutrient",
      by: "settings",
      kind: "nice",
    });
    expect(targeted.fromMyDays).toContain("targets");
    /* Review 8: an ask that names a nutrient keeps its own of that one;
     * My days' other targets still apply. */
    const own = readDaysWords("plan my week, at least 100 g protein", THURSDAY);
    const both = withMyDaysTargets(own, [
      "about 2,000 calories a day",
      "at least 120 g protein",
    ]).wishes;
    expect(both.map((wish) => [wish.text, wish.by])).toEqual([
      ...own.wishes.map((wish) => [wish.text, wish.by]),
      ["about 2,000 calories a day", "settings"],
    ]);
    expect(withMyDaysTargets(own, ["at least 120 g protein"]).wishes).toEqual(
      own.wishes,
    );
    expect(
      planChips(targeted, false).map((wish) => [wish.text, wish.by]),
    ).toEqual([
      ["about 2,000 calories a day", "settings"],
      ["7 days", "ask"],
      ["for 2", "settings"],
      ["no leftovers", "settings"],
    ]);
  });

  it("reads a run's chips over the words: the days, the people, leftovers and skipped meals", () => {
    const given = checkWishes([
      { text: "5 days", kind: "must", by: "you" },
      { text: "for 3", kind: "must", by: "you" },
      { text: "no leftovers", kind: "must", by: "you" },
      { text: "no snacks", kind: "must", by: "you" },
    ]);
    if (!given.ok) throw new Error(given.error);
    const read = readDaysWords(
      "Plan my week: I skip breakfast.",
      THURSDAY,
      given.wishes,
    );
    expect(read).toMatchObject({
      days: 5,
      people: 3,
      leftovers: false,
      /* "I skip breakfast" is no chip here: the chips say the meals. */
      slots: ["breakfast", "lunch", "dinner"],
    });
    expect(readWish("for 2 now")).toEqual({
      about: "people",
      value: { op: "is", amount: 2, unit: "people" },
    });
    expect(readWish("for 2 days").about).toBe("days");
    expect(
      checkWishes([
        { text: "about 2,000 calories", kind: "must", by: "settings" },
      ]),
    ).toMatchObject({ ok: true, wishes: [{ by: "settings" }] });
  });
});

describe("the intent of a follow-up to a days plan (58e2)", () => {
  it("plans again, asked or not; online and the loop as before", () => {
    expect(followUpIntent(undefined, false, true)).toMatchObject({
      id: "plan",
      by: "follow-up",
    });
    expect(followUpIntent("plan", false, true)).toMatchObject({ id: "plan" });
    expect(followUpIntent("any", false, true)).toBeUndefined();
    expect(followUpIntent(undefined, true, true)).toMatchObject({
      id: "online",
    });
    expect(
      intentAtStart(undefined, "swap Tuesday's dinner", {
        followUp: true,
        search: false,
        followsPlan: true,
      }),
    ).toEqual({
      intent: expect.objectContaining({ id: "plan", by: "follow-up" }),
    });
  });
});

/* ------------------------------------------------------------------ */
/* End to end                                                           */
/* ------------------------------------------------------------------ */

const MODEL_URL = "http://model.test:11434";
let dir: string;
let contentDirectory: string;
let ctx: CurationContext;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "plan-follow-jobs-"));
  contentDirectory = await mkdtemp(join(tmpdir(), "plan-follow-content-"));
  ctx = { contentDirectory };
  vi.stubEnv("RECIPE_JOBS_DIR", dir);
  vi.stubEnv("CONTENT_DIRECTORY", contentDirectory);
  vi.stubEnv("RECIPE_LLM_API", "");
  vi.stubEnv("RECIPE_LLM_URL", MODEL_URL);
  vi.stubEnv("RECIPE_LLM_MODEL", "qwen3.5:9b");
  vi.stubEnv("RECIPE_AGENT_MODEL", "");
  vi.stubEnv("RECIPE_LLM_CLAUDE_API_KEY", "");
  vi.stubEnv("RECIPE_SEARCH_URL", "");
  setFetchGuardTesting({ allowHosts: ["127.0.0.1"] });
});

afterEach(async () => {
  setFetchGuardTesting(undefined);
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeCachedEnvironments();
  await rm(dir, { recursive: true, force: true });
  await rm(contentDirectory, { recursive: true, force: true });
});

/** The stand-in: the days read, and the judge — "vegetarian" only for the meatless. */
function standIn() {
  const calls: ChatJsonRequest[] = [];
  const chat = async (request: ChatJsonRequest): Promise<ChatJsonResult> => {
    calls.push(request);
    const usage = {
      model: "qwen3.5:9b",
      durationMs: 2,
      promptTokens: 50,
      outputTokens: 10,
    };
    if (request.schemaName === "recipe_judge") {
      const slugs = [...request.user.matchAll(/^## (\S+)$/gm)].map(
        (match) => match[1],
      );
      const meatless = /vegetarian/i.test(request.user);
      return {
        data: {
          verdicts: slugs.map((slug) => ({
            slug,
            why: "read",
            verdict: !meatless || /lentil|tofu|bean/.test(slug) ? "fit" : "no",
          })),
        },
        ...usage,
      };
    }
    if (request.schemaName !== "intent_plan_days") {
      throw new Error(`no stand-in answer for ${request.schemaName}`);
    }
    return {
      data: { wishes: [], dishes: [], component: "" },
      ...usage,
    };
  };
  return { chat, calls };
}

/** The open loop's stand-in: answers in words, calls nothing. */
function standInLoopModel(text: string) {
  const requests: ChatToolsRequest[] = [];
  const model = async (request: ChatToolsRequest): Promise<ChatToolsResult> => {
    requests.push(request);
    return {
      message: { role: "assistant", text, toolCalls: [] },
      usage: {
        inputTokens: 10,
        outputTokens: 5,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        webSearchRequests: 0,
        webFetchRequests: 0,
      },
      stop: "end",
      durationMs: 1,
    } as ChatToolsResult;
  };
  return { model, requests };
}

async function run(
  prompt: string,
  intent: AgentIntentChoice | undefined,
  chat: ReturnType<typeof standIn>["chat"],
  extra: Partial<AgentJobSpec> = {},
  {
    model,
    preferredSites = [],
    autoApprove,
  }: {
    /** The open loop's stand-in (never a real model). */
    model?: NonNullable<
      NonNullable<Parameters<typeof runAgentJob>[1]["standIn"]>["model"]
    >;
    preferredSites?: string[];
    autoApprove?: boolean;
  } = {},
): Promise<{
  job: string;
  result: AgentJobResult;
  records: TranscriptRecord[];
}> {
  const spec: AgentJobSpec = {
    kind: "agent",
    contentDirectory,
    prompt,
    hold: true,
    ...(intent ? { intent } : {}),
    ...extra,
  };
  const outcome = await runJob(
    {
      kind: "agent",
      label: jobLabel(spec),
      spec,
      tier: jobTier(spec),
      resources: jobResources(spec),
    },
    (job) =>
      runAgentJob(spec, {
        ctx,
        job,
        dir,
        testing: { allowHosts: ["127.0.0.1"] },
        standIn: { preferredSites, chat, ...(model ? { model } : {}) },
        ...(autoApprove !== undefined ? { autoApprove } : {}),
      }),
    { dir, mirror: null },
  );
  const text = (await readTranscriptText(dir, outcome.job)) ?? "";
  return {
    job: outcome.job,
    result: outcome.result as AgentJobResult,
    records: transcriptRecords(text).filter(
      (record) => record.job === outcome.job,
    ),
  };
}

/** Mains whose lines weigh (58a counts each), two of them meatless. */
async function seedMeals() {
  const mains: [string, string[]][] = [
    ["Beef Bowls", ["500 g ground beef", "300 g rice"]],
    ["Roast Chicken", ["800 g chicken breast", "400 g potato"]],
    ["Salmon Bake", ["600 g salmon", "400 g potato"]],
    ["Chicken Rice", ["600 g chicken breast", "400 g rice"]],
    ["Lentil Curry", ["400 g lentils", "400 g tomato", "300 g rice"]],
    ["Tofu Stir Fry", ["500 g tofu", "300 g rice"]],
  ];
  for (const [name, ingredients] of mains) {
    await createRecipe(ctx, {
      name,
      tags: ["main"],
      recipeYield: "4 servings",
      ingredients,
    });
  }
}

const ASK =
  "Plan 3 days for 2 of us: dinners, with lunches from the leftovers, no snacks.";

const itemsOf = (records: TranscriptRecord[], tool = "group_create") => {
  const held = heldCalls(records).filter((call) => call.tool === tool);
  return held.map(
    (call) =>
      (call.input as { group: { items: Record<string, unknown>[] } | string })
        .group,
  );
};

describe("a follow-up plans the days again (58e2, cases w4 and w5's shapes)", () => {
  it("swaps one dinner for something vegetarian, keeping every other meal, and says what changed", async () => {
    await seedMeals();
    const { chat } = standIn();
    const first = await run(ASK, "auto", chat);
    const plan = first.result.outcome as PlanOutcome;
    expect(plan.days?.basis).toMatchObject({ days: 3, people: 2 });
    /* The chips: the ask's, then the days and the people. */
    expect(plan.days!.wishes.map((wish) => wish.text)).toEqual(
      expect.arrayContaining(["no snacks", "3 days", "for 2"]),
    );
    const weekday = plan.days!.days[1].weekday;
    const firstItems = itemsOf(first.records)[0] as unknown as {
      items: Record<string, unknown>[];
    };
    const label = `${weekday} · Dinner`;
    const before = firstItems.items.find((item) => item.label === label)!;

    /* As the page sends a follow-up: its words, the run, no intent — with
     * a preferred site and the curator's own approval on, which only ever
     * approves an import: never a plan. */
    const follow = await run(
      `Swap ${weekday}'s dinner for something vegetarian`,
      undefined,
      chat,
      { continues: first.job },
      { preferredSites: ["example.com"], autoApprove: true },
    );
    expect(follow.result.stopReason).toBe("done");
    expect(follow.result.intent).toMatchObject({ id: "plan", by: "follow-up" });
    const [group] = itemsOf(follow.records) as unknown as {
      items: Record<string, unknown>[];
    }[];
    const after = group.items.find((item) => item.label === label)!;
    expect(after.recipe).not.toBe(before.recipe);
    expect(["lentil-curry", "tofu-stir-fry"]).toContain(after.recipe);
    /* Case w4's scorer: only that dinner (and what eats it) changed, to a
     * dish the stand-in judge calls vegetarian (lentils or tofu). */
    const outcome = follow.result.outcome as PlanOutcome;
    const edited = editedOf(outcome);
    expect(edited).toEqual([
      expect.objectContaining({ day: 2, meal: "dinner", want: "vegetarian" }),
    ]);
    expect(edited![0].slugs.every((slug) => /lentil|tofu/.test(slug))).toBe(
      true,
    );
    expect(
      changedMeals(
        callRecords(historyOf(first.records)),
        group.items,
        [label],
        edited,
      ),
    ).toEqual([]);
    /* …and says so when the new dish isn't one of them. */
    expect(
      changedMeals(
        callRecords(historyOf(first.records)),
        group.items.map((item) =>
          item.label === label ? { ...item, recipe: "beef-bowls" } : item,
        ),
        [label],
        edited,
      ),
    ).toContainEqual(
      expect.stringMatching(/not one the judge called vegetarian/),
    );
    expect(outcome.days!.changes).toContainEqual(
      expect.stringMatching(new RegExp(`^${weekday} dinner: .+ → .+$`)),
    );
    expect(follow.result.text).toContain("**What changed:**");
    /* Nothing written; one new held plan, never approved by the curator. */
    const held = heldCalls(follow.records);
    expect(held.map((call) => call.tool)).toEqual(["group_create"]);
    expect((await readDecisions(dir, held)).size).toBe(0);
    /* Review 2: a newer version of the plan still held, under its slug. */
    const [older] = heldCalls(first.records);
    expect(held[0].held.supersedes).toEqual({
      job: first.job,
      call: older.id,
    });
    expect((held[0].input as { group: { slug: string } }).group.slug).toBe(
      (older.input as { group: { slug: string } }).group.slug,
    );
  });

  it("saves one version of a plan planned again, never both (review 2)", async () => {
    await seedMeals();
    const { chat } = standIn();
    const first = await run(ASK, "auto", chat);
    const plan = first.result.outcome as PlanOutcome;
    const follow = await run(
      `I'm skipping lunch on ${plan.days!.days[2].weekday}`,
      undefined,
      chat,
      { continues: first.job },
    );
    const [older] = heldCalls(first.records);
    const [newer] = heldCalls(follow.records);
    /* The review says which is older, and keeps its Save. */
    const review = await curatorReview(follow.job, {
      dir,
      contentDirectory,
      renameTaken: false,
    });
    expect(
      review.calls.map((call) => [call.id, call.state, call.supersededBy]),
    ).toEqual([
      [older.id, "pending", { job: follow.job, call: newer.id }],
      [newer.id, "pending", undefined],
    ]);
    /* Both in one Save: refused whole, nothing written. */
    await expect(
      applyReview(
        follow.job,
        [
          { call: older.id, apply: true },
          { call: newer.id, apply: true },
        ],
        { ctx, dir },
      ),
    ).rejects.toThrow(/two versions of one plan/);
    expect((await readDecisions(dir, [older, newer])).size).toBe(0);
    /* The newer saved, the older after it is refused — from either run. */
    const saved = await applyReview(
      follow.job,
      [{ call: newer.id, apply: true }],
      { ctx, dir },
    );
    expect(saved.calls.find((call) => call.id === newer.id)?.state).toBe(
      "applied",
    );
    await expect(
      applyReview(follow.job, [{ call: older.id, apply: true }], {
        ctx,
        dir,
      }),
    ).rejects.toThrow(/two versions of one plan/);
    await expect(
      applyReview(first.job, [{ call: older.id, apply: true }], {
        ctx,
        dir,
      }),
    ).rejects.toThrow(/two versions of one plan/);
    /* The earlier run's own review knows of the newer version too. */
    const earlier = await curatorReview(first.job, {
      dir,
      contentDirectory,
      renameTaken: false,
    });
    expect(earlier.calls[0].supersededBy).toEqual({
      job: follow.job,
      call: newer.id,
    });
  });

  it("keeps a meal skipped on the next follow-up (review 3)", async () => {
    await seedMeals();
    const { chat } = standIn();
    const first = await run(ASK, "auto", chat);
    const plan = first.result.outcome as PlanOutcome;
    const third = plan.days!.days[2];
    const skip = await run(
      `I'm skipping lunch on ${third.weekday}`,
      undefined,
      chat,
      { continues: first.job },
    );
    const skipped = (skip.result.outcome as PlanOutcome).days!;
    expect(skipped.days[2].meals.map((meal) => meal.meal)).not.toContain(
      "lunch",
    );
    expect(skipped.basis?.skip).toEqual([{ day: 3, meal: "lunch" }]);
    /* A second follow-up that says nothing of it: still skipped. */
    const sodium = await run("less sodium", undefined, chat, {
      continues: skip.job,
    });
    expect(sodium.result.intent).toMatchObject({ id: "plan", by: "follow-up" });
    const now = (sodium.result.outcome as PlanOutcome).days!;
    expect(now.days[2].meals.map((meal) => meal.meal)).not.toContain("lunch");
    expect(now.basis?.skip).toEqual([{ day: 3, meal: "lunch" }]);
    expect(
      itemsOf(sodium.records).flatMap((group) =>
        (group as unknown as { items: { day: number; meal: string }[] }).items
          .filter((item) => item.day === 3)
          .map((item) => item.meal),
      ),
    ).not.toContain("lunch");
    /* The plan before it, still held, is the one it is a newer version of. */
    const [held] = heldCalls(sodium.records);
    expect(held.held.supersedes?.job).toBe(skip.job);
  });

  it("holds nothing for a follow-up only part of which it reads, and names that part (De2-2)", async () => {
    await seedMeals();
    const { chat } = standIn();
    const first = await run(ASK, "auto", chat);
    const follow = await run(
      "Less sodium, and find soups online",
      undefined,
      chat,
      { continues: first.job },
    );
    expect(follow.result.intent).toMatchObject({ id: "plan", by: "follow-up" });
    expect(heldCalls(follow.records)).toEqual([]);
    expect(follow.result.text).toContain("“find soups online”");
    expect(follow.result.text).toContain("changed nothing and held nothing");
    expect(follow.result.text).toContain("on its own");
  });

  it("leaves a follow-up that asks nothing of the plan to the open loop (review 1)", async () => {
    await seedMeals();
    const { chat } = standIn();
    const first = await run(ASK, "auto", chat);
    for (const words of ["now find soups online", "thanks"]) {
      const loop = standInLoopModel("In the loop.");
      const follow = await run(
        words,
        undefined,
        chat,
        { continues: first.job },
        { model: loop.model },
      );
      expect(loop.requests, words).toHaveLength(1);
      expect(follow.result.intent?.id, words).not.toBe("plan");
      expect(heldCalls(follow.records), words).toEqual([]);
    }
  });

  it("fails a Replace whose plan changed since it was held (56c review 1)", async () => {
    await seedMeals();
    const { chat } = standIn();
    const first = await run(ASK, "auto", chat);
    const [held] = heldCalls(first.records);
    const group = (held.input as { group: Record<string, unknown> }).group;
    await createGroup(ctx, group);
    await recordDecisions(dir, first.job, {
      [held.id]: { state: "applied", at: Date.now() },
    });
    const plan = first.result.outcome as PlanOutcome;
    const follow = await run(
      `I'm skipping lunch on ${plan.days!.days[2].weekday}`,
      undefined,
      chat,
      { continues: first.job },
    );
    const [set] = heldCalls(follow.records);
    expect(set.tool).toBe("group_set_items");
    /* The plan changes after it was held: a dish taken off. */
    const items = (group as { items: { recipe: string }[] }).items;
    await removeItem(ctx, String(group.slug), { recipe: items[0].recipe });
    const review = await applyReview(
      follow.job,
      [{ call: set.id, apply: true }],
      { ctx, dir },
    );
    const row = review.calls.find((call) => call.id === set.id)!;
    expect(row.state).toBe("failed");
    expect(row.error).toMatch(/The plan changed since this run/);
  });

  it("offers Replace when the plan before was saved, held against it as it is now", async () => {
    await seedMeals();
    const { chat } = standIn();
    const first = await run(ASK, "auto", chat);
    /* Saved: its held create applied, as the review would. */
    const [held] = heldCalls(first.records);
    const group = (held.input as { group: Record<string, unknown> }).group;
    await createGroup(ctx, group);
    await recordDecisions(dir, first.job, {
      [held.id]: { state: "applied", at: Date.now() },
    });
    const plan = first.result.outcome as PlanOutcome;
    const follow = await run(
      `I'm skipping lunch on ${plan.days!.days[2].weekday}`,
      undefined,
      chat,
      { continues: first.job },
    );
    const tools = heldCalls(follow.records).map((call) => call.tool);
    expect(tools).toEqual(["group_set_items", "group_create"]);
    const outcome = follow.result.outcome as PlanOutcome;
    expect(outcome.replaces).toMatchObject({ slug: group.slug });
    expect(outcome.replaces!.call).toBeDefined();
    expect(outcome.replaces!.createCall).toBeDefined();
    expect(outcome.days!.days[2].meals.map((meal) => meal.meal)).not.toContain(
      "lunch",
    );
    const [set] = heldCalls(follow.records);
    expect(set.held).toMatchObject({ expectItems: expect.any(Array) });
  });

  it("runs a chip edit as written: no snacks means no snack rows (case w5's shape)", async () => {
    await createRecipe(ctx, {
      name: "Greek Yogurt Bowl",
      tags: ["snack"],
      recipeYield: "1 serving",
      ingredients: ["200 g greek yogurt", "20 g honey"],
    });
    await seedMeals();
    const { chat } = standIn();
    const checked = checkWishes([
      { text: "2 days", kind: "must", by: "ask" },
      { text: "I skip breakfast", kind: "must", by: "ask" },
      { text: "no snacks", kind: "must", by: "you" },
    ]);
    if (!checked.ok) throw new Error(checked.error);
    const { result, records } = await run("Plan my week", "plan", chat, {
      wishes: checked.wishes,
    });
    expect(result.stopReason).toBe("done");
    const [group] = itemsOf(records) as unknown as {
      items: Record<string, unknown>[];
    }[];
    expect(new Set(group.items.map((item) => item.meal))).toEqual(
      new Set(["lunch", "dinner"]),
    );
    expect((result.outcome as PlanOutcome).days!.days).toHaveLength(2);
  });
});
