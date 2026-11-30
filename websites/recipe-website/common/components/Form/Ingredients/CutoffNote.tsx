"use client";

/**
 * 53c: under a row whose name looks cut off ("1/4 cup butterm"), the
 * completion the recipe's own words give — "Did you mean buttermilk? — from
 * the steps" — with Accept and Dismiss, in 45b's dashed tape. Nothing
 * changes until Accept (`ai-changes-need-approval`); once accepted the row
 * says what it was, with Undo, until Save. Focus follows each button that
 * goes away: Accept → Undo, Undo → Accept, Dismiss → the row's line.
 */
import { useEffect, useRef } from "react";
import { Button } from "@discontent/component-library/components/Button";
import type { CutoffWhere } from "../../../util/cutoffNames";

const WHERE_TAPE: Record<CutoffWhere, string> = {
  steps: "from the steps",
  notes: "from the notes",
  ingredients: "from the other lines",
};

export interface CutoffOffer {
  status: "offered" | "accepted";
  /** "butterm", as the line wrote it. */
  word: string;
  /** "buttermilk", as the recipe writes it. */
  completion: string;
  where: CutoffWhere;
  /** "The recipe’s steps say buttermilk." */
  reason: string;
}

function Tape({ where }: { where: CutoffWhere }) {
  return (
    <span
      data-kind="missing"
      data-testid="cutoff-suggestion-mark"
      className="make-tape px-2 py-1 font-mono text-[0.75rem] leading-none"
    >
      {WHERE_TAPE[where]}
    </span>
  );
}

export function CutoffNote({
  number,
  offer,
  onAccept,
  onDismiss,
  onUndo,
}: {
  /** The row's number, for the buttons' names. */
  number: number;
  offer: CutoffOffer;
  onAccept: () => void;
  onDismiss: () => void;
  onUndo: () => void;
}) {
  /* Accept swaps the buttons for Undo and Undo swaps them back: focus
   * follows, not to the page (53c review finding 5). */
  const undoRef = useRef<HTMLButtonElement>(null);
  const acceptRef = useRef<HTMLButtonElement>(null);
  const noteRef = useRef<HTMLDivElement>(null);
  const movedHere = useRef(false);
  useEffect(() => {
    if (!movedHere.current) return;
    movedHere.current = false;
    (offer.status === "accepted" ? undoRef : acceptRef).current?.focus();
  }, [offer.status]);
  if (offer.status === "accepted") {
    return (
      <p
        className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm sm:ml-[1.875rem]"
        data-testid="cutoff-suggestion"
        data-state="accepted"
      >
        <Tape where={offer.where} />
        <span className="text-muted-foreground">
          Changed from “{offer.word}”. Not saved yet.
        </span>
        <Button
          ref={undoRef}
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-xs max-sm:h-11"
          aria-label={`Undo ${offer.completion} on ingredient ${number}`}
          onClick={() => {
            movedHere.current = true;
            onUndo();
          }}
        >
          Undo
        </Button>
      </p>
    );
  }
  return (
    <div
      ref={noteRef}
      role="group"
      aria-label={`Ingredient ${number}: did you mean ${offer.completion}?`}
      className="mt-1 flex flex-col gap-1.5 rounded-md border border-dashed border-border px-2 py-1.5 text-sm sm:ml-[1.875rem]"
      data-testid="cutoff-suggestion"
      data-state="offered"
    >
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-medium">
          Did you mean {offer.completion}? <Tape where={offer.where} />
        </span>
        <span className="text-muted-foreground">
          “{offer.word}” looks cut off. {offer.reason}
        </span>
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          ref={acceptRef}
          variant="outline"
          size="sm"
          className="h-7 px-2 text-xs max-sm:h-11"
          aria-label={`Accept ${offer.completion} for ingredient ${number}`}
          onClick={() => {
            movedHere.current = true;
            onAccept();
          }}
        >
          Accept
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-xs max-sm:h-11"
          aria-label={`Dismiss ${offer.completion} for ingredient ${number}`}
          onClick={() => {
            /* The note goes; the row's line (its edit button) stays. */
            const line = noteRef.current
              ?.closest("li")
              ?.querySelector<HTMLElement>("[data-ingredient-line]");
            onDismiss();
            line?.focus();
          }}
        >
          Dismiss
        </Button>
      </div>
    </div>
  );
}
