/**
 * What a todo can carry besides its words, after org mode: timers, a day to
 * start it and a deadline, how it comes round again, tags and a priority. Each
 * is a field of its own, left out where there is none, so a todo with nothing
 * attached is the few words it always was. Pure, and safe in the browser.
 */
import type { Repeat, Stamp } from "./dates";
import { nextDates } from "./dates";
import type { Todo } from "./types";

/** One of a todo's timers: the washer of the laundry. */
export interface TodoTimer {
  /** Which one it is, whatever it is called; "" for the todo's first. */
  id: string;
  name: string;
  minutes: number;
}

export const PRIORITIES = ["A", "B", "C"] as const;
export type Priority = (typeof PRIORITIES)[number];

export interface Attached {
  note?: string;
  /** Its only timer, where that needs no name. */
  minutes?: number;
  /** Its timers, in the order they run, where there are more or one is named. */
  timers?: TodoTimer[];
  tags?: string[];
  priority?: Priority;
  /** The day to start it. It is on the agenda from then on. */
  scheduled?: Stamp;
  deadline?: Stamp;
  repeat?: Repeat;
  /** The day one that repeats was last done. */
  lastDone?: string;
}

/** Some of it, as a change says it: what is left out stays, and empty goes. */
export type Attaching = Omit<Attached, "priority"> & {
  priority?: Priority | "";
};

const EMPTY: Required<Attaching> = {
  note: "",
  minutes: 0,
  timers: [],
  tags: [],
  priority: "",
  scheduled: "",
  deadline: "",
  repeat: "",
  lastDone: "",
};
export const ATTACHED = Object.keys(EMPTY) as (keyof Attached)[];

const isEmpty = (value: unknown) =>
  !value || (Array.isArray(value) && value.length === 0);

/** Without what is empty; one with no date has nothing to repeat from. */
export function tidy<T extends Attaching>(
  thing: T,
): Omit<T, keyof Attached> & Attached {
  const dated = thing.deadline || thing.scheduled;
  return Object.fromEntries(
    Object.entries(thing).filter(
      ([field, value]) =>
        !(field in EMPTY) || (!isEmpty(value) && (dated || field !== "repeat")),
    ),
  ) as Omit<T, keyof Attached> & Attached;
}

/** A thing with some of it changed. */
export function withAttached<T extends Attached>(
  thing: T,
  change: Attaching & Partial<Omit<T, keyof Attached>>,
): T {
  const said = Object.entries(change).filter(
    ([, value]) => value !== undefined,
  );
  return tidy({ ...thing, ...Object.fromEntries(said) }) as unknown as T;
}

/** Whether two values of a field are the same, none and empty being so too. */
export const sameValue = (a: unknown, b: unknown) =>
  (isEmpty(a) && isEmpty(b)) || JSON.stringify(a) === JSON.stringify(b);

/** What has to be said to make one the other: only the fields that differ. */
export function attachedDiffers(before: Attached, after: Attached): Attaching {
  return Object.fromEntries(
    ATTACHED.filter((field) => !sameValue(before[field], after[field])).map(
      (field) => [field, after[field] ?? EMPTY[field]],
    ),
  );
}

export const timersOf = ({
  minutes,
  timers,
}: Pick<Attached, "minutes" | "timers">): TodoTimer[] =>
  timers ?? (minutes ? [{ id: "", name: "", minutes }] : []);

/** How a list of timers is kept: a lone one without a name is a length. */
export function keptTimers(
  timers: readonly TodoTimer[],
): Required<Pick<Attached, "minutes" | "timers">> {
  const own = timers.filter(({ minutes }) => minutes > 0);
  return own.length === 1 && !own[0].name && !own[0].id
    ? { minutes: own[0].minutes, timers: [] }
    : { minutes: 0, timers: own };
}

/** When one that repeats has to be done. Undefined for one that doesn't. */
export const dueAgain = (todo: Attached): Stamp | undefined =>
  todo.repeat ? (todo.deadline ?? todo.scheduled) : undefined;

/**
 * One that repeats, once it is done: still to do, and at its next date. `was`
 * is the date it was done for, so saying it twice does it once.
 */
export function doneAgain<T extends Todo>(todo: T, was: Stamp, on: string): T {
  const dates = dueAgain(todo) === was ? nextDates(todo, on) : undefined;
  return dates ? { ...todo, ...dates, done: false, lastDone: on } : todo;
}

/** Due later, if it is still due when it `was`. */
export const putOff = <T extends Attached>(
  todo: T,
  was: Stamp,
  to: Stamp,
): T => (todo.deadline === was ? { ...todo, deadline: to } : todo);

/** A tag as it is kept, however it was typed: "#Home " is "home". */
export const tagOf = (text: string) =>
  text
    .trim()
    .replace(/^[#:]+|:+$/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}_@%-]+/gu, "-")
    .replace(/^-+|-+$/g, "");

/** Every tag there is, the most used first. */
export function tagsOf(todos: readonly Pick<Attached, "tags">[]): string[] {
  const count = new Map<string, number>();
  for (const { tags = [] } of todos) {
    for (const tag of tags) count.set(tag, (count.get(tag) ?? 0) + 1);
  }
  return [...count]
    .sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1))
    .map(([tag]) => tag);
}
