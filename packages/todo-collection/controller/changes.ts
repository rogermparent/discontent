/**
 * Changes made on a device that can't reach the lists. Each waits there, shows
 * on its lists at once, and is sent in order once they answer. Every one of
 * them says what it should be and not what to do to it, so sending one twice
 * does no harm. Pure, and safe in the browser.
 */
import type { Now, Todo, WithId } from "./types";

export type TodoChange =
  | { name: "addTodo"; args: [list: string, title: string, id: string] }
  | { name: "setDone"; args: [todo: string, done: boolean] }
  | {
      name: "editTodo";
      args: [todo: string, edit: { title: string; note: string }];
    }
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
      const [list, title, id] = change.args;
      if (todos.some((todo) => todo.id === id)) continue;
      const position = Math.max(0, ...todos.map((todo) => todo.position)) + 1;
      todos = [...todos, { id, title, list, done: false, position }];
    } else if (change.name === "setDone") {
      const [id, done] = change.args;
      patch(id, (todo) => ({ ...todo, done }));
    } else if (change.name === "editTodo") {
      const [id, { title, note }] = change.args;
      patch(id, ({ note: _note, ...todo }) => ({
        ...todo,
        title: title.trim(),
        ...(note.trim() ? { note: note.trim() } : {}),
      }));
    } else {
      const [id] = change.args;
      todos = todos.filter((todo) => todo.id !== id);
    }
  }
  return { ...now, todos };
}
