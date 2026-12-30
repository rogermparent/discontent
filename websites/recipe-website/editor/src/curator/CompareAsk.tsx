"use client";

import { useQuery } from "@tanstack/react-query";
import { useId } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { fetchContentDocument } from "recipe-website-common/context/contentFreshness";
import type { MassagedRecipeEntry } from "recipe-website-common/controller/data/read";
import { CompareSet, type CompareStart } from "./CompareCards";

/**
 * The Compare job with recipes picked by hand: ones brought in the address
 * (`compareSetLink.ts`), or, under the box, found here by name. The same set
 * to check as a run's, without a run.
 */
export function ComparePicked({
  slugs,
  subject,
  compare,
}: {
  slugs: readonly string[];
  subject: string;
  compare: CompareStart;
}) {
  const headingId = useId();
  const picked = slugs.length > 0;
  /* The names, from the search's own copy of the list, by its key. */
  const { data, status, refetch } = useQuery({
    queryKey: ["recipes"],
    queryFn: () =>
      fetchContentDocument<MassagedRecipeEntry[]>("recipes", "/search/all"),
    staleTime: Infinity,
    enabled: picked,
  });
  const names = new Map(data?.map(({ slug, name }) => [slug, name]));
  const items = slugs.flatMap((slug) => {
    const name = names.get(slug);
    return name ? [{ slug, name, ticked: true }] : [];
  });
  const gone = data ? slugs.length - items.length : 0;
  return (
    <section
      aria-labelledby={headingId}
      data-testid="compare-picked"
      className="flex min-w-0 flex-col gap-2"
    >
      <h3
        id={headingId}
        className={
          picked
            ? "text-base font-semibold [overflow-wrap:anywhere]"
            : "text-sm font-normal text-muted-foreground"
        }
      >
        {picked
          ? subject
            ? `Compare ${subject}`
            : "The ones you picked"
          : "Or pick them yourself"}
      </h3>
      {gone > 0 && (
        <p className="text-sm">
          {gone === 1
            ? "One of them isn't here any more."
            : `${gone} of them aren't here any more.`}
        </p>
      )}
      {picked && status === "error" ? (
        <p role="alert" className="flex flex-wrap items-center gap-3">
          Couldn&apos;t read the list of recipes.
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={() => void refetch()}
          >
            Try again
          </Button>
        </p>
      ) : picked && !data ? (
        <p role="status" className="text-sm text-muted-foreground">
          Reading the recipes…
        </p>
      ) : (
        <CompareSet
          key={slugs.join(",")}
          subject={subject}
          items={items}
          compare={compare}
        />
      )}
    </section>
  );
}
