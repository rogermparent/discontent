"use client";

import { Button } from "@discontent/component-library/components/ui/button";
import {
  answerTwins,
  undoTwinFold,
} from "recipe-editor/controller/actions/recipeFold";
import { useSaying } from "./Said";

/** "Not the same", or taking it back. */
export function ApartButton({
  slugs,
  names,
  apart,
}: {
  slugs: [string, string];
  names: [string, string];
  /** What pressing it says. */
  apart: boolean;
}) {
  const { busy, act } = useSaying();
  const words = apart ? "Not the same" : "Ask again";
  return (
    <Button
      type="button"
      variant="ghost"
      className="min-h-11"
      disabled={busy}
      aria-label={`${words}: ${names.join(" and ")}`}
      onClick={() =>
        act(async () => {
          const answer = await answerTwins(slugs, apart);
          if ("error" in answer) return answer;
          return apart
            ? `${names.join(" and ")} stay two recipes, and won’t be listed again.`
            : `${names.join(" and ")} are back on the list.`;
        })
      }
    >
      {words}
    </Button>
  );
}

function listed(words: readonly string[]): string {
  return words.length < 2
    ? words.join("")
    : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
}

/** Undo one fold: the recipe comes back, and so does what moved with it. */
export function UndoButton({
  commit,
  folded,
  kept,
}: {
  commit: string;
  folded: string;
  kept: string;
}) {
  const { busy, act } = useSaying();
  return (
    <Button
      type="button"
      variant="outline"
      className="min-h-11"
      disabled={busy}
      aria-label={`Undo: bring back ${folded}`}
      data-testid="undo-fold"
      onClick={() =>
        act(async () => {
          const answer = await undoTwinFold(commit);
          if ("error" in answer) return answer;
          return answer.left.length === 0
            ? `${answer.folded.name} is back, with everything that was in it.`
            : `${answer.folded.name} is back. You changed ${listed(answer.left)} since, so ${answer.left.length === 1 ? "that still names" : "those still name"} ${kept}.`;
        })
      }
    >
      Undo
    </Button>
  );
}
