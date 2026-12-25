"use client";

import { useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  ComparePage,
  type CompareRead,
} from "recipe-website-common/components/ComparePage";
import {
  COMPARE_PARAM,
  compareSlugs,
} from "recipe-website-common/util/compareRecipes";

/**
 * Every recipe's data, and what reads it, only once a recipe is asked for:
 * the document is a megabyte, and the nutrition table is on top.
 */
async function openBook() {
  const [response, { parseLibrary }, { compareSide, compareTables }] =
    await Promise.all([
      fetch("/library/all"),
      import("recipe-website-common/library/library"),
      import("recipe-website-common/util/compareSide"),
    ]);
  if (!response.ok) throw new Error(`/library/all: ${response.status}`);
  const library = parseLibrary(await response.json());
  if (!library) throw new Error("/library/all isn't one this page can read");
  const tables = compareTables(library.grams, library.nutrition);
  const moved = new Map(
    Object.entries(library.recipes).flatMap(([slug, { formerSlugs }]) =>
      (formerSlugs ?? []).map((former) => [former, slug] as const),
    ),
  );
  return (asked: string) => {
    const slug = Object.hasOwn(library.recipes, asked)
      ? asked
      : moved.get(asked);
    return slug === undefined
      ? null
      : compareSide(slug, library.recipes[slug], tables);
  };
}

/** `/compare` on the public site, which has no server to read recipes. */
export function CompareApp() {
  const link = useSearchParams().get(COMPARE_PARAM);
  const asked = useMemo(() => compareSlugs(link), [link]);
  const {
    data: open,
    isFetching,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["compare-book"],
    queryFn: openBook,
    enabled: asked.length > 0,
    staleTime: Infinity,
    retry: 1,
  });
  const read = useMemo<CompareRead>(
    () =>
      open ? Object.fromEntries(asked.map((slug) => [slug, open(slug)])) : {},
    [asked, open],
  );
  return (
    <ComparePage
      read={read}
      inBrowser
      reading={isFetching}
      trouble={
        isError && !isFetching
          ? "Couldn't read the recipes. They need a connection."
          : undefined
      }
      onRetry={() => void refetch()}
    />
  );
}
