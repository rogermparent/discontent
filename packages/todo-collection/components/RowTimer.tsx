"use client";

import { Play } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { useTimers } from "@discontent/timers/client/store";
import { Countdown } from "@discontent/timers/components/Countdown";
import { shortLength } from "@discontent/timers/components/LengthFields";
import type { Todo, WithId } from "../controller/types";
import { rowTimer, start } from "./todoTimers";

/** A todo's timer on its row: start the one that is next, or see how it is. */
export function RowTimer({
  todo,
  onOpen,
}: {
  todo: WithId<Todo>;
  /** Where it is paused and ended. */
  onOpen: () => void;
}) {
  const { timers } = useTimers();
  const { timer, next } = rowTimer(todo, timers);
  if (timer) {
    return (
      <Button
        type="button"
        variant="ghost"
        className="h-11 shrink-0 flex-col gap-0 px-2 text-base font-bold"
        onClick={onOpen}
      >
        <span className="sr-only">Timer of {timer.label}</span>{" "}
        <Countdown timer={timer} />
      </Button>
    );
  }
  return next ? (
    <Button
      type="button"
      variant="outline"
      className="h-auto min-h-11 max-w-36 shrink-0 px-3 text-base whitespace-normal"
      onClick={() => start(todo, next)}
    >
      <Play aria-hidden />
      <span className="min-w-0 text-left leading-tight">
        <span className={next.name ? "block break-words" : "sr-only"}>
          <span className="sr-only">Start</span> {next.name || todo.title}
        </span>{" "}
        {shortLength(next.minutes)}
      </span>
    </Button>
  ) : null;
}
