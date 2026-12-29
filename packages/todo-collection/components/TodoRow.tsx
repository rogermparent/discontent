"use client";

import type { ReactNode } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Checkbox } from "@discontent/component-library/components/ui/checkbox";
import type { PersonColour } from "@discontent/component-library/components/Rewind/people";
import { cn } from "@discontent/component-library/lib/utils";
import type { Todo, WithId } from "../controller/types";
import { TodoFacts } from "./TodoFacts";

/**
 * One todo: a box to tick, and its words, which open everything that ever
 * happened to it. While the page is back in time it can only be put back.
 */
export function TodoRow({
  todo,
  today = "",
  tickedBy,
  colour,
  says,
  marked,
  timer,
  onTick,
  onOpen,
  onPutBack,
}: {
  todo: WithId<Todo>;
  /** For what is due; left out back in time. */
  today?: string;
  tickedBy?: string;
  colour: (name: string) => PersonColour;
  /** What is different about it here, in a few words. */
  says?: string;
  /** Stand out from the ones around it. */
  marked?: boolean;
  /** Its timer, or a way to start it. */
  timer?: ReactNode;
  /** Left out back in time. */
  onTick?: (done: boolean) => void;
  /** Left out for one that is still being added. */
  onOpen?: () => void;
  /** It isn't the same now, on the list. */
  onPutBack?: () => void;
}) {
  return (
    <li
      className={cn(
        "flex min-h-14 items-center gap-1",
        marked && "bg-accent text-accent-foreground pr-1",
      )}
      data-testid="todo"
    >
      <label className="flex size-12 shrink-0 cursor-pointer items-center justify-center has-disabled:cursor-default">
        <Checkbox
          className="size-6 rounded-md disabled:opacity-100 [&_svg]:size-5"
          aria-label={todo.title}
          checked={todo.done}
          disabled={!onTick}
          onCheckedChange={(checked) => onTick?.(checked === true)}
        />
      </label>
      <button
        type="button"
        className="focus-visible:ring-ring min-h-12 min-w-0 flex-1 rounded-md py-1 text-left outline-none focus-visible:ring-[3px]"
        disabled={!onOpen}
        onClick={onOpen}
      >
        <span
          className={cn(
            "block text-lg leading-snug break-words",
            todo.done && "text-muted-foreground line-through",
          )}
        >
          {todo.title}
        </span>
        <TodoFacts todo={todo} today={today} />
        {todo.note && (
          <span className="text-muted-foreground block text-sm break-words whitespace-pre-line">
            {todo.note}
          </span>
        )}
        {says && (
          <span
            className={cn(
              "block text-sm break-words",
              marked ? "font-semibold" : "text-muted-foreground",
            )}
          >
            {says}
          </span>
        )}
      </button>
      {timer}
      {todo.done && tickedBy && (
        <span className="text-muted-foreground flex shrink-0 items-center gap-1.5 px-1 text-sm">
          <span
            aria-hidden
            className={cn("size-2.5 rounded-full", colour(tickedBy).fill)}
          />
          {tickedBy}
        </span>
      )}
      {onPutBack && (
        <Button
          type="button"
          variant="outline"
          className="h-11 shrink-0"
          aria-label={`Put back “${todo.title}”`}
          onClick={onPutBack}
        >
          Put back
        </Button>
      )}
    </li>
  );
}
