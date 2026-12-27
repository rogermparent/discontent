"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpToLine, Trash2 } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import {
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogRoot,
  DialogTitle,
} from "@discontent/component-library/components/ui/dialog";
import { Input } from "@discontent/component-library/components/ui/input";
import { Label } from "@discontent/component-library/components/ui/label";
import { Textarea } from "@discontent/component-library/components/ui/textarea";
import type { PersonColour } from "@discontent/component-library/components/Rewind/people";
import { cn } from "@discontent/component-library/lib/utils";
import {
  NOTE_LIMIT,
  TITLE_LIMIT,
  type Todo,
  type TodoButtons,
  type WithId,
} from "../controller/types";
import { sameTodo, type TodoHistory } from "./history";
import type { useButtons } from "./useButtons";

/** The sheets of a phone-sized app: near the top, and scrolling inside. */
export const SHEET =
  "max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] grid-cols-[minmax(0,1fr)] overflow-y-auto p-4";

const MOVE_BUTTONS = [
  { move: "top", label: "To the top", Icon: ArrowUpToLine },
  { move: "up", label: "Up", Icon: ArrowUp },
  { move: "down", label: "Down", Icon: ArrowDown },
] as const;

/** One todo's whole life: every change to it, and a way back to each. */
export function LifeSheet({
  id,
  todo,
  history,
  colour,
  when,
  buttons,
  act,
  close,
}: {
  id: string;
  /** As it is now; undefined once it was deleted. */
  todo?: WithId<Todo>;
  history: TodoHistory;
  colour: (name: string) => PersonColour;
  when: (at: number) => string;
  buttons: TodoButtons;
  act: ReturnType<typeof useButtons>;
  close: () => void;
}) {
  const life = history.lifeOf(id);
  const latest = todo ?? life.find(({ after }) => after)?.after;
  const [title, setTitle] = useState(todo?.title ?? "");
  const [note, setNote] = useState(todo?.note ?? "");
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
        {todo && (
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              const edit = { title, note };
              press(() => buttons.editTodo(id, edit), close, {
                later: { name: "editTodo", args: [id, edit] },
              });
            }}
          >
            <div className="space-y-1">
              <Label htmlFor="todo-title">What to do</Label>
              <Input
                id="todo-title"
                className="h-11 text-base"
                required
                maxLength={TITLE_LIMIT}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="todo-note">Note</Label>
              <Textarea
                id="todo-note"
                className="text-base"
                maxLength={NOTE_LIMIT}
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
            </div>
            <Button className="h-11 w-full text-base" disabled={pending}>
              Save
            </Button>
            <div className="grid grid-cols-3 gap-2">
              {MOVE_BUTTONS.map(({ move, label, Icon }) => (
                <Button
                  key={move}
                  type="button"
                  variant="outline"
                  className="h-11"
                  disabled={pending}
                  onClick={() => press(() => buttons.moveTodo(id, move))}
                >
                  <Icon aria-hidden />
                  {label}
                </Button>
              ))}
            </div>
            <Button
              type="button"
              variant="outline"
              className="h-11 w-full"
              disabled={pending}
              onClick={() =>
                press(() => buttons.deleteTodo(id), close, {
                  later: { name: "deleteTodo", args: [id] },
                })
              }
            >
              <Trash2 aria-hidden />
              Delete
            </Button>
          </form>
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
