"use client";

import { startTimer } from "@discontent/timers/client/store";
import type { Timer } from "@discontent/timers/timer";
import type { Now, Template, Todo, TodoButtons } from "../controller/types";
import type { useButtons } from "./useButtons";
import { newTodoId } from "./waiting";

/** What a todo's timer is called, and where its alert leads. */
export const timerOf = ({
  id,
  title,
  list,
}: Pick<Todo, "title" | "list"> & { id: string }) => ({
  id,
  label: title,
  url: `/list/${list}`,
});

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
  const { title, list } = template;
  const { id, label, url } = timerOf({ id: "", title, list });
  const todo = todoOf(now, template)?.id ?? id;
  return timers.find((timer) =>
    todo ? timer.id === todo : timer.label === label && timer.url === url,
  );
}

/**
 * Start a template: its todo is on its list and not done, and its timer runs.
 * The same todo each time, so its history is every time it was ever done.
 */
export function useTemplates(
  now: Now,
  { press }: ReturnType<typeof useButtons>,
  buttons: TodoButtons,
  /** Shows it at once, on a page that has the list. */
  sooner: (
    change:
      | { id: string; done: boolean }
      | { add: { id: string; title: string; list: string; minutes?: number } },
  ) => void = () => {},
) {
  return (template: Template) => {
    const { title, list, minutes } = template;
    const there = todoOf(now, template);
    const id = there?.id ?? newTodoId();
    if (minutes) startTimer(timerOf({ id, title, list }), minutes * 60);
    if (!there) {
      press(
        () => {
          sooner({ add: { id, title, list, minutes } });
          return buttons.addTodo(list, title, id, minutes);
        },
        undefined,
        {
          later: {
            name: "addTodo",
            args: minutes ? [list, title, id, minutes] : [list, title, id],
          },
        },
      );
    } else if (there.done) {
      press(
        () => {
          sooner({ id, done: false });
          return buttons.setDone(id, false);
        },
        undefined,
        { later: { name: "setDone", args: [id, false] } },
      );
    }
  };
}
