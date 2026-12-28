"use client";

import type { Timer } from "@discontent/timers/timer";
import { tidy, timersOf } from "../controller/attached";
import type { TodoChange } from "../controller/changes";
import type { Now, Template } from "../controller/types";
import { start, timerOf } from "./todoTimers";
import { newTodoId } from "./waiting";

/** The todo a template is about, if its list has it already, done or not. */
export function todoOf(
  { todos }: Pick<Now, "todos">,
  { title, list }: Template,
) {
  const same = title.toLowerCase();
  const all = todos.filter(
    (todo) => todo.list === list && todo.title.toLowerCase() === same,
  );
  return all.find(({ done }) => !done) ?? all.at(-1);
}

/** Its timer, also in the moment before its todo is on the list. */
export function timerOfTemplate(
  timers: readonly Timer[],
  now: Pick<Now, "todos">,
  template: Template,
) {
  const todo = todoOf(now, template);
  const own = [undefined, ...timersOf(template)].map((one) =>
    timerOf({ ...template, id: todo?.id ?? "" }, one),
  );
  const found = timers.filter((timer) =>
    own.some(({ id, label, url }) =>
      todo ? timer.id === id : timer.label === label && timer.url === url,
    ),
  );
  return found.find(({ heard }) => !heard) ?? found.at(-1);
}

/**
 * Start a template: its todo is on its list and not done, and its first timer
 * runs. The same todo each time, so its history is every time it was ever done.
 */
export function useTemplates(now: Now, make: (change: TodoChange) => void) {
  return (template: Template) => {
    const { title, list, minutes, timers, tags, priority } = template;
    const there = todoOf(now, template);
    const id = there?.id ?? newTodoId();
    const attached = tidy({ minutes, timers, tags, priority });
    const [first] = timersOf(template);
    if (first) start({ id, title, list }, first);
    if (!there) {
      make({
        name: "addTodo",
        args:
          Object.keys(attached).length > 0
            ? [list, title, id, attached]
            : [list, title, id],
      });
    } else if (there.done) {
      make({ name: "setDone", args: [id, false] });
    }
  };
}
