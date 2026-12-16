"use client";

import {
  clearOfflineData,
  indexedDbOutboxStore,
  readAllOutboxOps,
} from "recipe-website-common/util/shoppingOfflineDb";
import { ShoppingOutbox } from "recipe-website-common/util/shoppingOutbox";
import { MAIN_SHOPPING_LIST } from "recipe-website-common/util/shoppingLists";

/** How long sign-out waits for the outbox to sync. */
const SYNC_WAIT_MS = 10_000;

function listUrl(list: string): string {
  return list === MAIN_SHOPPING_LIST
    ? "/api/shopping"
    : `/api/shopping?list=${encodeURIComponent(list)}`;
}

/** Send one list's outbox, held ticks included (its own outbox, no page). */
async function syncList(list: string): Promise<void> {
  const outbox = new ShoppingOutbox({
    list,
    url: listUrl(list),
    fetch: (input, init) => fetch(input, init),
    store: indexedDbOutboxStore,
    onItems: () => undefined,
    onChange: () => undefined,
  });
  await outbox.attach();
  await outbox.done();
  await outbox.persisted();
  outbox.detach();
}

/**
 * D8: before signing out, the shopping changes still on this device are
 * sent; any that will not go are named, and signing out waits for a yes.
 * Then the device forgets the list, the outbox and every cached page. `false`
 * when the person chose to stay signed in.
 */
export async function prepareSignOut(): Promise<boolean> {
  const ops = await readAllOutboxOps();
  if (ops.length > 0) {
    const lists = [...new Set(ops.map((op) => op.list))];
    await Promise.race([
      Promise.all(lists.map((list) => syncList(list).catch(() => undefined))),
      new Promise((resolve) => setTimeout(resolve, SYNC_WAIT_MS)),
    ]);
    const left = (await readAllOutboxOps()).length;
    if (
      left > 0 &&
      !window.confirm(
        `${left === 1 ? "1 shopping list change" : `${left} shopping list changes`} on this device ${left === 1 ? "hasn't" : "haven't"} synced, and signing out deletes ${left === 1 ? "it" : "them"}. Sign out anyway?`,
      )
    ) {
      return false;
    }
  }
  await clearOfflineData();
  try {
    for (const key of Object.keys(localStorage)) {
      if (/^shopping-(pending|held)-ticks/.test(key)) {
        localStorage.removeItem(key);
      }
    }
  } catch {
    /* No localStorage. */
  }
  try {
    for (const name of await caches.keys()) await caches.delete(name);
  } catch {
    /* No Cache Storage (plain HTTP): nothing was cached. */
  }
  return true;
}
