"use client";

/**
 * Whether the public site has a recipe yet, and whether what it has is the
 * recipe as it is here. It changes only when it is published, so a recipe
 * written since has no page, and one changed since shows its older self.
 */
import { useEffect, useState } from "react";
import {
  onlyOnThisNetwork,
  readSiteAddress,
} from "../../../config/siteAddress";
import {
  readMark,
  sameMark,
  type RecipeMark,
} from "../../../library/recipeMark";
import { publicAddress } from "../../../state/kinds";
import { useAppState } from "../../../state/useAppState";
import { LIST_SCRIPT } from "../../../util/listLink";
import { recipeLink, sameMachine } from "../../../util/recipeLink";

/** Where the public site is, for a link anyone can open. */
export interface PublicSite {
  /** Its address, where one is set. */
  address?: string;
  /** This page is on it, so the recipe is there. */
  here?: boolean;
  /** The reader runs it: they can set the address, and publish. */
  owner?: boolean;
  /** The editor's own address, where one is set; else the one it is open at. */
  editor?: string;
  /** The recipe as it is here, to compare the public site's with. */
  mark?: RecipeMark;
}

/** What the public site answered. */
interface PublicPage {
  state: "live" | "missing" | "unknown";
  /** What its page says of the recipe, where it was built with that. */
  mark?: RecipeMark;
  /** When the site was built, in milliseconds, where it says. */
  builtAt?: number;
}

const ASK_MS = 8_000;
/** Only for a date beside the answer, so it is not waited for as long. */
const ASK_BUILT_MS = 3_000;

const ask = (url: string, ms = ASK_MS) =>
  fetch(url, {
    cache: "no-cache",
    credentials: "omit",
    signal: AbortSignal.timeout(ms),
  });

/** When the public site was built (`/library/about`), if it says. */
async function askBuiltAt(address: string): Promise<number | undefined> {
  try {
    const response = await ask(`${address}/library/about`, ASK_BUILT_MS);
    if (!response.ok) return undefined;
    const { asOf } = (await response.json()) as { asOf?: unknown };
    return typeof asOf === "number" ? asOf : undefined;
  } catch {
    return undefined;
  }
}

/** Asked from this browser, as whoever gets the link will. */
async function askPublicRecipe(
  address: string,
  slug: string,
): Promise<PublicPage> {
  const built = askBuiltAt(address);
  try {
    const response = await ask(recipeLink(address, slug));
    if (response.status === 404 || response.status === 410) {
      return { state: "missing" };
    }
    if (!response.ok) return { state: "unknown" };
    const html = await response.text();
    /* A host may answer a missing page with another one and a 200: only a
       recipe's own page has the recipe data search engines read. */
    if (!/"@type":\s*"Recipe"/.test(html)) return { state: "missing" };
    return { state: "live", mark: readMark(html), builtAt: await built };
  } catch {
    return { state: "unknown" };
  }
}

/**
 * Asked from this browser too: whether the public site has the page a shared
 * list opens (`/list`), which it does from its first publish with it. The
 * script is asked for, since a host may answer a missing page with another.
 */
export async function askPublicListPage(address: string): Promise<PublicPage> {
  try {
    const response = await ask(address + LIST_SCRIPT);
    if (response.status === 404 || response.status === 410) {
      return { state: "missing" };
    }
    if (!response.ok) return { state: "unknown" };
    return (await response.text()).includes("shared-list:")
      ? { state: "live" }
      : { state: "missing" };
  } catch {
    return { state: "unknown" };
  }
}

/** "editor": the address set for the public site is this editor's own. */
export type LinkState = PublicPage["state"] | "asking" | "unset" | "editor";

/** An editor's page can't be asked from another address: only the name tells. */
const leadsToEditor = (address: string, editor?: string) =>
  onlyOnThisNetwork(new URL(address)) ||
  sameMachine(address, [editor, window.location.origin]);

/**
 * The public site's recipe beside this one: the same, an older one, or
 * "untold" (its page was built before pages said which they are).
 */
export type PublicCopy = "same" | "older" | "untold";

export interface PublicLink {
  address?: string;
  state: LinkState;
  /** Only of a live page, and only where this recipe's own mark is known. */
  copy?: PublicCopy;
  builtAt?: number;
}

/** Whether there is a recipe's page to link to: asked each time the sheet opens. */
export function useLinkState(
  slug: string,
  site: PublicSite | undefined,
): PublicLink {
  const { address, state, page } = usePublicPage(slug, askPublicRecipe, site);
  const here = site?.mark;
  if (state !== "live" || !page || !here) return { address, state };
  return {
    address,
    state,
    copy: !page.mark ? "untold" : sameMark(page.mark, here) ? "same" : "older",
    builtAt: page.builtAt,
  };
}

/**
 * The public site's address, and whether `page` is on it by `ask` (a function
 * that stays the same between renders).
 */
export function usePublicPage(
  page: string,
  ask: (address: string, page: string) => Promise<PublicPage>,
  site: PublicSite | undefined,
): { address?: string; state: LinkState; page?: PublicPage } {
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
      : typeof window !== "undefined" && leadsToEditor(address, site?.editor)
        ? "editor"
        : undefined;
  const [answer, setAnswer] = useState<{ of: string; page: PublicPage }>();
  useEffect(() => {
    if (!address || known) return;
    let left = false;
    void ask(address, page).then((answered) => {
      if (!left) setAnswer({ of: address, page: answered });
    });
    return () => {
      left = true;
    };
  }, [address, ask, known, page]);
  const answered = answer?.of === address ? answer?.page : undefined;
  return {
    address,
    state: known ?? answered?.state ?? "asking",
    ...(known ? {} : { page: answered }),
  };
}
