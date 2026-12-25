"use client";

import { useEffect, useRef, useState } from "react";
import { AlarmClockPlus, Minus, Plus, TimerIcon } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Input } from "@discontent/component-library/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@discontent/component-library/components/ui/sheet";
import { cn } from "@discontent/component-library/lib/utils";
import {
  OWN_TIMER_NAME_MAX,
  TIMER_LONGEST_MS,
} from "../../../util/kitchenTimers";
import { durationWords } from "../../../util/timeText";
import {
  useRegisterPaletteActions,
  type PaletteAction,
} from "../../CommandPalette/actionSlot";
import { askNewTimer, NEW_TIMER } from "./askNewTimer";

/*
 * A timer for anything: a name and minutes, with no recipe behind it. The
 * sheet is the kitchen's (`KitchenTimers`), above every page. It opens from
 * the cook view, the phone's menu and search's Actions.
 */

const PRESETS = [5, 10, 15, 20, 30, 45];
const FIRST = 15;
const LONGEST = TIMER_LONGEST_MS / 60_000;

const PALETTE: readonly PaletteAction[] = [
  {
    value: "action:new-timer",
    name: "New timer",
    keywords: ["timer", "alarm", "clock", "minutes", "countdown"],
    icon: AlarmClockPlus,
    run: askNewTimer,
  },
];

export function NewTimer({
  open,
  onOpenChange,
  onStart,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onStart: (name: string, minutes: number) => void;
}) {
  useRegisterPaletteActions(PALETTE);
  useEffect(() => {
    const ask = () => onOpenChange(true);
    window.addEventListener(NEW_TIMER, ask);
    return () => window.removeEventListener(NEW_TIMER, ask);
  }, [onOpenChange]);
  /* The button that opened it, which Radix knows only as a trigger. */
  const from = useRef<Element | null>(null);
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        panelClassName="mx-auto max-w-md rounded-t-2xl sm:border-x"
        className="gap-3 px-4 pt-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]"
        onOpenAutoFocus={(event) => {
          from.current = document.activeElement;
          /* A finger gets the minutes first, not a keyboard over them. */
          if (window.matchMedia?.("(pointer: coarse)").matches) {
            event.preventDefault();
            (event.currentTarget as HTMLElement).focus();
          }
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (from.current instanceof HTMLElement) from.current.focus();
        }}
      >
        <SheetTitle className="font-display text-xl">New timer</SheetTitle>
        <SheetDescription className="sr-only">
          A name if you want one, and how many minutes.
        </SheetDescription>
        <Fields
          onStart={(name, minutes) => {
            onStart(name, minutes);
            onOpenChange(false);
          }}
        />
      </SheetContent>
    </Sheet>
  );
}

/** Fresh each time the sheet opens. */
function Fields({
  onStart,
}: {
  onStart: (name: string, minutes: number) => void;
}) {
  const [name, setName] = useState("");
  const [typed, setTyped] = useState(String(FIRST));
  const minutes = /^\d+$/.test(typed) ? Number(typed) : 0;
  const good = minutes >= 1 && minutes <= LONGEST;
  const step = (by: number) =>
    setTyped(String(Math.min(LONGEST, Math.max(1, minutes + by))));
  const words = durationWords(minutes * 60);
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (good) onStart(name, minutes);
      }}
    >
      <Input
        aria-label="What is it for?"
        placeholder="What is it for? Gravy, rolls…"
        value={name}
        maxLength={OWN_TIMER_NAME_MAX}
        autoComplete="off"
        enterKeyHint="go"
        onChange={(event) => setName(event.target.value)}
        className="h-12 text-base md:text-base"
      />
      <div
        role="group"
        aria-label="Common times"
        className="grid grid-cols-6 gap-1.5"
      >
        {PRESETS.map((preset) => (
          <button
            key={preset}
            type="button"
            aria-label={`${preset} minutes`}
            aria-pressed={minutes === preset}
            onClick={() => setTyped(String(preset))}
            className={cn(
              "min-h-11 rounded-md border font-mono text-base font-semibold tabular-nums outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
              minutes === preset
                ? "border-primary bg-accent text-accent-foreground"
                : "border-border bg-card hover:border-primary",
            )}
          >
            {preset}
          </button>
        ))}
      </div>
      <div className="flex items-center justify-center gap-3 py-1">
        <Button
          type="button"
          variant="outline"
          className="size-12 p-0"
          aria-label="One minute less"
          onClick={() => step(-1)}
        >
          <Minus aria-hidden="true" className="size-5" />
        </Button>
        <label className="flex items-baseline justify-center gap-1.5">
          <input
            inputMode="numeric"
            aria-label="Minutes"
            value={typed}
            aria-invalid={!good || undefined}
            onChange={(event) =>
              setTyped(event.target.value.replace(/\D/g, "").slice(0, 4))
            }
            onFocus={(event) => event.target.select()}
            className="min-w-0 rounded-md bg-transparent text-right font-mono text-5xl font-semibold tabular-nums outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
            style={{ width: `${Math.max(2, typed.length) + 0.3}ch` }}
          />
          <span className="text-lg text-muted-foreground">min</span>
        </label>
        <Button
          type="button"
          variant="outline"
          className="size-12 p-0"
          aria-label="One minute more"
          onClick={() => step(1)}
        >
          <Plus aria-hidden="true" className="size-5" />
        </Button>
      </div>
      <Button
        type="submit"
        className="h-14 w-full text-base aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
        aria-disabled={!good || undefined}
      >
        <TimerIcon aria-hidden="true" className="size-5" />
        {good
          ? `Start ${words}`
          : `Pick 1 to ${LONGEST.toLocaleString("en-US")} minutes`}
      </Button>
    </form>
  );
}
