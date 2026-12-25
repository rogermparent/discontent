"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { PublicSite } from "../View/SendRecipe";

/**
 * What an app adds to the pages it draws from the library. The editor adds
 * nothing: what writes through it waits. The public site has each reader's
 * own shopping lists, which need no server.
 */
export interface LibraryPagesExtras {
  /** Under a page that isn't in the copy: when it can be had. */
  notHere: string;
  /** In a recipe's Ingredients header. */
  recipeActions?: (slug: string) => ReactNode;
  /** In a plan's rail. */
  planShopping?: (slug: string) => ReactNode;
  /** Where a link sent to someone opens. */
  publicSite?: PublicSite;
}

export const LibraryPagesContext = createContext<LibraryPagesExtras>({
  notHere: "It may be newer than the copy. It opens when the editor is back.",
});

export const useLibraryPagesExtras = () => useContext(LibraryPagesContext);
