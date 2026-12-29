"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { CalendarClock } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import {
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogRoot,
  DialogTitle,
} from "@discontent/component-library/components/ui/dialog";
import { cn } from "@discontent/component-library/lib/utils";
import { MAIN_SHOPPING_LIST, shoppingListHref } from "../../util/shoppingLists";
import { formatTotalTime, type PlanRowView } from "../../util/planPage";
import type { DishChanges, PlanChanges, PlannedChange } from "./planChange";
import type { InsteadOffer } from "../../util/planInstead";
import type { PlanEditor } from "./types";

/** Opens a dish's choices, from Cook mode. */
export function ChangeButton({
  row,
  changes,
  wide,
}: {
  row: PlanRowView;
  changes?: PlanChanges;
  /** Words, not only the icon: under Up next. */
  wide?: boolean;
}) {
  if (!changes?.offers(row)) return null;
  const name = row.recipe!.name;
  return (
    <Button
      type="button"
      variant="ghost"
      size={wide ? "default" : "icon"}
      className={wide ? "min-h-11 w-full" : "size-11"}
      aria-label={`Change of plan for ${name}`}
      data-testid="plan-change-open"
      onClick={(event) => changes.setOpen(row, event.currentTarget)}
    >
      <CalendarClock aria-hidden className="size-4" />
      {wide && "Change of plan"}
    </Button>
  );
}

/** What the last change did, with its Undo; or why it wasn't made. */
export function ChangeAnswer({
  changes,
  editor,
  className,
  page,
}: {
  changes: PlanChanges;
  editor?: PlanEditor;
  className?: string;
  /** On the page, once the choices are closed. */
  page?: boolean;
}) {
  const { said, busy, answerRef } = changes;
  if (!said) return null;
  return (
    <div
      className={cn("flex flex-col gap-2 outline-none", className)}
      {...(page ? { ref: answerRef, tabIndex: -1 } : {})}
    >
      <p
        role={said.failed ? "alert" : "status"}
        className={cn("text-sm", said.failed && "text-destructive")}
        data-testid="plan-change-said"
      >
        {said.text}
      </p>
      {said.shop && (
        <p className="text-sm text-muted-foreground">
          Your shopping list still has what it had.{" "}
          <Link
            href={shoppingListHref(
              editor?.shopping?.list?.id ?? MAIN_SHOPPING_LIST,
            )}
            className="inline-flex min-h-6 items-center underline underline-offset-4"
          >
            Open it
          </Link>
        </p>
      )}
      {said.undo && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="self-start max-sm:h-11"
          disabled={busy}
          onClick={said.undo}
        >
          Undo
        </Button>
      )}
    </div>
  );
}

/** One choice: its button, and what it would do to the rest of the plan. */
function Choice({
  label,
  change,
  busy,
}: {
  label: string;
  change: PlannedChange;
  busy: boolean;
}) {
  return (
    <button
      type="button"
      disabled={!change.make || busy}
      onClick={change.make}
      className="flex min-h-11 w-full flex-col items-start rounded-md border border-border px-3 py-2 text-left hover:bg-accent hover:text-accent-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:hover:bg-transparent disabled:hover:text-inherit"
    >
      <span className={cn("font-medium", !change.make && "line-through")}>
        {label}
      </span>
      <span className="text-sm text-muted-foreground">{change.words}</span>
    </button>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="font-mono text-xs tracking-[0.08em] text-muted-foreground uppercase">
        {title}
      </h3>
      {children}
    </section>
  );
}

/** Three recipes for the dish's place, asked for when they are wanted. */
function SomethingElse({
  dish,
  busy,
}: {
  dish: DishChanges & { read: NonNullable<DishChanges["read"]> };
  busy: boolean;
}) {
  const [picks, setPicks] = useState<InsteadOffer[]>();
  const [offered, setOffered] = useState<string[]>([]);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string>();
  const read = async () => {
    setReading(true);
    setError(undefined);
    const found = await dish.read(offered);
    setReading(false);
    if ("error" in found) {
      setError(found.error);
      return;
    }
    setPicks(found);
    setOffered([...offered, ...found.map(({ slug }) => slug)]);
  };
  return (
    <Part title="Something else">
      {picks?.map((pick) => (
        <button
          key={pick.slug}
          type="button"
          disabled={busy}
          onClick={() => dish.replace(pick)}
          className="flex min-h-11 w-full flex-wrap items-baseline gap-x-2 rounded-md border border-border px-3 py-2.5 text-left font-medium hover:bg-accent hover:text-accent-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          data-testid="plan-instead"
        >
          {pick.name}
          <span className="text-sm font-normal text-muted-foreground">
            {[
              pick.minutes ? formatTotalTime(pick.minutes) : undefined,
              pick.lately ? "had lately" : undefined,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </button>
      ))}
      {picks?.length === 0 && (
        <p className="text-sm text-muted-foreground" role="status">
          {offered.length > 0
            ? "That is all your recipes have for its place."
            : "None of your recipes fits in its place."}
        </p>
      )}
      {error && (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
      {picks?.length !== 0 && (
        <Button
          type="button"
          variant="outline"
          className="min-h-11 self-start"
          disabled={reading || busy}
          onClick={() => void read()}
        >
          {reading
            ? "Looking…"
            : picks
              ? "Three others"
              : "Suggest three from my recipes"}
        </Button>
      )}
    </Part>
  );
}

/**
 * "Change of plan" on one dish (docs/plan-changes.md): the next day, another
 * day's place, off the plan, or something else, each saying first what it does
 * to the rest. One tap makes it, and the answer has its Undo.
 */
export function PlanChangeDialog({
  changes,
  editor,
}: {
  changes: PlanChanges;
  editor?: PlanEditor;
}) {
  const { open, said, busy, setOpen } = changes;
  const answered = said !== undefined && !said.failed;
  const dish = open && !answered && !busy ? changes.changes(open) : undefined;
  const name = open?.recipe?.name ?? "";
  return (
    <DialogRoot
      open={open !== undefined}
      onOpenChange={(next) => {
        if (!next) setOpen(undefined);
      }}
    >
      <DialogContent
        className="max-h-[90vh] overflow-y-auto sm:max-w-md"
        data-testid="plan-change"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          changes.focusBack();
        }}
      >
        <DialogHeader>
          <DialogTitle>{name}</DialogTitle>
          <DialogDescription>
            {answered || busy
              ? "Change of plan"
              : dish?.day
                ? `Planned for ${dish.day}. What would you like to do?`
                : "What would you like to do?"}
          </DialogDescription>
        </DialogHeader>
        {busy && !said ? (
          <p className="text-sm" role="status">
            Saving…
          </p>
        ) : (
          <ChangeAnswer changes={changes} editor={editor} />
        )}
        {answered && (
          <Button
            type="button"
            className="min-h-11"
            onClick={() => setOpen(undefined)}
          >
            Done
          </Button>
        )}
        {dish && (
          <div className="flex flex-col gap-5">
            <div className="flex flex-col gap-2">
              {dish.next && (
                <Choice
                  label={dish.next.label}
                  change={dish.next}
                  busy={busy}
                />
              )}
              <Choice
                label={dish.cookLater ? "Skip it and its leftovers" : "Skip it"}
                change={dish.skip}
                busy={busy}
              />
              {dish.cookLater && (
                <Choice
                  label={dish.cookLater.label}
                  change={dish.cookLater}
                  busy={busy}
                />
              )}
            </div>
            {dish.read && (
              <SomethingElse
                key={open?.recipe?.slug}
                dish={{ ...dish, read: dish.read }}
                busy={busy}
              />
            )}
            {dish.swaps.length > 0 && (
              <Part title="Swap with">
                {dish.swaps.map((swap) => (
                  <Choice
                    key={swap.day.day}
                    label={
                      swap.dishes
                        ? `${swap.day.name}: ${swap.dishes}`
                        : `${swap.day.name}: nothing planned`
                    }
                    change={swap}
                    busy={busy}
                  />
                ))}
              </Part>
            )}
          </div>
        )}
      </DialogContent>
    </DialogRoot>
  );
}
