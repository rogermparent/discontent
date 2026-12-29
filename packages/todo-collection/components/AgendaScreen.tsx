"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { personColours } from "@discontent/component-library/components/Rewind/people";
import { Button } from "@discontent/component-library/components/ui/button";
import { useTimers } from "@discontent/timers/client/store";
import { TimerTray } from "@discontent/timers/components/TimerTray";
import { agendaOf } from "../controller/agenda";
import { tagsOf } from "../controller/attached";
import type { TodoData } from "../controller/read";
import type { TodoButtons } from "../controller/types";
import { AddForm } from "./AddForm";
import { ClashCard, CopyBar } from "./CopyBar";
import { todoHistory } from "./history";
import { LifeSheet } from "./LifeSheet";
import { RowTimer } from "./RowTimer";
import { TagFilter } from "./TagFilter";
import { tagged } from "./TodoScreen";
import { TodoRow } from "./TodoRow";
import { rowTimer } from "./todoTimers";
import { todoOf } from "./useTemplates";
import { useTodos } from "./useTodos";
import { useWhen } from "./when";

/**
 * What has a date, from every list, day by day: what is late, today, the days
 * after it, and the rest. With a tag picked, also what has no date, so it is
 * everything with that tag.
 */
export function AgendaScreen({
  data,
  owner,
  buttons,
  kept,
}: {
  data: TodoData;
  owner: string;
  buttons: TodoButtons;
  /** The device kept this page, and the app is out of reach (`KeptScreen`). */
  kept?: boolean;
}) {
  const { timeline, copy } = data;
  const todos = useTodos(data, buttons, kept);
  const { sync, act, now, current, today, add, tick, said } = todos;
  const { press, pending, problem } = act;
  const { timers } = useTimers();
  const [tag, setTag] = useState<string>();
  const [open, setOpen] = useState<string>();
  const history = useMemo(
    () =>
      todoHistory(
        timeline,
        now.lists.map(({ id }) => id),
      ),
    [timeline, now.lists],
  );
  const colour = useMemo(() => personColours(timeline.saves), [timeline]);
  const when = useWhen(timeline.saves.at(-1)?.at ?? 0);

  const names = new Map(now.lists.map(({ id, name }) => [id, name]));
  const all = current.todos.filter(
    ({ list, done }) => names.has(list) && !done,
  );
  const wanted = tag ? all.filter(({ tags }) => tags?.includes(tag)) : all;
  /* The page doesn't know what day it is until it runs. */
  const days = today ? agendaOf(wanted, today, { undated: !!tag }) : [];
  const showing = days.flatMap((day) => day.todos);

  return (
    <>
      <header className="space-y-1">
        <div className="flex items-center gap-1">
          <Button asChild variant="ghost" size="icon" className="-ml-2 size-11">
            <Link href="/" aria-label="All lists">
              <ArrowLeft aria-hidden className="size-6" />
            </Link>
          </Button>
          <h1 className="min-w-0 flex-1 text-2xl leading-tight font-extrabold">
            Agenda
          </h1>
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
      <TagFilter tags={tagsOf(all)} picked={tag} onPick={setTag} />

      <main className="flex-1 space-y-4" data-testid="agenda">
        {today && days.length === 0 && (
          <p className="text-muted-foreground py-6 text-lg">
            {tag
              ? `Nothing to do is tagged #${tag}.`
              : "Nothing has a date. Give a todo a deadline or a day, and it is here."}
          </p>
        )}
        {days.map(({ key, heading, todos: own }) => (
          <section key={key} aria-label={heading}>
            <h2
              className={
                key === "late"
                  ? "text-destructive text-lg font-bold"
                  : "text-lg font-bold"
              }
            >
              {heading}
            </h2>
            <ul className="divide-y">
              {own.map((todo) => (
                <TodoRow
                  key={todo.id}
                  todo={todo}
                  today={today}
                  colour={colour}
                  says={names.get(todo.list)}
                  timer={
                    <RowTimer todo={todo} onOpen={() => setOpen(todo.id)} />
                  }
                  onTick={(checked) => tick(todo.id, checked)}
                  onOpen={() => setOpen(todo.id)}
                />
              ))}
            </ul>
          </section>
        ))}
      </main>

      <footer className="bg-background sticky bottom-0 -mx-4 space-y-3 border-t px-4 pt-3 pb-4">
        <TimerTray
          shown={
            new Set(
              showing.map((todo) => rowTimer(todo, timers).timer?.id ?? ""),
            )
          }
          {...todos.timers}
        />
        <p role="status" className="font-semibold empty:absolute">
          {said}
        </p>
        {now.lists.length > 0 && (
          <AddForm
            lists={now.lists}
            onAdd={(list, title, attached, failed) =>
              add(list, title, tagged(attached, tag), failed)
            }
          />
        )}
      </footer>

      {open && (
        <LifeSheet
          key={open}
          id={open}
          todo={now.todos.find(({ id }) => id === open)}
          history={history}
          colour={colour}
          when={when}
          buttons={buttons}
          todos={todos}
          template={now.templates.some((one) => todoOf(now, one)?.id === open)}
          close={() => setOpen(undefined)}
        />
      )}
    </>
  );
}
