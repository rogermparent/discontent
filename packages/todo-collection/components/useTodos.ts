"use client";

import { useMemo, useOptimistic, useState } from "react";
import { dropTimersOf } from "@discontent/timers/client/store";
import { dueAgain, tagsOf, type Attaching } from "../controller/attached";
import { applyChanges, type TodoChange } from "../controller/changes";
import { dayHere, stampWords } from "../controller/dates";
import type { TodoData } from "../controller/read";
import type { TodoButtons, TodoOutcome } from "../controller/types";
import { timerAfter, todoIdOf } from "./todoTimers";
import { useAlertsShown } from "./useAlertsShown";
import { useButtons } from "./useButtons";
import { useSync } from "./useSync";
import { useToday } from "./useToday";
import { newTodoId } from "./waiting";

/**
 * The lists as a page has them, and what a person does to a todo on any of
 * them: it shows at once, and waits on the device where the app is out of
 * reach.
 */
export function useTodos(
  { now: read, copy }: Pick<TodoData, "now" | "copy">,
  buttons: TodoButtons,
  /** The device kept this page, and the app is out of reach (`KeptScreen`). */
  kept?: boolean,
) {
  const sync = useSync(copy, { kept });
  const { changes } = sync;
  const now = useMemo(() => applyChanges(read, changes), [read, changes]);
  const act = useButtons(sync);
  const [current, sooner] = useOptimistic(now, (before, change: TodoChange) =>
    applyChanges(before, [change]),
  );
  useAlertsShown(now.todos);
  const today = useToday();
  const [said, say] = useState("");

  const make = (change: TodoChange, then?: () => void, failed?: () => void) =>
    act.press(
      () => {
        sooner(change);
        const run = buttons[change.name] as (
          ...args: TodoChange["args"]
        ) => Promise<TodoOutcome>;
        return run(...change.args);
      },
      then,
      { failed, later: change },
    );

  const add = (
    list: string,
    title: string,
    attached: Attaching = {},
    failed?: () => void,
  ) => {
    say("");
    const id = newTodoId();
    const more = Object.keys(attached).length > 0;
    make(
      {
        name: "addTodo",
        args: more ? [list, title, id, attached] : [list, title, id],
      },
      undefined,
      failed,
    );
  };

  const tick = (id: string, done: boolean) => {
    const todo = current.todos.find((one) => one.id === id);
    dropTimersOf(id);
    say("");
    const was = done && todo && dueAgain(todo);
    if (!was) {
      make({ name: "setDone", args: [id, done] });
      return;
    }
    const change = {
      name: "doneFor",
      args: [id, was, dayHere()],
    } satisfies TodoChange;
    make(change);
    /* It stays on its list, so the page says that it did count. */
    const next = applyChanges(current, [change]).todos.find(
      (one) => one.id === id,
    )!;
    say(
      `“${todo.title}” is done. Next: ${stampWords(dueAgain(next)!, dayHere())}.`,
    );
  };

  return {
    sync,
    act,
    now,
    /** With what was just pressed. */
    current,
    today,
    /** Every tag in use. */
    tags: useMemo(() => tagsOf(now.todos), [now]),
    /** What just happened that the lists don't show by themselves. */
    said,
    make,
    add,
    tick,
    /** For the page's `TimerTray`. */
    timers: {
      then: (timer: string) =>
        timerAfter(
          current.todos.find(({ id }) => id === todoIdOf(timer)),
          timer,
        ),
      onDone: (timer: string) => {
        const id = todoIdOf(timer);
        const todo = now.todos.find((one) => one.id === id);
        if (todo && !todo.done) tick(id, true);
        else dropTimersOf(id);
      },
    },
  };
}

export type Todos = ReturnType<typeof useTodos>;
