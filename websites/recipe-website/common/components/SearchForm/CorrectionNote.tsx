"use client";

import { useIsOwner } from "../AppLayout/OwnerContext";
import { useSearch } from "./SearchContext";
import type { SearchCorrection } from "./correction";

/** "Nothing in your book says “avacado”", as far as was looked. */
export function nothingSays(
  typed: string,
  owner: boolean,
  textRead: boolean,
): string {
  const where = owner ? "Nothing in your book" : "Nothing here";
  return `${where} says “${typed}”${textRead ? "" : ", steps and notes aside"}.`;
}

/**
 * Says that the results are for the book's closest word and not the one
 * typed, with the way back to it.
 */
export function CorrectionNote({
  correction,
  textRead,
  onAsTyped,
}: {
  correction: SearchCorrection;
  /** The steps and notes were read too, and don't say it either. */
  textRead: boolean;
  /** After the search for the word as typed: this note is gone by then. */
  onAsTyped?: () => void;
}) {
  const { searchAsTyped } = useSearch();
  const owner = useIsOwner();
  return (
    <div
      data-testid="search-correction"
      className="my-3 rounded-lg bg-primary/10 px-4 py-3 text-[0.9375rem]"
    >
      <p>
        Showing <b className="font-semibold">{correction.text}</b>.{" "}
        {nothingSays(correction.typed, owner, textRead)}
      </p>
      <button
        type="button"
        onClick={() => {
          searchAsTyped();
          onAsTyped?.();
        }}
        className="min-h-11 rounded-sm text-left font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        Search for “{correction.typed}” anyway
      </button>
    </div>
  );
}
