"use client";

import { useMemo, useSyncExternalStore } from "react";
import { TabCount } from "recipe-website-common/components/AppLayout/TabCount";
import {
  browserListSettings,
  browserListView,
} from "recipe-website-common/util/browserShoppingLists";
import {
  MAIN_SHOPPING_LIST,
  readCurrentShoppingList,
  subscribeCurrentShoppingList,
} from "recipe-website-common/util/shoppingLists";
import { useBrowserLists } from "./actions";

/**
 * How many things are left to buy on the list used last in this browser, on
 * the bottom bar's Shopping: the lists themselves, so it follows every tick
 * and add, in other tabs too.
 */
export function ShoppingCount() {
  const { lists } = useBrowserLists();
  const current = useSyncExternalStore(
    subscribeCurrentShoppingList,
    readCurrentShoppingList,
    () => MAIN_SHOPPING_LIST,
  );
  const list = lists.find((each) => each.id === current) ?? lists[0];
  const left = useMemo(
    () =>
      list
        ? browserListView(list.items, browserListSettings(list)).counts
            .remaining
        : 0,
    [list],
  );
  return <TabCount count={left} what="left to buy" />;
}
