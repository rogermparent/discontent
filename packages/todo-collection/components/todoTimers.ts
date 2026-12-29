import { startTimer } from "@discontent/timers/client/store";
import { shortLength } from "@discontent/timers/components/LengthFields";
import type { NextTimer } from "@discontent/timers/components/TimerTray";
import type { Timer } from "@discontent/timers/timer";
import { timersOf, type TodoTimer } from "../controller/attached";
import type { Todo } from "../controller/types";

type Timed = Pick<Todo, "title" | "list" | "minutes" | "timers"> & {
  id: string;
};

/** What one of a todo's timers is called, and where its alert leads. */
export const timerOf = (
  { id, title, list }: Timed,
  timer?: Pick<TodoTimer, "id" | "name">,
) => ({
  id: timer?.id ? `${id}-${timer.id}` : id,
  label: timer?.name ? `${timer.name} (${title})` : title,
  url: `/list/${list}`,
});

/** The todo a timer is about: its own id has no dash. */
export const todoIdOf = (timer: string) => timer.split("-")[0];

export const start = (todo: Timed, timer: TodoTimer) =>
  startTimer(timerOf(todo, timer), timer.minutes * 60);

/**
 * The one of a todo's timers its row is about: the one that runs or rings, or
 * else the one that is next, or the last one that rang.
 */
export function rowTimer(
  todo: Timed,
  running: readonly Timer[],
): { timer?: Timer; next?: TodoTimer } {
  const own = timersOf(todo).map((one) => ({
    one,
    timer: running.find(({ id }) => id === timerOf(todo, one).id),
  }));
  /* One it was started with, before its length was changed or taken off. */
  const lone = running.find(({ id }) => id === todo.id);
  const active =
    own.find(({ timer }) => timer && !timer.heard)?.timer ??
    (lone && !lone.heard ? lone : undefined);
  if (active) return { timer: active };
  const last = own.findLastIndex(({ timer }) => timer);
  if (last < 0) return lone ? { timer: lone } : { next: own[0]?.one };
  return last + 1 < own.length
    ? { next: own[last + 1].one }
    : { timer: own[last].timer };
}

/** What a todo has to time after the timer that rang, if anything. */
export function timerAfter(
  todo: Timed | undefined,
  rang: string,
): NextTimer | undefined {
  if (!todo) return undefined;
  const own = timersOf(todo);
  const next =
    own[own.findIndex((one) => timerOf(todo, one).id === rang) + 1 || Infinity];
  return (
    next && {
      words: `Start ${next.name || todo.title}, ${shortLength(next.minutes)}`,
      start: () => start(todo, next),
    }
  );
}
