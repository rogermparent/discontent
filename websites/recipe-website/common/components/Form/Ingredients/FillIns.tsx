"use client";

import { useId, useState } from "react";
import { X } from "lucide-react";
import { Button } from "@discontent/component-library/components/Button";
import { Input } from "@discontent/component-library/components/ui/input";
import {
  FILL_COUNT_MAX,
  FILL_NAME_MAX,
  FILL_VALUE_MAX,
  fillKey,
  fillWordsProblem,
  findWords,
  type IngredientFill,
} from "../../../util/fills";

/**
 * 65k2: a line's fill-ins in the edit form — each named blank, its words,
 * and whether they still stand in the line; and, when asked for, the small
 * form that makes one ("Make a fill-in" in the row's menu): the words,
 * taken from what was selected in the line, and a name.
 *
 * The line's text is never changed: a fill-in is stored beside it
 * (`Ingredient.fills`), so the line reads as written everywhere else and
 * an amount or a `<Multiplyable>` tag edited later keeps it. Words that no
 * longer stand in the line are said, and the reader then shows the line
 * as written.
 */
export function FillIns({
  number,
  index,
  stored,
  plain,
  fills,
  making,
  selected,
  onFills,
  onDone,
}: {
  number: number;
  index: number;
  /** The line as stored, markup and all. */
  stored: string;
  /** The line as read (`plainLine`), for a problem's words. */
  plain: string;
  fills: readonly IngredientFill[];
  /** The "Make a fill-in" form is open. */
  making: boolean;
  /** What was selected in the line when the menu opened. */
  selected: string;
  onFills: (fills: IngredientFill[]) => void;
  onDone: () => void;
}) {
  const id = useId();
  const [words, setWords] = useState(selected.trim());
  const [name, setName] = useState("");
  const [problem, setProblem] = useState<string>();

  const make = () => {
    const wanted = words.trim();
    const called = name.trim();
    const refused = fillWordsProblem(stored, wanted);
    if (refused) {
      return setProblem(
        refused.endsWith("words of their own.")
          ? `${refused.slice(0, -1)} (as typed: ${plain}).`
          : refused,
      );
    }
    if (!called) return setProblem("Give the fill-in a name, like “jam”.");
    if (fills.some((fill) => fillKey(fill.name) === fillKey(called))) {
      return setProblem(`This line already has a fill-in called “${called}”.`);
    }
    if (fills.length >= FILL_COUNT_MAX) {
      return setProblem(`A line takes at most ${FILL_COUNT_MAX} fill-ins.`);
    }
    onFills([...fills, { name: called, words: wanted }]);
    onDone();
  };

  return (
    <>
      <input
        type="hidden"
        name={`ingredients[${index}].fills`}
        value={fills.length > 0 ? JSON.stringify(fills) : ""}
      />
      {fills.length > 0 && (
        <ul
          className="mt-1 flex flex-wrap gap-1.5 sm:ml-[11.875rem]"
          aria-label={`Ingredient ${number}'s fill-ins`}
          data-testid="ingredient-fill-ins"
        >
          {fills.map((fill) => {
            const standing = findWords(stored, fill.words) >= 0;
            return (
              <li
                key={fillKey(fill.name)}
                className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/50 py-0.5 pr-1 pl-2.5 text-xs"
              >
                <span>
                  Fill-in <b>{fill.name}</b>: {fill.words}
                  {standing ? null : (
                    <span className="text-warning-foreground">
                      {" "}
                      — no longer in the line; plans read it as written, and
                      Save drops it
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  className="inline-flex size-6 items-center justify-center rounded-full hover:bg-accent"
                  aria-label={`Remove the fill-in “${fill.name}”`}
                  onClick={() => onFills(fills.filter((each) => each !== fill))}
                >
                  <X className="size-3.5" aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {making && (
        <div
          className="mt-1.5 flex flex-col gap-2 rounded-md border border-border p-2 sm:ml-[11.875rem]"
          role="group"
          aria-label={`Make a fill-in on ingredient ${number}`}
          data-testid="ingredient-fill-in-form"
        >
          <p className="text-xs text-muted-foreground">
            A plan can fill this blank in for one batch — the line reads as
            written everywhere else.
          </p>
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1 text-sm" htmlFor={`${id}-w`}>
              Words
              <Input
                id={`${id}-w`}
                className="h-9 w-48"
                value={words}
                maxLength={FILL_VALUE_MAX}
                onChange={(event) => {
                  setWords(event.target.value);
                  setProblem(undefined);
                }}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm" htmlFor={`${id}-n`}>
              Name
              <Input
                id={`${id}-n`}
                className="h-9 w-40"
                value={name}
                maxLength={FILL_NAME_MAX}
                placeholder="jam"
                autoFocus={Boolean(words.trim())}
                onChange={(event) => {
                  setName(event.target.value);
                  setProblem(undefined);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    make();
                  }
                }}
              />
            </label>
            <Button type="button" size="sm" onClick={make}>
              Make the fill-in
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={onDone}>
              Cancel
            </Button>
          </div>
          {problem && (
            <p className="text-sm text-destructive" role="alert">
              {problem}
            </p>
          )}
        </div>
      )}
    </>
  );
}
