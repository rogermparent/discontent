"use client";

import { Play } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { startTimer, useTimers } from "@discontent/timers/client/store";
import { Countdown } from "@discontent/timers/components/Countdown";
import { shortLength } from "@discontent/timers/components/LengthFields";
import type { Todo, WithId } from "../controller/types";
import { timerOf } from "./useTemplates";

/** A todo's timer on its row: start it, or see how it stands. */
export function RowTimer({
  todo,
  onOpen,
}: {
  todo: WithId<Todo>;
  /** Where it is paused and ended. */
  onOpen: () => void;
}) {
  const { timers } = useTimers();
  const timer = timers.find(({ id }) => id === todo.id);
  const { minutes, title } = todo;
  if (timer) {
    return (
      <Button
        type="button"
        variant="ghost"
        className="h-11 shrink-0 px-2 text-base font-bold"
        onClick={onOpen}
      >
        <span className="sr-only">Timer of {title}</span>{" "}
        <Countdown timer={timer} />
      </Button>
    );
  }
  return minutes ? (
    <Button
      type="button"
      variant="outline"
      className="h-11 shrink-0 text-base"
      onClick={() => startTimer(timerOf(todo), minutes * 60)}
    >
      <Play aria-hidden />
      <span className="sr-only">Start {title}</span> {shortLength(minutes)}
    </Button>
  ) : null;
}
