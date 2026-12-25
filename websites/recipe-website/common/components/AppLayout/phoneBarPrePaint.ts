/**
 * The phone's bottom bar before React has read the reader's pick
 * (`phoneBar` in `state/kinds.ts`), with no `"use client"` and no React, as
 * `wideRecipe.ts`: the server component `AppLayout/index.tsx` calls it.
 *
 * The server draws the bar as it comes. On a device with a pick of its own
 * those four would be there to tap, then change under the thumb, so the
 * script marks `<html>` and the bar keeps its place empty until it knows
 * (`PhoneTabBar`). A device with no pick never sees any of this.
 */

/** Where the pick is kept: `appState`'s key for `phoneBar`. */
export const PHONE_BAR_STORAGE_KEY = "app-state:v1:phone-bar:";

/** On `<html>` when this device has a pick. */
export const PHONE_BAR_ATTRIBUTE = "data-phone-bar";

export function phoneBarPrePaintScript(): string {
  return `(function(){try{if(localStorage.getItem(${JSON.stringify(
    PHONE_BAR_STORAGE_KEY,
  )})!==null){document.documentElement.setAttribute(${JSON.stringify(
    PHONE_BAR_ATTRIBUTE,
  )},"own");}}catch(e){}})();`;
}
