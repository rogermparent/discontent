/**
 * Every change to the lists. Each is one save through the engine, so each is
 * one commit, and the history needs nothing written down for it here.
 *
 * A change reads the record it changes inside the write lock, so two at once
 * never write over each other.
 */
import { createContent } from "@discontent/cms/content/createContent";
import { deleteContent } from "@discontent/cms/content/deleteContent";
import { readContentFromFilesystem } from "@discontent/cms/content/filesystem";
import { isContentSlug } from "@discontent/cms/content/slugShape";
import type {
  ContentTypeConfig,
  ContentWriteResult,
} from "@discontent/cms/content/types";
import { updateContent } from "@discontent/cms/content/updateContent";
import { commitContentChanges } from "@discontent/cms/git/commit";
import { allOrNothing } from "@discontent/cms/git/journal";
import { readObjects } from "@discontent/cms/git/objects";
import { runGit } from "@discontent/cms/git/run";
import { withWriteLock } from "@discontent/cms/git/writeLock";
import { ulid } from "@discontent/cms/util/ulid";
import { z } from "zod";
import {
  doneAgain,
  putOff,
  keptTimers,
  PRIORITIES,
  tagOf,
  tidy,
  timersOf,
  withAttached,
  type Attached,
  type Attaching,
} from "./attached";
import { attaching, todoChange } from "./changeSchema";
import {
  listConfig,
  planConfig,
  templateConfig,
  todoConfig,
  togetherConfig,
} from "./config";
import {
  LIST_AISLE_LIMIT,
  LIST_LINE_LIMIT,
  LIST_LINES_LIMIT,
  LIST_TITLE_LIMIT,
  type SharedList,
} from "../listLink";
import { planBring } from "./bringPlan";
import { ensureCopy, type TodoPlace } from "./copy";
import { isStamp, repeatParts } from "./dates";
import { placeAfterMove } from "./order";
import {
  changePlan as changedPlan,
  planLines,
  planLists,
  planned,
  type PlanChange,
} from "./plan";
import { readNow } from "./read";
import {
  MINUTES_LIMIT,
  MOVES,
  NAME_LIMIT,
  NOTE_LIMIT,
  TAG_LIMIT,
  TAGS_LIMIT,
  TIMER_NAME_LIMIT,
  TIMERS_LIMIT,
  TITLE_LIMIT,
  type Move,
  type Template,
  type Todo,
  type TodoEdit,
  type TodoList,
} from "./types";

/** Why a change couldn't be made, for the person who asked for it. */
export class TodoRefusal extends Error {}

type Config<T> = ContentTypeConfig<T, T, [number, string]>;

const id = z.string().refine(isContentSlug, "There is no such thing here.");
const words = (limit: number, what: string) =>
  z
    .string()
    .transform((text) => text.replace(/\s+/g, " ").trim())
    .pipe(
      z
        .string()
        .min(1, `${what} needs some words.`)
        .max(limit, `That is too long. ${limit} characters at most.`),
    );
const title = words(TITLE_LIMIT, "A todo");
const name = words(NAME_LIMIT, "A list");
const note = z
  .string()
  .transform((text) => text.replace(/\r\n/g, "\n").trim())
  .pipe(z.string().max(NOTE_LIMIT, "That note is too long."));

const minutes = z
  .number()
  .transform(Math.round)
  .pipe(
    z.number().min(0).max(MINUTES_LIMIT, "A timer runs for a day at most."),
  );

const stamp = z
  .string()
  .refine((text) => !text || isStamp(text), "There is no such day.");
const day = stamp.refine((text) => text.length <= 10, "There is no such day.");

const attached = {
  note,
  minutes,
  timers: z
    .array(
      z.object({
        id: z.string().regex(/^[a-z0-9]{0,12}$/, "There is no such timer."),
        name: z
          .string()
          .transform((text) => text.replace(/\s+/g, " ").trim())
          .pipe(z.string().max(TIMER_NAME_LIMIT, "That timer’s name is long.")),
        minutes,
      }),
    )
    .max(TIMERS_LIMIT, `${TIMERS_LIMIT} timers at most.`)
    .refine(
      (timers) => new Set(timers.map(({ id }) => id)).size === timers.length,
      "Two timers are the same one.",
    ),
  tags: z
    .array(z.string())
    .transform((tags) => [...new Set(tags.map(tagOf).filter(Boolean))])
    .pipe(
      z
        .array(z.string().max(TAG_LIMIT, "That tag is too long."))
        .max(TAGS_LIMIT, `${TAGS_LIMIT} tags at most.`),
    ),
  priority: z.enum([...PRIORITIES, ""], "That is no priority."),
  scheduled: stamp,
  deadline: stamp,
  repeat: z
    .string()
    .refine(
      (text) => !text || repeatParts(text) !== undefined,
      "That is no way to repeat.",
    ),
  lastDone: day,
};

function checked<T>(schema: z.ZodType<T, unknown>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (parsed.success) return parsed.data;
  throw new TodoRefusal(parsed.error.issues[0].message);
}

/** What a change attaches, as it is kept; what it doesn't say stays unsaid. */
function checkedAttached(said: Attaching): Attaching {
  const wanted = checked(attaching, said);
  const kept = Object.fromEntries(
    Object.entries(wanted)
      .filter(([, value]) => value !== undefined)
      .map(([field, value]) => [
        field,
        checked<unknown>(attached[field as keyof Attached], value),
      ]),
  ) as Attaching;
  /* One way to keep them, whichever way they were said. */
  return kept.minutes === undefined && kept.timers === undefined
    ? kept
    : { ...kept, ...keptTimers(timersOf(tidy(kept))) };
}

/** As it was typed, and as it is kept. */
const checkedEdit = ({ title: text, ...more }: TodoEdit): TodoEdit => ({
  ...checkedAttached(more),
  title: checked(title, text),
  note: checked(note, more.note),
});

const newId = () => ulid().toLowerCase();
const quoted = (text: string) => `“${text}”`;

/**
 * Several changes as one save. Each is still a whole write of its own through
 * the engine, and only the commit waits (`commit: false`): they are kept
 * together or not at all.
 */
interface Batch extends TodoPlace {
  paths?: string[];
}

async function asOneSave<T>(
  place: TodoPlace,
  message: string,
  run: (batch: Batch) => Promise<T>,
): Promise<T> {
  const directory = await ensureCopy(place);
  return withWriteLock(directory, message, () =>
    allOrNothing(directory, async () => {
      const paths: string[] = [];
      const result = await run({ ...place, paths });
      if (paths.length > 0) {
        await commitContentChanges(
          message,
          place.author,
          [...new Set(paths)],
          directory,
        );
      }
      return result;
    }),
  );
}

/** What a write in a batch passes on, and leaves behind for it. */
const held = ({ paths }: Batch) => (paths ? { commit: false } : {});
const keep = ({ paths }: Batch, { touchedPaths }: ContentWriteResult) =>
  void paths?.push(...(touchedPaths ?? []));

/* --- one record ------------------------------------------------------------- */

async function add<T extends object>(
  place: Batch,
  config: Config<T>,
  data: T,
  commitMessage: string,
  slug = newId(),
): Promise<string> {
  const written = await createContent({
    config,
    slug,
    data,
    contentDirectory: await ensureCopy(place),
    author: place.author,
    commitMessage,
    ...held(place),
  });
  keep(place, written);
  return slug;
}

async function stored<T>(
  config: Config<T>,
  directory: string,
  slug: string,
): Promise<T | undefined> {
  return readContentFromFilesystem<T>(
    config as unknown as ContentTypeConfig<T>,
    slug,
    directory,
  ).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return undefined;
    throw error;
  });
}

async function change<T extends object>(
  place: Batch,
  config: Config<T>,
  slug: string,
  patch: (now: T) => T,
  message: (now: T, next: T) => string,
): Promise<void> {
  checked(id, slug);
  const directory = await ensureCopy(place);
  await withWriteLock(directory, `change ${slug}`, async () => {
    const now = await stored(config, directory, slug);
    if (!now) throw new TodoRefusal("It was deleted meanwhile.");
    const data = patch(now);
    if (JSON.stringify(data) === JSON.stringify(now)) return;
    const written = await updateContent({
      config,
      slug,
      currentSlug: slug,
      currentIndexKey: config.buildIndexKey(slug, now),
      data,
      contentDirectory: directory,
      author: place.author,
      commitMessage: message(now, data),
      ...held(place),
    });
    keep(place, written);
  });
}

async function remove<T extends object>(
  place: Batch,
  config: Config<T>,
  slug: string,
  message: (now: T) => string,
): Promise<void> {
  checked(id, slug);
  const directory = await ensureCopy(place);
  await withWriteLock(directory, `delete ${slug}`, async () => {
    const now = await stored(config, directory, slug);
    if (!now) return;
    const written = await deleteContent({
      config,
      slug,
      indexKey: config.buildIndexKey(slug, now),
      contentDirectory: directory,
      author: place.author,
      commitMessage: message(now),
      ...held(place),
    });
    keep(place, written);
  });
}

/* --- todos ------------------------------------------------------------------ */

export async function addTodo(
  place: TodoPlace,
  listId: string,
  text: string,
  slug = newId(),
  more: Attaching = {},
): Promise<string> {
  const data = tidy({
    list: checked(id, listId),
    title: checked(title, text),
    ...checkedAttached(more),
  });
  checked(id, slug);
  const directory = await ensureCopy(place);
  /* One hold, so two added at once don't land in one place. */
  return withWriteLock(directory, "add a todo", async () => {
    const { todos, lists } = await readNow(directory);
    if (!lists.some((list) => list.id === listId)) {
      throw new TodoRefusal("That list was deleted meanwhile.");
    }
    /* Sent before, and the answer never got back. */
    if (todos.some((todo) => todo.id === slug)) return slug;
    const last = todos.filter(({ list }) => list === listId).at(-1);
    return add(
      place,
      todoConfig,
      {
        ...data,
        done: false,
        position: (last?.position ?? 0) + 1,
      },
      `Add ${quoted(data.title)}`,
      slug,
    );
  });
}

export function setDone(
  place: TodoPlace,
  todo: string,
  done: boolean,
): Promise<void> {
  return change(
    place,
    todoConfig,
    todo,
    (now) => ({ ...now, done: checked(z.boolean(), done) }),
    (now) => `${done ? "Tick" : "Untick"} ${quoted(now.title)}`,
  );
}

/**
 * One that repeats is done: it stays on its list, at its next date. Once, for
 * the date it `was` due, however often it is said.
 */
export function doneFor(
  place: TodoPlace,
  todo: string,
  was: string,
  on: string,
): Promise<void> {
  checked(day.min(1, "There is no such day."), on);
  return change(
    place,
    todoConfig,
    todo,
    (now) => doneAgain(now, was, on),
    (now) => `Do ${quoted(now.title)}, due ${was}`,
  );
}

/** Its deadline is another one, unless somebody changed it since it `was`. */
export function postpone(
  place: TodoPlace,
  todo: string,
  was: string,
  to: string,
): Promise<void> {
  checked(stamp.min(1, "There is no such day."), to);
  return change(
    place,
    todoConfig,
    todo,
    (now) => putOff(now, was, to),
    (now) => `Put off ${quoted(now.title)} to ${to}`,
  );
}

export function editTodo(
  place: TodoPlace,
  todo: string,
  edit: TodoEdit,
): Promise<void> {
  const next = checkedEdit(edit);
  return change(
    place,
    todoConfig,
    todo,
    ({ sent, ...now }) => ({
      ...withAttached(now, next),
      /* Reworded here, it is theirs, and isn't taken off again. */
      ...(sent && now.title === next.title ? { sent } : {}),
    }),
    (now, { note, title }) =>
      now.title !== title
        ? `Rename ${quoted(now.title)} to ${quoted(title)}`
        : `${now.note === note ? "Change" : "Note on"} ${quoted(title)}`,
  );
}

export async function moveTodo(
  place: TodoPlace,
  todo: string,
  move: Move,
): Promise<void> {
  checked(z.enum(MOVES, "That is no way to move it."), move);
  const directory = await ensureCopy(place);
  await withWriteLock(directory, `move ${todo}`, async () => {
    const { todos } = await readNow(directory);
    const moved = todos.find((one) => one.id === todo);
    if (!moved) throw new TodoRefusal("It was deleted meanwhile.");
    const position = placeAfterMove(
      todos.filter(({ list }) => list === moved.list),
      todo,
      move,
    );
    if (position === undefined) return;
    await change(
      place,
      todoConfig,
      todo,
      (now) => ({ ...now, position }),
      (now) =>
        `Move ${quoted(now.title)} ${move === "top" ? "to the top" : move}`,
    );
  });
}

export function deleteTodo(place: TodoPlace, todo: string): Promise<void> {
  return remove(
    place,
    todoConfig,
    todo,
    (now) => `Delete ${quoted(now.title)}`,
  );
}

/* --- lists, and lists together ---------------------------------------------- */

export async function createList(
  place: TodoPlace,
  text: string,
): Promise<string> {
  const data = { name: checked(name, text), date: Date.now() };
  return add(place, listConfig, data, `Start the list ${quoted(data.name)}`);
}

export function renameList(
  place: TodoPlace,
  list: string,
  text: string,
): Promise<void> {
  const next = checked(name, text);
  return change(
    place,
    listConfig,
    list,
    (now) => ({ ...now, name: next }),
    (now) => `Rename the list ${quoted(now.name)} to ${quoted(next)}`,
  );
}

/**
 * Only the list goes. Its todos stay where they are, on a list that isn't
 * there, so bringing it back brings them all back with it.
 */
export function deleteList(place: TodoPlace, list: string): Promise<void> {
  return remove(
    place,
    listConfig,
    list,
    (now) => `Delete the list ${quoted(now.name)}`,
  );
}

const several = z
  .array(id)
  .transform((lists) => [...new Set(lists)])
  .pipe(z.array(z.string()).min(2, "Pick two lists or more.").max(50));

export async function createTogether(
  place: TodoPlace,
  text: string,
  lists: string[],
): Promise<string> {
  const data = {
    name: checked(name, text),
    lists: checked(several, lists),
    date: Date.now(),
  };
  return add(
    place,
    togetherConfig,
    data,
    `See lists together: ${quoted(data.name)}`,
  );
}

export function editTogether(
  place: TodoPlace,
  together: string,
  text: string,
  lists: string[],
): Promise<void> {
  const next = { name: checked(name, text), lists: checked(several, lists) };
  return change(
    place,
    togetherConfig,
    together,
    (now) => ({ ...now, ...next }),
    () => `Change ${quoted(next.name)}`,
  );
}

export function deleteTogether(
  place: TodoPlace,
  together: string,
): Promise<void> {
  return remove(
    place,
    togetherConfig,
    together,
    (now) => `Stop seeing lists together: ${quoted(now.name)}`,
  );
}

/* --- what if ----------------------------------------------------------------- */

export async function startPlan(place: TodoPlace, of: string): Promise<string> {
  const now = await readNow(place.contentDirectory);
  if (typeof of !== "string" || planLists(now, { of }).length === 0) {
    throw new TodoRefusal("That list was deleted meanwhile.");
  }
  const count = now.plans.filter((plan) => plan.of === of).length + 1;
  const name = count > 1 ? `What if ${count}` : "What if";
  return add(
    place,
    planConfig,
    { name, of, todos: {}, date: Date.now() },
    `Start the plan ${quoted(name)}`,
  );
}

export function renamePlan(
  place: TodoPlace,
  plan: string,
  text: string,
): Promise<void> {
  const next = checked(name, text);
  return change(
    place,
    planConfig,
    plan,
    (now) => ({ ...now, name: next }),
    (now) => `Rename the plan ${quoted(now.name)} to ${quoted(next)}`,
  );
}

const planChange = z.union([
  todoChange,
  z.object({
    name: z.literal("moveTodo"),
    args: z.tuple([z.string(), z.enum(MOVES)]),
  }),
  z.object({ name: z.literal("leaveTodo"), args: z.tuple([z.string()]) }),
]);

/** Change what a plan would do. The lists stay as they are. */
export async function changePlan(
  place: TodoPlace,
  plan: string,
  wanted: PlanChange,
): Promise<void> {
  const next = checked(planChange, wanted);
  if (next.name === "addTodo") {
    checked(id, next.args[2]);
    next.args[1] = checked(title, next.args[1]);
    next.args[3] = checkedAttached(next.args[3] ?? {});
  } else {
    checked(id, next.args[0]);
  }
  if (next.name === "editTodo") {
    next.args[1] = checkedEdit(next.args[1]);
  }
  const directory = await ensureCopy(place);
  await withWriteLock(directory, `change ${plan}`, async () => {
    const now = await readNow(directory);
    await change(
      place,
      planConfig,
      plan,
      (stored) => ({ ...stored, todos: changedPlan(now, stored, next) }),
      (stored) => `Change the plan ${quoted(stored.name)}`,
    );
  });
}

/** Make the picked changes on the lists, and take the plan away: one save. */
export async function takePlan(
  place: TodoPlace,
  plan: string,
  picked: string[],
): Promise<string> {
  const wanted = new Set(checked(z.array(id).min(1, "Pick a change."), picked));
  checked(id, plan);
  const directory = await ensureCopy(place);
  const found = await stored(planConfig, directory, plan);
  if (!found) throw new TodoRefusal("That plan is gone.");
  return asOneSave(
    place,
    `Use the plan ${quoted(found.name)}`,
    async (batch) => {
      const now = await readNow(directory);
      const latest = now.plans.find((one) => one.id === plan);
      if (!latest) throw new TodoRefusal("That plan is gone.");
      const lines = planLines(now, latest).filter(({ id }) => wanted.has(id));
      if (lines.length === 0) {
        throw new TodoRefusal("The list has all of that already.");
      }
      for (const { id: todo, before, after } of lines) {
        if (!after) await remove(batch, todoConfig, todo, () => "");
        else if (!before) await add(batch, todoConfig, bare(after), "", todo);
        else {
          await change(
            batch,
            todoConfig,
            todo,
            (one) => planned(one, latest.todos[todo]),
            () => "",
          );
        }
      }
      await remove(batch, planConfig, plan, () => "");
      return `/${latest.of}`;
    },
  );
}

/** A todo as its file has it: the id is the file's name. */
function bare({ id: _id, ...todo }: Todo & { id?: string }): Todo {
  return todo;
}

export function dropPlan(place: TodoPlace, plan: string): Promise<void> {
  return remove(
    place,
    planConfig,
    plan,
    (now) => `Drop the plan ${quoted(now.name)}`,
  );
}

/* --- templates ----------------------------------------------------------------- */

export async function saveTemplate(
  place: TodoPlace,
  {
    title: text,
    list,
    minutes,
    timers,
    tags,
    priority,
  }: Omit<Template, "date">,
  template?: string,
): Promise<string | void> {
  const next = tidy({
    title: checked(title, text),
    list: checked(id, list),
    ...checkedAttached({ minutes, timers, tags, priority }),
  });
  if (template) {
    return change(
      place,
      templateConfig,
      template,
      ({ date }) => ({ ...next, date }),
      () => `Change the template ${quoted(next.title)}`,
    );
  }
  return add(
    place,
    templateConfig,
    { ...next, date: Date.now() },
    `Make the template ${quoted(next.title)}`,
  );
}

export function deleteTemplate(
  place: TodoPlace,
  template: string,
): Promise<void> {
  return remove(
    place,
    templateConfig,
    template,
    (now) => `Delete the template ${quoted(now.title)}`,
  );
}

/* --- a list from another app ------------------------------------------------- */

const sentList = z.object({
  title: z.string().max(LIST_TITLE_LIMIT),
  sections: z
    .array(
      z.object({
        name: z.string().max(LIST_AISLE_LIMIT),
        list: z.string().max(LIST_TITLE_LIMIT).optional(),
        lines: z.array(z.string().trim().min(1).max(LIST_LINE_LIMIT)),
      }),
    )
    .max(LIST_LINES_LIMIT),
});

/**
 * Take in a list as it was sent: a new list, or the one of that name brought up
 * to date. A line that is gone from it comes off, unless it is ticked, and what
 * was added here stays. Where it holds several lists, a list a store say, they
 * are seen together under its title. One save; answers the page to show.
 */
export async function bringList(
  place: TodoPlace,
  sent: SharedList,
  untick: boolean,
): Promise<string> {
  const list = checked(sentList, sent);
  const what = list.title || "a list";
  return asOneSave(place, `Take in ${quoted(what)}`, async (batch) => {
    const now = await readNow(place.contentDirectory);
    const plan = planBring(list, now);
    if (plan.length === 0) throw new TodoRefusal("There is nothing on it.");
    const ids: string[] = [];
    for (const { name, here, add: lines, ticked, gone } of plan) {
      const id =
        here?.id ??
        (await add(batch, listConfig, { name, date: Date.now() }, ""));
      ids.push(id);
      for (const todo of gone)
        await remove(batch, todoConfig, todo.id, () => "");
      for (const todo of untick === true ? ticked : []) {
        await change(
          batch,
          todoConfig,
          todo.id,
          (one) => ({ ...one, done: false }),
          () => "",
        );
      }
      const last = now.todos.filter((todo) => todo.list === id).at(-1);
      let position = last?.position ?? 0;
      for (const line of lines) {
        position += 1;
        const todo: Todo = {
          ...line,
          done: false,
          list: id,
          position,
          sent: true,
        };
        await add(batch, todoConfig, todo, "");
      }
    }
    if (ids.length === 1) return `/list/${ids[0]}`;
    const name = list.title || "Shopping";
    const seen = now.together.findLast((one) => one.name === name);
    const lists = [...new Set([...(seen?.lists ?? []), ...ids])];
    if (!seen) {
      const view = { name, lists, date: Date.now() };
      return `/together/${await add(batch, togetherConfig, view, "")}`;
    }
    if (lists.length > seen.lists.length) {
      await change(
        batch,
        togetherConfig,
        seen.id,
        (one) => ({ ...one, lists }),
        () => "",
      );
    }
    return `/together/${seen.id}`;
  });
}

/* --- putting back ------------------------------------------------------------ */

const storedTodo = attaching.extend({
  /* It was there, so it is one of them. */
  priority: z.enum(PRIORITIES).optional(),
  title: z.string(),
  done: z.boolean(),
  list: z.string(),
  position: z.number(),
  sent: z.literal(true).optional(),
});
const storedList = z.object({ name: z.string(), date: z.number() });

const COMMIT = z.string().regex(/^[0-9a-f]{40,64}$/, "There is no such save.");

/** The record as `commit` left it: a save this copy's history holds. */
async function asOf<T>(
  place: TodoPlace,
  config: Config<T>,
  schema: z.ZodType<T>,
  slug: string,
  commit: string,
): Promise<T> {
  checked(id, slug);
  checked(COMMIT, commit);
  const directory = await ensureCopy(place);
  const gone = new TodoRefusal("There is no such save.");
  try {
    await runGit(directory, ["merge-base", "--is-ancestor", commit, "HEAD"]);
  } catch {
    throw gone;
  }
  const [text] = await readObjects(directory, [
    `${commit}:${config.dataDirectory}/${slug}/${config.dataFilename}`,
  ]);
  if (text === undefined) throw gone;
  return schema.parse(JSON.parse(text));
}

/**
 * Make a todo what it was after a save: its words, its tick and all that was
 * attached to it. It keeps its place on the list. One that was deleted comes
 * back whole. It is a new save, so it can be taken back like any other.
 */
export async function putBackTodo(
  place: TodoPlace,
  todo: string,
  commit: string,
): Promise<void> {
  const then: Todo = await asOf(place, todoConfig, storedTodo, todo, commit);
  const directory = await ensureCopy(place);
  const message = `Put back ${quoted(then.title)}`;
  await withWriteLock(directory, message, async () => {
    if (!(await stored(todoConfig, directory, todo))) {
      await add(place, todoConfig, then, message, todo);
      return;
    }
    await change(
      place,
      todoConfig,
      todo,
      (now) => ({ ...then, position: now.position, list: now.list }),
      () => message,
    );
  });
}

/** Bring back a deleted list as a save left it, and with it its todos. */
export async function putBackList(
  place: TodoPlace,
  list: string,
  commit: string,
): Promise<void> {
  const then: TodoList = await asOf(
    place,
    listConfig,
    storedList,
    list,
    commit,
  );
  const directory = await ensureCopy(place);
  await withWriteLock(directory, `bring back ${list}`, async () => {
    if (await stored(listConfig, directory, list)) return;
    await add(
      place,
      listConfig,
      then,
      `Bring back the list ${quoted(then.name)}`,
      list,
    );
  });
}
