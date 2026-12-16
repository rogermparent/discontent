import { connection } from "next/server";

/**
 * 64d: when this request was served (ms), read once per request like any
 * other data — a page cached by the service worker carries it, so a device
 * can tell its own newer copy of the shopping list from an old page.
 */
export async function requestTime(): Promise<number> {
  await connection();
  return Date.now();
}
