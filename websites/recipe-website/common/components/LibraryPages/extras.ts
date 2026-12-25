"use client";

import { createContext, useContext, type ReactNode } from "react";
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
  /** Where a link sent to someone opens. */
  publicSite?: PublicSite;
}

export const LibraryPagesContext = createContext<LibraryPagesExtras>({
  notHere: "It may be newer than the copy. It opens when the editor is back.",
});

export const useLibraryPagesExtras = () => useContext(LibraryPagesContext);
