"use client";

import { useSyncExternalStore } from "react";
import {
  addItems,
  BrowserListError,
  browserListSummary,
  MAX_BROWSER_LISTS,
  newBrowserList,
} from "recipe-website-common/util/browserShoppingLists";
import {
  collectShoppingAdd,
  ShoppingAddError,
  sourcesReads,
  type ShoppingAddRequest,
  type ShoppingSources,
} from "recipe-website-common/util/shoppingAdd";
import {
  isMainListName,
  type ShoppingListSummary,
} from "recipe-website-common/util/shoppingLists";
import type { ShoppingItem } from "recipe-website-common/util/shoppingTypes";
import {
  listStore,
  newItemId,
  newListId,
  orderLists,
  type ListStore,
  type ListsSnapshot,
} from "./store";

/** What an add answers, in the shape the shared add buttons read (35d/50d). */
export type AddAnswer =
  | {
      added: ShoppingItem[];
      items: ShoppingItem[];
      changed: boolean;
      warnings?: string[];
    }
  | BrowserError;

/** A refusal, in the shared buttons' shape (`ShoppingActionError`). */
export interface BrowserError {
  error: string;
  code: "browser";
}

function refuse(error: string): BrowserError {
  return { error, code: "browser" };
}

function message(error: unknown): string {
  if (error instanceof ShoppingAddError || error instanceof BrowserListError) {
    return error.message;
  }
  if (error instanceof Error && error.message) return error.message;
  return "Couldn't save to this browser's storage.";
}

/**
 * 66d2: put a recipe's or a plan's lines on one of this browser's lists —
 * the editor's add rules (`collectShoppingAdd`) over the recipes the page
 * baked in at build (`sources`), so it works offline.
 */
export async function addToBrowserList(
  sources: ShoppingSources,
  list: string,
  input: unknown,
  store: ListStore = listStore(),
): Promise<AddAnswer> {
  try {
    const outcome = await collectShoppingAdd(
      input as ShoppingAddRequest,
      sourcesReads(sources),
      { newId: newItemId },
    );
    const now = Date.now();
    const saved = await store.changeList(list, (current) =>
      addItems(current, outcome.added, now),
    );
    return {
      added: outcome.added,
      items: saved?.items ?? [],
      changed: outcome.added.length > 0,
      ...(outcome.warnings.length > 0 ? { warnings: outcome.warnings } : {}),
    };
  } catch (error) {
    return refuse(message(error));
  }
}

/** 50d's "New list…": a blank list with this name. */
export async function createBrowserList(
  name: string,
  store: ListStore = listStore(),
): Promise<{ list: ShoppingListSummary } | BrowserError> {
  try {
    if (isMainListName(name)) {
      return refuse("That's the main list's name — pick another.");
    }
    const { lists } = await store.reload();
    if (lists.length >= MAX_BROWSER_LISTS) {
      return refuse(
        `This browser keeps at most ${MAX_BROWSER_LISTS} lists. Delete one first.`,
      );
    }
    const id = newListId();
    const made = await store.change(id, () =>
      newBrowserList(id, name, Date.now()),
    );
    if (!made) return refuse("Couldn't make the list.");
    return { list: browserListSummary(made) };
  } catch (error) {
    return refuse(message(error));
  }
}

const SERVER_SNAPSHOT: ListsSnapshot = { ready: false, lists: orderLists([]) };

/** This browser's lists, live across tabs; empty (not ready) on the server. */
export function useBrowserLists(): ListsSnapshot {
  return useSyncExternalStore(
    (listener) => listStore().subscribe(listener),
    () => listStore().getSnapshot(),
    () => SERVER_SNAPSHOT,
  );
}
