"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Input } from "@discontent/component-library/components/ui/input";
import { PLAN_NAME_MAX } from "recipe-editor/controller/agent/held";

/**
 * 57c (Roger's 56 c02, "Maybe prompt for a name pre-filled with a
 * suggestion?"): the Save of a held new plan — the plan card's "Approve",
 * the replace card's "Save as a new plan", a part's plan card — first
 * opens an inline, labelled name field pre-filled with the suggested name,
 * with Save and Cancel. Enter saves; Escape or Cancel closes it and gives
 * focus back to the button that opened it. Opening focuses the field with
 * its text selected. The card moves focus to its state line once the save
 * has rendered (55a: a counter and an effect, never a focus after an
 * `await`); this field only hands the name up.
 *
 * The server checks the name again (`applyReview`): trimmed, at most
 * `PLAN_NAME_MAX`, blank keeping the suggestion, the slug following it,
 * and a name another plan has refused (Dc6). A refused Save keeps the
 * field open with the name typed: the card's alert (`errorId`) describes
 * it, and the field takes focus once that alert has rendered.
 */
export function PlanNameSave({
  suggested,
  words,
  label,
  variant,
  disabled,
  busy,
  describedBy,
  error,
  errorId,
  onSave,
}: {
  suggested: string;
  /** The opening button's words: "Approve", "Save as a new plan". */
  words: string;
  /** Its accessible name, when not its words ("Approve Thanksgiving 2027"). */
  label?: string;
  variant?: "outline";
  disabled: boolean;
  /** This card is saving. */
  busy: boolean;
  describedBy?: string;
  /** Why the last Save was refused (the card shows it, at `errorId`). */
  error?: string;
  errorId?: string;
  onSave: (name: string) => void | Promise<void>;
}) {
  const fieldId = useId();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(suggested);
  const fieldRef = useRef<HTMLInputElement>(null);
  const openerRef = useRef<HTMLButtonElement>(null);
  /* Each open and each close counts up; the effects focus once React has
   * committed the field (or the button) they move to. */
  const [opened, setOpened] = useState(0);
  const [closed, setClosed] = useState(0);
  const focusedOpen = useRef(0);
  const focusedClose = useRef(0);
  useEffect(() => {
    if (!open || opened === focusedOpen.current) return;
    focusedOpen.current = opened;
    fieldRef.current?.focus();
    fieldRef.current?.select();
  }, [open, opened]);
  /* A refusal (each one: the card clears it as a Save starts): back to
   * the field, to change the name. */
  useEffect(() => {
    if (!open || !error) return;
    fieldRef.current?.focus();
  }, [open, error]);
  useEffect(() => {
    if (open || closed === focusedClose.current) return;
    focusedClose.current = closed;
    openerRef.current?.focus();
  }, [open, closed]);

  const close = () => {
    setOpen(false);
    setClosed((count) => count + 1);
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    if (disabled) return;
    void onSave(name);
  };

  if (!open) {
    return (
      <Button
        ref={openerRef}
        type="button"
        size="sm"
        className="min-h-9"
        {...(variant ? { variant } : {})}
        disabled={disabled}
        {...(label ? { "aria-label": label } : {})}
        {...(describedBy ? { "aria-describedby": describedBy } : {})}
        onClick={() => {
          setName(suggested);
          setOpen(true);
          setOpened((count) => count + 1);
        }}
      >
        {words}
      </Button>
    );
  }
  return (
    <form
      data-testid="curator-plan-name"
      onSubmit={save}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        /* Review 3: not while saving (Cancel is disabled then too). */
        if (busy) return;
        close();
      }}
      className="flex basis-full flex-col gap-1.5 rounded-md border border-border bg-background p-3"
    >
      <label htmlFor={fieldId} className="text-sm font-semibold">
        Name the new plan
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          ref={fieldRef}
          id={fieldId}
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={PLAN_NAME_MAX}
          autoComplete="off"
          aria-describedby={
            error && errorId ? `${errorId} ${fieldId}-hint` : `${fieldId}-hint`
          }
          {...(error ? { "aria-invalid": true } : {})}
          className="min-h-9 flex-1 basis-48"
        />
        <Button type="submit" size="sm" className="min-h-9" disabled={disabled}>
          {busy ? "Saving…" : "Save"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="min-h-9"
          disabled={busy}
          onClick={close}
        >
          Cancel
        </Button>
      </div>
      <p id={`${fieldId}-hint`} className="text-xs text-muted-foreground">
        {`Its address follows the name. Left blank, it is saved as “${suggested}”.`}
      </p>
    </form>
  );
}
