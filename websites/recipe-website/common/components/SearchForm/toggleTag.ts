"use client";

import { termsOnHand } from "./searchCorpus";
import { searchQuery, submitSearch } from "./searchSession";
import { insertTagTerm, toggleTagTerm } from "./queryLanguage";
import { tagWordMatch } from "./tagMatch";

/**
 * Add or remove a `tag:` term in this tab's search — the one chip mutation
 * path. Chip surfaces (the rail, the card chips) rewrite the query rather
 * than holding a selection of their own.
 *
 * Adding a tag replaces the word being typed when the tag is what it was
 * heading for — `chick` and the "chicken" chip give `tag:chicken`, not
 * `chick tag:chicken` — as the palette's facet rows do (`insertTagTerm`).
 * A chip click takes focus off the field, so "being typed" is the last word.
 */
export function toggleSearchTag(tag: string): void {
  submitSearch(
    toggleTagTerm(searchQuery(), tag, (raw) =>
      insertTagTerm(
        raw,
        raw.length,
        tag,
        tagWordMatch(tag, termsOnHand()),
      ).value.trim(),
    ),
  );
}
