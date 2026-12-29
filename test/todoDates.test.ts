// What a todo's dates, its one line of typing and the agenda say. Pure.
import { describe, expect, it } from "vitest";
import {
  agendaOf,
  agendaWords,
} from "@discontent/todo-collection/controller/agenda";
import {
  doneAgain,
  keptTimers,
  tagOf,
} from "@discontent/todo-collection/controller/attached";
import {
  addTo,
  isStamp,
  nextDates,
  stampWords,
} from "@discontent/todo-collection/controller/dates";
import { readQuick } from "@discontent/todo-collection/controller/quick";
import type {
  Todo,
  WithId,
} from "@discontent/todo-collection/controller/types";

/** A Monday. */
const TODAY = "2026-12-28";

describe("dates", () => {
  it("are on the calendar", () => {
    expect(isStamp("2026-12-31T17:00")).toBe(true);
    for (const wrong of [
      "2026-02-30",
      "2026-13-01",
      "2026-12-31T25:00",
      "soon",
    ]) {
      expect(isStamp(wrong)).toBe(false);
    }
    expect(addTo("2027-01-31", 1, "m")).toBe("2027-02-28");
    expect(stampWords("2026-12-31T17:30", TODAY)).toBe("Thu 5:30 PM");
    expect(stampWords("2027-01-09", TODAY)).toBe("Sat, Jan 9, 2027");
  });

  it("come round by the date, or from when it was done", () => {
    /* Two weeks late: the next one is still ahead, on its weekday. */
    expect(
      nextDates({ deadline: "2026-12-12T17:00", repeat: "++1w" }, TODAY),
    ).toEqual({ deadline: "2027-01-02T17:00" });
    /* Done early: the one after the one it was done for. */
    expect(
      nextDates({ deadline: "2026-12-30", repeat: "++1w" }, TODAY),
    ).toEqual({ deadline: "2027-01-06" });
    expect(
      nextDates({ scheduled: "2026-12-12", repeat: ".+10d" }, TODAY),
    ).toEqual({ scheduled: "2027-01-07" });
    /* The last day of the month stays the last. */
    expect(
      nextDates({ scheduled: "2026-10-31", repeat: "++1m" }, "2026-12-01"),
    ).toEqual({ scheduled: "2026-12-31" });
    /* Both dates move by as much. */
    expect(
      nextDates(
        { scheduled: "2026-12-26", deadline: "2026-12-28", repeat: "++1w" },
        TODAY,
      ),
    ).toEqual({ scheduled: "2027-01-02", deadline: "2027-01-04" });
  });

  it("are done once, however often it is said", () => {
    const todo: Todo = {
      title: "Water plants",
      done: false,
      list: "home",
      position: 1,
      scheduled: TODAY,
      repeat: "++1w",
    };
    const once = doneAgain(todo, TODAY, TODAY);
    expect(once).toMatchObject({ scheduled: "2027-01-04", lastDone: TODAY });
    expect(doneAgain(once, TODAY, TODAY)).toBe(once);
  });
});

describe("tags and timers", () => {
  it("are kept one way", () => {
    expect(["#Home ", ":wash day:", "Café"].map(tagOf)).toEqual([
      "home",
      "wash-day",
      "café",
    ]);
    const timer = { id: "", name: "", minutes: 20 };
    expect(keptTimers([timer])).toEqual({ minutes: 20, timers: [] });
    expect(keptTimers([{ ...timer, name: "Oven" }]).timers).toHaveLength(1);
    expect(keptTimers([{ ...timer, minutes: 0 }]).timers).toEqual([]);
  });
});

describe("a todo typed in one line", () => {
  const read = (line: string, asWords?: string[]) => {
    const { title, attached } = readQuick(line, TODAY, asWords);
    return { title, ...attached };
  };

  it("takes timers, dates, tags and how it repeats from the words", () => {
    expect(read("Laundry every sat washer:1h15m dryer:55m #home")).toEqual({
      title: "Laundry",
      repeat: "++1w",
      scheduled: "2027-01-02",
      tags: ["home"],
      timers: [
        { id: "", name: "Washer", minutes: 75 },
        { id: "2", name: "Dryer", minutes: 55 },
      ],
    });
    expect(read("Pay rent by jan 1 5pm every month [#A]")).toEqual({
      title: "Pay rent",
      deadline: "2027-01-01T17:00",
      repeat: "++1m",
      priority: "A",
    });
    expect(read("Call Sam tomorrow at 9:30am")).toEqual({
      title: "Call Sam",
      scheduled: "2026-12-29T09:30",
    });
    expect(read("Trash out on Monday")).toEqual({
      title: "Trash out",
      scheduled: "2027-01-04",
    });
  });

  it("reads a line from org mode", () => {
    expect(
      read("[#B] Taxes :money:home: DEADLINE: <2027-04-15 Thu 17:00 .+1y>"),
    ).toEqual({
      title: "Taxes",
      priority: "B",
      tags: ["money", "home"],
      deadline: "2027-04-15T17:00",
      repeat: ".+1y",
    });
  });

  it("leaves words alone", () => {
    for (const line of [
      "Milk",
      "Eggs, a dozen",
      "Read 1984",
      "Buy 2 lemons",
      "Fix item #3",
      "The Monday report",
      "Meet by the 13/45 sign",
      "Stand by me",
      "tomorrow",
      "#home",
      "Every one of them",
    ]) {
      expect(read(line)).toEqual({ title: line });
    }
    expect(read("Watch Tomorrow today", ["Tomorrow"])).toEqual({
      title: "Watch Tomorrow",
      scheduled: TODAY,
    });
  });
});

describe("the agenda", () => {
  const todo = (id: string, attached: Partial<Todo>): WithId<Todo> => ({
    id,
    title: id,
    done: false,
    list: "home",
    position: 1,
    ...attached,
  });
  const todos = [
    todo("plain", {}),
    todo("done", { deadline: TODAY, done: true }),
    todo("late", { deadline: "2026-12-27" }),
    todo("begun", { scheduled: "2026-12-01", deadline: "2027-01-20" }),
    todo("evening", { deadline: `${TODAY}T18:00`, priority: "A" }),
    todo("morning", { scheduled: `${TODAY}T08:00` }),
    todo("urgent", { scheduled: TODAY, priority: "A" }),
    todo("friday", { deadline: "2027-01-01" }),
    todo("far", { scheduled: "2027-02-01" }),
  ];
  const days = (options?: { undated: boolean }) =>
    agendaOf(todos, TODAY, options).map(({ heading, todos }) => [
      heading,
      ...todos.map(({ id }) => id),
    ]);

  it("puts each on the day it matters, by its time and then what counts most", () => {
    expect(days()).toEqual([
      ["Overdue", "late"],
      ["Today, Mon, Dec 28", "morning", "evening", "urgent", "begun"],
      ["Fri, Jan 1", "friday"],
      ["Later", "far"],
    ]);
    expect(days({ undated: true }).at(-1)).toEqual(["No date", "plain"]);
    expect(agendaWords(todos, TODAY)).toBe(
      "1 overdue, 4 today, 1 in the next days",
    );
  });
});
