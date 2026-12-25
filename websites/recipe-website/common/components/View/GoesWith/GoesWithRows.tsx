"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { CalendarPlusIcon, RefreshCwIcon } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { groupPrefillHref } from "../../../controller/groupPrefill";
import type { GoesWithPick, GoesWithSlotName } from "../../../util/goesWith";

const LABELS: Record<GoesWithSlotName, string> = {
  side: "Side",
  vegetable: "Vegetable",
  drink: "Drink",
};

/** One dish a slot, each with why, and Swap for the slot's next. */
export function GoesWithRows({
  main,
  slots,
  startPlan,
}: {
  main: { slug: string; name: string };
  slots: Array<{
    slot: GoesWithSlotName;
    picks: Array<GoesWithPick & { picture: ReactNode }>;
  }>;
  startPlan: boolean;
}) {
  const [turns, setTurns] = useState<Partial<Record<GoesWithSlotName, number>>>(
    {},
  );
  const [said, setSaid] = useState("");
  const shown = slots.map(({ slot, picks }) => ({
    slot,
    more: picks.length > 1,
    pick: picks[(turns[slot] ?? 0) % picks.length],
    next: picks[((turns[slot] ?? 0) + 1) % picks.length],
  }));

  return (
    <section
      data-testid="goes-with"
      aria-labelledby="goes-with-heading"
      className="@container container mx-auto p-2 print:hidden"
    >
      <h2
        id="goes-with-heading"
        className="mb-2 font-display text-lg font-semibold"
      >
        What goes with this
      </h2>
      <ul className="grid gap-2 @3xl:grid-cols-3">
        {shown.map(({ slot, pick, next, more }) => (
          <li
            key={slot}
            data-testid={`goes-with-${slot}`}
            className="flex min-w-0 items-center gap-2 rounded-lg border border-border bg-card p-2 text-card-foreground"
          >
            <Link
              href={`/recipe/${pick.slug}`}
              className="group flex min-w-0 flex-1 items-center gap-3 rounded-md"
            >
              <span className="size-14 shrink-0 overflow-hidden rounded-md bg-muted">
                {pick.picture}
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="font-semibold break-words group-hover:text-primary">
                  {pick.name}
                </span>
                <span className="text-sm text-muted-foreground">
                  {[LABELS[slot], pick.detail].filter(Boolean).join(" · ")}
                </span>
                <span className="text-sm" data-testid="goes-with-why">
                  {pick.why}
                </span>
              </span>
            </Link>
            {more && (
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="size-11 shrink-0"
                aria-label={`Another ${slot} instead of ${pick.name}`}
                onClick={() => {
                  setTurns({ ...turns, [slot]: (turns[slot] ?? 0) + 1 });
                  setSaid(`${LABELS[slot]}: ${next.name}. ${next.why}.`);
                }}
              >
                <RefreshCwIcon aria-hidden />
              </Button>
            )}
          </li>
        ))}
      </ul>
      <p role="status" className="sr-only">
        {said}
      </p>
      {startPlan && (
        <Button asChild className="mt-3 h-11 w-full sm:w-auto">
          <Link
            href={groupPrefillHref({
              name: main.name,
              items: [
                { recipe: main.slug, label: "Main" },
                ...shown.map(({ slot, pick }) => ({
                  recipe: pick.slug,
                  label: LABELS[slot],
                })),
              ],
            })}
          >
            <CalendarPlusIcon aria-hidden />
            Start a plan with these {shown.length + 1}
          </Link>
        </Button>
      )}
    </section>
  );
}
