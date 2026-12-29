/**
 * Changes made on a device that can't reach the lists. Each waits there, shows
 * on its lists at once, and is sent in order once they answer. Every one of
 * them says what it should be and not what to do to it, so sending one twice
 * does no harm. Pure, and safe in the browser.
 */
import {
  doneAgain,
  putOff,
  tidy,
  withAttached,
  type Attaching,
} from "./attached";
import type { Now, Todo, TodoEdit, WithId } from "./types";

export type TodoChange =
  | {
      name: "addTodo";
      args: [list: string, title: string, id: string, attached?: Attaching];
    }
  | { name: "setDone"; args: [todo: string, done: boolean] }
  /** One that repeats is done for the date it `was` due, on a day. */
  | { name: "doneFor"; args: [todo: string, was: string, on: string] }
  /** Its deadline is another one, unless it isn't the one it `was` any more. */
  | { name: "postpone"; args: [todo: string, was: string, to: string] }
  | { name: "editTodo"; args: [todo: string, edit: TodoEdit] }
  | { name: "deleteTodo"; args: [todo: string] };

export type WaitingChange = TodoChange & {
  id: string;
  /** When it was made. */
  at: number;
  /** The lists have it; it shows until the page has them again. */
  sent?: true;
};

/** The lists as they will be once every change has been sent. */
export function applyChanges(now: Now, changes: readonly TodoChange[]): Now {
  if (changes.length === 0) return now;
  const patch = (id: string, change: (todo: WithId<Todo>) => WithId<Todo>) => {
    todos = todos.map((todo) => (todo.id === id ? change(todo) : todo));
  };
  let todos = now.todos;
  for (const change of changes) {
    if (change.name === "addTodo") {
      const [list, title, id, said] = change.args;
      if (todos.some((todo) => todo.id === id)) continue;
      const position = Math.max(0, ...todos.map((todo) => todo.position)) + 1;
      /* One that waited since before there was more than a length. */
      const attached = typeof said === "number" ? { minutes: said } : said;
      todos = [
        ...todos,
        tidy({ id, title, list, done: false, position, ...attached }),
      ];
    } else if (change.name === "setDone") {
      const [id, done] = change.args;
      patch(id, (todo) => ({ ...todo, done }));
    } else if (change.name === "doneFor") {
      const [id, was, on] = change.args;
      patch(id, (todo) => doneAgain(todo, was, on));
    } else if (change.name === "postpone") {
      const [id, was, to] = change.args;
      patch(id, (todo) => putOff(todo, was, to));
    } else if (change.name === "editTodo") {
      const [id, edit] = change.args;
      patch(id, (todo) =>
        withAttached(todo, {
          ...edit,
          title: edit.title.trim(),
          note: edit.note.trim(),
        }),
      );
    } else {
      const [id] = change.args;
      todos = todos.filter((todo) => todo.id !== id);
    }
  }
  return { ...now, todos };
}
