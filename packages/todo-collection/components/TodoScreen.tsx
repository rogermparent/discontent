"use client";

import { useMemo, useOptimistic, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Lightbulb, Pencil } from "lucide-react";
import { personColours } from "@discontent/component-library/components/Rewind/people";
import { RewindBar } from "@discontent/component-library/components/Rewind/RewindBar";
import { useRewind } from "@discontent/component-library/components/Rewind/useRewind";
import { Button } from "@discontent/component-library/components/ui/button";
import { dropTimer } from "@discontent/timers/client/store";
import { TimerTray } from "@discontent/timers/components/TimerTray";
import { cn } from "@discontent/component-library/lib/utils";
import type { TimelineSave } from "@discontent/cms/git/timelineView";
import { applyChanges } from "../controller/changes";
import type { TodoData } from "../controller/read";
import type { Todo, TodoButtons, WithId } from "../controller/types";
import { AddForm } from "./AddForm";
import { ClashCard, CopyBar } from "./CopyBar";
import { sameTodo, todoHistory } from "./history";
import { LifeSheet } from "./LifeSheet";
import { ListSheet } from "./ListSheets";
import { RowTimer } from "./RowTimer";
import { TemplateButton } from "./Templates";
import { TodoRow } from "./TodoRow";
import { useButtons } from "./useButtons";
import { useSync } from "./useSync";
import { todoOf, useTemplates } from "./useTemplates";
import { newTodoId } from "./waiting";
import { useWhen } from "./when";

type Sooner =
  | { id: string; done: boolean }
  | { add: { id: string; title: string; list: string; minutes?: number } };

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
  const startTemplate = useTemplates(now, act, buttons, change);

  const name = "list" in show ? lists[0]?.name : together?.name;
  if (name === undefined) return null;

  const of = "list" in show ? `list/${show.list}` : `together/${show.together}`;
  /* A plan is a page of its own, which the device doesn't keep. */
  const plans = sync.away ? [] : now.plans.filter((plan) => plan.of === of);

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

  const add = (list: string, title: string, failed: () => void) => {
    const id = newTodoId();
    press(
      () => {
        change({ add: { id, title, list } });
        return buttons.addTodo(list, title, id);
      },
      undefined,
      { failed, later: { name: "addTodo", args: [list, title, id] } },
    );
  };

  const tick = (id: string, checked: boolean) => {
    dropTimer(id);
    press(
      () => {
        change({ id, done: checked });
        return buttons.setDone(id, checked);
      },
      undefined,
      { later: { name: "setDone", args: [id, checked] } },
    );
  };
  const showing = isNow ? todos.filter((todo) => !todo.done) : [];
  /* One that is on its list to do has its own row to start it from. */
  const templates = now.templates.filter(
    (one) =>
      lists.some(({ id }) => id === one.list) &&
      todoOf({ todos: current }, one)?.done !== false,
  );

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

      {isNow && plans.length > 0 && (
        <nav aria-label="Plans" className="flex flex-wrap gap-2">
          {plans.map((plan) => (
            <Button key={plan.id} asChild variant="outline" className="h-11">
              <Link href={`/plan/${plan.id}`}>
                <Lightbulb aria-hidden />
                <span className="max-w-60 truncate">{plan.name}</span>
              </Link>
            </Button>
          ))}
        </nav>
      )}

      {isNow && templates.length > 0 && (
        <section
          aria-label="Templates"
          className="grid grid-cols-[repeat(auto-fit,minmax(10rem,1fr))] gap-2"
        >
          {templates.map((template) => (
            <TemplateButton
              key={template.id}
              template={template}
              now={now}
              onStart={startTemplate}
            />
          ))}
        </section>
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
                      says={
                        isNow || nowById.has(todo.id)
                          ? undefined
                          : "Deleted since"
                      }
                      timer={
                        isNow &&
                        !todo.done && (
                          <RowTimer
                            todo={todo}
                            onOpen={() => setOpen(todo.id)}
                          />
                        )
                      }
                      onTick={
                        isNow && known
                          ? (checked) => tick(todo.id, checked)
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
        <TimerTray
          shown={new Set(showing.map(({ id }) => id))}
          onDone={(id) =>
            now.todos.some((todo) => todo.id === id)
              ? tick(id, true)
              : dropTimer(id)
          }
        />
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
        {isNow && lists.length > 0 && <AddForm lists={lists} onAdd={add} />}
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
          template={now.templates.some((one) => todoOf(now, one)?.id === open)}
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
            disabled={pending || lists.length === 0}
            onClick={() =>
              press(
                () => buttons.startPlan(of),
                ({ id }) => router.push(`/plan/${id}`),
              )
            }
          >
            <Lightbulb aria-hidden />
            What if… try a plan
          </Button>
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
