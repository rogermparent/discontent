import type { ReactNode } from "react";
import { CalendarDays, Flag, Repeat } from "lucide-react";
import { cn } from "@discontent/component-library/lib/utils";
import {
  daysFrom,
  dayOf,
  nearWords,
  repeatWords,
  stampWords,
} from "../controller/dates";
import type { Todo } from "../controller/types";

/** "Today" and the like, in the middle of a line. */
const inLine = (words: string) =>
  words.replace(/^(Today|Tomorrow|Yesterday)/, (word) => word.toLowerCase());

function dueWords(deadline: string, today: string) {
  const days = today ? daysFrom(today, dayOf(deadline)) : 0;
  return days < 0
    ? `${-days} ${days === -1 ? "day" : "days"} late`
    : `Due ${inLine(stampWords(deadline, today))}`;
}

/** What is attached to a todo, on its row: small, and only what there is. */
export function TodoFacts({
  todo: { done, priority, scheduled, deadline, repeat, lastDone, tags = [] },
  today,
}: {
  todo: Todo;
  /** "" back in time, where nothing is late. */
  today: string;
}) {
  const late = !done && !!today && !!deadline && dayOf(deadline) < today;
  const facts: ReactNode[] = [
    priority && (
      <Fact
        key="priority"
        className={cn("font-bold", priority === "A" && "text-destructive")}
      >
        <span className="sr-only">Priority</span> {priority}
      </Fact>
    ),
    deadline && !done && (
      <Fact
        key="deadline"
        className={cn("font-semibold", late && "text-destructive")}
      >
        <Flag aria-hidden className="size-3.5" />
        {dueWords(deadline, today)}
      </Fact>
    ),
    scheduled && !done && (
      <Fact key="scheduled">
        <CalendarDays aria-hidden className="size-3.5" />
        <span className="sr-only">On</span> {stampWords(scheduled, today)}
      </Fact>
    ),
    repeat && !done && (
      <Fact key="repeat">
        <Repeat aria-hidden className="size-3.5" />
        {repeatWords(repeat)}
        {lastDone && today && `, last ${inLine(nearWords(lastDone, today))}`}
      </Fact>
    ),
    ...tags.map((tag) => <Fact key={`#${tag}`}>#{tag}</Fact>),
  ].filter(Boolean);
  if (facts.length === 0) return null;
  return (
    <span className="text-muted-foreground flex flex-wrap gap-x-3 text-sm">
      {facts}
    </span>
  );
}

function Fact({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <span className={cn("inline-flex items-center gap-1", className)}>
      {children}
    </span>
  );
}
