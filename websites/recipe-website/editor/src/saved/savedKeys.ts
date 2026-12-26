import {
  BOOKMARKS_EVENT,
  BOOKMARKS_STORAGE_KEY,
} from "recipe-website-common/context/BookmarksContext";

/* Apart from `savedSync.ts`, which brings TinyBase: signing out, on every
 * page, needs only these. */

/** Whose the list on this device is (`sessionKeyOf`); none: nobody's yet. */
export const OWNER_KEY = "recipe_bookmarks_owner";
/** What syncs it, by whose it is. */
export const syncKey = (owner: string) => `recipe_bookmarks_sync:${owner}`;

/** `recipe_bookmarks_sync:<owner>`. */
export interface KeptSync {
  /** `writeSaved`. */
  content: string;
  /** The editor's version as last heard. */
  heard?: string;
  /** Changed here, and the editor hasn't answered for it. */
  unsent: boolean;
}

export function readKept(
  storage: Pick<Storage, "getItem">,
  owner: string,
): KeptSync | undefined {
  try {
    const kept = JSON.parse(storage.getItem(syncKey(owner)) ?? "") as KeptSync;
    return typeof kept?.content === "string" ? kept : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Signing out: the saved recipes are the account's, so they leave this device
 * with it and are back at the next sign-in. What the editor hasn't heard yet
 * stays, unseen, to be sent then.
 */
export function putAwaySaved(storage: Storage = localStorage): void {
  try {
    const owner = storage.getItem(OWNER_KEY);
    if (!owner) return;
    if (!readKept(storage, owner)?.unsent) storage.removeItem(syncKey(owner));
    storage.removeItem(OWNER_KEY);
    storage.removeItem(BOOKMARKS_STORAGE_KEY);
    window.dispatchEvent(new Event(BOOKMARKS_EVENT));
  } catch {
    /* No storage: nothing was kept. */
  }
}
