"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpToLine, Trash2 } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Input } from "@discontent/component-library/components/ui/input";
import { Label } from "@discontent/component-library/components/ui/label";
import { Textarea } from "@discontent/component-library/components/ui/textarea";
import { attachedDiffers, withAttached } from "../controller/attached";
import {
  NOTE_LIMIT,
  TITLE_LIMIT,
  type Move,
  type Todo,
  type TodoEdit,
} from "../controller/types";
import { AttachedFields, draftOf, fromDraft } from "./AttachedFields";

const MOVE_BUTTONS = [
  { move: "top", label: "To the top", Icon: ArrowUpToLine },
  { move: "up", label: "Up", Icon: ArrowUp },
  { move: "down", label: "Down", Icon: ArrowDown },
] as const;

/** A todo's words and all it carries, its place on the list, and its end. */
export function TodoForm({
  todo,
  tags,
  pending,
  onSave,
  onMove,
  onDelete,
}: {
  todo: Todo;
  /** The ones in use, to pick from. */
  tags: readonly string[];
  pending: boolean;
  onSave: (edit: TodoEdit) => void;
  onMove: (move: Move) => void;
  onDelete: () => void;
}) {
  const [title, setTitle] = useState(todo.title);
  const [note, setNote] = useState(todo.note ?? "");
  const [draft, setDraft] = useState(() => draftOf(todo));
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        /* Only what changed, so what another device did meanwhile stays. */
        const next = withAttached(todo, fromDraft(draft));
        onSave({ ...attachedDiffers(todo, next), title, note });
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
      <AttachedFields id="todo" draft={draft} onChange={setDraft} tags={tags} />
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
