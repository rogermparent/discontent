import { describe, expect, it } from "vitest";
import {
  planPrep,
  prepByDay,
  prepNote,
  prepWords,
  rowDays,
  type PrepRow,
} from "recipe-website-common/util/planCalendar";
import type { PrepStep } from "recipe-website-common/util/prepSteps";
import type { GroupItem } from "recipe-website-common/controller/types";

/* The days are in UTC, as the plan page reads a group's date. */
const NYE = Date.UTC(2026, 11, 31);
const NOON = Date.UTC(2026, 11, 20, 12);
const item = (rest: Partial<GroupItem> = {}) =>
  ({ recipe: "a", ...rest }) as GroupItem;
const row = (prep: PrepStep[], rest: Partial<GroupItem> = {}): PrepRow => ({
  item: item(rest),
  recipe: { slug: rest.recipe ?? "a", name: "A", prep },
});
const starts = (prep: PrepStep[], meal?: string) =>
  planPrep({ date: NYE }, [row(prep, meal ? { label: meal } : {})]).map(
    ({ step, start }) => `${step.kind} ${start.slice(5)}`,
  );

describe("the day a row is eaten", () => {
  it("is the plan's own date, when one was set", () => {
    expect(rowDays({ date: NYE }, [item()])).toEqual(["2026-12-31"]);
  });

  it("is a whole-day plan's day", () => {
    expect(
      rowDays({ date: NYE }, [item({ day: 1 }), item({ day: 3 }), item()]),
    ).toEqual(["2026-12-31", "2027-01-02", undefined]);
  });

  it("is a day label's, in the week from the plan's date", () => {
    /* 31 December 2026 is a Thursday. */
    expect(
      rowDays({ date: NYE }, [
        item({ label: "Thu · dinner" }),
        item({ label: "Sun" }),
        item({ label: "Wednesday" }),
        item({ label: "Extras" }),
      ]),
    ).toEqual(["2026-12-31", "2027-01-03", "2027-01-06", undefined]);
  });

  it("is the holiday's, on the occurrence an undated plan serves", () => {
    const when = { date: NOON, rule: "christmas" };
    expect(rowDays(when, [item()])).toEqual(["2026-12-25"]);
    /* Saved in 2025, for that Christmas: not this one's. */
    expect(
      rowDays({ date: Date.UTC(2025, 11, 20, 12), rule: "christmas" }, [
        item(),
      ]),
    ).toEqual(["2025-12-25"]);
    /* New Year's Day, planned in December. */
    expect(rowDays({ date: NOON, rule: "new-years-day" }, [item()])).toEqual([
      "2027-01-01",
    ]);
    /* A date set on it wins. */
    expect(rowDays({ date: NYE, rule: "christmas" }, [item()])).toEqual([
      "2026-12-31",
    ]);
    /* A weekday label can't be placed in a holiday's plan. */
    expect(rowDays(when, [item({ label: "Wed" }), item()])).toEqual([
      undefined,
      undefined,
    ]);
  });

  it("is unknown for a plan with only its save time", () => {
    expect(rowDays({ date: NOON }, [item()], NOON + 1)).toEqual([undefined]);
    /* A time set by hand, still ahead. */
    expect(rowDays({ date: NOON }, [item()], NOON - 1)).toEqual(["2026-12-20"]);
  });
});

describe("counting back", () => {
  it.each<[string, PrepStep, string]>([
    ["overnight", { kind: "chill", overnight: true }, "12-30"],
    ["8 hours", { kind: "marinate", min: 480 }, "12-30"],
    ["24 hours", { kind: "set", min: 1440 }, "12-30"],
    ["36 hours", { kind: "chill", min: 2160 }, "12-29"],
    ["3 days", { kind: "marinate", min: 4320 }, "12-28"],
    ["3 hours", { kind: "chill", min: 180 }, "12-31"],
    /* The easy day for it. */
    [
      "3 hours or overnight",
      { kind: "chill", min: 180, overnight: true },
      "12-30",
    ],
    ["3 hours, keeping 3 days", { kind: "chill", min: 180, keeps: 3 }, "12-30"],
    ["a 14 lb thaw", { kind: "thaw", what: "turkey", days: 4 }, "12-27"],
  ])("%s", (_, step, day) => {
    expect(starts([step])).toEqual([`${step.kind} ${day}`]);
  });

  it("gives an earlier meal less of its own day", () => {
    const step: PrepStep = { kind: "chill", min: 240 };
    expect(starts([step], "Lunch")).toEqual(["chill 12-30"]);
    expect(starts([{ ...step, min: 180 }], "Lunch")).toEqual(["chill 12-31"]);
    expect(starts([{ ...step, min: 120 }], "Breakfast")).toEqual([
      "chill 12-30",
    ]);
  });

  it("runs waits one after another, as the steps are written", () => {
    expect(
      starts([
        { kind: "chill", overnight: true, step: 1 },
        { kind: "set", min: 1440, step: 5 },
      ]),
    ).toEqual(["chill 12-29", "set 12-30"]);
  });

  it("thaws the meat before its marinade starts, not before a dough's chill", () => {
    const thaw: PrepStep = { kind: "thaw", what: "pork shoulder", days: 2 };
    expect(
      starts([
        thaw,
        { kind: "marinate", overnight: true, meat: true, step: 1 },
      ]),
    ).toEqual(["thaw 12-28", "marinate 12-30"]);
    expect(starts([thaw, { kind: "chill", overnight: true, step: 1 }])).toEqual(
      ["thaw 12-29", "chill 12-30"],
    );
  });

  it("leaves out leftovers, and says a dish cooked twice in a day once", () => {
    const prep: PrepStep[] = [{ kind: "soak", overnight: true, step: 1 }];
    const tasks = planPrep({ date: NYE }, [
      row(prep, { day: 1, cook: "c1" }),
      row(prep, { day: 1 }),
      row(prep, { day: 2, from: "c1" }),
      row(prep, { day: 4 }),
    ]);
    expect(tasks.map(({ start }) => start)).toEqual([
      "2026-12-30",
      "2027-01-02",
    ]);
    expect(prepByDay(tasks).map(({ day }) => day)).toEqual([
      "2026-12-30",
      "2027-01-02",
    ]);
  });
});

describe("the words", () => {
  it.each<[PrepStep, string, string | undefined]>([
    [
      { kind: "chill", min: 180, atLeast: true, keeps: 3, step: 2 },
      "Chill at least 3 h (keeps 3 days)",
      "step 2",
    ],
    [
      { kind: "marinate", min: 240, max: 1440, step: 1 },
      "Marinate 4–24 h",
      "step 1",
    ],
    [
      { kind: "chill", min: 120, atLeast: true, overnight: true, step: 4 },
      "Chill at least 2 h, or overnight",
      "step 4",
    ],
    [{ kind: "soak", min: 2880, step: 1 }, "Soak 2 days", "step 1"],
    [
      { kind: "set", min: 1440, what: "icing", step: 3 },
      "Add the icing: it sets in 24 h",
      "step 3",
    ],
    [
      { kind: "thaw", what: "turkey", days: 4, pounds: 14, ifFrozen: true },
      "If frozen, move the turkey to the fridge",
      "about 4 days for 14 lb",
    ],
    [
      { kind: "thaw", what: "phyllo dough", days: 1 },
      "Move the phyllo dough from the freezer to the fridge",
      "about a day",
    ],
  ])("%j", (step, words, note) => {
    expect(prepWords(step)).toBe(words);
    expect(prepNote(step)).toBe(note);
  });
});
