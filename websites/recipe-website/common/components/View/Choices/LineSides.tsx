"use client";

import { cn } from "@discontent/component-library/lib/utils";
import { lineChoiceAt } from "../../../util/alternatives";
import { useChoices } from "./index";

const SIDE =
  "touch-tall inline-flex min-h-9 max-w-full cursor-pointer items-center rounded-full border px-3 py-1 text-left leading-tight outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50";

/**
 * The two things (or more) an "X or Y" line names, as buttons under it
 * (`docs/pick-a-side.md`): one tap and the line says that one alone, here, in
 * the steps, in the cook view and on the list. Pressed again, or "Show both",
 * and it is as written. None under a line a plan filled in, which says
 * something else by now.
 */
export function LineSides({
  line,
  className,
}: {
  line: number;
  className?: string;
}) {
  const context = useChoices();
  const choice = context && lineChoiceAt(context.choices, line);
  if (!choice || context.path.filled?.includes(line)) return null;
  const { key, label, sides } = choice;
  const picked = context.path.picks[key];
  return (
    <div
      role="group"
      aria-label={`Which one: ${label}`}
      data-testid="line-sides"
      className={cn(
        "flex flex-row flex-wrap items-center gap-2 text-sm print:hidden",
        className,
      )}
    >
      {sides.map((side) => (
        <button
          key={side.slug}
          type="button"
          aria-pressed={picked === side.slug}
          className={cn(
            SIDE,
            picked === side.slug
              ? "border-primary bg-primary font-semibold text-primary-foreground"
              : "border-border bg-card text-foreground hover:bg-accent hover:text-accent-foreground",
          )}
          onClick={() =>
            context.choose(key, picked === side.slug ? "" : side.slug)
          }
        >
          {side.label}
        </button>
      ))}
      {picked && (
        <button
          type="button"
          data-testid="line-pick-as-written"
          className="touch-tall inline-flex min-h-9 items-center rounded-sm px-1 text-muted-foreground underline underline-offset-2 hover:text-foreground"
          onClick={() => context.choose(key, "")}
        >
          {sides.length > 2 ? "Show all" : "Show both"}
        </button>
      )}
    </div>
  );
}
