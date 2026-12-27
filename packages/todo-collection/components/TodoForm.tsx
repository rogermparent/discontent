"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpToLine, Trash2 } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Input } from "@discontent/component-library/components/ui/input";
import { Label } from "@discontent/component-library/components/ui/label";
import { Textarea } from "@discontent/component-library/components/ui/textarea";
import { LengthFields } from "@discontent/timers/components/LengthFields";
import {
  NOTE_LIMIT,
  TITLE_LIMIT,
  type Move,
  type Todo,
  type TodoEdit,
} from "../controller/types";

const MOVE_BUTTONS = [
  { move: "top", label: "To the top", Icon: ArrowUpToLine },
  { move: "up", label: "Up", Icon: ArrowUp },
  { move: "down", label: "Down", Icon: ArrowDown },
] as const;

/** A todo's words, note and timer, its place on the list, and the end of it. */
export function TodoForm({
  todo,
  pending,
  onSave,
  onMove,
  onDelete,
}: {
  todo: Todo;
  pending: boolean;
  onSave: (edit: TodoEdit) => void;
  onMove: (move: Move) => void;
  onDelete: () => void;
}) {
  const [title, setTitle] = useState(todo.title);
  const [note, setNote] = useState(todo.note ?? "");
  const [minutes, setMinutes] = useState(todo.minutes ?? 0);
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        onSave({ title, note, minutes });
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
      <LengthFields id="todo" minutes={minutes} onChange={setMinutes} />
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
            onClick={() => onMove(move)}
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
        onClick={onDelete}
      >
        <Trash2 aria-hidden />
        Delete
      </Button>
    </form>
  );
}
