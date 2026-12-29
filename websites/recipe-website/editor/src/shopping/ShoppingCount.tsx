"use client";

import { useEffect, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { TabCount } from "recipe-website-common/components/AppLayout/TabCount";
import { useAppState } from "recipe-website-common/state/useAppState";
import { appState } from "recipe-website-common/state/appState";
import { shoppingLeft } from "recipe-website-common/state/kinds";
import {
  leftWithOutbox,
  onShoppingAdded,
} from "recipe-website-common/util/shoppingLeft";
import {
  MAIN_SHOPPING_LIST,
  readCurrentShoppingList,
  subscribeCurrentShoppingList,
} from "recipe-website-common/util/shoppingLists";
import {
  SHOPPING_CHANNEL,
  shoppingDbExists,
  shoppingStore,
} from "recipe-website-common/util/shoppingOfflineDb";
import type { OutboxEntries } from "recipe-website-common/util/shoppingOutbox";
import type { ShoppingView } from "recipe-website-common/util/shoppingView";

/** A number this fresh isn't asked for again just because a page opened. */
export const COUNT_FRESH_MS = 60_000;

/** Below `sm`, where the bottom bar is. */
const PHONE = "(max-width: 639.98px)";

/** This device's changes to the lists, if it ever kept any. */
async function unsent(): Promise<OutboxEntries> {
  try {
    if (await shoppingDbExists()) return await shoppingStore().readOutbox();
  } catch {
    /* No store here: nothing waits. */
  }
  return new Map();
}

/**
 * Rows left on the list this device used last, as the editor has it, or
 * undefined when it can't say: out of reach, or signed out. A list gone
 * since is the main one, as `/shopping` opens it.
 */
export async function readShoppingLeft(
  list: string,
): Promise<number | undefined> {
  /* Read first: sent and confirmed meanwhile, they only say it twice. */
  const entries = await unsent();
  const response = await fetch(
    `/api/shopping?list=${encodeURIComponent(list)}`,
    { cache: "no-store" },
  );
  const gone = response.status === 404;
  if (!gone && !response.ok) return undefined;
  const body = gone
    ? undefined
    : ((await response.json()) as {
        items: { id: string; buyOn?: string }[];
        view: ShoppingView;
        list?: { archived?: true };
      });
  if (!body || body.list?.archived) {
    return list === MAIN_SHOPPING_LIST
      ? undefined
      : readShoppingLeft(MAIN_SHOPPING_LIST);
  }
  return leftWithOutbox(body.view, body.items, entries, list);
}

/**
 * How many things are left to buy, on the bottom bar's Shopping (owner only;
 * drawn only while Shopping is in the bar). `/shopping` says its own number
 * as it changes. Elsewhere it is read when a page opens with none newer than
 * a minute, when the app comes back into view or online, when something is
 * added, and when another tab or the worker has sent changes. With the editor
 * out of reach the last number stands.
 */
export function ShoppingCount() {
  const [kept] = useAppState(shoppingLeft);
  const list = useSyncExternalStore(
    subscribeCurrentShoppingList,
    readCurrentShoppingList,
    () => MAIN_SHOPPING_LIST,
  );
  const onList = usePathname() === "/shopping";
  useEffect(() => {
    if (onList) return;
    let newest = 0;
    const read = async () => {
      if (document.hidden || !window.matchMedia(PHONE).matches) return;
      const mine = ++newest;
      try {
        const left = await readShoppingLeft(list);
        if (mine !== newest || left === undefined) return;
        appState().set(shoppingLeft, "", { list, left, at: Date.now() });
      } catch {
        /* Out of reach: the last number stands. */
      }
    };
    const again = () => void read();
    const last = appState().get(shoppingLeft);
    if (last?.list !== list || Date.now() - last.at > COUNT_FRESH_MS) again();
    let channel: BroadcastChannel | undefined;
    try {
      channel = new BroadcastChannel(SHOPPING_CHANNEL);
      channel.onmessage = again;
    } catch {
      /* None here: read again when shown. */
    }
    const stopAdded = onShoppingAdded(again);
    document.addEventListener("visibilitychange", again);
    window.addEventListener("online", again);
    return () => {
      newest = -1;
      channel?.close();
      stopAdded();
      document.removeEventListener("visibilitychange", again);
      window.removeEventListener("online", again);
    };
  }, [onList, list]);
  return (
    <TabCount count={kept?.list === list ? kept.left : 0} what="left to buy" />
  );
}
