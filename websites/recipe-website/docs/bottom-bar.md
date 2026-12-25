# The phone's bottom bar

> **Durable doc**: what the bar at the bottom of a phone holds, who can put
> what in it, and where the number on Shopping comes from.

It holds four pages. They are Recipes, Drinks, Make and Saved until someone
picks their own on that device; what isn't in the bar is in the menu. The
installed app's Tabs button (70e) comes after them and isn't one of the four.

## Picking

- **Settings › Bottom bar** in the editor, and **Bottom bar** in the phone's
  menu in both apps, for readers who have no Settings. One picker,
  `common/components/AppLayout/PhoneBarPicker.tsx`.
- Four at most and one at least. With four ticked the rest are off until one is
  unticked, and a line says so.
- The pick is the device's (`phoneBar` in `common/state/kinds.ts`), not the
  account's: it stays after signing out.
- The order never depends on the ticking (`PHONE_BAR_ORDER` in `siteNav.ts`), so
  a page doesn't move because another was ticked later.
- **Only pages the viewer can open** (`phoneBarItems`). In the editor Shopping is
  the owner's: a guest isn't offered it, and on a phone that had it, signed out,
  one of the usual four takes its place. On the public site every reader has
  Shopping, since the lists are kept in their own browser.

The server draws the usual four. On a device with a pick, a script marks the
page before it is painted and the bar stays empty, in its place, until React has
read the pick (`phoneBarPrePaint.ts`), so nobody taps a page about to change.

## The number on Shopping

How many lines are left to buy on the list that device used last: the number
`/shopping` shows, all stores together. Nothing at zero, "99+" past 99. It is
only worked out while Shopping is in the bar.

- **The editor** (`editor/src/shopping/ShoppingCount.tsx`). `/shopping` keeps its
  own number as it changes (`shoppingLeft` in `kinds.ts`, cleared by signing
  out). Elsewhere it is read from `GET /api/shopping`: when a page opens with
  none newer than a minute, when the app comes back into view or online, when
  something is added from a page, and when ticks made here have been sent. Ticks
  not sent yet are counted (`leftWithOutbox`). With the editor out of reach the
  last number stands.
- **The public site** (`export/src/shopping/ShoppingCount.tsx`) reads the
  browser's own lists, so it follows every tick at once.

A change made on another device shows the next time the app is opened or comes
back into view, not while it sits open.
