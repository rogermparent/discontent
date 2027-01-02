import type { CookBook } from "recipe-website-common/util/bookIndex";
import type { CookedEntry } from "recipe-website-common/util/cookedEntry";
import type { LeftoverEntry } from "recipe-website-common/util/leftovers";

/**
 * What only the owner sees, as one document the app keeps beside the library
 * (`docs/private-pages-away.md`): the leftovers, the kitchen diary, the
 * cookbooks' indexes and what's on hand. `/library/mine` answers it to a
 * signed-in owner and nobody else; the public site has none of it.
 */
export interface Mine {
  format: typeof MINE_FORMAT;
  leftovers: LeftoverEntry[];
  /** Newest first. */
  cooked: CookedEntry[];
  books: CookBook[];
  /** Books that couldn't be read when this was made. */
  unreadableBooks: number;
  onHand: {
    items: string[];
    since: Record<string, string>;
    /** The list was never saved. */
    missing: boolean;
  };
}

export const MINE_FORMAT = 1;

/** Where the page reads the kept copy: the worker answers, never the network. */
export const MINE_URL = "/__mine__";

/** The worker says it has a new one. */
export const MINE_KEPT = "mine-kept";

/** Ask the worker to bring it up to date, where there is a worker. */
export function askToKeepMine(): void {
  try {
    navigator.serviceWorker?.controller?.postMessage({ type: "keep-mine" });
  } catch {
    /* None: nothing is kept. */
  }
}

/** The kept one, or undefined when this device has none. */
export async function readKeptMine(): Promise<Mine | undefined> {
  try {
    const response = await fetch(MINE_URL);
    if (!response.ok) return undefined;
    const mine = (await response.json()) as Mine;
    return mine?.format === MINE_FORMAT ? mine : undefined;
  } catch {
    return undefined;
  }
}
