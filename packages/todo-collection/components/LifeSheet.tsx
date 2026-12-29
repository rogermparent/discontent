"use client";

import { Repeat } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import {
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogRoot,
  DialogTitle,
} from "@discontent/component-library/components/ui/dialog";
import type { PersonColour } from "@discontent/component-library/components/Rewind/people";
import { dropTimersOf } from "@discontent/timers/client/store";
import { TimerControls } from "@discontent/timers/components/TimerControls";
import { cn } from "@discontent/component-library/lib/utils";
import { timersOf } from "../controller/attached";
import type { Todo, TodoButtons, WithId } from "../controller/types";
import { sameTodo, type TodoHistory } from "./history";
import { TodoForm } from "./TodoForm";
import { timerOf } from "./todoTimers";
import type { Todos } from "./useTodos";

/** The sheets of a phone-sized app: near the top, and scrolling inside. */
export const SHEET =
  "max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] grid-cols-[minmax(0,1fr)] overflow-y-auto p-4";

/** One todo's whole life: every change to it, and a way back to each. */
export function LifeSheet({
  id,
  todo,
  history,
  colour,
  when,
  buttons,
  todos: { act, make, tags },
  template,
  close,
}: {
  id: string;
  /** As it is now; undefined once it was deleted. */
  todo?: WithId<Todo>;
  history: TodoHistory;
  colour: (name: string) => PersonColour;
  when: (at: number) => string;
  buttons: TodoButtons;
  todos: Todos;
  /** There is one for it already. */
  template: boolean;
  close: () => void;
}) {
  const life = history.lifeOf(id);
  const latest = todo ?? life.find(({ after }) => after)?.after;
  const { press, pending, problem } = act;
  return (
    <DialogRoot open onOpenChange={(open) => !open && close()}>
      {/* Not into the first field: on a phone that brings the keyboard up. */}
      <DialogContent
        className={SHEET}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus();
        }}
      >
        <DialogHeader className="text-left">
          <DialogTitle className="text-xl leading-snug break-words">
            {latest?.title ?? "Deleted"}
          </DialogTitle>
          <DialogDescription>
            {todo ? "Every change is kept." : "Deleted, and still here."}
          </DialogDescription>
        </DialogHeader>
        {problem && (
          <p role="alert" className="text-destructive font-semibold">
            {problem}
          </p>
        )}
        {todo && !todo.done && <TimersOf todo={todo} />}
        {todo && (
          <TodoForm
            todo={todo}
            tags={tags}
            pending={pending}
            onSave={(edit) =>
              make({ name: "editTodo", args: [id, edit] }, close)
            }
            onMove={(move) => press(() => buttons.moveTodo(id, move))}
            onDelete={() => {
              dropTimersOf(id);
              make({ name: "deleteTodo", args: [id] }, close);
            }}
          />
        )}
        {todo && !template && (
          <Button
            type="button"
            variant="outline"
            className="h-11"
            disabled={pending}
            onClick={() => press(() => buttons.saveTemplate(todo), close)}
          >
            <Repeat aria-hidden />
            Make it a template
          </Button>
        )}
        <section aria-labelledby="life-heading" className="space-y-1">
          <h3 id="life-heading" className="font-bold">
            Its history
          </h3>
          <ol className="divide-y" data-testid="life">
            {life.map(({ save, words, after }) => (
              <li key={save.id} className="flex items-center gap-3 py-2">
                <span
                  aria-hidden
                  className={cn(
                    "size-3 shrink-0 rounded-full",
                    colour(save.by).fill,
                  )}
                />
                <p className="min-w-0 flex-1 break-words">
                  <span className="font-semibold">{save.by}</span> {words}
                  <span className="text-muted-foreground block text-sm">
                    {when(save.at)}
                  </span>
                </p>
                {after && !sameTodo(after, todo) && (
                  <Button
                    type="button"
                    variant="outline"
                    className="h-11 shrink-0"
                    disabled={pending}
                    onClick={() =>
                      press(() => buttons.putBackTodo(id, save.id), close)
                    }
                  >
                    Put back
                  </Button>
                )}
              </li>
            ))}
          </ol>
        </section>
      </DialogContent>
    </DialogRoot>
  );
}

/** Each of its timers, and its own where it was started without a length. */
function TimersOf({ todo }: { todo: WithId<Todo> }) {
  const timers = timersOf(todo);
  if (timers.length === 0) return <TimerControls what={timerOf(todo)} />;
  return timers.map((timer) => (
    <div key={timer.id} className="space-y-1">
      {timers.length > 1 && (
        <h3 className="font-bold">{timer.name || todo.title}</h3>
      )}
      <TimerControls what={timerOf(todo, timer)} seconds={timer.minutes * 60} />
    </div>
  ));
}
