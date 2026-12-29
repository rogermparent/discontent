"use client";

import { useMemo, useOptimistic, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Pencil } from "lucide-react";
import { personColours } from "@discontent/component-library/components/Rewind/people";
import { Button } from "@discontent/component-library/components/ui/button";
import { Checkbox } from "@discontent/component-library/components/ui/checkbox";
import {
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogRoot,
  DialogTitle,
} from "@discontent/component-library/components/ui/dialog";
import { dropTimersOf } from "@discontent/timers/client/store";
import { TimerTray } from "@discontent/timers/components/TimerTray";
import { attachedDiffers, tagsOf } from "../controller/attached";
import { applyChanges } from "../controller/changes";
import {
  changePlan,
  planLines,
  planLists,
  withPlan,
  type PlanChange,
  type PlanLine,
} from "../controller/plan";
import type { TodoData } from "../controller/read";
import type { TodoButtons } from "../controller/types";
import { AddForm } from "./AddForm";
import { ClashCard } from "./CopyBar";
import { SHEET } from "./LifeSheet";
import { ListSheet } from "./ListSheets";
import { TodoForm } from "./TodoForm";
import { TodoRow } from "./TodoRow";
import { useButtons } from "./useButtons";
import { useSync } from "./useSync";
import { useToday } from "./useToday";
import { todoIdOf } from "./todoTimers";
import { newTodoId } from "./waiting";

/**
 * "What if": a list as it would be, to change as you like while the list stays
 * as it is. What you want of it goes on the list as one save.
 */
export function PlanScreen({
  data: { now: read, timeline, copy },
  id,
  buttons,
}: {
  data: TodoData;
  id: string;
  buttons: TodoButtons;
}) {
  const router = useRouter();
  const sync = useSync(copy);
  const { press, pending, problem } = useButtons(sync);
  const { changes } = sync;
  const now = useMemo(() => applyChanges(read, changes), [read, changes]);
  const stored = now.plans.find((one) => one.id === id);
  const [todos, change] = useOptimistic(
    stored?.todos ?? {},
    (before, next: PlanChange) => changePlan(now, { todos: before }, next),
  );
  const colour = useMemo(() => personColours(timeline.saves), [timeline]);
  const today = useToday();
  const [open, setOpen] = useState<string>();
  const [renaming, setRenaming] = useState(false);
  const [using, setUsing] = useState(false);
  if (!stored) return null;

  const plan = { ...stored, todos };
  const lists = planLists(now, plan);
  const [kind, from] = plan.of.split("/");
  const place = kind === "list" ? now.lists : now.together;
  const name = place.find((one) => one.id === from)?.name ?? "";
  const next = withPlan(now, plan).todos;
  const lines = planLines(now, plan);
  const differs = new Map(lines.map((line) => [line.id, line]));
  /* One that comes off stays in sight, where it is on the list. */
  const rows = [
    ...next.map((todo) => ({ todo, line: differs.get(todo.id) })),
    ...lines.flatMap((line) =>
      line.after || !line.before
        ? []
        : [{ todo: { ...line.before, id: line.id }, line }],
    ),
  ].sort((a, b) => a.todo.position - b.todo.position);
  const editing = next.find((todo) => todo.id === open);

  const plot = (step: PlanChange, then?: () => void, failed?: () => void) =>
    press(
      () => {
        change(step);
        return buttons.changePlan(id, step);
      },
      then,
      { failed },
    );
  const leave = () => router.replace(`/${plan.of}`);

  return (
    <>
      <header className="space-y-1">
        <div className="flex items-center gap-1">
          <Button asChild variant="ghost" size="icon" className="-ml-2 size-11">
            <Link href={`/${plan.of}`} aria-label={`Back to “${name}”`}>
              <ArrowLeft aria-hidden className="size-6" />
            </Link>
          </Button>
          <h1 className="min-w-0 flex-1 text-2xl leading-tight font-extrabold break-words">
            {plan.name}
          </h1>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="-mr-2 size-11"
            aria-label={`Change “${plan.name}”`}
            onClick={() => setRenaming(true)}
          >
            <Pencil aria-hidden className="size-5" />
          </Button>
        </div>
        <p className="text-muted-foreground">
          Try things here. “{name}” stays as it is.
        </p>
        {sync.away && (
          <p role="status" className="font-semibold">
            Out of reach, so nothing can change here.
          </p>
        )}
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
        {lists.map((list) => {
          const own = rows.filter(({ todo }) => todo.list === list.id);
          if (own.length === 0) return null;
          return (
            <section key={list.id} aria-label={list.name}>
              {kind === "together" && (
                <h2 className="mt-4 text-lg font-bold">{list.name}</h2>
              )}
              <ul className="divide-y">
                {own.map(({ todo, line }) => (
                  <TodoRow
                    key={todo.id}
                    todo={todo}
                    today={today}
                    colour={colour}
                    says={line && lineWords(line)}
                    marked={!!line}
                    onTick={
                      line && !line.after
                        ? undefined
                        : (checked) =>
                            plot({ name: "setDone", args: [todo.id, checked] })
                    }
                    onOpen={
                      line && !line.after ? undefined : () => setOpen(todo.id)
                    }
                    onPutBack={
                      line?.before
                        ? () => plot({ name: "leaveTodo", args: [todo.id] })
                        : undefined
                    }
                  />
                ))}
              </ul>
            </section>
          );
        })}
      </main>

      <footer className="bg-background sticky bottom-0 -mx-4 space-y-3 border-t px-4 pt-3 pb-4">
        <TimerTray
          onDone={(timer) => {
            const todo = todoIdOf(timer);
            dropTimersOf(todo);
            press(() => buttons.setDone(todo, true));
          }}
        />
        <AddForm
          lists={lists}
          onAdd={(list, title, attached, failed) =>
            plot(
              { name: "addTodo", args: [list, title, newTodoId(), attached] },
              undefined,
              failed,
            )
          }
        />
        <Button
          type="button"
          className="h-11 w-full text-base"
          disabled={lines.length === 0}
          onClick={() => setUsing(true)}
        >
          {lines.length === 0 ? "Nothing changed yet" : "Use this plan"}
        </Button>
      </footer>

      {editing && (
        <DialogRoot open onOpenChange={(open) => !open && setOpen(undefined)}>
          <DialogContent
            className={SHEET}
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              (event.currentTarget as HTMLElement).focus();
            }}
          >
            <DialogHeader className="text-left">
              <DialogTitle className="text-xl leading-snug break-words">
                {editing.title}
              </DialogTitle>
              <DialogDescription>Only in this plan.</DialogDescription>
            </DialogHeader>
            {problem && (
              <p role="alert" className="text-destructive font-semibold">
                {problem}
              </p>
            )}
            <TodoForm
              key={editing.id}
              todo={editing}
              tags={tagsOf(now.todos)}
              pending={pending}
              onSave={(edit) =>
                plot({ name: "editTodo", args: [editing.id, edit] }, () =>
                  setOpen(undefined),
                )
              }
              onMove={(move) =>
                plot({ name: "moveTodo", args: [editing.id, move] })
              }
              onDelete={() =>
                plot({ name: "deleteTodo", args: [editing.id] }, () =>
                  setOpen(undefined),
                )
              }
            />
          </DialogContent>
        </DialogRoot>
      )}
      {using && (
        <UseSheet
          lines={lines}
          name={name}
          pending={pending}
          problem={problem}
          onUse={(picked) => press(() => buttons.takePlan(id, picked), leave)}
          close={() => setUsing(false)}
        />
      )}
      {renaming && (
        <ListSheet
          heading="This plan"
          about="Its name, or the end of it."
          name={plan.name}
          save="Save"
          pending={pending}
          problem={problem}
          onSave={(next) =>
            press(
              () => buttons.renamePlan(id, next),
              () => setRenaming(false),
            )
          }
          close={() => setRenaming(false)}
        >
          <Button
            type="button"
            variant="outline"
            className="h-11"
            disabled={pending}
            onClick={() => press(() => buttons.dropPlan(id), leave)}
          >
            Drop this plan
          </Button>
        </ListSheet>
      )}
    </>
  );
}

/** Every change the plan makes, to pick the ones to keep. */
function UseSheet({
  lines,
  name,
  pending,
  problem,
  onUse,
  close,
}: {
  lines: PlanLine[];
  name: string;
  pending: boolean;
  problem?: string;
  onUse: (picked: string[]) => void;
  close: () => void;
}) {
  const [left, setLeft] = useState<string[]>([]);
  const picked = lines.flatMap(({ id }) => (left.includes(id) ? [] : [id]));
  return (
    <DialogRoot open onOpenChange={(open) => !open && close()}>
      <DialogContent className={SHEET}>
        <DialogHeader className="text-left">
          <DialogTitle className="text-xl leading-snug break-words">
            Put it on “{name}”
          </DialogTitle>
          <DialogDescription>
            Pick what to keep. The rest goes with the plan.
          </DialogDescription>
        </DialogHeader>
        {problem && (
          <p role="alert" className="text-destructive font-semibold">
            {problem}
          </p>
        )}
        <ul className="divide-y">
          {lines.map((line) => (
            <li key={line.id}>
              <label className="flex min-h-14 cursor-pointer items-center gap-3 py-1">
                <Checkbox
                  className="size-6 rounded-md [&_svg]:size-5"
                  checked={!left.includes(line.id)}
                  onCheckedChange={(checked) =>
                    setLeft((before) =>
                      checked === true
                        ? before.filter((one) => one !== line.id)
                        : [...before, line.id],
                    )
                  }
                />
                <span className="min-w-0 flex-1 text-lg leading-snug break-words">
                  {(line.after ?? line.before)?.title}
                  <span className="text-muted-foreground block text-sm">
                    {lineWords(line)}
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
        <Button
          type="button"
          className="h-11 w-full text-base"
          disabled={pending || picked.length === 0}
          onClick={() => onUse(picked)}
        >
          Use {picked.length} {picked.length === 1 ? "change" : "changes"}
        </Button>
      </DialogContent>
    </DialogRoot>
  );
}

/** What is different about a todo in the plan. */
function lineWords({ before, after }: PlanLine): string {
  if (!after) return "Comes off";
  if (!before) return "New";
  const differs = attachedDiffers(before, after);
  const said = (field: keyof typeof differs, name: string) =>
    field in differs &&
    (after[field] === undefined ? `No ${name}` : `${upper(name)} changed`);
  return [
    before.title !== after.title && `Was “${before.title}”`,
    before.done !== after.done &&
      (after.done ? "Ticked here" : "Unticked here"),
    said("note", "note"),
    /* One way to keep them turns into the other when there are more. */
    ("minutes" in differs || "timers" in differs) &&
      (after.minutes || after.timers ? "Timer changed" : "No timer"),
    said("scheduled", "day"),
    said("deadline", "deadline"),
    said("repeat", "repeating"),
    said("tags", "tags"),
    said("priority", "priority"),
    before.position !== after.position && "Moved",
  ]
    .filter(Boolean)
    .join(". ");
}

const upper = (text: string) => text[0].toUpperCase() + text.slice(1);
