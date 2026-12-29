/**
 * What a list sent from another app does to the lists here, before it does it:
 * the page says it and the save goes by it. Pure.
 */
import type { SharedList } from "../listLink";
import type { Now, Todo, TodoList, WithId } from "./types";

export interface BringLine {
  title: string;
  /** Its aisle, kept as the todo's note. */
  note?: string;
}

/** One of the lists it holds, and what happens to the one here. */
export interface BringList {
  name: string;
  /** The list of that name that is here already. */
  here?: WithId<TodoList>;
  add: BringLine[];
  /** On the list here already, and left as they are. */
  same: WithId<Todo>[];
  /** On it, and ticked here: they may be wanted again, or be bought. */
  ticked: WithId<Todo>[];
  /** Sent the last time, not since, and not ticked. */
  gone: WithId<Todo>[];
}

const alike = (text: string) => text.trim().toLowerCase();

export function planBring(sent: SharedList, now: Now): BringList[] {
  const lists = new Map<string, { name: string; lines: BringLine[] }>();
  for (const section of sent.sections) {
    const name = section.list || sent.title || "Shopping";
    const list = lists.get(alike(name)) ?? { name, lines: [] };
    lists.set(alike(name), list);
    for (const title of section.lines) {
      list.lines.push({
        title,
        ...(section.name ? { note: section.name } : {}),
      });
    }
  }
  return [...lists.values()].map(({ name, lines }) => {
    /* The newest, where two have the name. */
    const here = now.lists.findLast((one) => alike(one.name) === alike(name));
    const todos = here ? now.todos.filter(({ list }) => list === here.id) : [];
    const wanted = new Map(lines.map((line) => [alike(line.title), line]));
    const on = todos.filter(({ title }) => wanted.has(alike(title)));
    for (const { title } of on) wanted.delete(alike(title));
    return {
      name,
      ...(here ? { here } : {}),
      add: [...wanted.values()],
      same: on.filter(({ done }) => !done),
      ticked: on.filter(({ done }) => done),
      /* What a person added here is theirs, and stays. */
      gone: todos.filter(
        (todo) => todo.sent && !todo.done && !on.includes(todo),
      ),
    };
  });
}
