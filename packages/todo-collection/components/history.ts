/**
 * The todo lists' history as a page shows it: what each save did, in words,
 * and what was on the lists right after it. Pure.
 */
import {
  focusLines,
  recordsAtSave,
  timelineLines,
  type RecordVersions,
  type Timeline,
  type TimelineLines,
  type TimelineSave,
} from "@discontent/cms/git/timelineView";
import { durationWords } from "@discontent/timers/time";
import {
  attachedDiffers,
  sameValue,
  timersOf,
  type Attached,
} from "../controller/attached";
import { repeatWords, stampWords } from "../controller/dates";
import type { Plan, Todo, TodoList, WithId } from "../controller/types";

/** One thing a save did to one todo or list. */
export interface TodoChange {
  key: string;
  before?: Todo;
  after?: Todo;
}

export interface TodoHistory {
  /** The saves that touched these lists, on the lines they were on. */
  lines: TimelineLines;
  /** What was on these lists right after a save, in order. */
  todosAt(save: string): WithId<Todo>[];
  /** "ticked “Buy firewood”", without who. */
  words(save: TimelineSave): string;
  /** A todo's own saves, newest first, and what each did to it. */
  lifeOf(todo: string): { save: TimelineSave; words: string; after?: Todo }[];
  /** Who ticked it, as it was right after a save. */
  tickedBy(todo: string, save: string): string | undefined;
}

const TODO = "todo/";
const LIST = "list/";
const PLAN = "plan/";

export function todoHistory(
  timeline: Timeline,
  lists: readonly string[],
): TodoHistory {
  const at = recordsAtSave(timeline);
  const scope = new Set(lists);
  const record = <T>(version: string | null | undefined) =>
    version ? (timeline.versions[version] as T | undefined) : undefined;
  const before = (save: TimelineSave): RecordVersions =>
    at(save.parents[0] ?? "");

  const inScope = (save: TimelineSave) => {
    const old = before(save);
    return save.changes.filter(([key, version]) =>
      key.startsWith(TODO)
        ? [record<Todo>(version), record<Todo>(old.get(key))].some(
            (todo) => todo && scope.has(todo.list),
          )
        : key.startsWith(LIST) && scope.has(key.slice(LIST.length)),
    );
  };
  const all = timelineLines(timeline);
  const lines = focusLines(all, (save) => inScope(save).length > 0);

  /* Who ticked each version, and what was there before, oldest first. */
  const tickers = new Map<string, string>();
  const seen = new Set<string>();
  const returned = new Set<string>();
  for (const { save } of all.points) {
    const old = before(save);
    for (const [key, version] of save.changes) {
      if (!version) continue;
      if (!old.has(key) && seen.has(key)) returned.add(`${save.id} ${key}`);
      seen.add(key);
      if (!record<Todo>(version)?.done) continue;
      const from = [old, ...save.parents.slice(1).map((id) => at(id))]
        .map((records) => records.get(key))
        .find((one) => record<Todo>(one)?.done);
      const by = from ? tickers.get(`${key} ${from}`) : save.by;
      if (!tickers.has(`${key} ${version}`)) {
        tickers.set(`${key} ${version}`, by ?? save.by);
      }
    }
  }

  const changeWords = (
    save: TimelineSave,
    [key, version]: TimelineSave["changes"][number],
  ): string => {
    const old = before(save).get(key);
    const back = returned.has(`${save.id} ${key}`);
    return key.startsWith(TODO)
      ? todoWords(record(old), record(version), back)
      : listWords(record(old), record(version), back);
  };

  /** A save that did a lot at once, as a list from another app does. */
  const manyWords = (
    save: TimelineSave,
    changes: TimelineSave["changes"],
  ): string => {
    const old = before(save);
    const lists = changes
      .filter(([key]) => key.startsWith(LIST))
      .map((change) => changeWords(save, change));
    const todos = changes.filter(([key]) => key.startsWith(TODO));
    const added = todos.filter(([key, now]) => now && !old.has(key)).length;
    const deleted = todos.filter(([, now]) => !now).length;
    const others = todos.length - added - deleted;
    return [
      ...lists,
      added > 0 && `added ${many(added)}`,
      others > 0 && `changed ${many(others)}`,
      deleted > 0 && `took ${many(deleted)} off`,
    ]
      .filter(Boolean)
      .join(", ");
  };

  const words = (save: TimelineSave): string => {
    if (save.parents.length > 1) {
      const place = lines.points.findIndex((one) => one.save.id === save.id);
      const branch = lines.branches.find(({ to }) => to === place);
      const count = branch ? place - branch.from - 1 : 0;
      return `Both copies joined: ${count} changes`;
    }
    const changes = inScope(save);
    const did =
      changes.length > 2
        ? manyWords(save, changes)
        : changes.map((change) => changeWords(save, change)).join(", ");
    /* A plan goes in the save that used it. */
    const used = save.changes.find(
      ([key, version]) => key.startsWith(PLAN) && !version,
    );
    const plan = used && record<Plan>(before(save).get(used[0]));
    return plan ? `used ${quoted(plan.name)}: ${did}` : did;
  };

  return {
    lines,
    words,
    todosAt: (save) =>
      [...at(save)]
        .flatMap(([key, version]) => {
          const todo = key.startsWith(TODO) && record<Todo>(version);
          return todo && scope.has(todo.list)
            ? [{ ...todo, id: key.slice(TODO.length) }]
            : [];
        })
        .sort((a, b) => a.position - b.position || (a.id < b.id ? -1 : 1)),
    lifeOf: (todo) =>
      lines.points
        .flatMap(({ save }) => {
          if (save.parents.length > 1) return [];
          const change = save.changes.find(([key]) => key === TODO + todo);
          return change
            ? [
                {
                  save,
                  words: changeWords(save, change),
                  after: record<Todo>(change[1]),
                },
              ]
            : [];
        })
        .reverse(),
    tickedBy: (todo, save) =>
      tickers.get(`${TODO}${todo} ${at(save).get(TODO + todo)}`),
  };
}

const quoted = (text: string) => `“${text}”`;
const many = (count: number) => `${count} ${count === 1 ? "todo" : "todos"}`;

function todoWords(before?: Todo, after?: Todo, back = false): string {
  if (!after) return before ? `deleted ${quoted(before.title)}` : "deleted it";
  if (!before) {
    return back
      ? `put ${quoted(after.title)} back`
      : `added ${quoted(after.title)}`;
  }
  const name = quoted(before.title);
  if (after.lastDone && before.lastDone !== after.lastDone && !after.done) {
    const next = after.deadline ?? after.scheduled;
    return `did ${name}${next ? `, next ${stampWords(next)}` : ""}`;
  }
  const said: string[] = [];
  if (before.done !== after.done) {
    said.push(`${after.done ? "ticked" : "unticked"} ${name}`);
  }
  if (before.title !== after.title) {
    said.push(`renamed ${name} to ${quoted(after.title)}`);
  }
  said.push(...attachedWords(before, after, name));
  if (before.position !== after.position) said.push(`moved ${name}`);
  return said.join(", ") || `saved ${name}`;
}

/** What changed of what is attached to a todo, a few words each. */
function attachedWords(before: Todo, after: Todo, name: string): string[] {
  const said = attachedDiffers(before, after);
  const words: string[] = [];
  const date = (field: "scheduled" | "deadline", what: string) => {
    if (said[field] === undefined) return;
    words.push(
      said[field]
        ? `set the ${what} of ${name} to ${stampWords(said[field])}`
        : `took the ${what} off ${name}`,
    );
  };
  if (said.note !== undefined) {
    words.push(
      said.note
        ? `noted on ${name}: ${said.note}`
        : `took the note off ${name}`,
    );
  }
  if (said.minutes !== undefined || said.timers !== undefined) {
    const timers = timersOf(after);
    words.push(
      timers.length > 0
        ? `set the ${timers.length > 1 ? "timers" : "timer"} of ${name} to ${timerWords(timers)}`
        : `took the timer off ${name}`,
    );
  }
  date("scheduled", "day");
  date("deadline", "deadline");
  if (said.repeat !== undefined) {
    words.push(
      said.repeat
        ? `had ${name} repeat ${repeatWords(said.repeat)}`
        : `stopped ${name} repeating`,
    );
  }
  if (said.tags) {
    const [was, now] = [before.tags ?? [], after.tags ?? []];
    const added = now.filter((tag) => !was.includes(tag));
    const gone = was.filter((tag) => !now.includes(tag));
    if (added.length > 0) words.push(`tagged ${name} ${tagWords(added)}`);
    if (gone.length > 0) words.push(`took ${tagWords(gone)} off ${name}`);
  }
  if (said.priority !== undefined) {
    words.push(
      said.priority
        ? `gave ${name} priority ${said.priority}`
        : `took the priority off ${name}`,
    );
  }
  return words;
}

export const tagWords = (tags: readonly string[]) =>
  tags.map((tag) => `#${tag}`).join(" ");

/** "Washer 1 hour 15 minutes, Dryer 55 minutes". */
export const timerWords = (timers: ReturnType<typeof timersOf>) =>
  timers
    .map(({ name, minutes }) =>
      [name, durationWords(minutes * 60)].filter(Boolean).join(" "),
    )
    .join(", ");

const SEEN = [
  "note",
  "minutes",
  "timers",
  "tags",
  "priority",
  "scheduled",
  "deadline",
  "repeat",
] as const satisfies (keyof Attached)[];

function listWords(before?: TodoList, after?: TodoList, back = false): string {
  if (!after) return `deleted the list ${quoted(before?.name ?? "")}`;
  if (!before) {
    return `${back ? "brought back" : "started"} the list ${quoted(after.name)}`;
  }
  return `renamed the list to ${quoted(after.name)}`;
}

/** Whether putting one back would change nothing a person sees. */
export function sameTodo(a?: Todo, b?: Todo): boolean {
  return (
    !!a &&
    !!b &&
    a.title === b.title &&
    a.done === b.done &&
    SEEN.every((field) => sameValue(a[field], b[field]))
  );
}

/** Where a plan that is gone was started, for whoever still has it open. */
export function planCameFrom(
  timeline: Timeline,
  id: string,
): string | undefined {
  for (const { changes } of [...timeline.saves].reverse()) {
    const version = changes.find(([key]) => key === PLAN + id)?.[1];
    if (version) return (timeline.versions[version] as unknown as Plan)?.of;
  }
  return undefined;
}

/** Lists that were deleted, newest first, and a save each was still there at. */
export function deletedLists(
  timeline: Timeline,
  now: readonly { id: string }[],
): { id: string; name: string; save: string }[] {
  const at = recordsAtSave(timeline);
  const here = new Set(now.map(({ id }) => id));
  const found = new Map<string, { id: string; name: string; save: string }>();
  for (const save of [...timeline.saves].reverse()) {
    for (const [key, version] of save.changes) {
      const id = key.slice(LIST.length);
      if (version || !key.startsWith(LIST) || here.has(id) || found.has(id)) {
        continue;
      }
      const parent = save.parents[0];
      const last = at(parent).get(key);
      const list = last && (timeline.versions[last] as unknown as TodoList);
      if (list) found.set(id, { id, name: list.name, save: parent });
    }
  }
  return [...found.values()];
}
