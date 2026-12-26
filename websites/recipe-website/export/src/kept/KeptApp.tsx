"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  LibraryPagesContext,
  type LibraryPagesExtras,
} from "recipe-website-common/components/LibraryPages/extras";
import { awayPageOf } from "recipe-website-common/components/LibraryPages/pages";
import { Drawing } from "recipe-website-common/components/LibraryPages/recipeAndPlan";
import { AwayView } from "recipe-website-common/components/LibraryPages/views";
import { TagLabelsProvider } from "recipe-website-common/context/TagLabelsContext";
import {
  parseLibrary,
  type Library,
} from "recipe-website-common/library/library";
import {
  AddRecipeToBrowserList,
  PlanShoppingPanel,
} from "../shopping/AddButtons";

/** Where the worker answers with the book it keeps (`public/sw.js`). */
const LIBRARY_URL = "/__library__";

const never = () => () => undefined;

/** What the public site adds to a page it draws from the book. */
export function siteExtras(
  library: Library | undefined,
  { address, notHere }: { address?: string; notHere: string },
): LibraryPagesExtras {
  /* What an add reads is all in the book, linked recipes too. */
  const sources = {
    recipes: library?.recipes ?? {},
    groups: library?.groups ?? {},
  };
  return {
    notHere,
    publicSite: { address, here: true },
    recipeActions: (slug) => (
      <AddRecipeToBrowserList slug={slug} sources={sources} />
    ),
    planShopping: (slug) => <PlanShoppingPanel slug={slug} sources={sources} />,
  };
}

/**
 * A page this device never opened, drawn from the book the worker keeps
 * (`/library/all`) with no signal, or a weak one. The worker answers the page's
 * address with this one document; `KeptNote` says how old the book is.
 */
export function KeptApp({ address }: { address?: string }) {
  /* The build renders this for no address in particular. */
  const here = useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
  const pathname = usePathname();
  const [library, setLibrary] = useState<Library | null>();

  useEffect(() => {
    let left = false;
    void fetch(LIBRARY_URL)
      .then(async (response) =>
        response.ok ? parseLibrary(await response.json()) : undefined,
      )
      .catch(() => undefined)
      .then((read) => {
        if (!left) setLibrary(read ?? null);
      });
    return () => {
      left = true;
    };
  }, []);

  const labels = useMemo(
    () =>
      library
        ? Object.fromEntries(
            Object.entries(library.tree).map(([slug, { label }]) => [
              slug,
              label,
            ]),
          )
        : undefined,
    [library],
  );
  const extras = useMemo(
    () =>
      siteExtras(library ?? undefined, {
        address,
        notHere: "It may be newer than the copy. It opens with a signal.",
      }),
    [library, address],
  );

  const page = here ? awayPageOf(pathname) : undefined;
  if (!here || (page && library === undefined)) return <Drawing />;
  if (!page || !library) {
    return (
      <Drawing>
        This page isn’t on this device.{" "}
        <Link className="underline underline-offset-4" href="/">
          Home
        </Link>
      </Drawing>
    );
  }
  return (
    <LibraryPagesContext.Provider value={extras}>
      {/* The kept document's own names may be older than the book's. */}
      <TagLabelsProvider labels={labels}>
        <AwayView key={pathname} library={library} page={page} />
      </TagLabelsProvider>
    </LibraryPagesContext.Provider>
  );
}
