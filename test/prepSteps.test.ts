import { describe, expect, it } from "vitest";
import {
  readPrepSteps,
  readThaw,
  readWait,
} from "recipe-website-common/util/prepSteps";
import type { InstructionEntry } from "recipe-website-common/controller/types";

/*
 * What a recipe needs started early: only plain waits in its steps, and
 * thaws from its ingredient lines. Each rule has a real-shaped line that must
 * read and near misses that must read as nothing.
 */

const steps = (...texts: string[]) =>
  readPrepSteps({
    ingredients: [],
    instructions: texts.map((text) => ({ text })) as InstructionEntry[],
  });
const lines = (...texts: string[]) => ({
  ingredients: texts.map((ingredient) => ({ ingredient })),
});

describe("readWait", () => {
  it.each([
    ["for at least 6 hours, and up to 24 hours", { min: 360, atLeast: true }],
    ["4 to 24 hours.", { min: 240, max: 1440 }],
    ["for 12-48 hours", { min: 720, max: 2880 }],
    ["for 30 minutes to 1 hour", { min: 30, max: 60 }],
    ["24 hours (minimum 3 hours)", { min: 180, max: 1440, atLeast: true }],
    ["overnight", { overnight: true }],
    [
      "overnight, or at least 8 hours",
      { min: 480, atLeast: true, overnight: true },
    ],
    [
      "for at least 2 hours (or overnight)",
      { min: 120, atLeast: true, overnight: true },
    ],
    [
      "for at least 2 hours or up to 3 days",
      { min: 120, atLeast: true, keeps: 3 },
    ],
    ["for 1 1/2 hours", { min: 90 }],
    ["for 1½ to 2½ hours", { min: 90, max: 150 }],
    ["for 2 days", { min: 2880 }],
    /* The other way it offers is not the wait. */
    [
      "overnight (or ferment 90 minutes at room temperature)",
      { overnight: true },
    ],
  ])("reads %j", (text, expected) => {
    const { keeps, ...found } = readWait(text)!;
    expect({
      ...found,
      ...("keeps" in expected ? { keeps } : {}),
    }).toEqual(expected);
  });

  it.each([
    "up to 24 hours",
    "no more than 2 days",
    "up to overnight",
    "until firm",
    "overnight if you are prepping ahead",
  ])("reads no wait in %j", (text) => {
    expect(readWait(text)?.min).toBeUndefined();
    expect(readWait(text)?.overnight).toBeUndefined();
  });
});

describe("the steps' waits", () => {
  it.each([
    ["Cover and marinate in the fridge for 4 to 24 hours.", "marinate"],
    ["Dry brine the bird, uncovered, for 2 days.", "marinate"],
    ["Soak the beans overnight in plenty of water.", "soak"],
    ["Wrap the dough and chill for at least 2 hours.", "chill"],
    ["Transfer to the refrigerator overnight.", "chill"],
    ["Freeze at least 6 hours, or overnight.", "freeze"],
    ["Let the dough sit at room temperature for 12-14 hours.", "rest"],
    ["Allow the icing to set for 24 hours.", "set"],
    ["Make the dough the night before, since it needs to chill.", "ahead"],
    ["(Prepare 1 day in advance!) Heat the oven.", "ahead"],
  ])("%j is a %s", (text, kind) => {
    expect(steps(text)).toMatchObject([{ kind, step: 1 }]);
  });

  it.each([
    /* Part of cooking. */
    "Chill for 30 minutes.",
    "Let the dough rise for 1 to 1 1/2 hours.",
    "Cool in the pan for 2 hours.",
    /* Keeping it, not making it. */
    "Leftovers keep in the refrigerator for 3 days.",
    "Store in the fridge overnight.",
    "The pasta will keep in the refrigerator for 3-4 days.",
    "Freeze for up to 3 months.",
    /* A choice, a tip, a habit, or a step already done. */
    "If you have time, refrigerate overnight.",
    "You can refrigerate it overnight.",
    "Make ahead: chill the filling overnight.",
    "I always chill mine overnight.",
    "After chilling for 4 hours, roll it out.",
    "Chill the glasses for 2 hours.",
    /* No time given. */
    "Chill until firm.",
  ])("%j is nothing to start early", (text) => {
    expect(steps(text)).toEqual([]);
  });

  it("says a repeated sentence once, and one wait a step", () => {
    expect(
      steps(
        "Rest 30 minutes, covered. Then refrigerate overnight.",
        "Then refrigerate overnight.",
      ),
    ).toEqual([{ kind: "chill", overnight: true, step: 1 }]);
  });

  it("knows a wait that is the meat's own", () => {
    expect(steps("Rub the pork all over and refrigerate overnight.")).toEqual([
      { kind: "chill", overnight: true, meat: true, step: 1 },
    ]);
  });
});

describe("thaws", () => {
  it.each([
    ["1 pound lean ground beef", "ground beef", 1],
    ["8 boneless, skinless chicken thighs", "chicken thighs", 1],
    ["2 pounds shrimp (16/20 count), peeled", "shrimp", 1],
    ["1 (14 lb) whole turkey", "whole turkey", 4],
    ["1 turkey, 12 to 14 pounds", "turkey", 4],
    /* No weight: the chart's 12 to 16 lb. */
    ["1 whole turkey", "whole turkey", 4],
    ["7-8 lb (3.5 kg) bone-in pork butt", "pork butt", 2],
    ["3 kg beef brisket", "beef brisket", 2],
    /* Eight pounds of thighs is many small pieces. */
    ["8 lb chicken thighs", "chicken thighs", 1],
  ])("%j: %s, %i days, only if frozen", (line, what, days) => {
    expect(readThaw(line)).toMatchObject({
      kind: "thaw",
      what,
      days,
      usda: true,
      ifFrozen: true,
    });
  });

  it("a line that says frozen has no if", () => {
    expect(readThaw("1 lb frozen shrimp, thawed")?.ifFrozen).toBeUndefined();
    expect(readThaw("10 sheets phyllo dough, thawed")).toEqual({
      kind: "thaw",
      what: "phyllo dough",
      days: 1,
    });
  });

  it.each([
    "4 cups chicken broth",
    "2 Tbsp fish sauce",
    "2 cups cooked chicken, shredded",
    "1 cup frozen peas",
    "1 1/4 cups frozen cranberries (do not thaw)",
    "6 slices bacon",
    "1/2 tsp shrimp seasoning",
    "Beef:",
    "FRIED SHRIMP",
    "1 lb frozen puff pastry",
    "Lime (for cleaning the chicken)",
  ])("%j is nothing to thaw", (line) => {
    expect(readThaw(line)).toBeUndefined();
  });

  it("takes the recipe's own time in the fridge, never another way's", () => {
    const thaw = (text: string) =>
      readPrepSteps({
        ...lines("1 (10 lb) turkey"),
        instructions: [{ text }] as InstructionEntry[],
      });
    expect(
      thaw("Thaw turkey in the fridge 3-4 days, or in cold water for 8 hours."),
    ).toEqual([
      {
        kind: "thaw",
        what: "turkey",
        days: 4,
        pounds: 10,
        ifFrozen: true,
        step: 1,
      },
    ]);
    /* Too short for its weight, on the counter, or in water: the USDA's. */
    for (const text of [
      "Thaw the turkey overnight in the fridge.",
      "Thaw the turkey on the counter for 8 hours.",
      "Thaw the turkey in cold water for 5 hours.",
    ]) {
      expect(thaw(text)).toMatchObject([{ days: 3, usda: true }]);
    }
  });
});
