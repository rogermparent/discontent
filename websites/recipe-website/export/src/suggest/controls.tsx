"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import { MinusIcon, PlusIcon, XIcon } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Input } from "@discontent/component-library/components/ui/input";
import { cn } from "@discontent/component-library/lib/utils";
import {
  SUGGEST_WISH_TEXT_MAX,
  SUGGEST_WISHES_MAX,
  readWish,
  wishWords,
  type SuggestWish,
} from "recipe-website-common/util/suggestPicker";

/*
 * 67b: the curator builder's controls (66e's `BuildPanel`: the stepper, the
 * pill, the checkbox row), drawn the same on the export's Suggestions page.
 * The editor's live in its curator folder, which the export can't import;
 * these copy their markup so the two read as one control set.
 */

export const eyebrow =
  "font-mono text-xs leading-4 font-medium tracking-[0.08em] text-muted-foreground uppercase";

/** − n + : two 44 px buttons and the number between them. */
export function Stepper({
  label,
  noun,
  value,
  min,
  max,
  onChange,
  testId,
}: {
  label: string;
  /** What it counts, for the buttons' names: "Fewer dinners", "More people". */
  noun: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  testId: string;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5" data-testid={testId}>
      <span id={id} className="text-sm font-semibold">
        {label}
      </span>
      <div role="group" aria-labelledby={id} className="flex items-center">
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="size-11 rounded-r-none aria-disabled:opacity-50"
          /* aria-disabled, not disabled: at its bound the button keeps the
           * focus a keyboard put there (66b review). */
          aria-disabled={value <= min}
          onClick={() => {
            if (value > min) onChange(value - 1);
          }}
        >
          <MinusIcon aria-hidden />
          <span className="sr-only">Fewer {noun}</span>
        </Button>
        <output
          aria-live="polite"
          className="flex h-11 min-w-12 items-center justify-center border-y border-input px-2 font-mono text-base tabular-nums"
        >
          {value}
        </output>
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="size-11 rounded-l-none aria-disabled:opacity-50"
          aria-disabled={value >= max}
          onClick={() => {
            if (value < max) onChange(value + 1);
          }}
        >
          <PlusIcon aria-hidden />
          <span className="sr-only">More {noun}</span>
        </Button>
      </div>
    </div>
  );
}

/** A labelled checkbox, the whole row the target. */
export function Check({
  checked,
  onChange,
  children,
  note,
  testId,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
  note?: string;
  testId: string;
}) {
  return (
    <label className="flex min-h-11 cursor-pointer items-start gap-3 py-2.5">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        data-testid={testId}
        className="mt-0.5 size-5 shrink-0 accent-primary"
      />
      <span className="flex flex-col gap-0.5">
        <span className="text-sm font-semibold">{children}</span>
        {note && <span className="text-sm text-muted-foreground">{note}</span>}
      </span>
    </label>
  );
}

/** A choice that is on or off: a pill. */
export function Pill({
  pressed,
  onClick,
  children,
  describedBy,
  off = false,
}: {
  pressed: boolean;
  onClick: () => void;
  children: ReactNode;
  describedBy?: string;
  /** It can't hold here: shown, said why, and left out. */
  off?: boolean;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-describedby={describedBy}
      onClick={onClick}
      className={cn(
        "inline-flex min-h-11 items-center rounded-full border border-border px-4 text-sm transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
        pressed && !off
          ? "border-primary bg-primary text-primary-foreground"
          : "bg-background hover:bg-accent hover:text-accent-foreground",
        off && "border-dashed text-muted-foreground",
        pressed && off && "line-through",
      )}
    >
      {children}
    </button>
  );
}

/**
 * Wishes as plain words (66b's chips, simpler): each a Must or Nice to
 * have, a new one a Must (b06), "no X" a leaving-out. `counts` is how many
 * recipes in the book each one meets, said under it.
 */
export function WishList({
  wishes,
  onChange,
  counts,
}: {
  wishes: readonly SuggestWish[];
  onChange: (wishes: SuggestWish[]) => void;
  counts: ReadonlyMap<string, number>;
}) {
  const id = useId();
  const [draft, setDraft] = useState("");
  const list = useRef<HTMLUListElement>(null);
  const input = useRef<HTMLInputElement>(null);
  /* After a Remove, focus goes to the next wish's Remove, else the last
   * one's, else the New wish field — never lost to the page. */
  const remove = (index: number) => {
    onChange(wishes.filter((_, at) => at !== index));
    const next = Math.min(index, wishes.length - 2);
    requestAnimationFrame(() => {
      const buttons =
        list.current?.querySelectorAll<HTMLButtonElement>("[data-remove-wish]");
      const target = next >= 0 ? buttons?.[next] : undefined;
      if (target) target.focus();
      else input.current?.focus();
    });
  };
  const full = wishes.length >= SUGGEST_WISHES_MAX;
  const add = () => {
    const text = wishWords(draft);
    if (!text || full) return;
    if (
      !wishes.some((wish) => wish.text.toLowerCase() === text.toLowerCase())
    ) {
      onChange([...wishes, { text, must: true }]);
    }
    setDraft("");
  };
  return (
    <div className="flex flex-col gap-2" data-testid="suggest-wishes">
      <span id={id} className="text-sm font-semibold">
        Wishes
      </span>
      <p className="text-sm text-muted-foreground">
        An ingredient, a cuisine or a word in the name: “chicken”, “Italian”,
        “no mushrooms”.
      </p>
      {wishes.length > 0 && (
        <ul ref={list} aria-labelledby={id} className="flex flex-col gap-2">
          {wishes.map((wish, index) => {
            const count = counts.get(wish.text);
            /* "no X" leaves X out: Must means nothing for it. */
            const without = readWish(wish.text).without;
            return (
              <li
                key={wish.text}
                className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-border bg-background py-0.5 pr-0.5 pl-3"
                data-testid="suggest-wish"
              >
                <span className="min-w-0 grow font-mono text-sm break-words">
                  {wish.text}
                  <span className="ml-2 text-xs text-muted-foreground">
                    {without
                      ? "left out · "
                      : wish.must
                        ? ""
                        : "nice to have · "}
                    {count === undefined
                      ? ""
                      : count === 0
                        ? "nothing in the book"
                        : `${count} in the book`}
                  </span>
                </span>
                {!without && (
                  <Button
                    type="button"
                    variant={wish.must ? "secondary" : "ghost"}
                    size="sm"
                    className="min-h-11 font-mono text-xs tracking-[0.06em] uppercase"
                    aria-pressed={wish.must}
                    onClick={() =>
                      onChange(
                        wishes.map((each, at) =>
                          at === index ? { ...each, must: !each.must } : each,
                        ),
                      )
                    }
                  >
                    <span className="sr-only">{wish.text}: </span>
                    Must
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-11"
                  data-remove-wish
                  onClick={() => remove(index)}
                >
                  <XIcon aria-hidden />
                  <span className="sr-only">Remove {wish.text}</span>
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      {/* A group, not a form: the page has none to submit (66e's ChipForm). */}
      <div role="group" aria-label="Add a wish" className="flex gap-2">
        <Input
          ref={input}
          aria-label="New wish"
          value={draft}
          maxLength={SUGGEST_WISH_TEXT_MAX}
          disabled={full}
          placeholder={full ? "Eight wishes at most" : "chicken"}
          className="h-11 min-w-0 grow"
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              add();
            }
          }}
        />
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          disabled={full || !wishWords(draft)}
          onClick={add}
        >
          Add
        </Button>
      </div>
    </div>
  );
}
