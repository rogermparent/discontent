"use client";

/*
 * Kept copies brought up to date with the app closed (`docs/overnight.md`): the
 * page's side of `public/sw-refresh.js`. Only an installed app in Chrome or
 * Edge has it (Periodic Background Sync), and the browser picks the time.
 */

/** `sw-refresh.js`'s own name for it; the unit test holds the two together. */
export const OVERNIGHT_TAG = "kept-copies";
/** Not twice a day. How often it really is follows how much the app is used. */
export const OVERNIGHT_EVERY_MS = 12 * 60 * 60 * 1000;

interface PeriodicSync {
  register(tag: string, options: { minInterval: number }): Promise<void>;
  unregister(tag: string): Promise<void>;
  getTags(): Promise<string[]>;
}

async function periodicSync(): Promise<PeriodicSync | undefined> {
  const reg = await navigator.serviceWorker?.getRegistration("/");
  return (reg as { periodicSync?: PeriodicSync } | undefined)?.periodicSync;
}

/**
 * Asks the browser for it while someone is signed in, and takes it back when
 * nobody is: a guest keeps nothing. No question is put to the person: Chrome
 * allows it for an installed app and refuses it to a tab.
 */
export async function refreshOvernight(signedIn: boolean): Promise<void> {
  try {
    const sync = await periodicSync();
    if (!sync) return;
    if (signedIn) {
      await sync.register(OVERNIGHT_TAG, { minInterval: OVERNIGHT_EVERY_MS });
    } else {
      await sync.unregister(OVERNIGHT_TAG);
    }
  } catch {
    /* Not allowed here (a tab), or no worker yet: the next load asks again. */
  }
}

/** Whether the browser will: "never" where it can't, "tab" where it won't yet. */
export async function overnightHere(): Promise<"on" | "tab" | "never"> {
  try {
    const sync = await periodicSync();
    if (!sync) return "never";
    return (await sync.getTags()).includes(OVERNIGHT_TAG) ? "on" : "tab";
  } catch {
    return "never";
  }
}
