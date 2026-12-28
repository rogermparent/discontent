"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Input } from "@discontent/component-library/components/ui/input";
import type { Attached } from "../controller/attached";
import { dayHere } from "../controller/dates";
import { readQuick } from "../controller/quick";
import { TITLE_LIMIT, type TodoList, type WithId } from "../controller/types";

/**
 * A new todo in one line, and which list it goes on where there are more. What
 * the line attaches to it (`controller/quick.ts`) shows above it before it is
 * added, and a tap keeps it as words instead.
 */
export function AddForm({
  lists,
  onAdd,
}: {
  lists: readonly WithId<TodoList>[];
  /** `failed` puts the words back, unless others were typed meanwhile. */
  onAdd: (
    list: string,
    title: string,
    attached: Attached,
    failed: () => void,
  ) => void;
}) {
  const [text, setText] = useState("");
  const [asWords, setAsWords] = useState<string[]>([]);
  const [target, setTarget] = useState(lists[0]?.id ?? "");
  const addTo = lists.some(({ id }) => id === target) ? target : lists[0]?.id;
  /* Nothing is typed on the server, so its day is never asked. */
  const quick = text ? readQuick(text, dayHere(), asWords) : undefined;
  return (
    <form
      className="flex flex-wrap gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (!quick?.title || !addTo) return;
        setText("");
        setAsWords([]);
        onAdd(addTo, quick.title, quick.attached, () =>
          setText((typed) => typed || text),
        );
      }}
    >
      {quick && quick.parts.length > 0 && (
        <ul
          aria-label="Attached to it"
          className="flex w-full flex-wrap gap-2"
          data-testid="quick"
        >
          {quick.parts.map(({ typed, words }, index) => (
            <li key={`${index} ${words}`} className="max-w-full">
              <Button
                type="button"
                variant="secondary"
                className="h-auto min-h-11 text-left text-base whitespace-normal"
                onClick={() => setAsWords([...asWords, typed])}
              >
                {words}
                <X aria-hidden />
                <span className="sr-only">
                  , keep “{typed.trim()}” as words
                </span>
              </Button>
            </li>
          ))}
        </ul>
      )}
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
        placeholder="Add a todo, by fri #home 30m"
        className="h-11 min-w-0 flex-1 text-base"
        enterKeyHint="done"
        maxLength={TITLE_LIMIT}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          if (!event.target.value) setAsWords([]);
        }}
      />
      <Button className="size-11" size="icon" aria-label="Add">
        <Plus aria-hidden className="size-5" />
      </Button>
    </form>
  );
}
