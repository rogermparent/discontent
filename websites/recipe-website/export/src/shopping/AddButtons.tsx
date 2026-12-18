"use client";

import { useMemo } from "react";
import Link from "next/link";
import { ShoppingCart } from "lucide-react";
import {
  AddGroupToShopping,
  AddRecipeToShopping,
} from "recipe-website-common/components/ShoppingPage/AddToShopping";
import { panelClass } from "recipe-website-common/components/GroupDetailPage/PlanRail";
import { browserListSummary } from "recipe-website-common/util/browserShoppingLists";
import type { ShoppingSources } from "recipe-website-common/util/shoppingAdd";
import {
  addToBrowserList,
  createBrowserList,
  useBrowserLists,
} from "./actions";

/** The browser's lists, as the shared buttons' picker reads them (50d). */
function useListSummaries() {
  const { lists } = useBrowserLists();
  return useMemo(() => lists.map(browserListSummary), [lists]);
}

/**
 * 66d2: the recipe page's "Add to list", in the Ingredients header as the
 * editor's is (35d) — at the reader's scale and picks, onto a list kept in
 * this browser. `sources` is the recipe and its sub-recipes, baked at build.
 */
export function AddRecipeToBrowserList({
  slug,
  sources,
}: {
  slug: string;
  sources: ShoppingSources;
}) {
  const lists = useListSummaries();
  return (
    <AddRecipeToShopping
      recipe={slug}
      add={(list, input) => addToBrowserList(sources, list, input)}
      createList={({ name }) => createBrowserList(name)}
      lists={lists}
      listsLive
      touch
    />
  );
}

const headingClass =
  "flex items-center gap-2 font-display text-lg font-semibold tracking-[-0.02em]";

/**
 * 66d2: a plan page's Shopping list panel, in the rail where the editor's
 * is (43p1): the whole plan — nested plans, each row's scale, variation and
 * fill-ins, leftovers not bought twice — at the scale typed, onto a list
 * kept in this browser.
 */
export function PlanShoppingPanel({
  slug,
  sources,
}: {
  slug: string;
  sources: ShoppingSources;
}) {
  const lists = useListSummaries();
  return (
    <section
      className={`${panelClass} print:hidden`}
      aria-labelledby="plan-shopping-heading"
      data-testid="plan-browser-shopping"
    >
      <h2 id="plan-shopping-heading" className={headingClass}>
        <ShoppingCart aria-hidden className="size-5" />
        Shopping list
      </h2>
      <p className="text-sm text-muted-foreground">
        Add the whole plan, sub-plans included. Your lists stay in this browser
        —{" "}
        <Link
          href="/shopping"
          className="underline underline-offset-4 hover:text-primary"
        >
          open them
        </Link>
        .
      </p>
      <AddGroupToShopping
        group={slug}
        add={(list, input) => addToBrowserList(sources, list, input)}
        createList={({ name }) => createBrowserList(name)}
        lists={lists}
        listsLive
        touch
      />
    </section>
  );
}
