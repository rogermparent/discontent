"use client";

/**
 * Slug refs: tags are stored as slugs, and what a reader sees is the term
 * record's label. The app layout reads the term tree once and hands its
 * `slug → label` map down here, so any chip — a recipe card's, a plan's,
 * the search results', the palette's — shows the label without a read of
 * its own. A tag with no record — or any tag outside the provider (a unit
 * test, a bare render) — reads as it is stored (`tagLabel`).
 */
import { createContext, useCallback, useContext, type ReactNode } from "react";
import { tagLabel } from "../controller/tagRefs";

const TagLabelsContext = createContext<Readonly<Record<string, string>> | null>(
  null,
);

export function TagLabelsProvider({
  labels,
  children,
}: {
  labels: Readonly<Record<string, string>> | null | undefined;
  children: ReactNode;
}) {
  return (
    <TagLabelsContext.Provider value={labels ?? null}>
      {children}
    </TagLabelsContext.Provider>
  );
}

/** `(tag) => label`: the record's label, else the tag as stored. */
export function useTagLabel(): (tag: string) => string {
  const labels = useContext(TagLabelsContext);
  return useCallback((tag: string) => tagLabel(labels, tag), [labels]);
}

/** A tag as a reader sees it, for a spot where a hook does not fit. */
export function TagName({ tag }: { tag: string }) {
  const label = useTagLabel();
  return <>{label(tag)}</>;
}
