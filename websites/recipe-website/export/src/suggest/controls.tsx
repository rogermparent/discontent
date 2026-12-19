"use client";

import { useId, useRef, useState } from "react";
import { XIcon } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Input } from "@discontent/component-library/components/ui/input";
import {
  BUILD_WISH_TEXT_MAX,
  BUILD_WISHES_MAX,
  wishWords,
  type SuggestWish,
} from "recipe-website-common/util/suggestCore";
import { readWish } from "recipe-website-common/util/suggestPicker";

/*
 * 67b: the wish list of the export's Suggestions. The stepper, the pill and
 * the checkbox row are the curator builder's own, shared since 68s
 * (`recipe-website-common/components/SuggestControls`).
 */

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
  const full = wishes.length >= BUILD_WISHES_MAX;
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
          maxLength={BUILD_WISH_TEXT_MAX}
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
