"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { SearchIcon } from "lucide-react";
import { submitSearch } from "../SearchForm/searchSession";

/**
 * What ⌘K shows while its dialog is on its way, the first time it is opened
 * here: the dialog's field, already taking the keys, so nothing typed is
 * lost. The dialog opens holding the same words (`typed`) and takes over once
 * its own field has the focus.
 *
 * Unseen for its first moment, so a quick load goes straight to the dialog.
 * Where the dialog will be: centred by `50vw`, which counts the scrollbar the
 * dialog takes away as it opens.
 * Enter searches on `/search`, Escape or a press outside closes. If the
 * dialog can't be fetched (no connection, or the site was updated behind an
 * open page) it says so and links the search page, by a full load.
 */
export function PaletteOpening({
  typed,
  onTyped,
  onComposing,
  failed,
  onClose,
}: {
  typed: string;
  onTyped: (typed: string) => void;
  onComposing: (composing: boolean) => void;
  failed: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => inputRef.current?.focus(), []);

  const words = typed.trim();
  const href = words ? `/search?q=${encodeURIComponent(words)}` : "/search";

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 animate-in fade-in-0 fill-mode-backwards delay-150 print:hidden"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Opening search"
        data-testid="palette-opening"
        className="fixed top-[15%] left-[50vw] w-full max-w-xl translate-x-[-50%] overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-lg sm:max-w-2xl"
      >
        {/* `search`: half-typed words here are no unsaved work (`shell/work.ts`). */}
        <div
          role="search"
          className="flex items-center gap-2 border-b border-border px-3"
        >
          <SearchIcon
            aria-hidden
            className="size-5 shrink-0 text-muted-foreground"
          />
          <input
            ref={inputRef}
            type="text"
            aria-label="Search"
            placeholder="Search…"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            value={typed}
            onChange={(event) => onTyped(event.target.value)}
            onCompositionStart={() => onComposing(true)}
            onCompositionEnd={() => onComposing(false)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === "Escape") {
                event.preventDefault();
                onClose();
              } else if (event.key === "Tab" && !failed) {
                /* The one thing here to focus. */
                event.preventDefault();
              } else if (event.key === "Enter" && words) {
                event.preventDefault();
                onClose();
                submitSearch(words);
                if (failed) window.location.assign(href);
                else router.push(href);
              }
            }}
            className="h-12 w-full bg-transparent py-3 text-sm outline-none placeholder:text-muted-foreground"
          />
        </div>
        <p role="status" className="px-4 py-3 text-sm text-muted-foreground">
          {failed ? "Search didn’t load." : "Opening search…"}{" "}
          {failed && (
            <a href={href} className="text-foreground underline">
              Open the search page
            </a>
          )}
        </p>
      </div>
    </div>
  );
}
