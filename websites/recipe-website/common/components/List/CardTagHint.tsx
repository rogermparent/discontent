"use client";

import Link from "next/link";
import { Badge } from "@discontent/component-library/components/ui/badge";
import { tagSearchHref } from "../SearchForm/queryLanguage";
import { useTagLabel } from "../../context/TagLabelsContext";

/** Max tag chips a plain (non-search) card shows before collapsing to "+N". */
const MAX_CARD_TAG_HINTS = 2;

/**
 * A quiet one-row tag hint for the plain recipe cards (homepage / index /
 * bookmarks). Non-interactive chips that link into tag-filtered search — the
 * server-safe counterpart to the search page's interactive `CardTags`. Kept to a
 * single clamped row so card heights stay uniform.
 *
 * Each chip is at least 24 px tall (`min-h-6`): WCAG 2.2's target size
 * (2.5.8, epic 41f). The badge's own ~22 px left its 24 px circle overlapping
 * the card link right above the row, which the spacing exception forbids.
 */
export function RecipeCardTagHint({ tags }: { tags?: string[] }) {
  /* Slug refs: the chip reads the term's label (the layout's map). */
  const label = useTagLabel();
  if (!tags || tags.length === 0) return null;
  const shown = tags.slice(0, MAX_CARD_TAG_HINTS);
  const extra = tags.length - shown.length;
  return (
    <div className="flex flex-row flex-nowrap items-center gap-1 overflow-hidden px-2 pb-2">
      {shown.map((tag) => (
        <Badge
          key={tag}
          asChild
          variant="secondary"
          className="min-h-6 max-w-full"
        >
          <Link href={tagSearchHref(tag)}>{label(tag)}</Link>
        </Badge>
      ))}
      {extra > 0 && (
        <span className="shrink-0 text-xs text-muted-foreground">+{extra}</span>
      )}
    </div>
  );
}
