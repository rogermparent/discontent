"use server";

import { auth } from "@/auth";
import { curationContextFor } from "../apiContext";
import { changeOnce } from "../curation/changeOnce";
import { toErrorObject } from "../curation/errors";
import {
  patchInventory,
  readInventory,
  readInventoryDays,
  setInventoryDay,
} from "../curation/inventory";

export type SaveInventoryResult = { items: string[] } | { error: string };

/**
 * The saved-inventory editor on the signed-in `/make` (25d, U6): an add, a
 * remove or "Save this browser's list to it", sent as the `{add, remove}`
 * diff it is, committed as one "Update inventory: …" commit authored by
 * whoever is signed in.
 *
 * A diff rather than the whole list, so a save from a browser that loaded the
 * page before someone else (or the agent) added Gnista doesn't take it away.
 */
export async function saveInventoryChanges(
  diff: {
    add: string[];
    remove: string[];
  },
  /** The id the device gave it, for one sent again (`changeOnce`). */
  change?: string,
): Promise<SaveInventoryResult> {
  const session = await auth();
  const email = session?.user?.email;
  if (!email) return { error: "Authentication required" };
  try {
    const ctx = curationContextFor(email);
    await changeOnce(ctx, change, (once) => patchInventory(once, diff));
    const { items } = await readInventory(ctx);
    return { items };
  } catch (error) {
    return { error: toErrorObject(error).error.message };
  }
}

/** "Use first": the day one thing on the saved list is from, today without. */
export async function saveInventoryDay(
  item: string,
  day?: string,
  change?: string,
): Promise<{ since: Record<string, string> } | { error: string }> {
  const session = await auth();
  const email = session?.user?.email;
  if (!email) return { error: "Authentication required" };
  try {
    const ctx = curationContextFor(email);
    await changeOnce(ctx, change, (once) =>
      setInventoryDay(once, { item, ...(day ? { day } : {}) }),
    );
    return { since: await readInventoryDays(ctx) };
  } catch (error) {
    return { error: toErrorObject(error).error.message };
  }
}

export default saveInventoryChanges;
