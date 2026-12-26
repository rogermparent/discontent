"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Input } from "@discontent/component-library/components/ui/input";
import { Label } from "@discontent/component-library/components/ui/label";
import { useCloseOnBack } from "@discontent/component-library/lib/useCloseOnBack";
import type { LeftoverResult } from "recipe-editor/controller/actions/leftovers";
import SearchFormModal from "recipe-website-common/components/SearchForm/SearchFormModal";
import { localDay } from "recipe-website-common/util/cookedEntry";
import type { KeepPlace } from "recipe-website-common/util/keepTimes";
import {
  LEFTOVER_NAME_MAX,
  LEFTOVER_PORTIONS_MAX,
} from "recipe-website-common/util/leftovers";

export const UNREACHABLE =
  "Couldn't reach the editor. Check the connection and try again.";

export interface LeftoverFields {
  name: string;
  /** The recipe picked for it, in place of a typed name. */
  recipe?: string;
  portions: number;
  place: KeepPlace;
  made: string;
  /** The cook's own last day; "" goes by the recipe or the table. */
  eatBy: string;
}

export const newLeftover = (): LeftoverFields => ({
  name: "",
  portions: 2,
  place: "fridge",
  /* The reader's own calendar. */
  made: localDay(),
  eatBy: "",
});

/**
 * The control a form stands in for, focused again once the form closes, so a
 * keyboard reader is not dropped at the top of the page.
 */
export function useFocusBack(open: boolean) {
  const control = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !open) control.current?.focus();
    wasOpen.current = open;
  }, [open]);
  return control;
}

/**
 * How much, where and since when, for something put away or being changed. A
 * save that fails leaves it all as typed and says why.
 */
export function LeftoverForm({
  start,
  naming,
  placing,
  save,
  remove,
  onClose,
}: {
  start: LeftoverFields;
  /** Ask what it is: on the leftovers page, where no recipe says. */
  naming?: boolean;
  /** Ask where it goes: for a new one. A move is its own button. */
  placing?: boolean;
  save: (fields: LeftoverFields) => Promise<LeftoverResult>;
  /** Offered on one that exists. */
  remove?: () => Promise<LeftoverResult>;
  /** `said`: what was done, or nothing when it was left. */
  onClose: (said?: string) => void;
}) {
  const id = useId();
  const [fields, setFields] = useState(start);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const set = (next: Partial<LeftoverFields>) =>
    setFields((held) => ({ ...held, ...next }));
  /* Not a field, which would open a phone's keyboard before it is asked for. */
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => form.current?.focus(), []);
  const leave = () => {
    if (!busy) onClose();
  };
  useCloseOnBack(true, leave);

  const run = async (write: () => Promise<LeftoverResult>, said: string) => {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      const answer = await write();
      if ("ok" in answer) {
        onClose(said);
        return;
      }
      setError(answer.error);
    } catch {
      setError(UNREACHABLE);
    }
    setBusy(false);
  };

  return (
    <>
      <form
        ref={form}
        tabIndex={-1}
        aria-label="Leftovers"
        className="flex max-w-md flex-col gap-3 rounded-md border border-border bg-card p-3 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        data-testid="leftover-form"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          void run(() => save(fields), "Saved");
        }}
        onKeyDown={(event: KeyboardEvent) => {
          if (event.key !== "Escape") return;
          event.nativeEvent.stopImmediatePropagation();
          /* The browser would make it a Back. */
          event.preventDefault();
          leave();
        }}
      >
        {naming && (
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${id}-name`}>What is it?</Label>
            <Input
              id={`${id}-name`}
              required
              maxLength={LEFTOVER_NAME_MAX}
              value={fields.name}
              aria-describedby={`${id}-name-note`}
              /* Typed over, it is that recipe's no longer. */
              onChange={(event) =>
                set({ name: event.target.value, recipe: undefined })
              }
            />
            <p id={`${id}-name-note`} className="text-sm text-muted-foreground">
              {fields.recipe
                ? "One of your recipes."
                : "Pick one of your recipes to go by how long it says it keeps."}
            </p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="self-start"
              onClick={() => setPicking(true)}
            >
              Pick a recipe
            </Button>
          </div>
        )}
        <div className="flex flex-row flex-wrap gap-3">
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${id}-portions`}>Portions</Label>
            <Input
              id={`${id}-portions`}
              type="number"
              inputMode="numeric"
              required
              min={1}
              max={LEFTOVER_PORTIONS_MAX}
              step={1}
              value={fields.portions || ""}
              className="w-24"
              onChange={(event) =>
                set({ portions: Number(event.target.value) })
              }
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${id}-made`}>Day it was made</Label>
            <Input
              id={`${id}-made`}
              type="date"
              required
              max={localDay()}
              value={fields.made}
              className="w-44"
              onChange={(event) => set({ made: event.target.value })}
            />
          </div>
        </div>
        {placing && (
          <fieldset className="flex flex-row flex-wrap gap-x-5 gap-y-1">
            <legend className="mb-1 text-sm font-medium">Where is it?</legend>
            {(["fridge", "freezer"] as const).map((place) => (
              <label
                key={place}
                className="inline-flex min-h-8 items-center gap-2 text-sm"
              >
                <input
                  type="radio"
                  name={`${id}-place`}
                  className="size-4 accent-primary"
                  checked={fields.place === place}
                  onChange={() => set({ place })}
                />
                {place === "fridge" ? "Fridge" : "Freezer"}
              </label>
            ))}
          </fieldset>
        )}
        <div className="flex flex-col gap-1">
          <Label htmlFor={`${id}-eat-by`}>Your own last day (optional)</Label>
          <Input
            id={`${id}-eat-by`}
            type="date"
            value={fields.eatBy}
            className="w-44"
            aria-describedby={`${id}-eat-by-note`}
            onChange={(event) => set({ eatBy: event.target.value })}
          />
          <p id={`${id}-eat-by-note`} className="text-sm text-muted-foreground">
            Left empty, the day comes from the recipe or the USDA.
          </p>
        </div>
        <div className="flex flex-row flex-wrap gap-2">
          <Button type="submit" size="sm" disabled={busy}>
            {busy ? "Saving…" : "Save"}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => onClose()}
          >
            Cancel
          </Button>
          {remove && (
            <Button
              type="button"
              size="sm"
              variant="destructive"
              className="ml-auto"
              disabled={busy}
              onClick={() => void run(remove, "Removed")}
            >
              Remove
            </Button>
          )}
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </form>
      {/* Beside the form, not in it: what is pressed in there is not the form's. */}
      {naming && (
        <SearchFormModal
          isOpen={picking}
          onClose={() => setPicking(false)}
          onSelectRecipe={({ slug, name }) => set({ recipe: slug, name })}
        />
      )}
    </>
  );
}
