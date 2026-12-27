"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Input } from "@discontent/component-library/components/ui/input";
import { TITLE_LIMIT, type TodoList, type WithId } from "../controller/types";

/** The words of a new todo, and which list it goes on where there are more. */
export function AddForm({
  lists,
  onAdd,
}: {
  lists: readonly WithId<TodoList>[];
  /** `failed` puts the words back, unless others were typed meanwhile. */
  onAdd: (list: string, title: string, failed: () => void) => void;
}) {
  const [text, setText] = useState("");
  const [target, setTarget] = useState(lists[0]?.id ?? "");
  const addTo = lists.some(({ id }) => id === target) ? target : lists[0]?.id;
  return (
    <form
      className="flex flex-wrap gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        const title = text.trim();
        if (!title || !addTo) return;
        setText("");
        onAdd(addTo, title, () => setText((typed) => typed || title));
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
  );
}
