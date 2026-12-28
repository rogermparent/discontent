/**
 * The agenda, as in org mode: what has a date, of every list, on the day it
 * matters. What was to be started and isn't done stays on today. Pure.
 */
import { addDays, dayOf, dayWords, nearWords, timeOf } from "./dates";
import type { Todo, WithId } from "./types";

export interface AgendaDay {
  key: string;
  heading: string;
  todos: WithId<Todo>[];
}

/** Today, and the six days after it. */
const DAYS = 7;

/** Where on the agenda one goes: the first day that it is about. */
function placeOf(
  { scheduled, deadline }: Todo,
  today: string,
): { key: string; at: string } | undefined {
  if (!scheduled && !deadline) return undefined;
  if (deadline && dayOf(deadline) < today) return { key: "late", at: deadline };
  /* Both, at the end: a day with no time sorts before its times otherwise. */
  const first = [scheduled, deadline]
    .filter((stamp) => stamp !== undefined)
    .sort((a, b) => (dayOf(a) < dayOf(b) ? -1 : 1))[0];
  if (dayOf(first) < today) return { key: today, at: today };
  return {
    key: dayOf(first) < addDays(today, DAYS) ? dayOf(first) : "later",
    at: first,
  };
}

const order = (at: string) => `${dayOf(at)} ${timeOf(at) || "99:99"}`;
/* As org has it: no priority is as good as B. */
const rank = ({ priority = "B" }: Todo) => priority;

export function agendaOf(
  todos: readonly WithId<Todo>[],
  today: string,
  /** Also those with no date, at the end. */
  { undated = false }: { undated?: boolean } = {},
): AgendaDay[] {
  const days = new Map<string, { todo: WithId<Todo>; at: string }[]>();
  for (const todo of todos) {
    if (todo.done) continue;
    const place = placeOf(todo, today);
    if (!place && !undated) continue;
    const { key, at } = place ?? { key: "none", at: "" };
    days.set(key, [...(days.get(key) ?? []), { todo, at }]);
  }
  const keys = [
    "late",
    ...Array.from({ length: DAYS }, (_, day) => addDays(today, day)),
    "later",
    "none",
  ];
  const headings: Record<string, string> = {
    late: "Overdue",
    later: "Later",
    none: "No date",
  };
  return keys.flatMap((key) => {
    const found = days.get(key);
    if (!found) return [];
    const near = headings[key] ?? nearWords(key, today);
    return [
      {
        key,
        heading:
          key in headings
            ? near
            : near === dayWords(key).slice(0, 3)
              ? dayWords(key)
              : `${near}, ${dayWords(key)}`,
        todos: found
          .sort(
            (a, b) =>
              order(a.at).localeCompare(order(b.at)) ||
              rank(a.todo).localeCompare(rank(b.todo)) ||
              a.todo.position - b.todo.position,
          )
          .map(({ todo }) => todo),
      },
    ];
  });
}

/** "1 overdue, 2 today, 3 this week", for the way in. */
export function agendaWords(
  todos: readonly WithId<Todo>[],
  today: string,
): string {
  const days = agendaOf(todos, today);
  const count = (which: (key: string) => boolean) =>
    days
      .filter(({ key }) => which(key))
      .reduce((sum, day) => sum + day.todos.length, 0);
  const late = count((key) => key === "late");
  const now = count((key) => key === today);
  const soon = count((key) => key > today && key < "a");
  return (
    [
      late && `${late} overdue`,
      now && `${now} today`,
      soon && `${soon} in the next days`,
    ]
      .filter(Boolean)
      .join(", ") || "Nothing due this week"
  );
}
