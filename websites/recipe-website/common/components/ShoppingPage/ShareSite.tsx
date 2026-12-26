"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { PublicSite } from "../View/SendRecipe/useLinkState";

const ShareSite = createContext<PublicSite | undefined>(undefined);

/** Where a list sent as a link opens: the public site, never this editor. */
export function ShareSiteProvider({
  site,
  children,
}: {
  site: PublicSite;
  children: ReactNode;
}) {
  return <ShareSite.Provider value={site}>{children}</ShareSite.Provider>;
}

/** Undefined where nothing says so: then a list goes as text alone. */
export function useShareSite(): PublicSite | undefined {
  return useContext(ShareSite);
}
