"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { PlanCooked } from "../GroupDetailPage/types";
import type { SecondList } from "../MakePage/InventoryPanel";
import type { PublicSite } from "../View/SendRecipe";

type ForPage = (slug: string, name: string) => ReactNode;

/**
 * What an app adds to the pages it draws from the library. The editor adds
 * what it can keep on the device until it is back (`docs/away-changes.md`).
 * The public site has each reader's own shopping lists, which need no server.
 */
export interface LibraryPagesExtras {
  /** Under a page that isn't in the copy: when it can be had. */
  notHere: string;
  /** In a recipe's Ingredients header. */
  recipeActions?: ForPage;
  /** Under a recipe's facts, and once it has been cooked. */
  cookedLog?: ForPage;
  afterCooking?: ForPage;
  /** Under a recipe. */
  pageActions?: ForPage;
  /** In a plan's rail. */
  planShopping?: ForPage;
  /** Under a plan's head: what this device keeps of it. */
  planTakeAway?: ForPage;
  /** Around a meal plan: draws it with the cook's log, where there is one, so
   * a tick there is a Made it entry as on the plan's own page (72a). */
  planLog?: (
    slug: string,
    draw: (cooked?: PlanCooked) => ReactNode,
  ) => ReactNode;
  /** On the drinks page: what there is for a party. */
  drinksForGuests?: ReactNode;
  /** There too, the owner's saved list of what's on hand. */
  drinksShelf?: SecondList;
  /** Where a link sent to someone opens. */
  publicSite?: PublicSite;
}

export const LibraryPagesContext = createContext<LibraryPagesExtras>({
  notHere: "It may be newer than the copy. It opens when the editor is back.",
});

export const useLibraryPagesExtras = () => useContext(LibraryPagesContext);
