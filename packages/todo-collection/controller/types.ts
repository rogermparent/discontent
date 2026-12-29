import type { SharedList } from "../listLink";
import type { Attached, Attaching } from "./attached";
import type { PlanChange } from "./plan";

/**
 * One thing to do, and what is attached to it. Who did what, and when, is in
 * the history, not in here.
 */
export interface Todo extends Attached {
  title: string;
  done: boolean;
  /** The list it is on. */
  list: string;
  /** Where on it, lowest first. Moving one todo changes only its own file. */
  position: number;
  /** It came from another app, which may take it off again (`bringList`). */
  sent?: true;
}

export interface TodoList {
  name: string;
  date: number;
}

/**
 * Several lists seen as one: a weekend's catching up, or one trip to three
 * shops. It holds no todos. Each stays on its own list, and taking this away
 * leaves them all as they are.
 */
export interface Together {
  name: string;
  lists: string[];
  date: number;
}

/**
 * A task that comes round again, and how long it takes: the washer, an hour and
 * a quarter. One tap puts it on its list, not done, and starts its timer
 * (`components/useTemplates.ts`).
 */
export interface Template extends Pick<Attached, TemplateField> {
  title: string;
  list: string;
  date: number;
}
/** What of a todo is the same each time. */
export type TemplateField = "minutes" | "timers" | "tags" | "priority";

/** A todo's words and note as they are typed, and what else changes of it. */
export interface TodoEdit extends Attaching {
  title: string;
  note: string;
}

/** What a plan changes about a todo; one it adds has a list. */
export interface PlannedTodo
  extends Attaching, Partial<Omit<Todo, "sent" | keyof Attached>> {
  gone?: true;
}

/** Something to try on a list, or on lists seen together (`plan.ts`). */
export interface Plan {
  name: string;
  /** Where it was started: `list/<id>` or `together/<id>`. */
  of: string;
  todos: Record<string, PlannedTodo>;
  date: number;
}

export type WithId<T> = T & { id: string };

export interface Now {
  lists: WithId<TodoList>[];
  todos: WithId<Todo>[];
  together: WithId<Together>[];
  plans: WithId<Plan>[];
  templates: WithId<Template>[];
}

export const TITLE_LIMIT = 200;
export const NOTE_LIMIT = 2000;
export const NAME_LIMIT = 80;
export const MINUTES_LIMIT = 24 * 60;
export const TIMERS_LIMIT = 8;
export const TIMER_NAME_LIMIT = 40;
export const TAGS_LIMIT = 12;
export const TAG_LIMIT = 30;

export const MOVES = ["top", "up", "down"] as const;
export type Move = (typeof MOVES)[number];

export type TodoOutcome =
  | { ok: true; id?: string }
  /** `busy`: nothing is wrong with it, and it may be asked again. */
  | { error: string; busy?: boolean };

/** What the page can ask for (`createTodoActions`, or a site's wrappers). */
export interface TodoButtons {
  /** With an `id` made where it was typed, asking twice adds it once. */
  addTodo(
    list: string,
    title: string,
    id?: string,
    attached?: Attaching,
  ): Promise<TodoOutcome>;
  setDone(todo: string, done: boolean): Promise<TodoOutcome>;
  /** One that repeats is done for the date it `was` due, on a day. */
  doneFor(todo: string, was: string, on: string): Promise<TodoOutcome>;
  /** Its deadline is another one, unless it was changed since it `was`. */
  postpone(todo: string, was: string, to: string): Promise<TodoOutcome>;
  editTodo(todo: string, edit: TodoEdit): Promise<TodoOutcome>;
  moveTodo(todo: string, move: Move): Promise<TodoOutcome>;
  deleteTodo(todo: string): Promise<TodoOutcome>;
  /** Make a todo what it was after a save. */
  putBackTodo(todo: string, save: string): Promise<TodoOutcome>;
  createList(name: string): Promise<TodoOutcome>;
  renameList(list: string, name: string): Promise<TodoOutcome>;
  deleteList(list: string): Promise<TodoOutcome>;
  putBackList(list: string, save: string): Promise<TodoOutcome>;
  /** Take in a list another app sent; it answers with the page to show. */
  bringList(sent: SharedList, untick: boolean): Promise<TodoOutcome>;
  createTogether(name: string, lists: string[]): Promise<TodoOutcome>;
  editTogether(
    together: string,
    name: string,
    lists: string[],
  ): Promise<TodoOutcome>;
  deleteTogether(together: string): Promise<TodoOutcome>;
  /** Start a plan on a list or some together; it answers with its id. */
  startPlan(of: string): Promise<TodoOutcome>;
  renamePlan(plan: string, name: string): Promise<TodoOutcome>;
  changePlan(plan: string, change: PlanChange): Promise<TodoOutcome>;
  /** Make these of its changes on the lists, and be done with the plan. */
  takePlan(plan: string, todos: string[]): Promise<TodoOutcome>;
  dropPlan(plan: string): Promise<TodoOutcome>;
  /** Save a template: a new one, or with an `id` that one. */
  saveTemplate(
    template: Omit<Template, "date">,
    id?: string,
  ): Promise<TodoOutcome>;
  deleteTemplate(template: string): Promise<TodoOutcome>;
  setOffline(offline: boolean): Promise<TodoOutcome>;
}
