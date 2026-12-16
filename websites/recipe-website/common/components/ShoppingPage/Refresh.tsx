"use client";

import { useEffect, useId, useRef } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import type { ShoppingList } from "./useShoppingList";

/**
 * 52d: "Refresh from the recipes", at the foot of What's on it. A line
 * keeps the words it was added with; this reads each recipe's line again
 * (same item, same scale, its tick and changes kept), drops a line its
 * recipe no longer has, and says what it did, each changed line from → to.
 * A refresh that would drop lines names them first and waits for a yes:
 * focus moves to its Cancel, as "Remove these" does, and back to the
 * button once it is answered (and the refresh, if any, is done). The quiet
 * hint above it is the page's own dry run: lines whose recipe now reads
 * differently.
 */
export function RefreshFromRecipes({ list }: { list: ShoppingList }) {
  const done = list.refreshed;
  const drops = list.refreshDrops;
  const button = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const questionId = useId();
  const dropsId = useId();
  const asking = Boolean(drops);
  /* Answered: focus goes back to the button once it is enabled again. */
  const restore = useRef(false);
  useEffect(() => {
    if (asking) {
      cancel.current?.focus();
      restore.current = true;
    } else if (restore.current && !list.working) {
      restore.current = false;
      button.current?.focus();
    }
  }, [asking, list.working]);
  return (
    <div
      className="flex flex-col gap-1.5 border-t border-border pt-2.5"
      data-testid="shopping-refresh"
    >
      {list.stale > 0 && !done && (
        <p
          className="text-xs text-muted-foreground"
          data-testid="shopping-refresh-hint"
        >
          {list.stale === 1
            ? "A line changed in its recipe since it was added."
            : "Some lines changed in their recipes since they were added."}
        </p>
      )}
      <div>
        <Button
          ref={button}
          type="button"
          variant="outline"
          size="sm"
          className="h-10"
          disabled={list.working || asking || !list.online}
          onClick={() => void list.refresh()}
        >
          <RefreshCw aria-hidden className="size-4" />
          Refresh from the recipes
        </Button>
      </div>
      {drops && (
        <div
          role="group"
          aria-labelledby={questionId}
          aria-describedby={dropsId}
          className="flex flex-col gap-2 rounded-md border border-border bg-muted/40 p-2.5 text-sm"
          data-testid="shopping-refresh-confirm"
        >
          <p id={questionId} className="font-medium">
            {drops.length === 1
              ? "1 line will leave the list: its recipe no longer has it."
              : `${drops.length} lines will leave the list: their recipes no longer have them.`}
          </p>
          <ul
            id={dropsId}
            className="flex list-disc flex-col gap-0.5 pl-5 text-xs"
          >
            {drops.map((entry) => (
              <li key={entry.id}>{entry.text}</li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="destructive"
              size="sm"
              className="h-10"
              disabled={list.working || !list.online}
              onClick={() => void list.confirmRefresh()}
            >
              {drops.length === 1
                ? "Refresh and remove it"
                : "Refresh and remove them"}
            </Button>
            <Button
              ref={cancel}
              type="button"
              variant="ghost"
              size="sm"
              className="h-10"
              disabled={list.working || !list.online}
              onClick={list.cancelRefresh}
            >
              Cancel
            </Button>
          </div>
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        Each line is read again from its recipe; ticks and changes stay. A line
        a recipe no longer has leaves the list, and new lines are not added.
      </p>
      <div role="status" data-testid="shopping-refresh-status">
        {done && (
          <div className="flex flex-col gap-1 text-sm">
            <p>
              {done.changed || done.missing.length > 0
                ? `${done.summary}.`
                : "Already up to date: every line reads as its recipe does."}
            </p>
            {(done.updated.length > 0 ||
              done.removed.length > 0 ||
              done.missing.length > 0) && (
              <ul className="flex flex-col gap-0.5 text-xs text-muted-foreground">
                {done.updated.map((entry) => (
                  <li key={entry.id}>
                    Updated: {entry.from} → {entry.to}
                  </li>
                ))}
                {done.removed.map((entry) => (
                  <li key={entry.id}>Gone from its recipe: {entry.text}</li>
                ))}
                {done.missing.map((entry) => (
                  <li key={entry.recipe}>
                    No recipe {entry.name ?? entry.recipe} any more:{" "}
                    {entry.ids.length === 1
                      ? "its line stays as it was."
                      : `its ${entry.ids.length} lines stay as they were.`}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
