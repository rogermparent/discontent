"use client";

/**
 * Whether the public site has a recipe yet. It changes only when it is
 * published, so a recipe written since has no page, and a link to it would
 * open nothing.
 */
import { useEffect, useState } from "react";
import { readSiteAddress } from "../../../config/siteAddress";
import { publicAddress } from "../../../state/kinds";
import { useAppState } from "../../../state/useAppState";
import { LIST_SCRIPT } from "../../../util/listLink";
import { publicRecipeUrl } from "../../../util/publicRecipe";

/** Where the public site is, for a link anyone can open. */
export interface PublicSite {
  /** Its address, where one is set. */
  address?: string;
  /** This page is on it, so the recipe is there. */
  here?: boolean;
  /** The reader runs it: they can set the address, and publish. */
  owner?: boolean;
}

/** What the public site answered. */
type PublicRecipeState = "live" | "missing" | "unknown";

const ASK_MS = 8_000;

/** Asked from this browser, as whoever gets the link will. */
async function askPublicRecipe(
  address: string,
  slug: string,
): Promise<PublicRecipeState> {
  try {
    const response = await fetch(publicRecipeUrl(address, slug), {
      cache: "no-cache",
      credentials: "omit",
      signal: AbortSignal.timeout(ASK_MS),
    });
    if (response.status === 404 || response.status === 410) return "missing";
    if (!response.ok) return "unknown";
    /* A host may answer a missing page with another one and a 200: only a
       recipe's own page has the recipe data search engines read. */
    return /"@type":\s*"Recipe"/.test(await response.text())
      ? "live"
      : "missing";
  } catch {
    return "unknown";
  }
}

/**
 * Asked from this browser too: whether the public site has the page a shared
 * list opens (`/list`), which it does from its first publish with it. The
 * script is asked for, since a host may answer a missing page with another.
 */
export async function askPublicListPage(
  address: string,
): Promise<PublicRecipeState> {
  try {
    const response = await fetch(address + LIST_SCRIPT, {
      cache: "no-cache",
      credentials: "omit",
      signal: AbortSignal.timeout(ASK_MS),
    });
    if (response.status === 404 || response.status === 410) return "missing";
    if (!response.ok) return "unknown";
    return (await response.text()).includes("shared-list:")
      ? "live"
      : "missing";
  } catch {
    return "unknown";
  }
}

export type LinkState = PublicRecipeState | "asking" | "unset";

/** Whether there is a recipe's page to link to: asked each time the sheet opens. */
export function useLinkState(
  slug: string,
  site: PublicSite | undefined,
): { address?: string; state: LinkState } {
  return usePublicPage(slug, askPublicRecipe, site);
}

/**
 * The public site's address, and whether `page` is on it by `ask` (a function
 * that stays the same between renders).
 */
export function usePublicPage(
  page: string,
  ask: (address: string, page: string) => Promise<PublicRecipeState>,
  site: PublicSite | undefined,
): { address?: string; state: LinkState } {
  const [own] = useAppState(publicAddress);
  /* A site built without its address is still where this page is. */
  const origin =
    site?.here && typeof window !== "undefined"
      ? readSiteAddress(window.location.origin)
      : undefined;
  const here = origin && "address" in origin ? origin.address : undefined;
  /* A device told of another address (`/drinks/menu`) is a mirror's owner's. */
  const address = (site?.owner ? own : undefined) ?? site?.address ?? here;
  const known: LinkState | undefined = !address
    ? "unset"
    : site?.here
      ? "live"
      : undefined;
  const [answer, setAnswer] = useState<{
    of: string;
    state: PublicRecipeState;
  }>();
  useEffect(() => {
    if (!address || known) return;
    let left = false;
    void ask(address, page).then((state) => {
      if (!left) setAnswer({ of: address, state });
    });
    return () => {
      left = true;
    };
  }, [address, ask, known, page]);
  return {
    address,
    state: known ?? (answer?.of === address ? answer!.state : "asking"),
  };
}
