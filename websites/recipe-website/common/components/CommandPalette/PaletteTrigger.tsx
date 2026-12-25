"use client";

import { SearchIcon } from "lucide-react";
import { cn } from "@discontent/component-library/lib/utils";
import { useCommandPalette } from ".";
import { useShortcutModifier } from "./shortcutModifier";

/* Its own module since 43s (the palette reads it too); re-exported here for the homepage's existing imports. */
export { useShortcutModifier };

/**
 * The masthead's Search affordance: a trigger for the ⌘K command palette
 * rather than a link to `/search` (which the palette's "Go to" still reaches).
 * Usable with no keyboard — it's a tap target; the shortcut chip is
 * decoration.
 *
 * - `field` — the desktop masthead (usability pass, U2): drawn as a search
 *   field, "Search N recipes" with the shortcut at its end, so a reader who
 *   has never heard of ⌘K still sees where search is. Below `lg` it narrows
 *   to its magnifier, and the accessible name stays the same.
 * - `icon` — the phone masthead, beside the menu button.
 *
 * `count` is the corpus size the masthead read on the server; without it
 * the field just says "Search recipes".
 */
export function PaletteTrigger({
  variant = "field",
  count,
  className,
}: {
  variant?: "field" | "icon";
  count?: number;
  className?: string;
}) {
  const { openPalette, preparePalette } = useCommandPalette();
  /* The palette is fetched when it is first opened: a pointer or the focus
   * on its trigger starts that a moment sooner. */
  const prepare = { onPointerEnter: preparePalette, onFocus: preparePalette };
  const modifier = useShortcutModifier();
  const label =
    count === undefined ? "Search recipes" : `Search ${count} recipes`;

  if (variant === "icon") {
    return (
      <button
        type="button"
        onClick={openPalette}
        {...prepare}
        aria-label={label}
        className={cn(
          "inline-flex size-11 items-center justify-center rounded-md hover:bg-accent hover:text-primary",
          className,
        )}
      >
        <SearchIcon className="size-5" />
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={openPalette}
      {...prepare}
      aria-label={label}
      aria-keyshortcuts="Meta+K Control+K"
      className={cn(
        "inline-flex h-9 shrink-0 items-center gap-2 rounded-md border border-input bg-background px-2.5 text-sm text-muted-foreground shadow-xs transition-colors hover:border-ring hover:text-foreground lg:w-64",
        className,
      )}
    >
      <SearchIcon className="size-4 shrink-0" />
      <span className="hidden truncate lg:inline">
        {count === undefined ? (
          "Search recipes"
        ) : (
          <>
            Search <span className="font-mono tabular-nums">{count}</span>{" "}
            recipes
          </>
        )}
      </span>
      {/*
        The chip's glyphs are generated content, not text (41f): WCAG 2.5.3
        (label in name, axe `label-content-name-mismatch`) wants every visible
        word of the button inside its accessible name, and as a text node the
        "Ctrl+K" ran on into "Search N recipesCtrl+K". The shortcut is
        decoration — `aria-keyshortcuts` is what announces it.
      */}
      <kbd
        aria-hidden
        data-testid="palette-shortcut-hint"
        data-shortcut={`${modifier}K`}
        className="ml-auto hidden rounded border border-border px-1 font-mono text-[0.7rem] leading-normal before:content-[attr(data-shortcut)] lg:inline"
      />
    </button>
  );
}
