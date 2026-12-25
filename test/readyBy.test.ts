import { describe, expect, it } from "vitest";
import type { Recipe } from "recipe-website-common/controller/types";
import {
  MINUTE,
  shownStart,
  type PlacedStep,
} from "recipe-website-common/util/dinnerClock";
import {
  addedTo,
  nextAt,
  onDay,
  otherWaits,
  readyBlocks,
  readyKey,
  readyList,
  type ReadyRecipe,
} from "recipe-website-common/util/readyBy";
import { readReadyBy } from "recipe-website-common/util/readyByRead";
import type { PrepStep } from "recipe-website-common/util/prepSteps";

/** Sunday 27 December, and the Saturday before it. */
const sun = (hours: number, minutes = 0) =>
  new Date(2026, 11, 27, hours, minutes).getTime();
const sat = (hours: number, minutes = 0) =>
  new Date(2026, 11, 26, hours, minutes).getTime();

const read = (steps: string[], rest: Partial<Recipe> = {}) =>
  readReadyBy({
    ingredients: [],
    instructions: steps.map((text) => ({ text })),
    ...rest,
  });
const one = (steps: string[], rest: Partial<Recipe> = {}): ReadyRecipe =>
  read(steps, rest)![""];

const stamp = (ms: number) => {
  const date = new Date(ms);
  return `${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][date.getDay()]} ${date.getHours()}:${String(date.getMinutes()).padStart(2, "0")}`;
};
const lines = (placed: readonly PlacedStep[]) =>
  placed.map(
    (each) =>
      `${each.about ? "about " : ""}${stamp(shownStart(each))} step ${each.step.step}`,
  );
const minutes = (recipe: ReadyRecipe) =>
  recipe.steps.map(({ step, parts }) => [
    step,
    ...parts.map(({ min, max }) => max ?? min),
  ]);

const ROLLS = [
  "Mix the dough and knead for 8 minutes.",
  "Cover and let rise for 1 hour, or overnight in the fridge.",
  "Roll out, fill and cut into 12 rolls.",
  "Cover and let rise for 45 minutes.",
  "Preheat the oven to 375°F.",
  "Bake for 25 minutes.",
  "Let cool for 10 minutes, then ice.",
];
const rolls = () => one(ROLLS, { prepTime: 45, cookTime: 25 });

describe("reading a recipe for Ready by", () => {
  it("keeps the overnight waits a plan leaves to the day before", () => {
    const list = readyList(
      one([
        "Rub the brisket and refrigerate overnight.",
        "Roast at 275°F for 6 to 8 hours.",
        "Rest for 1 hour.",
      ]),
      { ready: sun(18) },
      sat(9),
    );
    /* The oven's longer end, then a night: 8 h at least, and "about". */
    expect(lines(list.placed)).toEqual([
      "about Sun 1:00 step 1",
      "Sun 9:00 step 2",
      "Sun 17:00 step 3",
    ]);
  });

  it("counts both waits of one sentence", () => {
    expect(
      minutes(
        one([
          "Bake at 325°F for 1 hour.",
          "Cool for 1 hour, then refrigerate for at least 4 hours or overnight.",
          "Chill the glaze for 3 hours and then let it sit for 20 minutes.",
        ]),
      ),
    ).toEqual([
      [1, 60],
      [2, 60, 240],
      [3, 180, 20],
    ]);
    /* Two ways to do one wait are still one. */
    expect(
      minutes(
        one(["Let rest 30 minutes at room temperature, or chill 3 hours."]),
      ),
    ).toEqual([[1, 180]]);
  });

  it("counts a step that freezes, and not how to keep what is left", () => {
    expect(
      minutes(
        one([
          "Whisk the custard.",
          "Freeze for at least 4 hours.",
          "Freeze leftovers for up to 3 months.",
        ]),
      ),
    ).toEqual([[1], [2, 240]]);
  });

  it("isn't there for something short, or that nothing can time", () => {
    expect(read(["Toast the bread for 3 minutes."])).toBeUndefined();
    expect(read([])).toBeUndefined();
    expect(
      read([
        "Refrigerate overnight.",
        "Roast at 325°F for 15 minutes per pound.",
      ]),
    ).toBeUndefined();
  });

  it("quotes a wait it doesn't count, from the steps and the notes", () => {
    const { also } = one(
      [
        "Let the dough rise for 2 hours.",
        "Shape. At this point you can cover the rolls and refrigerate them overnight.",
        "Bake at 350°F for 25 minutes.",
      ],
      { notes: ["The dough can also chill overnight."] },
    );
    expect(also).toEqual([
      {
        text: "At this point you can cover the rolls and refrigerate them overnight.",
        step: 2,
      },
      { text: "The dough can also chill overnight." },
    ]);
    expect(rolls().also).toBeUndefined();
  });

  it("reads each way through the alternatives", () => {
    const paths = read(["Mix the dough for 5 minutes."], {
      instructions: [
        { text: "Mix the dough for 5 minutes." },
        {
          name: "Slow rise",
          choice: "Rise",
          instructions: [{ text: "Refrigerate for 12 hours." }],
        },
        {
          name: "Quick rise",
          choice: "Rise",
          instructions: [{ text: "Let rise for 2 hours." }],
        },
        { text: "Bake at 450°F for 30 minutes." },
      ] as Recipe["instructions"],
    })!;
    expect(
      Object.fromEntries(
        Object.entries(paths).map(([key, recipe]) => [key, minutes(recipe)]),
      ),
    ).toEqual({
      "rise=slow-rise": [
        [1, 5],
        [2, 720],
        [3, 30],
      ],
      "rise=quick-rise": [
        [1, 5],
        [2, 120],
        [3, 30],
      ],
    });
  });
});

describe("how long a wait may be", () => {
  const prep = (rest: Partial<PrepStep>): PrepStep => ({
    kind: "chill",
    min: 240,
    ...rest,
  });
  const to = (rest: Partial<PrepStep>) =>
    otherWaits(prep(rest), 240).map(({ from, to: end }) => [from, end]);
  it("is only ever what the step says", () => {
    expect(to({})).toEqual([]);
    expect(to({ max: 1440 })).toEqual([[240, 1440]]);
    expect(to({ keeps: 3 })).toEqual([[240, 3 * 1440]]);
    expect(to({ atLeast: true })).toEqual([[240, 720]]);
  });
  it('is one or the other for "4 hours, or overnight"', () => {
    /* Six hours is neither of them. */
    expect(to({ overnight: true })).toEqual([[480, 720]]);
  });
  it("isn't open-ended for a dough left out or meat in a marinade", () => {
    expect(to({ kind: "rest", atLeast: true })).toEqual([]);
    expect(to({ kind: "marinate", atLeast: true })).toEqual([]);
    expect(to({ atLeast: true, meat: true })).toEqual([]);
  });
});

describe("a start in the night", () => {
  it("is said, with the longer wait the recipe allows", () => {
    const recipe = rolls();
    /* Ready at 7: the hour's rise would start at about 4. */
    const plain = readyList(recipe, { ready: sun(7) }, sat(12));
    expect(lines(plain.placed)[0]).toBe("about Sun 4:10 step 1");
    expect(plain.night?.step).toBe(1);
    expect(plain.longer).toEqual({});
    /* The rolls still have to be shaped at 5:20, whatever the dough does. */
    expect(plain.offer?.night?.step).toBe(3);
    expect(stamp(plain.offer!.start)).toBe("Sat 21:12");

    const nine = readyList(recipe, { ready: sun(8) }, sat(12));
    expect(nine.night?.step).toBe(1);
    expect(nine.offer?.night).toBeUndefined();
    expect(nine.later).toBeUndefined();

    const longer = readyList(recipe, { ready: sun(8), longer: true }, sat(12));
    expect(longer.night).toBeUndefined();
    expect(longer.offer).toBeUndefined();
    const added = addedTo(longer.longer, 2, 0);
    /* A whole night: never a short one. */
    expect(60 + added).toBeGreaterThanOrEqual(480);
    expect(60 + added).toBeLessThanOrEqual(720);
    /* Everything after the longer wait is where it was. */
    expect(lines(longer.placed).slice(2)).toEqual(lines(nine.placed).slice(2));
    expect(longer.placed[0].start).toBeLessThan(sat(23));
  });

  it("never offers a wait the recipe doesn't", () => {
    const recipe = one([
      "Knead for 10 minutes.",
      "Let rise for 3 hours.",
      "Bake at 450°F for 40 minutes.",
      "Cool on a rack for 1 hour.",
    ]);
    const list = readyList(recipe, { ready: sun(9) }, sat(12));
    expect(list.night).toEqual({ at: sun(4, 10), step: 1 });
    expect(list.offer).toBeUndefined();
    /* A later time is the only way, and it has nobody up at night. */
    expect(stamp(list.later!)).toBe("Sun 11:00");
    expect(
      readyList(recipe, { ready: list.later! }, sat(12)).night,
    ).toBeUndefined();
    /* Taking the longer wait anyway changes nothing. */
    expect(
      readyList(recipe, { ready: sun(9), longer: true }, sat(12)).placed,
    ).toEqual(list.placed);
  });

  it("isn't news when the ready time itself is late", () => {
    const recipe = rolls();
    for (const ready of [sat(23), sat(23, 30), sun(1)]) {
      expect(readyList(recipe, { ready }, sat(12)).night).toBeUndefined();
    }
    expect(
      readyList(recipe, { ready: sun(5, 30) }, sat(12)).night,
    ).toBeDefined();
  });

  it("gives the longer wait up when there is no longer time for it", () => {
    const recipe = rolls();
    const plan = { ready: sun(8), longer: true as const };
    const early = readyList(recipe, plan, sat(20));
    expect(early.placed[0].start).toBeLessThan(sat(23));
    /* 4 AM: too late for the long rise, still in time for the short one. */
    const late = readyList(recipe, plan, sun(4));
    expect(late.longer).toEqual({});
    expect(late.late.minutes).toBe(0);
  });
});

describe("the lines of the list", () => {
  it("gives a wait and a bake a time of their own", () => {
    const { placed } = readyList(
      one([
        "Beat the butter for 5 minutes.",
        "Mix in the flour for 2 minutes.",
        "Let rise for 1 hour.",
        "Shape for 10 minutes.",
        "Bake at 350°F for 30 minutes.",
      ]),
      { ready: sun(12) },
      sat(12),
    );
    expect(
      readyBlocks(placed).map(({ steps }) =>
        steps.map(({ step }) => step.step),
      ),
    ).toEqual([[1, 2], [3], [4], [5]]);
  });
});

describe("being late", () => {
  it("moves the ready time, with every wait whole", () => {
    const recipe = rolls();
    const list = readyList(recipe, { ready: sun(8) }, sun(6));
    expect(list.late.minutes).toBeGreaterThan(0);
    const moved = readyList(recipe, { ready: list.late.eat }, sun(6));
    expect(moved.late.minutes).toBe(0);
    const length = ({ placed }: typeof list) =>
      placed.reduce((sum, { start, end }) => sum + end - start, 0);
    expect(length(moved)).toBe(length(list));
    /* Nothing about the night when the time itself can't be. */
    expect(list.offer).toBeUndefined();
  });

  it("goes by when a step was started", () => {
    const recipe = rolls();
    const { placed } = readyList(recipe, { ready: sun(12) }, sun(8));
    const [mix, rise] = placed;
    const started = (late: number) => ({
      [mix.key]: { at: mix.start, due: mix.start },
      [readyKey(2)]: { at: rise.start + late * MINUTE, due: rise.start },
    });
    const on = readyList(
      recipe,
      { ready: sun(12), started: started(0) },
      rise.start + 5 * MINUTE,
    );
    expect(on.late.minutes).toBe(0);
    expect(on.placed[0].step.step).toBe(3);
    const behind = readyList(
      recipe,
      { ready: sun(12), started: started(20) },
      rise.start + 25 * MINUTE,
    );
    expect(behind.late.minutes).toBe(20);
  });
});

describe("the time picked", () => {
  it("is the next one on the clock, or on the day chosen", () => {
    expect(nextAt(9 * 60, sat(22))).toBe(sun(9));
    expect(nextAt(9 * 60, sat(8))).toBe(sat(9));
    expect(onDay("2026-12-27", 9 * 60)).toBe(sun(9));
  });
});
