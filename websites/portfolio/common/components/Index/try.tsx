"use client";

import { useMemo, type ReactNode } from "react";
import { TryIt } from "../TryIt";
import { samplesFor } from "../TryIt/samples";
import { IndexRow } from "./index";
import { useIndexSearch } from "./SearchContext";

/**
 * **Try it**: the home page opens on a small working editor, and the work is
 * listed under it.
 *
 * For a portfolio about making things people edit. A visitor changes a sample
 * recipe and watches the file, the history and the page follow, which says what
 * the site is built with faster than a paragraph does.
 */
export function TryPosture({
  statement,
  controls,
}: {
  statement?: string;
  /** The count line and the filter, shared with every posture. */
  controls: ReactNode;
}) {
  const { query, all, results } = useIndexSearch();
  const samples = useMemo(() => samplesFor(all), [all]);

  return (
    <>
      <TryIt statement={statement} samples={samples} />
      <section
        id="work"
        aria-labelledby="work-title"
        className="mx-auto w-full max-w-6xl scroll-mt-[calc(var(--sticky-chrome-offset)+1rem)] px-4 pt-14 pb-4 sm:px-6"
      >
        <h2
          id="work-title"
          className="mb-4 font-display text-3xl font-bold tracking-tight"
        >
          Work
        </h2>
        {controls}
        <div data-testid="project-index">
          {results.length > 0 ? (
            results.map((project) => (
              <IndexRow key={project.slug} project={project} query={query} />
            ))
          ) : (
            <p className="py-12 text-sm text-muted-foreground">
              {query.trim()
                ? `Nothing matches “${query}”.`
                : "Nothing here yet."}
            </p>
          )}
        </div>
      </section>
    </>
  );
}
