"use client";

import { RefreshCw } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import type { ShoppingList } from "./useShoppingList";

/**
 * 52d: "Refresh from the recipes", at the foot of What's on it. A line
 * keeps the words it was added with; this reads each recipe's line again
 * (same item, same scale, its tick and changes kept), drops a line its
 * recipe no longer has, and says what it did. The quiet hint above it is
 * the page's own dry run: lines whose recipe now reads differently.
 */
export function RefreshFromRecipes({ list }: { list: ShoppingList }) {
  const done = list.refreshed;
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
          type="button"
          variant="outline"
          size="sm"
          className="h-10"
          disabled={list.working}
          onClick={() => void list.refresh()}
        >
          <RefreshCw aria-hidden className="size-4" />
          Refresh from the recipes
        </Button>
      </div>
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
            {(done.removed.length > 0 || done.missing.length > 0) && (
              <ul className="flex flex-col gap-0.5 text-xs text-muted-foreground">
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
