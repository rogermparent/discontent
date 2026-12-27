/**
 * "What if": a plan to try on a list, which stays as it is meanwhile.
 *
 * A plan holds only what is different, a few fields a todo, so it is always the
 * list as it is now with those on top: what others do to the list shows in the
 * plan too, and what the list has caught up with drops out of it. Pure, and
 * safe in the browser.
 */
import { applyChanges, type TodoChange } from "./changes";
import { placeAfterMove } from "./order";
import type { Move, Now, Plan, PlannedTodo, Todo, WithId } from "./types";

export type PlanChange =
  | TodoChange
  | { name: "moveTodo"; args: [todo: string, move: Move] }
  /** Leave a todo as it is on the list. */
  | { name: "leaveTodo"; args: [todo: string] };

const FIELDS = ["title", "note", "minutes", "done", "position"] as const;
/* What a plan says of a field it empties. */
const EMPTY = { title: "", note: "", minutes: 0, done: false, position: 0 };

/** The lists a plan is about, by where it was started: one, or some together. */
export function planLists(now: Now, { of }: Pick<Plan, "of">) {
  const [kind, id] = of.split("/");
  const wanted =
    kind === "list"
      ? [id]
      : (now.together.find((one) => one.id === id)?.lists ?? []);
  return wanted.flatMap(
    (list) => now.lists.find((one) => one.id === list) ?? [],
  );
}

/** A todo with what a plan changes about it. An empty note or timer goes. */
export function planned(todo: Todo, patch: PlannedTodo): Todo {
  const { gone: _gone, ...fields } = patch;
  const { note, minutes, sent, ...next } = { ...todo, ...fields };
  return {
    ...next,
    ...(note ? { note } : {}),
    ...(minutes ? { minutes } : {}),
    /* Reworded here, it isn't the other app's to take off again. */
    ...(sent && next.title === todo.title ? { sent } : {}),
  };
}

/** The lists as they would be. */
export function withPlan(now: Now, { todos: plan }: Pick<Plan, "todos">): Now {
  const here = new Set(now.todos.map(({ id }) => id));
  const kept = now.todos.flatMap(({ id, ...todo }) => {
    const patch = plan[id];
    if (!patch) return [{ ...todo, id }];
    return patch.gone ? [] : [{ ...planned(todo, patch), id }];
  });
  const added = Object.entries(plan).flatMap(([id, patch]) =>
    here.has(id) || !patch.list ? [] : [{ ...planned(BLANK, patch), id }],
  );
  return {
    ...now,
    todos: [...kept, ...added].sort(
      (a, b) => a.position - b.position || (a.id < b.id ? -1 : 1),
    ),
  };
}
const BLANK: Todo = { title: "", done: false, list: "", position: 0 };

/** A plan's todos after one more change to it. */
export function changePlan(
  now: Now,
  plan: Pick<Plan, "todos">,
  change: PlanChange,
): Plan["todos"] {
  if (change.name === "leaveTodo") {
    const { [change.args[0]]: _left, ...rest } = plan.todos;
    return rest;
  }
  const seen = withPlan(now, plan);
  let next: WithId<Todo>[];
  if (change.name === "moveTodo") {
    const [id, move] = change.args;
    const { list } = seen.todos.find((todo) => todo.id === id) ?? {};
    const position = placeAfterMove(
      seen.todos.filter((todo) => todo.list === list),
      id,
      move,
    );
    next = seen.todos.map((todo) =>
      todo.id === id && position !== undefined ? { ...todo, position } : todo,
    );
  } else {
    next = applyChanges(seen, [change]).todos;
  }
  return whatDiffers(now.todos, next);
}

function whatDiffers(
  before: readonly WithId<Todo>[],
  after: readonly WithId<Todo>[],
): Plan["todos"] {
  const old = new Map(before.map((todo) => [todo.id, todo]));
  const left = new Set(after.map(({ id }) => id));
  const plan: Plan["todos"] = {};
  for (const { id } of before) if (!left.has(id)) plan[id] = { gone: true };
  for (const { id, sent: _sent, ...todo } of after) {
    const was = old.get(id);
    if (!was) {
      plan[id] = todo;
      continue;
    }
    const patch = Object.fromEntries(
      FIELDS.map((field) => [
        field,
        todo[field] ?? EMPTY[field],
        was[field] ?? EMPTY[field],
      ])
        .filter(([, now, before]) => now !== before)
        .map(([field, now]) => [field, now]),
    );
    if (Object.keys(patch).length > 0) plan[id] = patch;
  }
  return plan;
}

export interface PlanLine {
  id: string;
  before?: Todo;
  /** Undefined where it comes off. */
  after?: Todo;
}

/**
 * What using a plan would do now, in the order of the lists. One whose todo or
 * list has gone meanwhile, or that the list has already, isn't in it.
 */
export function planLines(now: Now, plan: Plan): PlanLine[] {
  const lists = planLists(now, plan).map(({ id }) => id);
  const next = withPlan(now, plan).todos;
  const differs = whatDiffers(now.todos, next);
  const place = (id: string, todos: WithId<Todo>[]) =>
    todos.find((todo) => todo.id === id);
  return Object.keys(differs)
    .map((id) => ({
      id,
      before: place(id, now.todos),
      after: place(id, next),
    }))
    .filter(({ before, after }) => lists.includes((after ?? before)!.list))
    .sort((a, b) => {
      const [x, y] = [(a.after ?? a.before)!, (b.after ?? b.before)!];
      return (
        lists.indexOf(x.list) - lists.indexOf(y.list) || x.position - y.position
      );
    });
}
