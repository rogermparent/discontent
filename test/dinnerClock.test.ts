import { describe, expect, it } from "vitest";
import {
  MINUTE,
  clashFix,
  clockBlocks,
  lateness,
  layOut,
  mealMoment,
  ovenClashes,
  ovenDials,
  ovenStretches,
  readClock,
  sameHeat,
  shownStart,
  splitAhead,
  stepMinutes,
  writeClock,
  type ClockDish,
  type PlacedStep,
} from "recipe-website-common/util/dinnerClock";
import {
  NO_TIME_MINUTES,
  readClockSteps,
} from "recipe-website-common/util/dinnerSteps";
import { planMeals } from "recipe-website-common/util/dinnerMeal";
import type { Recipe } from "recipe-website-common/controller/types";
import type { PlanRowView } from "recipe-website-common/util/planPage";

const EAT = new Date(2026, 11, 26, 18, 30).getTime();
const at = (hours: number, minutes = 0) =>
  new Date(2026, 11, 26, hours, minutes).getTime();

type Times = Pick<Recipe, "prepTime" | "cookTime" | "totalTime">;
const read = (steps: string[], times: Partial<Times> = {}) =>
  readClockSteps({ instructions: steps.map((text) => ({ text })), ...times });
/** One step's parts, short: "oven 45-50 @350F". */
const parts = (...steps: string[]) =>
  read(steps).steps.flatMap((step) =>
    step.parts.map(
      ({ kind, min, max, heat, about }) =>
        `${kind} ${min}${max ? `-${max}` : ""}${about ? "~" : ""}${heat ? ` @${heat === "broil" ? heat : `${heat.degrees}${heat.unit}`}` : ""}`,
    ),
  );
const dish = (
  key: string,
  steps: string[],
  rest: Partial<ClockDish> & Partial<Times> = {},
): ClockDish => {
  const { prepTime, cookTime, totalTime, ...own } = rest;
  const clock = read(steps, { prepTime, cookTime, totalTime });
  return {
    key,
    name: key,
    steps: clock.steps,
    ...(clock.preheats ? { preheats: true } : {}),
    ...own,
  };
};
const clockOf = (ms: number) =>
  `${new Date(ms).getHours()}:${String(new Date(ms).getMinutes()).padStart(2, "0")}`;
const lines = (placed: PlacedStep[]) =>
  placed.map(
    (one) =>
      `${one.about ? "about " : ""}${clockOf(shownStart(one))} ${one.dish.key} ${one.step.step}`,
  );

describe("reading a step", () => {
  it("knows the oven, the stove, a wait and the cook's own hands", () => {
    expect(
      parts(
        "Bake at 350°F for 45 to 50 minutes.",
        "Bring to a boil, then simmer for 25 minutes.",
        "Let the meat rest for 20 minutes before carving.",
        "Whisk for 2 minutes.",
        "Broil for 3 minutes.",
      ),
    ).toEqual([
      "oven 45-50 @350F",
      "stove 25",
      "wait 20",
      "hands 2",
      "oven 3 @broil",
    ]);
  });

  it("keeps the oven's heat from an earlier step, and follows a change", () => {
    expect(
      parts(
        "Preheat the oven to 425°F.",
        "Roast for 1 hour.",
        "Reduce the oven to 325°F and roast for 90 minutes.",
        "Return to the oven for 10 more minutes.",
      ),
    ).toEqual(["oven 60 @425F", "oven 90 @325F", "oven 10 @325F"]);
  });

  it("reads the heat as recipes write it, and none where none is said", () => {
    expect(parts("Bake at 375° for 20 minutes.")).toEqual(["oven 20 @375F"]);
    expect(
      parts(
        "Preheat the oven to 400 degrees F and brush with oil.",
        "Bake 12 minutes.",
      ),
    ).toEqual(["oven 12 @400F"]);
    expect(parts("Bake in a 450F/230C oven for 30 minutes.")).toEqual([
      "oven 30 @450F",
    ]);
    /* 180 alone could be either. */
    expect(parts("Bake at 180° for 20 minutes.")).toEqual(["oven 20"]);
    expect(parts("Bake for 20 minutes.")).toEqual(["oven 20"]);
  });

  it("goes by the cooking, not by what the food does meanwhile", () => {
    expect(
      parts(
        "Add the onion and cook until it begins to soften, 3 to 4 minutes.",
      ),
    ).toEqual(["hands 3-4"]);
    expect(
      parts("Bake until the beans are lightly browned, 15 to 20 minutes."),
    ).toEqual(["oven 15-20"]);
  });

  it("adds times that follow each other, and takes the longer of two ways", () => {
    expect(parts("Sear for 4 minutes per side.")).toEqual(["hands 8"]);
    expect(
      parts("Bake 20 minutes, then uncover and bake 10 minutes more."),
    ).toEqual(["oven 20", "oven 10"]);
    expect(
      parts(
        "Knead the dough by hand (10 minutes) or by machine (7 to 8 minutes).",
      ),
    ).toEqual(["hands 10"]);
    expect(
      parts("Bake for 25 minutes, turning the pan after 12 minutes."),
    ).toEqual(["oven 25"]);
  });

  it("never takes a limit or keeping it for a wait", () => {
    expect(parts("Refrigerate for up to 4 hours.")).toEqual([]);
    expect(parts("Store in an airtight container for 3 days.")).toEqual([]);
    expect(parts("Baste every 20 minutes.")).toEqual([]);
    /* But cooking may take the whole of one. */
    expect(parts("Simmer 20 minutes, up to 30 minutes.")).toEqual([
      "stove 20-30",
    ]);
  });

  it("says when a thermometer decides, not the clock", () => {
    const { steps } = read([
      "Roast at 350°F for 1 hour, until the internal temperature is 165°F.",
    ]);
    expect(steps[0]).toMatchObject({
      until: "165°F",
      parts: [{ kind: "oven", min: 60, heat: { degrees: 350 } }],
    });
  });

  it("leaves out a step that only heats the oven, serves or stores", () => {
    const { steps, preheats } = read([
      "Preheat the oven to 350°F (177°C).",
      "Mix everything.",
      "Serve warm.",
      "Storage: keep leftovers in the fridge.",
    ]);
    expect(steps.map(({ step }) => step)).toEqual([2]);
    expect(preheats).toBe(true);
  });
});

describe("a step with no time", () => {
  it("shares the recipe's own prep time, by how much it says", () => {
    const { steps, guess } = read(
      [
        "Peel the potatoes, cut them into chunks and rinse them well in cold water.",
        "Salt them.",
        "Boil for 15 minutes.",
      ],
      { prepTime: 14, cookTime: 15 },
    );
    expect(guess).toBe("recipe");
    expect(steps.map((step) => step.guess)).toEqual([
      { before: 12, after: 0 },
      { before: 2, after: 0 },
      undefined,
    ]);
  });

  it("is five minutes when the recipe gives nothing", () => {
    const { steps, guess } = read(["Peel the potatoes.", "Mash them."]);
    expect(guess).toBe("none");
    expect(steps.map(stepMinutes)).toEqual([NO_TIME_MINUTES, NO_TIME_MINUTES]);
  });

  it("makes every start before it an about", () => {
    const placed = layOut(
      [dish("rolls", ["Shape the rolls.", "Bake for 20 minutes."])],
      EAT,
    );
    expect(lines(placed)).toEqual(["about 18:05 rolls 1", "18:10 rolls 2"]);
  });
});

describe("cooking a recipe doesn't time", () => {
  it("takes the recipe's cook time for minutes a pound", () => {
    const { steps } = read(
      ["Bake at 325°F for 12 to 15 minutes per pound.", "Rest for 15 minutes."],
      { prepTime: 5, cookTime: 150 },
    );
    expect(steps[0].parts).toEqual([
      {
        kind: "oven",
        min: 150,
        about: true,
        fromRecipe: true,
        heat: { degrees: 325, unit: "F" },
      },
    ]);
  });

  it("and for 'until it is done'", () => {
    const { steps } = read(
      ["Roast at 325°F until a thermometer reads 165°F."],
      { cookTime: 180 },
    );
    expect(steps[0].parts).toMatchObject([{ kind: "oven", min: 180 }]);
  });

  it("and says it can't when the recipe has none: never a few minutes", () => {
    expect(read(["Roast at 325°F for 15 minutes per pound."]).unsure).toEqual({
      step: 1,
      why: "weight",
    });
    expect(read(["Braise until tender."]).unsure).toEqual({
      step: 1,
      why: "time",
    });
  });

  it("puts a cook time far longer than the steps' on the longest stretch", () => {
    const { steps } = read(
      ["Roast for 25 minutes.", "Glaze it and keep roasting."],
      { cookTime: 90 },
    );
    expect(steps[0].parts).toMatchObject([
      { min: 25, max: 90, about: true, fromRecipe: true },
    ]);
  });
});

describe("laying a dinner out", () => {
  const ham = () =>
    dish("ham", ["Bake at 325°F for 2 hours.", "Rest for 15 minutes."]);

  it("counts back from the table, each dish ending with the meal", () => {
    expect(
      lines(layOut([ham(), dish("rolls", ["Bake for 20 minutes."])], EAT)),
    ).toEqual(["16:15 ham 1", "18:10 rolls 1", "18:15 ham 2"]);
  });

  it("counts the longer end of a range", () => {
    expect(
      lines(layOut([dish("pie", ["Bake for 45 to 50 minutes."])], EAT)),
    ).toEqual(["17:40 pie 1"]);
  });

  it("never asks one cook for two things at once", () => {
    const placed = layOut(
      [
        dish("beans", ["Fry for 10 minutes."]),
        dish("sauce", ["Whisk for 10 minutes."]),
        dish("rice", ["Simmer for 20 minutes."]),
      ],
      EAT,
    );
    expect(lines(placed)).toEqual([
      "18:10 rice 1",
      "about 18:10 sauce 1",
      "18:20 beans 1",
    ]);
  });

  it("runs a 'meanwhile' beside the step before it", () => {
    const placed = layOut(
      [
        dish("roast", [
          "Roast for 40 minutes.",
          "Meanwhile, whisk the gravy for 10 minutes.",
        ]),
      ],
      EAT,
    );
    expect(lines(placed)).toEqual(["17:50 roast 1", "18:20 roast 2"]);
  });

  it("has a dish ready before or after the meal when told to", () => {
    expect(
      lines(
        layOut(
          [
            dish("pie", ["Bake for 30 minutes."], { shift: 60 }),
            { ...ham(), shift: -15 },
          ],
          EAT,
        ),
      ),
    ).toEqual(["16:00 ham 1", "18:00 ham 2", "19:00 pie 1"]);
  });

  it("joins hands-on steps of one dish into one line", () => {
    const blocks = clockBlocks(
      layOut(
        [
          dish("rolls", [
            "Mix.",
            "Shape.",
            "Bake for 20 minutes.",
            "Butter them.",
          ]),
        ],
        EAT,
      ),
    );
    expect(
      blocks.map(({ steps }) => steps.map(({ step }) => step.step)),
    ).toEqual([[1, 2, 3], [4]]);
  });
});

describe("work for the day before", () => {
  const rolls = [
    "Knead the dough.",
    "Cover and chill for at least 2 hours or up to 3 days.",
    "Bake for 20 minutes.",
  ];

  it("is left off the list, as the Make ahead list has it", () => {
    const own = dish("rolls", rolls);
    expect(splitAhead(own)).toMatchObject({
      easy: true,
      waits: [{ kind: "chill", min: 120, keeps: 3 }],
    });
    expect(lines(layOut([own], EAT))).toEqual(["18:10 rolls 3"]);
  });

  it("goes on it, whole, when the cook does it on the day", () => {
    expect(lines(layOut([dish("rolls", rolls, { today: true })], EAT))).toEqual(
      ["about 16:05 rolls 1", "about 16:10 rolls 2", "18:10 rolls 3"],
    );
  });

  it("can't be moved to the day when it takes the night", () => {
    const own = dish("beans", ["Soak the beans overnight.", "Simmer 1 hour."], {
      today: true,
    });
    expect(splitAhead(own)).toMatchObject({ easy: false });
    expect(lines(layOut([own], EAT))).toEqual(["17:30 beans 2"]);
  });
});

describe("running late", () => {
  const ham = dish("ham", [
    "Bake at 325°F for 2 hours.",
    "Rest for 15 minutes.",
  ]);
  const beans = dish("beans", ["Fry for 10 minutes."]);
  const dinner = [ham, beans];

  it("is on time until the first start has gone by", () => {
    expect(lateness(dinner, EAT, at(16, 10)).minutes).toBe(0);
    /* A minute or two is nothing to move a meal for. */
    expect(lateness(dinner, EAT, at(16, 17)).minutes).toBe(0);
  });

  it("moves the meal by what is missing, and no step gets shorter", () => {
    const late = lateness(dinner, EAT, at(16, 45));
    expect(late).toMatchObject({ minutes: 30, eat: at(19, 0) });
    expect(late.dish?.key).toBe("ham");
    const moved = layOut(dinner, late.eat);
    expect(lines(moved)).toEqual([
      "16:45 ham 1",
      "18:45 ham 2",
      "18:50 beans 1",
    ]);
    expect(moved.map(({ start, end }) => (end - start) / MINUTE)).toEqual([
      120, 15, 10,
    ]);
  });

  it("counts from when a step was started", () => {
    const started = { "ham/1": at(16, 35) };
    expect(lateness(dinner, EAT, at(17, 0), started)).toMatchObject({
      minutes: 20,
      eat: at(18, 50),
    });
    expect(lines(layOut(dinner, at(18, 50), started))).toEqual([
      "18:35 ham 2",
      "18:40 beans 1",
    ]);
  });

  it("holds the meal for the last step still going", () => {
    const started = { "beans/1": at(18, 40) };
    expect(lateness([beans], EAT, at(18, 41), started)).toMatchObject({
      minutes: 20,
      eat: at(18, 50),
    });
  });

  it("takes a later step's start for the ones before it", () => {
    expect(lines(layOut([ham], EAT, { "ham/2": at(18, 15) }))).toEqual([]);
  });
});

describe("one oven", () => {
  const ham = dish("ham", [
    "Preheat the oven to 325°F.",
    "Bake for 2 hours.",
    "Rest for 15 minutes.",
  ]);
  const rolls = dish("rolls", [
    "Preheat the oven to 375°F.",
    "Bake for 25 minutes.",
  ]);
  const stretches = (dishes: ClockDish[], eat = EAT) =>
    ovenStretches(layOut(dishes, eat), dishes);

  it("warns when two dishes want it at different heats", () => {
    const [clash, ...more] = ovenClashes(stretches([ham, rolls]));
    expect(more).toEqual([]);
    expect(clash).toMatchObject({
      why: "heat",
      a: { dish: { key: "ham" }, heat: { degrees: 325 } },
      b: { dish: { key: "rolls" }, heat: { degrees: 375 } },
    });
  });

  it("offers the smaller move that ends it, with nothing shortened", () => {
    const [clash] = ovenClashes(stretches([ham, rolls]));
    const fix = clashFix(clash, [ham, rolls], EAT, at(12));
    expect(fix).toMatchObject({ dish: { key: "ham" }, shift: -10 });
    const moved = [{ ...ham, shift: -10 }, rolls];
    expect(ovenClashes(stretches(moved))).toEqual([]);
    expect(lines(layOut(moved, EAT))).toEqual([
      "16:05 ham 2",
      "18:05 ham 3",
      "18:05 rolls 2",
    ]);
  });

  it("offers nothing that would need an hour's wait or an earlier now", () => {
    const pie = dish("pie", ["Bake at 425°F for 2 hours."]);
    const [clash] = ovenClashes(stretches([ham, pie]));
    expect(clashFix(clash, [ham, pie], EAT, at(10))).toBeUndefined();
    const [close] = ovenClashes(stretches([ham, rolls]));
    expect(clashFix(close, [ham, rolls], EAT, at(16, 14))).not.toMatchObject({
      dish: { key: "ham" },
    });
  });

  it("shares it at one heat, in either unit", () => {
    const potatoes = dish("potatoes", ["Roast at 325°F for 1 hour."]);
    expect(ovenClashes(stretches([ham, potatoes]))).toEqual([]);
    expect(
      sameHeat({ degrees: 350, unit: "F" }, { degrees: 180, unit: "C" }),
    ).toBe(true);
    expect(
      sameHeat({ degrees: 350, unit: "F" }, { degrees: 375, unit: "F" }),
    ).toBe(false);
    expect(sameHeat("broil", { degrees: 500, unit: "F" })).toBe(false);
  });

  it("says when it can't tell", () => {
    const squash = dish("squash", ["Bake for 40 minutes."]);
    expect(ovenClashes(stretches([ham, squash]))).toMatchObject([
      { why: "unknown" },
    ]);
  });

  it("sees the dish already in it", () => {
    const started = { "ham/2": at(16, 15) };
    const all = ovenStretches(
      layOut([ham, rolls], EAT, started),
      [ham, rolls],
      started,
    );
    expect(ovenClashes(all)).toHaveLength(1);
  });

  it("is turned on before the food, and turned up once it is free", () => {
    const dials = ovenDials(stretches([{ ...ham, shift: -10 }, rolls]));
    expect(
      dials.map(({ start, dish: { key }, change }) => [
        clockOf(start),
        key,
        change,
      ]),
    ).toEqual([
      ["15:50", "ham", false],
      ["18:05", "rolls", true],
    ]);
  });
});

describe("the moment of the meal", () => {
  const now = at(15);
  it("is today's, or the plan's day while that is ahead", () => {
    expect(mealMoment(18 * 60 + 30, now)).toBe(EAT);
    expect(mealMoment(18 * 60 + 30, now, "2026-12-31")).toBe(
      new Date(2026, 11, 31, 18, 30).getTime(),
    );
    expect(mealMoment(18 * 60 + 30, now, "2026-12-01")).toBe(EAT);
  });
  it("is still tonight's when dinner runs late, and tomorrow's breakfast", () => {
    expect(mealMoment(18 * 60 + 30, at(21))).toBe(EAT);
    expect(mealMoment(8 * 60, at(21))).toBe(
      new Date(2026, 11, 27, 8, 0).getTime(),
    );
  });
  it("reads and writes the time field, past midnight too", () => {
    expect(readClock("18:30")).toBe(1110);
    expect(readClock("")).toBeUndefined();
    expect(writeClock(1110)).toBe("18:30");
    expect(writeClock(24 * 60 + 10)).toBe("00:10");
  });
});

describe("a plan's meals", () => {
  const row = (
    recipe: string,
    rest: Partial<PlanRowView["item"]> = {},
    steps = ["Bake for 20 minutes."],
  ): PlanRowView =>
    ({
      item: { recipe, ...rest },
      recipe: { slug: recipe, name: recipe, clock: read(steps) },
    }) as unknown as PlanRowView;
  const plan = { date: Date.UTC(2026, 11, 26) };

  it("is one for a dinner, whatever its courses are called", () => {
    const meals = planMeals(plan, [
      row("soup", { label: "Starter" }),
      row("ham", { label: "Main" }),
    ]);
    expect(meals).toHaveLength(1);
    expect(meals[0]).toMatchObject({ key: "", label: "", day: "2026-12-26" });
    expect(meals[0].dishes.map(({ key }) => key)).toEqual([
      "recipe:soup",
      "recipe:ham",
    ]);
  });

  it("is one for each day and meal of a week", () => {
    const meals = planMeals(plan, [
      row("eggs", { day: 1, meal: "breakfast" }),
      row("ham", { day: 1, meal: "dinner" }),
      row("soup", { day: 2, meal: "dinner" }),
    ]);
    expect(meals.map(({ label }) => label)).toEqual([
      "Sat 26 Dec · breakfast",
      "Sat 26 Dec · dinner",
      "Sun 27 Dec · dinner",
    ]);
  });

  it("says which dishes nothing can time", () => {
    const [meal] = planMeals(plan, [
      row("ham"),
      row("roast", {}, ["Roast 15 minutes per pound."]),
      row("salad", {}, []),
    ]);
    expect(meal.dishes).toHaveLength(1);
    expect(meal.untimed).toMatchObject([
      { why: "weight", step: 1 },
      { why: "steps" },
    ]);
  });
});
