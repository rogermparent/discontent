"use client";

import { useState } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { cn } from "@discontent/component-library/lib/utils";
import { appState } from "../../../state/appState";
import {
  cookClock,
  cookProgress,
  type CookClock,
  type CookProgress,
} from "../../../state/kinds";
import { useAppState } from "../../../state/useAppState";
import { changeProgress, stepElsewhere, type TickList } from "./cookProgress";

/**
 * "Clear ticks", there once something is ticked, and then "Ticks cleared.
 * Undo" in its place. Undo has no clock on it: it stays until the next tick
 * or until the page is left, since a cook may look up a minute later. The one
 * button changes its words, so a keyboard's focus stays where it was.
 */
export function ClearTicks({
  about,
  list,
  ticks,
  of,
  size = "default",
  className,
}: {
  /** Whose ticks (`useCookAbout`). */
  about: string;
  list: TickList;
  /** Every tick the list on the page has. */
  ticks: readonly string[];
  /** What they are on, for a reader who can't see the list. */
  of: "ingredients" | "steps";
  size?: "default" | "sm";
  className?: string;
}) {
  const [kept] = useAppState(cookProgress, about);
  const [before, setBefore] = useState<{
    about: string;
    kept: CookProgress;
    clock?: CookClock;
  } | null>(null);
  const some = (kept?.[list] ?? []).some((tick) => ticks.includes(tick));
  /* Ticked again: what was cleared before that is let go. */
  if (some && before) setBefore(null);
  const undo = !some && before?.about === about ? before : undefined;
  if (!some && !undo) return null;

  const change = (update: (now: CookProgress) => CookProgress) =>
    changeProgress(about, update);
  const clear = () => {
    if (!kept) return;
    const clock = appState().get(cookClock, about);
    change((now) =>
      list === "done"
        ? stepElsewhere({ ...now, done: [] })
        : { ...now, gathered: [] },
    );
    setBefore({ about, kept, ...(clock ? { clock } : {}) });
  };
  const putBack = () => {
    if (!undo) return;
    /* How long it has taken (`cookClock.ts`): clearing the steps started it
       over, and putting ticks back is no moment of the cooking. */
    const clock =
      list === "done" ? undo.clock : appState().get(cookClock, about);
    change((now) => ({
      ...now,
      [list]: undo.kept[list],
      /* Where the cook view was went with the steps. */
      ...(list === "done" && now.step === undefined
        ? { step: undo.kept.step }
        : {}),
    }));
    appState().set(cookClock, about, clock);
    setBefore(null);
  };

  const label = undo ? "Undo" : "Clear ticks";
  return (
    <div className={cn("flex items-center print:hidden", className)}>
      <span role="status" className={cn("text-sm", undo && "mr-2")}>
        {undo ? "Ticks cleared." : ""}
      </span>
      <Button
        type="button"
        size={size}
        variant="secondary"
        className="touch-tall"
        aria-label={`${label}, ${of}`}
        onClick={undo ? putBack : clear}
      >
        {label}
      </Button>
    </div>
  );
}
