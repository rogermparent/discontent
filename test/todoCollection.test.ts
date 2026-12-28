// @vitest-environment node
//
// Todo lists that remember everything: the made-up week of two copies that the
// todo app's own tests and clips use, read back and changed. Scratch folders
// only.

import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { runGit } from "@discontent/cms/git/run";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import {
  deletedLists,
  planCameFrom,
  todoHistory,
} from "@discontent/todo-collection/components/history";
import { placeAfterMove } from "@discontent/todo-collection/controller/order";
import {
  planLines,
  withPlan,
  type PlanChange,
} from "@discontent/todo-collection/controller/plan";
import { applyChanges } from "@discontent/todo-collection/controller/changes";
import { answerChange } from "@discontent/todo-collection/controller/changeRoute";
import { createTodoActions } from "@discontent/todo-collection/controller/actions";
import {
  setCopyOffline,
  type TodoPlace,
} from "@discontent/todo-collection/controller/copy";
import { readTodoData } from "@discontent/todo-collection/controller/read";
import { answerSync } from "@discontent/todo-collection/controller/syncRoute";
import {
  addTodo,
  bringList,
  changePlan,
  createList,
  deleteList,
  editTodo,
  deleteTemplate,
  doneFor,
  postpone,
  putBackList,
  putBackTodo,
  saveTemplate,
  setDone,
  startPlan,
  takePlan,
} from "@discontent/todo-collection/controller/write";
import {
  listHash,
  readListHash,
  type SharedList,
} from "@discontent/todo-collection/listLink";
import {
  makeExampleWeek,
  type TwoCopies,
} from "../websites/todo/scripts/exampleWeek";

let folder: string;
let week: TwoCopies;

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "todo-"));
  week = await makeExampleWeek(folder);
}, 90_000);

afterAll(async () => {
  await closeCachedEnvironments();
  await rm(folder, { recursive: true, force: true });
});

const read = (place: TodoPlace) => readTodoData(place.contentDirectory);
const listed = async (place: TodoPlace, name: string) => {
  const data = await read(place);
  const list = data.now.lists.find((one) => one.name === name)!;
  const history = todoHistory(data.timeline, [list.id]);
  return { ...data, list, history };
};
const sync = async (
  place: TodoPlace,
  body: object = {},
  from = "same-origin",
) => {
  const response = await answerSync(
    new Request("http://localhost/api/sync", {
      method: "POST",
      headers: { "sec-fetch-site": from },
      body: JSON.stringify(body),
    }),
    place,
  );
  return { status: response.status, ...(await response.json()) };
};

describe("a week of two copies", () => {
  it("is the same on both, and nothing about it is in the records", async () => {
    const [maya, leo] = await Promise.all([read(week.maya), read(week.leo)]);
    expect(leo.now).toEqual(maya.now);
    expect(maya.copy).toMatchObject({ shared: true, unsent: 0 });
    expect(JSON.stringify(maya.now)).not.toMatch(/Maya|Leo/);
    expect(
      (await runGit(week.maya.contentDirectory, ["status", "--short"])).trim(),
    ).toBe("");
  });

  it("says what each save did to one list, and leaves the others' out", async () => {
    const { history } = await listed(week.maya, "Cabin weekend");
    const said = history.lines.points.map(({ save }) => history.words(save));
    expect(said[0]).toBe("started the list “Cabin weekend”");
    expect(said).toContain("moved “Check the tires”");
    expect(said).toContain("deleted “Download some music”");
    expect(said).toContain(
      "renamed “Buy firewood” to “Buy firewood and kindling”",
    );
    expect(said).toContain(
      "noted on “Print the trail map”: The long loop, not the lake one.",
    );
    expect(said).toContain("Both copies joined: 8 changes");
    expect(said.join()).not.toMatch(/tap|Peaches|library/);
  });

  it("keeps the evening apart as two lines, and as one where nobody was", async () => {
    const cabin = await listed(week.maya, "Cabin weekend");
    const [apart, ...others] = cabin.history.lines.branches;
    expect(others).toEqual([]);
    const by = (lane: number) =>
      cabin.history.lines.points
        .slice(apart.from + 1, apart.to)
        .filter((point) => point.lane === lane)
        .map(({ save }) => save.by);
    expect(new Set(by(0))).toEqual(new Set(["Leo"]));
    expect(new Set(by(apart.lane))).toEqual(new Set(["Maya"]));

    const farm = await listed(week.maya, "Farm stand");
    expect(farm.history.lines.branches).toEqual([]);
    expect(farm.history.lines.points.every(({ lane }) => lane === 0)).toBe(
      true,
    );
  });

  it("has the whole list at any save, and who ticked what", async () => {
    const { history, now, list, copy } = await listed(
      week.maya,
      "Cabin weekend",
    );
    const { points } = history.lines;
    const before = points.find(({ save }) =>
      history.words(save).startsWith("deleted"),
    )!.save.parents[0];
    const then = history.todosAt(before);
    expect(then.map(({ title }) => title)).toContain("Download some music");
    expect(then[0].title).toBe("Check the tires");
    expect(history.todosAt(copy.head!)).toEqual(
      now.todos.filter((todo) => todo.list === list.id),
    );
    const who = (title: string) =>
      history.tickedBy(
        now.todos.find((todo) => todo.title === title)!.id,
        copy.head!,
      );
    expect(who("Check the tires")).toBe("Leo");
    /* Renamed or noted on the other copy meanwhile, and still theirs. */
    expect(who("Pack the board games")).toBe("Maya");
    expect(who("Print the trail map")).toBe("Maya");
  });

  it("is all there in a copy just cloned, before anything is saved in it", async () => {
    const contentDirectory = join(folder, "third");
    await runGit(folder, ["clone", "--quiet", week.hub, contentDirectory]);
    expect(await readdir(contentDirectory)).not.toContain("todos/index");
    const { now } = await readTodoData(contentDirectory);
    expect(now).toEqual((await read(week.maya)).now);
  });
});

describe("changing the lists", () => {
  it("brings a deleted list back with every todo that was on it", async () => {
    const before = await listed(week.maya, "Hardware store");
    await deleteList(week.maya, before.list.id);
    const without = await read(week.maya);
    expect(without.now.lists).toHaveLength(before.now.lists.length - 1);
    const [gone] = deletedLists(without.timeline, without.now.lists);
    expect(gone).toMatchObject({ id: before.list.id, name: "Hardware store" });

    await putBackList(week.maya, gone.id, gone.save);
    const after = await read(week.maya);
    expect(after.now).toEqual(before.now);
    expect(deletedLists(after.timeline, after.now.lists)).toEqual([]);
  });

  it("answers in words when it can't, and saves nothing", async () => {
    const buttons = createTodoActions({
      place: async () => week.maya,
      revalidate: () => {},
    });
    const { copy, now } = await read(week.maya);
    const [todo] = now.todos;
    const [list] = now.lists;
    const refused = await Promise.all([
      buttons.addTodo(list.id, "   "),
      buttons.addTodo("not-a-list", "Something"),
      buttons.setDone("../../secret", true),
      buttons.putBackTodo(todo.id, "HEAD"),
      buttons.putBackTodo(todo.id, "0".repeat(40)),
      buttons.createTogether("One", [list.id]),
      buttons.moveTodo(todo.id, "sideways" as "up"),
    ]);
    for (const outcome of refused) {
      expect(outcome).toEqual({ error: expect.stringMatching(/\.$/) });
    }
    expect((await read(week.maya)).copy.head).toBe(copy.head);
    const stranger = createTodoActions({
      place: async () => null,
      revalidate: () => {},
    });
    expect(await stranger.setDone(todo.id, true)).toHaveProperty("error");
  });

  it("starts a history of its own in an empty folder", async () => {
    const place: TodoPlace = {
      contentDirectory: join(folder, "alone"),
      author: { name: "Ada", email: "ada@todo.invalid" },
    };
    expect((await read(place)).now.lists).toEqual([]);
    const list = await createList(place, "  Errands ");
    await Promise.all([
      addTodo(place, list, "One"),
      addTodo(place, list, "Two"),
    ]);
    const { now, copy, timeline } = await read(place);
    expect(now.lists).toMatchObject([{ name: "Errands" }]);
    expect(now.todos.map(({ position }) => position)).toEqual([1, 2]);
    expect(copy).toMatchObject({ shared: false, offline: false });
    expect(timeline.saves.at(-1)).toMatchObject({ by: "Ada" });
  });

  it("moves one todo without touching the others", () => {
    const list = [1, 2, 3].map((position) => ({
      id: `t${position}`,
      position,
    }));
    expect(placeAfterMove(list, "t3", "up")).toBe(1.5);
    expect(placeAfterMove(list, "t3", "top")).toBe(0);
    expect(placeAfterMove(list, "t1", "down")).toBe(2.5);
    expect(placeAfterMove(list, "t2", "down")).toBe(4);
    expect(placeAfterMove(list, "t1", "up")).toBeUndefined();
    expect(placeAfterMove(list, "t1", "top")).toBeUndefined();
    expect(placeAfterMove(list, "gone", "up")).toBeUndefined();
  });
});

describe("a list from another app", () => {
  const sent = (lines: string[], more: string[] = []): SharedList => ({
    title: "Cabin shop",
    sections: [
      { list: "Co-op", name: "Produce", lines },
      { list: "Farm stand", name: "", lines: ["Honey", ...more] },
    ],
  });

  it("goes on a list for each store, seen together, as one save", async () => {
    const before = await read(week.maya);
    const page = await bringList(week.maya, sent(["4 lemons", "Kale"]), false);
    const { now, timeline } = await read(week.maya);
    expect(timeline.saves).toHaveLength(before.timeline.saves.length + 1);
    const view = now.together.find(({ name }) => name === "Cabin shop")!;
    expect(page).toBe(`/together/${view.id}`);
    expect(
      view.lists.map((id) => now.lists.find((list) => list.id === id)?.name),
    ).toEqual(["Co-op", "Farm stand"]);
    /* The farm stand was here already, with things of its own on it. */
    expect(now.lists).toHaveLength(before.now.lists.length + 1);
    const history = todoHistory(timeline, view.lists);
    expect(history.words(history.lines.points.at(-1)!.save)).toBe(
      "started the list “Co-op”, added 3 todos",
    );
    const lemons = now.todos.find(({ title }) => title === "4 lemons")!;
    expect(lemons).toMatchObject({ note: "Produce", sent: true });
    expect(history.lifeOf(lemons.id)[0].words).toBe("added “4 lemons”");
  });

  it("is brought up to date when it is sent again, and never doubled", async () => {
    const titled = async (name: string) => {
      const { now, list } = await listed(week.maya, name);
      return now.todos.filter((todo) => todo.list === list.id);
    };
    const [lemons] = await titled("Co-op");
    await setDone(week.maya, lemons.id, true);
    await addTodo(week.maya, lemons.list, "Ice, two bags");
    const farm = await titled("Farm stand");

    /* Kale is off it, limes are on it, and the lemons were bought. */
    await bringList(week.maya, sent(["4 Lemons", "Limes"]), false);
    expect((await titled("Co-op")).map(({ title }) => title)).toEqual([
      "4 lemons",
      "Ice, two bags",
      "Limes",
    ]);
    expect((await titled("Co-op"))[0].done).toBe(true);
    expect(await titled("Farm stand")).toEqual(farm);

    /* The very same again saves nothing, and unticks only when asked. */
    const { copy } = await read(week.maya);
    await bringList(week.maya, sent(["4 lemons", "Limes"]), false);
    expect((await read(week.maya)).copy.head).toBe(copy.head);
    await bringList(week.maya, sent(["4 lemons", "Limes"]), true);
    expect((await titled("Co-op"))[0].done).toBe(false);
    expect(
      (await runGit(week.maya.contentDirectory, ["status", "--short"])).trim(),
    ).toBe("");
  });

  it("comes through a link whole, each store's lines on their list", () => {
    const list = sent(["½ lb jalapeños (or serranos)"], ["Eggs"]);
    list.sections.push({ name: "", lines: ["Foil"] });
    const { missing, ...read } = readListHash(`#${listHash(list)}`);
    expect(read).toEqual(list);
    expect(missing).toBe(0);
  });
});

describe("a change that waited on a device", () => {
  const send = async (change: object, at: number) => {
    const response = await answerChange(
      new Request("http://localhost/api/change", {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin" },
        body: JSON.stringify({ at, change }),
      }),
      (then) =>
        createTodoActions({
          place: async () => ({
            ...week.maya,
            author: { ...week.maya.author, at: then },
          }),
          revalidate: () => {},
        }),
    );
    return { status: response.status, ...(await response.json()) };
  };

  it("is made once however often it is sent, and says when it was made", async () => {
    const { list, now } = await listed(week.maya, "Farm stand");
    const id = "01kdays0000000000000000001";
    const hour = 60 * 60 * 1000;
    const at = Math.floor(Date.now() / 1000) * 1000 - 3 * hour;
    const add = { name: "addTodo", args: [list.id, "Honey", id] };
    expect(await send(add, at)).toMatchObject({ ok: true, id });
    const after = await read(week.maya);
    expect(after.timeline.saves.at(-1)).toMatchObject({ by: "Maya", at });
    expect(await send(add, at)).toMatchObject({ ok: true, id });
    const tick = { name: "setDone", args: [id, true] };
    await send(tick, at + hour);
    await send(tick, at + hour);
    const last = await read(week.maya);
    expect(last.now.todos).toHaveLength(now.todos.length + 1);
    expect(last.timeline.saves).toHaveLength(after.timeline.saves.length + 1);
  });

  it("is refused when it isn't one of the few that can wait", async () => {
    const { copy } = await read(week.maya);
    expect(
      await send({ name: "deleteList", args: ["cabin"] }, Date.now()),
    ).toMatchObject({ status: 400 });
    expect(
      await send({ name: "setDone", args: ["../x", true] }, Date.now()),
    ).toHaveProperty("error");
    expect((await read(week.maya)).copy.head).toBe(copy.head);
  });

  it("is asked for again when the lists are busy", async () => {
    const response = await answerChange(
      new Request("http://localhost/api/change", {
        method: "POST",
        headers: { origin: "http://localhost", host: "localhost" },
        body: JSON.stringify({
          at: Date.now(),
          change: { name: "deleteTodo", args: ["x"] },
        }),
      }),
      () =>
        ({
          deleteTodo: async () => ({ error: "Busy", busy: true }),
        }) as unknown as TodoButtons,
    );
    expect(response.status).toBe(503);
  });

  it("shows on the lists as it will be", async () => {
    const { now } = await read(week.maya);
    const [first, second] = now.todos;
    const id = "01kdays0000000000000000002";
    const { todos } = applyChanges(now, [
      { name: "addTodo", args: [first.list, "Ice", id] },
      { name: "setDone", args: [id, true] },
      { name: "editTodo", args: [first.id, { title: " New ", note: "" }] },
      { name: "deleteTodo", args: [second.id] },
    ]);
    expect(todos).toHaveLength(now.todos.length);
    expect(todos.at(-1)).toMatchObject({ id, title: "Ice", done: true });
    expect(todos[0].title).toBe("New");
    expect(todos.some((todo) => todo.id === second.id)).toBe(false);
  });
});

describe("how long a todo takes", () => {
  it("is kept, said in the history, and put back like its words", async () => {
    const list = await createList(week.maya, "Laundry");
    const id = await addTodo(week.maya, list, "Washer", undefined, {
      minutes: 75,
    });
    const todo = async () => {
      const { now, timeline } = await read(week.maya);
      return {
        ...now.todos.find((one) => one.id === id)!,
        head: timeline.saves.at(-1)!,
        history: todoHistory(timeline, [list]),
      };
    };
    const first = await todo();
    expect(first.minutes).toBe(75);
    /* From a page kept since before there were timers. */
    await editTodo(week.maya, id, { title: "Washing", note: "" });
    expect((await todo()).minutes).toBe(75);
    const edit = { title: "Washing", note: "" };
    await editTodo(week.maya, id, { ...edit, minutes: 55 });
    const { head, history } = await todo();
    expect(history.words(head)).toBe(
      "set the timer of “Washing” to 55 minutes",
    );
    await editTodo(week.maya, id, { ...edit, minutes: 0 });
    expect(await todo()).not.toHaveProperty("minutes");
    await putBackTodo(week.maya, id, first.head.id);
    expect(await todo()).toMatchObject({ title: "Washer", minutes: 75 });
    expect(() => editTodo(week.maya, id, { ...edit, minutes: 5000 })).toThrow(
      "A timer runs for a day at most.",
    );
  });

  it("can be tried in a plan", async () => {
    const list = await createList(week.maya, "Kitchen");
    const id = await addTodo(week.maya, list, "Bread", undefined, {
      minutes: 40,
    });
    const plan = await startPlan(week.maya, `list/${list}`);
    const bread = async () =>
      (await read(week.maya)).now.todos.find((one) => one.id === id);
    const edit = (minutes: number): PlanChange => ({
      name: "editTodo",
      args: [id, { title: "Bread", note: "", minutes }],
    });
    await changePlan(week.maya, plan, edit(0));
    expect(await bread()).toMatchObject({ minutes: 40 });
    await takePlan(week.maya, plan, [id]);
    expect(await bread()).not.toHaveProperty("minutes");
  });
});

describe("what a todo carries", () => {
  const of = async (place: TodoPlace, id: string) =>
    (await read(place)).now.todos.find((one) => one.id === id)!;

  it("is said in the history, and only the kept fields are in its file", async () => {
    const list = await createList(week.maya, "Wash day");
    const id = await addTodo(week.maya, list, "Laundry", undefined, {
      timers: [
        { id: "", name: "Washer", minutes: 75 },
        { id: "2", name: "Dryer", minutes: 55 },
      ],
      deadline: "2027-01-02T17:00",
      repeat: "++1w",
      tags: ["#Home", "home", "wash day"],
      priority: "A",
      minutes: 0,
      scheduled: "",
    });
    const {
      list: _list,
      position: _position,
      ...kept
    } = await of(week.maya, id);
    expect(kept).toEqual({
      id,
      title: "Laundry",
      done: false,
      timers: [
        { id: "", name: "Washer", minutes: 75 },
        { id: "2", name: "Dryer", minutes: 55 },
      ],
      deadline: "2027-01-02T17:00",
      repeat: "++1w",
      tags: ["home", "wash-day"],
      priority: "A",
    });

    await editTodo(week.maya, id, {
      title: "Laundry",
      note: "",
      deadline: "2027-01-03",
      tags: ["home", "soap"],
    });
    /* A page from before there were any of these sends only what it knows. */
    await editTodo(week.maya, id, { title: "Laundry", note: "Whites" });
    expect(await of(week.maya, id)).toMatchObject({
      deadline: "2027-01-03",
      repeat: "++1w",
      priority: "A",
    });
    const { timeline } = await read(week.maya);
    const history = todoHistory(timeline, [list]);
    expect(history.words(timeline.saves.at(-2)!)).toBe(
      "set the deadline of “Laundry” to Sun, Jan 3, tagged “Laundry” #soap, took #wash-day off “Laundry”",
    );

    /* What repeats has nothing to count from. */
    await editTodo(week.maya, id, {
      title: "Laundry",
      note: "",
      deadline: "",
    });
    expect(await of(week.maya, id)).not.toHaveProperty("repeat");
  });

  it("comes round again when it is done, once however often that is said", async () => {
    const list = await createList(week.maya, "Garden");
    const id = await addTodo(week.maya, list, "Water plants", undefined, {
      scheduled: "2026-12-28T08:00",
      repeat: ".+3d",
    });
    const heads = async () => (await read(week.maya)).timeline.saves.length;
    await doneFor(week.maya, id, "2026-12-28T08:00", "2026-12-30");
    const after = await heads();
    await doneFor(week.maya, id, "2026-12-28T08:00", "2026-12-30");
    expect(await heads()).toBe(after);
    expect(await of(week.maya, id)).toMatchObject({
      done: false,
      scheduled: "2027-01-02T08:00",
      lastDone: "2026-12-30",
    });
    const { timeline } = await read(week.maya);
    expect(todoHistory(timeline, [list]).words(timeline.saves.at(-1)!)).toBe(
      "did “Water plants”, next Sat, Jan 2 8 AM",
    );
  });

  it("is put off from an alert, unless it was changed since", async () => {
    const list = await createList(week.maya, "Bills");
    const id = await addTodo(week.maya, list, "Pay rent", undefined, {
      deadline: "2026-12-28T17:00",
    });
    await postpone(week.maya, id, "2026-12-28T17:00", "2026-12-29T17:00");
    await postpone(week.maya, id, "2026-12-28T17:00", "2026-12-30T17:00");
    expect((await of(week.maya, id)).deadline).toBe("2026-12-29T17:00");
    expect(() => postpone(week.maya, id, "2026-12-29T17:00", "")).toThrow();
  });

  it("refuses what no page would send", async () => {
    const [{ id, title }] = (await read(week.maya)).now.todos;
    const edit = (change: object) => () =>
      editTodo(week.maya, id, { title, note: "", ...change });
    expect(edit({ deadline: "2026-02-30" })).toThrow();
    expect(edit({ deadline: "soon" })).toThrow();
    expect(edit({ repeat: "++0w" })).toThrow();
    expect(edit({ priority: "Z" })).toThrow();
    const timer = { id: "", name: "", minutes: 5 };
    expect(edit({ timers: Array(9).fill(timer) })).toThrow();
  });

  it("joins the tags two copies added, and keeps both's other changes", async () => {
    const list = await createList(week.maya, "Errands");
    const id = await addTodo(week.maya, list, "Post office", undefined, {
      tags: ["errand"],
    });
    await sync(week.maya);
    await sync(week.leo);
    const edit = { title: "Post office", note: "" };
    await editTodo(week.maya, id, { ...edit, tags: ["errand", "town"] });
    await editTodo(week.leo, id, {
      ...edit,
      tags: ["errand", "stamps"],
      deadline: "2027-01-04",
    });
    await sync(week.maya);
    expect(await sync(week.leo)).toMatchObject({ state: "synced" });
    await sync(week.maya);
    const joined = await of(week.maya, id);
    expect([...joined.tags!].sort()).toEqual(["errand", "stamps", "town"]);
    expect(joined.deadline).toBe("2027-01-04");
  });
});

describe("templates", () => {
  it("are on every copy, and nothing of them is in a list's history", async () => {
    const { now, list, history } = await listed(week.leo, "Around the house");
    expect(now.templates).toMatchObject([
      { title: "Washer", minutes: 75, list: list.id },
      { title: "Dryer", minutes: 55, list: list.id },
    ]);
    const washer = now.templates[0];
    const saved = { title: "Washer, hot", list: list.id, minutes: 90 };
    await saveTemplate(week.leo, saved, washer.id);
    await deleteTemplate(week.leo, now.templates[1].id);
    const after = await listed(week.leo, "Around the house");
    expect(after.now.templates).toEqual([{ ...washer, ...saved }]);
    expect(after.history.lines.points).toHaveLength(
      history.lines.points.length,
    );
  });
});

describe("what if", () => {
  const farmPlan = async () => {
    const list = await createList(week.maya, "Market");
    const ids = new Map<string, string>();
    for (const title of ["Sweet corn", "Peaches", "Eggs"]) {
      ids.set(title, await addTodo(week.maya, list, title));
    }
    const id = (title: string) => ids.get(title)!;
    const plan = await startPlan(week.maya, `list/${list}`);
    const change = (next: PlanChange) => changePlan(week.maya, plan, next);
    const see = async () => {
      const { now } = await read(week.maya);
      const found = now.plans.find(({ id }) => id === plan)!;
      return {
        now,
        found,
        lines: found && planLines(now, found),
        titles: withPlan(now, found ?? { todos: {} })
          .todos.filter((one) => one.list === list)
          .map(({ title }) => title),
      };
    };
    return { list, plan, change, see, id };
  };
  const pie = "01kdays0000000000000000005";

  it("leaves the list alone until it is used, then is one save", async () => {
    const { list, plan, change, see, id } = await farmPlan();
    const { todos } = (await read(week.maya)).now;
    await change({ name: "addTodo", args: [list, " A  pie ", pie] });
    await change({ name: "deleteTodo", args: [id("Eggs")] });
    await change({
      name: "editTodo",
      args: [id("Peaches"), { title: "Plums", note: "Two" }],
    });
    await change({ name: "moveTodo", args: [pie, "top"] });
    expect((await read(week.maya)).now.todos).toEqual(todos);
    expect((await see()).titles).toEqual(["A pie", "Sweet corn", "Plums"]);

    const saves = (await read(week.maya)).timeline.saves.length;
    expect(await takePlan(week.maya, plan, [pie, id("Peaches")])).toBe(
      `/list/${list}`,
    );
    const { timeline, now } = await read(week.maya);
    expect(now.plans.map(({ id }) => id)).not.toContain(plan);
    expect((await see()).titles).toEqual([
      "A pie",
      "Sweet corn",
      "Plums",
      "Eggs",
    ]);
    expect(timeline.saves).toHaveLength(saves + 1);
    expect(planCameFrom(timeline, plan)).toBe(`list/${list}`);
    const said = todoHistory(timeline, [list]);
    expect(said.words(timeline.saves.at(-1)!)).toMatch(
      /^used “What if”: .*added “A pie”/,
    );
  });

  it("follows the list, and lets go of what it has already", async () => {
    const { change, see, id, plan } = await farmPlan();
    await change({ name: "setDone", args: [id("Eggs"), true] });
    await change({
      name: "editTodo",
      args: [id("Sweet corn"), { title: "Corn on the cob", note: "" }],
    });
    await setDone(week.maya, id("Eggs"), true);
    await editTodo(week.maya, id("Sweet corn"), {
      title: "Sweet corn",
      note: "Six",
    });
    const { lines } = await see();
    expect(lines).toEqual([
      {
        id: id("Sweet corn"),
        before: expect.objectContaining({ title: "Sweet corn", note: "Six" }),
        after: expect.objectContaining({
          title: "Corn on the cob",
          note: "Six",
        }),
      },
    ]);
    await change({ name: "leaveTodo", args: [id("Sweet corn")] });
    expect((await see()).lines).toEqual([]);
    await expect(takePlan(week.maya, plan, [id("Eggs")])).rejects.toThrow(
      "already",
    );
    expect((await see()).found).toBeDefined();
  });

  it("goes with the lists to the other copy", async () => {
    const { plan, change, id } = await farmPlan();
    await change({ name: "deleteTodo", args: [id("Eggs")] });
    await sync(week.maya);
    await sync(week.leo);
    const { now } = await read(week.leo);
    expect(now.plans.find((one) => one.id === plan)).toMatchObject({
      todos: { [id("Eggs")]: { gone: true } },
    });
  });
});

describe("keeping the copies in step", () => {
  it("holds a change while offline, then sends it", async () => {
    const { now } = await listed(week.leo, "Around the house");
    const tap = now.todos.find(
      ({ title }) => title === "Fix the dripping tap",
    )!;
    await sync(week.maya);
    await sync(week.leo);
    await setCopyOffline(week.leo, true);
    await setDone(week.leo, tap.id, true);
    expect(await sync(week.leo)).toMatchObject({ offline: true, unsent: 1 });

    await setCopyOffline(week.leo, false);
    expect(await sync(week.leo)).toMatchObject({ state: "synced", unsent: 0 });
    await sync(week.maya);
    const there = (await read(week.maya)).now.todos;
    expect(there.find(({ id }) => id === tap.id)?.done).toBe(true);
  });

  it("asks about what both changed, and does as it is told", async () => {
    const buttons = (at: TodoPlace) =>
      createTodoActions({ place: async () => at, revalidate: () => {} });
    const { now } = await read(week.maya);
    const eggs = now.todos.find(({ title }) => title === "Eggs")!;
    const edit = (title: string) => ({ title, note: "" });
    await buttons(week.maya).editTodo(eggs.id, edit("Eggs, a dozen"));
    await buttons(week.leo).editTodo(eggs.id, edit("Eggs, two dozen"));
    expect(await sync(week.maya)).toMatchObject({ state: "synced" });

    const asked = await sync(week.leo);
    expect(asked).toMatchObject({ state: "clash", unsent: 1 });
    const [{ path, fields }] = asked.clashes;
    expect(fields).toMatchObject([
      { field: "title", ours: "Eggs, two dozen", theirs: "Eggs, a dozen" },
    ]);
    const settled = await sync(week.leo, {
      choices: { [path]: { title: "theirs" } },
    });
    expect(settled).toMatchObject({ state: "synced", unsent: 0 });
    await sync(week.maya);
    for (const place of [week.maya, week.leo]) {
      const { todos } = (await read(place)).now;
      expect(todos.find(({ id }) => id === eggs.id)?.title).toBe(
        "Eggs, a dozen",
      );
    }
  });

  it("answers only its own page, and only what it understands", async () => {
    expect(await sync(week.leo, {}, "cross-site")).toMatchObject({
      status: 403,
    });
    expect(await sync(week.leo, { choices: "ours" })).toMatchObject({
      status: 400,
    });
  });
});
