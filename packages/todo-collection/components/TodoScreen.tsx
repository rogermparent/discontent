"use client";

import { useMemo, useOptimistic, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Pencil, Plus } from "lucide-react";
import { personColours } from "@discontent/component-library/components/Rewind/people";
import { RewindBar } from "@discontent/component-library/components/Rewind/RewindBar";
import { useRewind } from "@discontent/component-library/components/Rewind/useRewind";
import { Button } from "@discontent/component-library/components/ui/button";
import { Input } from "@discontent/component-library/components/ui/input";
import { cn } from "@discontent/component-library/lib/utils";
import type { TimelineSave } from "@discontent/cms/git/timelineView";
import { applyChanges } from "../controller/changes";
import type { TodoData } from "../controller/read";
import {
  TITLE_LIMIT,
  type Todo,
  type TodoButtons,
  type WithId,
} from "../controller/types";
import { ClashCard, CopyBar } from "./CopyBar";
import { sameTodo, todoHistory } from "./history";
import { LifeSheet } from "./LifeSheet";
import { ListSheet } from "./ListSheets";
import { TodoRow } from "./TodoRow";
import { useButtons } from "./useButtons";
import { useSync } from "./useSync";
import { newTodoId } from "./waiting";
import { useWhen } from "./when";

type Sooner =
  | { id: string; done: boolean }
  | { add: { id: string; title: string; list: string } };

/** Before the server answers: what was just ticked, or added. */
function sooner(todos: WithId<Todo>[], change: Sooner): WithId<Todo>[] {
  if ("add" in change) {
    return [...todos, { ...change.add, done: false, position: 0 }];
  }
  return todos.map((todo) =>
    todo.id === change.id ? { ...todo, done: change.done } : todo,
  );
}

/**
 * One list, or several seen together, with all it ever was along the bottom.
 * Both are the same screen: a list is a view of one.
 */
export function TodoScreen({
  data: { now: read, timeline, copy },
  owner,
  show,
  buttons,
  kept,
}: {
  data: TodoData;
  owner: string;
  show: { list: string } | { together: string };
  buttons: TodoButtons;
  /** The device kept this page, and the app is out of reach (`KeptScreen`). */
  kept?: boolean;
}) {
  const router = useRouter();
  const sync = useSync(copy, { kept });
  const { changes } = sync;
  const now = useMemo(() => applyChanges(read, changes), [read, changes]);
  const { together, wanted, lists, history } = useMemo(() => {
    const together =
      "together" in show
        ? now.together.find(({ id }) => id === show.together)
        : undefined;
    const wanted = "list" in show ? [show.list] : (together?.lists ?? []);
    /* In the order they were picked. One that was deleted is left out. */
    const lists = wanted.flatMap(
      (id) => now.lists.find((one) => one.id === id) ?? [],
    );
    const history = todoHistory(
      timeline,
      lists.map(({ id }) => id),
    );
    return { together, wanted, lists, history };
  }, [now, timeline, show]);
  const colour = useMemo(() => personColours(timeline.saves), [timeline]);
  const rewind = useRewind(history.lines);
  const when = useWhen(timeline.saves.at(-1)?.at ?? 0);
  const act = useButtons(sync);
  const { press, pending, problem } = act;
  const [current, change] = useOptimistic(now.todos, sooner);
  const [open, setOpen] = useState<string>();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [target, setTarget] = useState(lists[0]?.id ?? "");
  const addTo = lists.some(({ id }) => id === target) ? target : lists[0]?.id;

  const name = "list" in show ? lists[0]?.name : together?.name;
  if (name === undefined) return null;

  const { isNow, save } = rewind;
  const todos = isNow
    ? current.filter(({ list }) => lists.some(({ id }) => id === list))
    : save
      ? history.todosAt(save)
      : [];
  const nowById = new Map(now.todos.map((todo) => [todo.id, todo]));
  const point = history.lines.points[rewind.place];
  const say = (one: TimelineSave) =>
    one.parents.length > 1
      ? history.words(one)
      : `${one.by} ${history.words(one)}`;
  const done = todos.filter((todo) => todo.done).length;

  const add = () => {
    const title = text.trim();
    if (!title || !addTo) return;
    const id = newTodoId();
    setText("");
    press(
      () => {
        change({ add: { id, title, list: addTo } });
        return buttons.addTodo(addTo, title, id);
      },
      undefined,
      {
        failed: () => setText((typed) => typed || title),
        later: { name: "addTodo", args: [addTo, title, id] },
      },
    );
  };

  return (
    <>
      <header className="space-y-1">
        <div className="flex items-center gap-1">
          <Button asChild variant="ghost" size="icon" className="-ml-2 size-11">
            <Link href="/" aria-label="All lists">
              <ArrowLeft aria-hidden className="size-6" />
            </Link>
          </Button>
          <h1 className="min-w-0 flex-1 text-2xl leading-tight font-extrabold break-words">
            {name}
          </h1>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="-mr-2 size-11"
            aria-label={`Change “${name}”`}
            onClick={() => setEditing(true)}
          >
            <Pencil aria-hidden className="size-5" />
          </Button>
        </div>
        <CopyBar
          owner={owner}
          copy={copy}
          sync={sync}
          pending={pending}
          setOffline={(offline) => press(() => buttons.setOffline(offline))}
        />
      </header>

      {problem && (
        <p role="alert" className="text-destructive font-semibold">
          {problem}
        </p>
      )}
      {sync.answer?.state === "clash" && sync.answer.clashes && (
        <ClashCard
          key={JSON.stringify(sync.answer.clashes)}
          clashes={sync.answer.clashes}
          settle={sync.now}
        />
      )}

      <main className="flex-1" data-testid="todos">
        {todos.length === 0 && (
          <p className="text-muted-foreground py-6 text-lg">
            {isNow ? "Nothing on it yet." : "Nothing on it then."}
          </p>
        )}
        {lists.map((list) => {
          const own = todos.filter((todo) => todo.list === list.id);
          if (own.length === 0) return null;
          return (
            <section key={list.id} aria-label={list.name}>
              {"together" in show && (
                <h2 className="mt-4 text-lg font-bold">
                  <Link
                    href={`/list/${list.id}`}
                    className="flex min-h-11 items-center underline-offset-4 hover:underline"
                  >
                    {list.name}
                  </Link>
                </h2>
              )}
              <ul className="divide-y">
                {own.map((todo) => {
                  const same = isNow || sameTodo(todo, nowById.get(todo.id));
                  const known = !isNow || nowById.has(todo.id);
                  return (
                    <TodoRow
                      key={todo.id}
                      todo={todo}
                      tickedBy={
                        history.tickedBy(
                          todo.id,
                          (isNow ? copy.head : save) ?? "",
                        ) ?? (isNow ? owner : undefined)
                      }
                      colour={colour}
                      deletedSince={!isNow && !nowById.has(todo.id)}
                      onTick={
                        isNow && known
                          ? (checked) =>
                              press(
                                () => {
                                  change({ id: todo.id, done: checked });
                                  return buttons.setDone(todo.id, checked);
                                },
                                undefined,
                                {
                                  later: {
                                    name: "setDone",
                                    args: [todo.id, checked],
                                  },
                                },
                              )
                          : undefined
                      }
                      onOpen={known ? () => setOpen(todo.id) : undefined}
                      onPutBack={
                        same || !save
                          ? undefined
                          : () =>
                              press(
                                () => buttons.putBackTodo(todo.id, save),
                                rewind.toNow,
                              )
                      }
                    />
                  );
                })}
              </ul>
            </section>
          );
        })}
      </main>

      <footer className="bg-background sticky bottom-0 -mx-4 space-y-3 border-t px-4 pt-3 pb-4">
        {point && (
          <p
            className="flex min-h-12 items-center gap-2 text-sm"
            data-testid="moment"
          >
            <span
              aria-hidden
              className={cn(
                "size-3 shrink-0 rounded-full",
                point.save.parents.length > 1
                  ? "bg-foreground"
                  : colour(point.save.by).fill,
              )}
            />
            <span className="line-clamp-2 min-w-0 flex-1 break-words">
              {say(point.save)}
            </span>
            <span className="text-muted-foreground shrink-0 text-right">
              <span className="block">{when(point.save.at)}</span>
              {todos.length > 0 && `${done} of ${todos.length} done`}
            </span>
          </p>
        )}
        {rewind.sides.length > 0 && (
          <div
            role="group"
            aria-label="Two copies, apart"
            className="grid grid-cols-2 gap-2"
          >
            {rewind.sides.map(({ lane, names }) => (
              <Button
                key={lane}
                type="button"
                variant={lane === rewind.lane ? "default" : "outline"}
                aria-pressed={lane === rewind.lane}
                className="h-11 text-base"
                onClick={() => rewind.pickSide(lane)}
              >
                {names.join(" and ")}’s copy
              </Button>
            ))}
          </div>
        )}
        {isNow && lists.length > 0 && (
          <form
            className="flex flex-wrap gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              add();
            }}
          >
            {lists.length > 1 && (
              <select
                aria-label="Which list to add to"
                className="border-muted-foreground bg-background focus-visible:ring-ring h-11 w-full rounded-md border px-3 text-base outline-none focus-visible:ring-[3px]"
                value={addTo}
                onChange={(event) => setTarget(event.target.value)}
              >
                {lists.map((list) => (
                  <option key={list.id} value={list.id}>
                    {list.name}
                  </option>
                ))}
              </select>
            )}
            <Input
              aria-label="Add a todo"
              placeholder="Add a todo"
              className="h-11 min-w-0 flex-1 text-base"
              enterKeyHint="done"
              maxLength={TITLE_LIMIT}
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
            <Button className="size-11" size="icon" aria-label="Add">
              <Plus aria-hidden className="size-5" />
            </Button>
          </form>
        )}
        {!isNow && (
          <Button
            type="button"
            variant="outline"
            className="h-11 w-full text-base"
            onClick={rewind.toNow}
          >
            Back to now
          </Button>
        )}
        <RewindBar
          lines={history.lines}
          rewind={rewind}
          colour={colour}
          describe={(one) => `${when(one.at)}, ${say(one)}`}
        />
      </footer>

      {open && (
        <LifeSheet
          key={open}
          id={open}
          todo={nowById.get(open)}
          history={history}
          colour={colour}
          when={when}
          buttons={buttons}
          act={act}
          close={() => setOpen(undefined)}
        />
      )}
      {editing && (
        <ListSheet
          heading={"list" in show ? "This list" : "These lists together"}
          about={
            "list" in show
              ? "Its name, or the end of it."
              : "Each todo stays on its own list."
          }
          name={name}
          lists={"list" in show ? undefined : now.lists}
          picked={wanted.filter((id) => now.lists.some((one) => one.id === id))}
          save="Save"
          pending={pending}
          problem={problem}
          onSave={(next, picked) =>
            press(
              () =>
                "list" in show
                  ? buttons.renameList(show.list, next)
                  : buttons.editTogether(show.together, next, picked),
              () => setEditing(false),
            )
          }
          close={() => setEditing(false)}
        >
          <Button
            type="button"
            variant="outline"
            className="h-11"
            disabled={pending}
            onClick={() =>
              press(
                () =>
                  "list" in show
                    ? buttons.deleteList(show.list)
                    : buttons.deleteTogether(show.together),
                () => router.push("/"),
              )
            }
          >
            {"list" in show ? "Delete this list" : "Stop seeing them together"}
          </Button>
        </ListSheet>
      )}
    </>
  );
}
