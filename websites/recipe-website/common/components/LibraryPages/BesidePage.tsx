"use client";

import { useMemo, type ReactNode } from "react";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { Button } from "@discontent/component-library/components/ui/button";
import type { BesidePageProps } from "../AppShell/Beside";
import { EmptyState } from "../EmptyState";
import { fetchContentDocument } from "../../context/contentFreshness";
import { TagLabelsProvider } from "../../context/TagLabelsContext";
import { parseLibrary, type Library } from "../../library/library";
import { awayPageOf } from "./pages";
import { Drawing, PlanAway, PlansAway, RecipeAway } from "./recipeAndPlan";

/**
 * Every recipe and plan as one document: the page beside another is drawn from
 * it in the browser, as every page is with the editor out of reach (72a). Read
 * when a first page is opened beside, then again when the content moved.
 */
const libraryQuery = (kept?: () => Promise<Library | undefined>) =>
  queryOptions({
    queryKey: ["library"],
    async queryFn() {
      try {
        const read = await fetchContentDocument<unknown>(
          "library",
          "/library/all",
        );
        const library = parseLibrary(read);
        if (library) return library;
      } catch (error) {
        const copy = await kept?.();
        if (copy) return copy;
        throw error;
      }
      throw new Error("The library is of another version");
    },
    staleTime: Infinity,
    gcTime: 10 * 60_000,
    retry: false,
  });

/**
 * The page beside the one in front (`docs/side-by-side.md`): a recipe or a plan,
 * or what to do to get one there.
 */
export function BesidePage({
  address,
  front,
  kept,
  extras,
}: BesidePageProps & {
  /** The copy on this device, where the network has none. */
  kept?: () => Promise<Library | undefined>;
  /** What the app adds to the pages it draws. */
  extras: (library: Library, page: ReactNode) => ReactNode;
}) {
  const { data: library, isError, refetch } = useQuery(libraryQuery(kept));
  const labels = useMemo(
    () =>
      library &&
      Object.fromEntries(
        Object.entries(library.tree).map(([slug, { label }]) => [slug, label]),
      ),
    [library],
  );
  if (!address && front === "plan") {
    return (
      <EmptyState
        title="Pick a recipe on the left"
        message="It opens here, and that page stays where it is."
      />
    );
  }
  if (isError && !library) {
    return (
      <EmptyState
        title="It didn’t come"
        message="The recipes couldn’t be read just now."
        action={
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={() => void refetch()}
          >
            Try again
          </Button>
        }
      />
    );
  }
  if (!library) return <Drawing />;
  const page = awayPageOf(address.split(/[?#]/)[0]);
  const shown =
    page?.kind === "recipe" ? (
      <RecipeAway library={library} slug={page.slug} />
    ) : page?.kind === "plan" ? (
      <PlanAway library={library} slug={page.slug} />
    ) : (
      <PlansAway library={library} />
    );
  return (
    <TagLabelsProvider labels={labels}>
      {extras(library, shown)}
    </TagLabelsProvider>
  );
}
