# One shopping list, two phones

Two people can shop from one list: what one ticks, adds or takes off shows on
the other's phone by itself. Roger's pick 141 of the ideas of 2026-12-24.

## What to expect

- **About two seconds.** A tick waits 1.5 s for more ticks (they go as one
  commit), then the other phone is told as soon as the editor has it.
- **Anything on the page follows**, not only ticks: lines, changes, rules,
  settings, what's on hand, whoever wrote it (the CLI, an agent, a pull). A
  write from outside the editor is found within two more seconds.
- **Hold ticks still holds them** (a switch, off to begin with): the other phone
  sees them at Done shopping.
- **The last to reach the editor wins**, per line, as before.
- **Only while the page is in view and online.** Shown again or back online, the
  page reads the list as it always did, and that is also what is left where
  nothing can be heard (no `EventSource`, a proxy that holds the stream back).

## How it works

`GET /api/shopping/events?list=` is a stream of server-sent events, and the only
one in the app. It says a **version**, never the list:

- **The version** (`editor/controller/curation/shoppingWatch.ts`) is the modified
  times of the folders the list is in, how often this process has written a list,
  and when the process started. Every write here renames a file into place or
  deletes one, so its folder's time moves. `applyFiles` pokes the watch; a look
  every 2 s finds the rest, and only while a page listens.
- **`load` answers with its version**, read before the list, so a page that hears
  the version it shows reads nothing.
- **The page** (`common/util/shoppingLive.ts`) reads the list through its own
  `load` when it hears another.

## A tick never comes back undone

- **Nothing is read while this phone's changes are being sent.** The read waits
  for the answer, whose list it would otherwise race.
- **After an answer to this phone's own write, one more read.** That answer can
  be older than a list read just before it.
- **What waits in the outbox stays drawn over any list read** (64d), so a tick
  made out of range shows ticked until the editor has it.
- **When the service worker has sent this page's changes**, the page reads the
  list first and the outbox second. The other way round the tick showed undone
  for a moment.

## Traps

- **`no-transform` on the stream.** Next compresses responses, and a compressed
  event waits for the next one to fill the block.
- **A stream holds up a stopping server.** Next waits on SIGTERM for the requests
  it has, so `shoppingEvents.ts` ends every stream then. A stream also ends after
  ten minutes and the page opens another, signed in or not.
- **Pings are events, not comments**: a page can't see a comment, and after a
  phone changes networks a dead line says nothing at all. 50 s of silence and the
  page opens another.
- **The state is on `globalThis`.** Next bundles the route and the server actions
  apart, and a write in one has to reach a stream in the other.
- Playwright's `networkidle` leaves event streams out, so an open list still goes
  quiet.
