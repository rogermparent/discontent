/**
 * When a todo's deadline rings. A deadline is a time on the wall and has no
 * time zone, so whether it has come depends on where the phone is. Pure.
 */
import { timeOf, type Stamp } from "./dates";
import type { Now, Todo, WithId } from "./types";

/** What a phone is told of a todo that is due. */
export interface DueNews {
  id: string;
  title: string;
  /** The name of its list. */
  list: string;
  url: string;
  deadline: Stamp;
  /** It comes round again, and "Done" is for this once. */
  repeat?: true;
  /** One of several at the same moment, and the first one rings. */
  quiet?: true;
}

const clocks = new Map<string, Intl.DateTimeFormat>();

/** What a clock on the wall says somewhere: "2026-12-31T17:00". */
export function wallClock(at: number, zone: string): Stamp {
  let clock = clocks.get(zone);
  if (!clock) {
    /* Sweden writes it this way round. */
    clock = new Intl.DateTimeFormat("sv-SE", {
      timeZone: zone,
      dateStyle: "short",
      timeStyle: "short",
    });
    clocks.set(zone, clock);
  }
  return clock.format(at).replace(" ", "T");
}

/**
 * What became due after one time on the wall and by another, the first first.
 * What was typed after its time had come isn't in there: whoever typed it knows.
 */
export function dueBetween(
  { todos, lists }: Pick<Now, "todos" | "lists">,
  after: Stamp,
  until: Stamp,
  /** When one with no time on it is due. */
  dayAt: string,
): DueNews[] {
  const dueAt = ({ deadline = "" }: Todo) =>
    timeOf(deadline) ? deadline : `${deadline}T${dayAt}`;
  const names = new Map(lists.map(({ id, name }) => [id, name]));
  return todos
    .filter((todo): todo is WithId<Todo> & { deadline: Stamp } => {
      if (todo.done || !todo.deadline || !names.has(todo.list)) return false;
      const at = dueAt(todo);
      return at > after && at <= until;
    })
    .sort((a, b) => dueAt(a).localeCompare(dueAt(b)))
    .map(({ id, title, list, deadline, repeat }, index) => ({
      id,
      title,
      list: names.get(list)!,
      url: `/list/${list}`,
      deadline,
      ...(repeat ? { repeat: true as const } : {}),
      ...(index > 0 ? { quiet: true as const } : {}),
    }));
}
