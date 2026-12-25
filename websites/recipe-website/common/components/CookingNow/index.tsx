"use client";

import { useEffect, useRef } from "react";
import Link, { useLinkStatus } from "next/link";
import { CookingPot, X } from "lucide-react";
import { cn } from "@discontent/component-library/lib/utils";
import { cookingNow, type CookingDish } from "../../state/kinds";
import { useAppState } from "../../state/useAppState";
import { remainingMs, type KitchenTimer } from "../../util/kitchenTimers";
import { formatCountdown } from "../../util/timeText";
import { dishHref, dishStep, dishTimer, dropDish } from "./cookingNow";

/*
 * Several dishes on the go: the row of them in the cook view, and the strip
 * at the foot of every other page, above the phone's tab bar. What they are
 * is `cookingNow.ts`; the strip sits in the timers' tray (`View/Timers`),
 * whose room everything else at the foot of a page already leaves.
 *
 * A running timer shown on a dish here is not a row in the tray as well. It
 * is paused or cancelled in its dish's cook view, a tap away.
 */

const NONE: readonly CookingDish[] = [];

export function useCookingDishes(): readonly CookingDish[] {
  return useAppState(cookingNow)[0] ?? NONE;
}

const FOCUS =
  "outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50";

/** The next dish's page is on its way. */
function Opening({ children }: { children: string }) {
  return useLinkStatus().pending ? "opening…" : children;
}

/** The strip's countdown, on the page as the tray's rows are: a page with a
 * timer going isn't left without asking (`timersRunning`). */
export function CookingStrip({
  dish,
  more,
  timer,
  now,
}: {
  dish: CookingDish;
  /** How many others there are. */
  more: number;
  /** The timer it shows, running. */
  timer?: KitchenTimer;
  now: number;
}) {
  const left = timer && formatCountdown(remainingMs(timer, now));
  return (
    <nav
      aria-label="Cooking now"
      data-testid="cooking-strip"
      className="flex items-center rounded-lg border border-primary bg-primary text-primary-foreground shadow-sm"
    >
      <Link
        href={dishHref(dish)}
        className={cn(
          "flex min-h-14 min-w-0 flex-1 items-center gap-1.5 rounded-lg py-1.5 pl-1",
          FOCUS,
        )}
      >
        {/* As wide as a timer row's button above it. */}
        <span className="flex size-10 shrink-0 items-center justify-center">
          <CookingPot aria-hidden="true" className="size-5" />
        </span>
        <span className="min-w-0 flex-1 text-sm leading-tight">
          <b className="block truncate text-base leading-tight font-semibold">
            {dish.name}
          </b>
          <span className="block truncate">
            <Opening>
              {`${dishStep(dish)}${
                more > 0
                  ? ` · ${more} more ${more === 1 ? "dish" : "dishes"}`
                  : ""
              }`}
            </Opening>
          </span>
        </span>
        {timer && (
          <span
            data-timer-status={timer.status}
            className="font-mono text-xl font-semibold tabular-nums"
          >
            <span className="sr-only">{`${timer.label}: `}</span>
            {left}
            <span className="sr-only"> left</span>
          </span>
        )}
      </Link>
      <button
        type="button"
        onClick={() => dropDish(dish.slug)}
        aria-label={`Done cooking ${dish.name}`}
        className={cn(
          "inline-flex size-10 mx-1 shrink-0 items-center justify-center rounded-md hover:bg-current/10",
          FOCUS,
        )}
      >
        <X aria-hidden="true" className="size-4" />
      </button>
    </nav>
  );
}

const chipClass =
  "flex min-h-14 min-w-28 max-w-48 flex-1 flex-col justify-center gap-0.5 rounded-lg border px-3 py-1.5 text-sm leading-tight";

/**
 * The cook view's row of dishes, once there is another to go to. The one on
 * screen says its step; the others their timer, when one is going.
 */
export function DishSwitch({
  slug,
  name,
  words,
  timers,
  now,
}: {
  /** The recipe on screen; a drink, or one just finished, is no dish. */
  slug: string;
  name: string;
  /** Where it is: "step 2 of 6". */
  words: string;
  timers: readonly KitchenTimer[];
  now: number;
}) {
  const dishes = useCookingDishes();
  const current = useRef<HTMLSpanElement>(null);
  const alone = dishes.every((dish) => dish.slug === slug);
  /* In sight in a long row, without moving the page. */
  useEffect(() => {
    const chip = current.current;
    const row = chip?.parentElement;
    if (chip && row) row.scrollLeft = chip.offsetLeft - row.offsetLeft - 48;
  }, [alone]);
  if (alone) return null;
  const here = (
    <span
      key={slug}
      ref={current}
      aria-current="true"
      className={cn(
        chipClass,
        "border-primary bg-primary text-primary-foreground",
      )}
    >
      <b className="truncate font-semibold">{name}</b>
      <span className="truncate font-mono text-xs">{words}</span>
    </span>
  );
  return (
    <nav
      aria-label="Dishes on the go"
      data-testid="dish-switch"
      className="-mx-4 flex gap-1.5 overflow-x-auto px-4 py-1"
    >
      {dishes.map((dish) => {
        if (dish.slug === slug) return here;
        const timer = dishTimer(dish, timers, now);
        return (
          <Link
            key={dish.slug}
            href={dishHref(dish)}
            /* Going between dishes is no trail to walk back through. */
            replace
            className={cn(
              chipClass,
              "border-border bg-card text-card-foreground hover:border-primary",
              FOCUS,
            )}
          >
            <b className="truncate font-semibold">{dish.name}</b>
            <span
              className="truncate font-mono text-xs tabular-nums"
              data-timer-status={timer?.status}
            >
              <Opening>
                {!timer
                  ? dishStep(dish)
                  : timer.status === "done"
                    ? "timer done"
                    : `${formatCountdown(remainingMs(timer, now))} left`}
              </Opening>
            </span>
          </Link>
        );
      })}
      {!dishes.some((dish) => dish.slug === slug) && here}
    </nav>
  );
}

/** The running timers a cook view's row already shows (`DishSwitch`). */
export function useTimersOnChips(
  slug: string,
  timers: readonly KitchenTimer[],
  now: number,
): ReadonlySet<string> {
  return new Set(
    useCookingDishes().flatMap((dish) => {
      const timer =
        dish.slug === slug ? undefined : dishTimer(dish, timers, now);
      return timer?.status === "running" ? [timer.id] : [];
    }),
  );
}
