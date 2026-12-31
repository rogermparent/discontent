# Epic 69 — the installed editor: offline, push, a Shopping shortcut

> **This is the durable source of truth for epic 69.** The full write-ups
> of the four phases live in `agent-epic-64.md` (the 64b, 64c, 64d and 69n
> sections: What, Results, Traps, Decisions, Roger to confirm). This doc is the
> short map: the ask, the phases, the traps that matter most, Roger's steps and
> what is owed. Read both before touching the editor's service worker
> (`editor/public/sw.js`, `sw-routes.js`, `sw-shopping.js`, `sw-push.js`),
> the saved-recipe cache, the shopping outbox or push.

Status vocabulary: ✅ done · 🟡 next / in progress · ⏸️ deferred · ⤴️ superseded · 📝 proposed.

**Now:** code closed 2026-12-19: every phase merged (PRs #79–#82; main `9ccb6f39`). The workstation is being updated to it. The Pi stays on `f8ffb02d`; deploy it only when Roger asks. Push is off until Roger adds keys. The questions below go on a confirm page; nothing is answered yet.

## Context

A research session looked at ways to make the installed recipe editor better on a phone. Roger picked three ideas ("Recipes 1 2 4", 2026-12-19):

1. **Finish 64b–64d:** the service worker, saved recipes offline and the shopping list offline, so the installed app opens away from home Wi-Fi.
2. **Push notifications:** first a kitchen timer that alerts while you are in another app, then import and curator alerts.
3. **A Shopping list shortcut** on the app icon's long press.

The plan of record stayed epic 64: Roger's decisions D1–D8, and "The LAN HTTPS address". Extra rules:

- r01 (epic 67): the editor's worker never caches `/search/*`.
- 68b: Bookmarks follow the current recipes (the saved set has `savedAt`, `dateShared`).

The research also found two things that do not work on Chrome for Android: the 65h icon badge does nothing there, and 64e's `launch_handler` is ignored outside a Trusted Web Activity. Neither was built on.

## Roadmap

| Phase | PR  | Branch                       | Status | What                                                                                                          |
| ----- | --- | ---------------------------- | ------ | ------------------------------------------------------------------------------------------------------------- |
| 69b   | #79 | `agent/69b-editor-sw`        | ✅     | 64b: the service worker, and a Shopping list shortcut first on the app icon.                                  |
| 69n   | #82 | `agent/69n-push`             | ✅     | Push: a kitchen timer that alerts from another app, import and curator alerts. Off unless VAPID keys are set. |
| 69c   | #81 | `agent/69c-saved-offline`    | ✅     | 64c: saved recipes offline.                                                                                   |
| 69d   | #80 | `agent/69d-shopping-offline` | ✅     | 64d: the shopping list offline, with an outbox that syncs back.                                               |
| close | —   | `claude/69-close`            | ✅     | This doc, `agent-epic-64.md`'s marks, and CLAUDE.md.                                                          |
| 69x   | —   | `claude/69x-from-42`         | 🟡     | What was useful in closed PR #42: the editor dark by default, a build stamp in Settings, an outbox journal.   |

69b went first; 69n, 69c and 69d then merged in the order shown, each taking the others' `sw.js` and `layout.tsx` changes. Each phase had read-only review rounds. CI was the gate; no visual baseline moved.

## 69b — The service worker (PR #79)

Full section: `agent-epic-64.md`, "64b".

- **What:** a hand-written worker (D7) with a routing table in `sw-routes.js` that vitest loads in a sandbox. Four kinds of request: none (never handled), static (`/_next/static/`, cache first), page (`/`, `/bookmarks`, `/recipe/<slug>`, `/shopping`: network first, a kept copy only when the fetch itself fails) and navigate (everything else: network, then an offline page). Versioned by build stamp; "New version — Reload"; sign-out purges every cache. A "Saved copy from …" notice shows when a kept copy answers. The manifest's shortcuts are now Shopping list, Curator, Import.
- **Decisions:** Db1 the editor's own stamp variable; Db2 "the network fails" means the fetch throws; Db3 the purge follows a change of session, not the buttons; Db4 the registrar is a twin of the export's; Db5 offline `/recipe/x?…` falls back to `/recipe/x`.
- **Review:** round 1 moved the purge into the worker, expired kept copies with their session, kept soft navigations and added the notice. Round 2 kept only an owner's pages, ran purges in order, made sign-out clear the device first and fixed 404/410 under a search. CI caught two test-only slips.

## 69n — Push notifications (PR #82)

Full section: `agent-epic-64.md`, "69n — Push notifications".

- **What:** three keys in the editor's env turn push on; without all three nothing renders, `/api/push/*` answers 404 and nothing is sent. Settings › Notifications turns it on per device, with a switch each for Timers, Imports and Curator, a test send and the account's other devices. A kitchen timer is sent to the device that started it and shows "Timer done: <label>"; the page skips the alert when a visible window on the recipe is already ringing. Import jobs that write recipes and a curator run that leaves changes waiting send alerts to every device with that switch on. A missed timer after a restart is sent up to 10 minutes late, saying so.
- **Decisions:** `web-push` stays 3.x (4.0.0 since wave 2c, `agent-epic-64.md`); a device is one endpoint per user, 20 per user; alerts only from the editor process.
- **Review (one round):** endpoints must be a known push service, checked on save, read and send, and sends refuse private addresses; a new key replaces an old subscription; a device is tied to the session that turned it on and goes with that sign-out; the timer's end is set on the editor's clock; file changes run under a lock; `push-keys` writes a 0600 temp file and renames it.

### A timer that rings until it is stopped (2026-12-24)

- **On the page:** a finished timer rings and buzzes every 2 s, louder over the first four rounds, on a large row with **Stop** over whatever is open, the screen kept on, for ten minutes at most (`RING_MS`; `Timers/alarm.ts`). "Ring once from now on" on that row turns this device down to the old chime and one notification (`recipe-timer-ring`), and a finished row then offers it back. An app reopened within those ten minutes rings too; after them it only chimes.
- **Off it:** the page schedules its push with `keepRinging` and a `run` (when that run ends). The editor pushes again every 30 s, the worker alerts again 10 and 20 s after each push (Chrome ends a push's work at 90 s), and the notification has **Stop**. Stop, a tap or a swipe is told to the editor and the open windows and kept in `timer-heard-v1`, so an app opened later stays quiet; a stop on the page closes the notification.
- **What Android keeps to itself:** a web app can't use the alarm volume, loop a sound, open over the lock screen or pick its notification's sound; `vibrate` and `requireInteraction` do nothing there. An installed app's notifications start at default importance (a sound, no pop-up). Its sound, "Pop on screen" and Do Not Disturb override are in the phone's settings for the app; Android 16's notification cooldown turns repeated alerts down.
- **Untested on a phone.** With the page hidden, its own alarm depends on Android not having frozen it; the pushes are what counts there.

### Alerts you can answer (2026-12-25)

- **+5 min** is on a timer's alert beside **Stop** (alone on one that rings once). The worker asks the editor first (`POST /api/push/timer` with `from`, the run on the alert). The editor puts a new run in its place, ending five minutes later than it would have, or five from now once it is done (`TimerClock.extend`), and the worker then tells the open windows and keeps it in `timer-heard-v1` (`next`), so the page's timer moves to the same end, at once or when it is next opened. A silent "Onion Soup rings at 7:19 PM" stands in the alert's place until it rings (the note below).
- **Once however often it is asked.** The worker handles a run once. The editor keeps the runs a timer took over from (`was`), so a repeat, or a try again after a lost answer, answers the run that already waits. A timer started again or given time on the page since answers `moved`, and nothing changes. `was` also goes with each push, so a page that slept through several is still matched.
- **The editor out of reach** (8 s with no answer): nothing moves on either side. The alert comes back saying "Couldn't add 5 minutes: the editor can't be reached.", with both buttons, and says so for as long as it rings. Nothing is queued: five minutes added later would be wrong. Signed out, or Timers off, says that instead.
- **Two buttons is the most Android shows,** and Firefox has them since 152. Safari has none, on an iPhone or a Mac: a tap opens the app and quiets the timer, whose row there has "Add time".
- **An imported recipe's alert shows its photo** (`image`, 640 px, Chrome only). The worker loads it first and gives it 3 s, so away from home the alert comes without one instead of late.
- **Import and curator alerts seen on one device leave the others** (`controller/push/seen.ts`, `src/pwa/seenAlerts.ts`): opened, swiped away, or their page opened in the app. A browser lets no push only close a notification, so another device closes its own with its next import or curator alert, or when the app is opened there. With nothing left waiting on you, the curator's alert goes the same way. A timer's alert is on one device only.
- **Untested on a phone:** the buttons on a lock screen, and how the photo looks.

### Timers still counting, on the lock screen

- **When.** Each timer counting has a silent note: "Rice rings at 6:42 PM", or the recipe's name with the step under it, and **Stop** and **+5 min**. On Android it is there as soon as the timer starts, since the phone may end the app before anything done on leaving it. On a computer it comes once the app is left, so starting a timer pops up nothing. It stays when the app is closed. A page can't draw a countdown there, so it is the time.
- **Who.** The page asks (`TimerPush` posts `timer-counting`), the worker shows (`sw-push.js`), with no push and no word to the editor. Only on a device that has notifications and Timers on, in a browser with two buttons.
- **One for each timer,** under the tag its alert will have, so the alert takes its place. The worker leaves alone one that already says so. Swiped away, or cleared with the rest, it is back the next time the app is opened or left (2026-12-31: before, never for that run). A tap opens the app and leaves it. Pause, cancel and a timer done in view take it away.
- **Brought back** (the app closed, the page reloaded), a timer is told to the editor again, once: the editor may have lost it, or this device a subscription. First what was answered on a notification meanwhile is read, so a stopped one isn't.
- **The editor can't be told** (away from home, 8 s with no answer, or signed out): the timer is marked `alert: "lost"`. The tray, in the cook view too, says "Keep the app open to hear Rice: the editor couldn't set its alert.", and the note says "Rings only while the app is open." The page asks again every 30 s, on `online` and when it comes back into view, and both go once the editor has it. If the timer ends first with the app behind another, the page has the worker show the alert (`timer-done`).
- **What a web app can't promise on Android.** The note can be swiped away: only a native app can pin one. Android ends the app when it likes, so what rings then is the push, which needs the phone online and the editor up, and can come late in battery saving. Nothing rings on a phone that is offline with the app closed. Force stop, or clearing the browser's data, takes notes, timers and pushes alike.
- **Not covered.** With the app closed or frozen by the phone, a lost timer doesn't ring, and its note can still name a time gone by until the app is opened. A timer paused or given more time while the editor is out of reach keeps the push the editor had.
- **Untested on a phone:** whether Android shows silent notes on its lock screen is also the phone's own setting ("Silent notifications" under lock screen notifications).

## 69c — Saved recipes offline (PR #81)

Full section: `agent-epic-64.md`, "64c".

- **What:** the worker keeps each saved recipe's page, its photo at the one size this device shows upright (2048 px at most) and the page's static files, in `saved-v1`. The newest 100 are kept; each is fetched again about daily, after a new build and on any visit. Unsaving drops the copy. A followed rename moves it. Offline, a saved recipe opens fully; the write controls are inert with a reason, and ⌘K has no Ask. `/bookmarks` offline lists what is kept and marks the rest. `navigator.storage.persist()` is asked once.
- **Decisions:** Dc1 one photo size by device; Dc2 a saved copy is served before a visited one; Dc3 "offline" includes "this page is a kept copy", since a phone on mobile data says online; Dc4 all saved-recipe writes run in one queue.
- **Review (one round):** background fetches give up after 15 s and a sync stops at the first failure; one queue for every write; photos stamped and revalidated by `etag`; a shared `editorReachable()` probe; slugs checked; at most 20 page fetches a sync.

## 69d — The shopping list offline (PR #80)

Full section: `agent-epic-64.md`, "64d".

- **What:** one outbox in IndexedDB of absolute, id-keyed changes (a replay is harmless), with held ticks folded in. The main list is kept for a reload offline. Replayed on load, when the editor answers again, when the page is hidden and by Background Sync (`sw-shopping.js`). A typed line carries a client id (D2) on HTTP, the CLI (`--id`) and MCP (`shopping_add`'s `items`), so a replay adds nothing twice. A sync chip, "Couldn't apply N changes", and online-only actions disabled while unreachable. A sign-out with changes waiting opens a dialog that sends them first.
- **Decisions:** Dd1 D6 means the main list; Dd2 ticks, unticks and needs expire after a week, adds and removals never; Dd3 "removed since" is read from git, at most 90 days back; Dd4 Tidy, switches and the walkthrough are disabled offline, not queued.
- **Review (two rounds):** round 1 bound the outbox to one account (`owner` and `session`, an `X-Shopping-Owner` header the server checks), added a week for every tick, one sender under a Web Lock, a refused POST refusing only the adds, retry rules and a sign-out dialog that handles a 401. Round 2 seeded the memory fallback, made the hide-send skip a held lock and stopped opening the database on every page load.

## 69x — Taken from PR #42

Roger on w07: "Close it and take anything useful". PR #42 (`claude/shopping-offline`, head `82bc3bc8`, closed unmerged) was an earlier build of 64b and 64d. Epic 69 rebuilt both on main, and a comparison found four things in #42 that main lacked. 69x builds them on main's code:

- **Dark by default (Roger's Dd-R2, 2026-12-16).** `editor/src/pwa/editorTheme.ts` (`editorDefaultMode`, `editorTheme`) mirrors the export's 67b `exportTheme.ts`: with no saved theme, or a theme saved with no mode, the editor is dark. That covers first paint (`AppLayout`'s `defaultMode`), the `theme-color` meta (one dark colour), the manifest's `theme_color` / `background_color` (so the splash and title bar), and the offline page, which uses the same layout. A System theme makes the manifest dark (`appColors`). A saved Light, Dark or System still wins, and the reader's own toggle wins over that. Settings › Appearance keeps 67b's "Not set" (nothing pressed) and now says "the editor and the read-only site start dark". `RECIPE_DEFAULT_COLOR_MODE` (`light` | `dark` | `system`) overrides the default. The Playwright servers set `system`, so the light-scheme baselines are unchanged.
- **A build stamp in Settings (Db-R3).** The Settings nav shows `Build <BUILD_STAMP>` under the role line (`data-testid="build-stamp"`). Screenshots hide it (`playwright/support/screenshot.css`), because it differs on every build.
- **A WebAPK trap** in `agent-epic-64.md` (64a's traps): manifest colours reach an installed app up to a day late, and `id` never changes.
- **The outbox journal** (#42's `a4b3f99e` idea; `common/util/shoppingOfflineDb.ts`). Each change the person makes is written to `localStorage` synchronously, before IndexedDB has it. Each change has its own key, `recipe-shopping-journal:<name>`, so two tabs never overwrite each other's entries. An entry is removed once IndexedDB has its change. Whatever a page that went away left is replayed at the next load (`replayJournal`): by `/shopping`'s `attach()`, by the registrar's `bindKeptShoppingSession` on any page (which then tells open tabs), and before the sign-out count. So a tick made offline and swiped away a moment later is not lost. What holds:
  - **At most once into the outbox, while IndexedDB works.** The write that applies an entry, the page's own or a replay, records the entry's name in `meta.journalApplied` in the same transaction. Any later write or replay of that name skips it, even if the page was killed between that commit and removing the key. The journal is read inside that transaction, and every replay skips the entries this page is still writing. So no change is applied twice, and none comes back after it was sent.
  - **Where IndexedDB fails** (the in-memory store): an entry stays in the journal. A page that sends (`/shopping`) applies it in memory and sends it. A later load whose IndexedDB works applies it once more and may send it again, so a change made on another device in between can be overwritten. The registrar and sign-out never replay into memory.
  - **Each entry names its owner.** Binding to an account drops every other account's entries, which are never replayed or sent. A replay goes only into a store bound to the entry's owner. With no owner, a replay does nothing, and a page with no owner journals nothing.
  - **Sign-out** binds and replays the signing-out account's entries before counting what waits, and clears the journal with the outbox. With no database and none of that account's entries, it clears the journal without making a database.
  - **A cold load** with no journal still opens no database (`search-cold-load.spec.ts`).
  - **Limits.** A malformed entry is dropped when read, and each entry is applied in its own try. Past 500 entries or 256 KB, or where storage refuses, a change is not journalled and goes to IndexedDB alone, as before 69x.
  - Tests: `test/shoppingOfflineStores.test.ts` (fake-indexeddb) and `test/pwaManifest.test.ts`.
- **The status bar follows the reader (review M1).** The editor's layout mounts the export's `ThemeColorSync`. Once the page hydrates, every `theme-color` meta takes the colour of the mode the page shows, so a reader who picks Light in a dark-by-default editor gets a light status bar. `pwa-manifest.spec` checks the served HTML for both media queries, then the hydrated page following the colour scheme.
- **Trap: a reused local dev server needs `RECIPE_DEFAULT_COLOR_MODE=system`.** Playwright sets it only for servers it starts. A `next dev` or `next start` you started yourself (`reuseExistingServer`) renders dark by default, and every light-scheme baseline fails.

**Not taken: #42's "newer change wins" (Dd-R1).** That design keeps a change time per item on the server, and replay skips an op older than the item's change. On the 69 confirm page Roger OK'd d04, "last change to reach the server wins", and Dd-R1 is being asked separately. If he switches, #42's branch `claude/shopping-offline` (`82bc3bc8`) is the reference build: its `shopping.ts` change times, its `shopping.test.ts` newer-wins cases and its `agent-epic-64.md` "Dd2" clock-skew note. Also not taken: #42's own worker, outbox and tick store, which main replaced in 69b and 69d.

## Traps

The full lists are in `agent-epic-64.md`. The ones to remember:

- **Registration is HTTPS or test loopback, production only.** `http://localhost:3000` and `next dev` never register a worker; the Notifications page says "no worker yet" there. A worker also outlives a switch back to `next dev` until it is unregistered.
- **One build stamp per app** (`RECIPE_EDITOR_BUILD_STAMP`, not the export's), or an export build inherits the editor's stamp.
- **`page.route` never sees what the worker answers; `context.route` sees the worker's own fetches.** Specs that need a failing navigation allow workers and route on the context. Playwright role queries do not count `inert` as hidden.
- **Read every probe's body.** A `fetch` whose body is never read never finishes in Chrome, so the page never goes network-idle and every `@visual` shopping test timed out. `editorReachable()` always reads it, under `AbortSignal.timeout`.
- **Opening a database makes it.** Binding the shopping session on every load created `recipe-shopping` in every browser and broke `search-cold-load.spec.ts`. Ask `indexedDB.databases()` (or the `recipe-shopping-kept` flag) first.
- **`navigator.onLine` lies on mobile data** for a LAN-only editor. Reachability is a probe of `/api/version` and the sends themselves.
- **The worker replays with whatever cookie the browser has,** so the outbox names its owner and the server checks the header.
- **A purge can land mid-install or mid-keep.** A generation counter drops any put begun before a purge; purges and session words run one at a time.
- **A sign-out elsewhere cannot reach an offline device,** nor an expired session a subscribed one: kept copies serve until their session's end (90 days at most), and push alerts keep coming until sign-out on that device, Remove from another, or "Sign out everywhere".
- **Photos now pass through the worker** (network first, the kept one on failure), and a deploy refetches every saved page, up to 100 renders on the Pi over a few loads.
- **Background Sync is Chrome's.** Safari and Firefox replay only while a page is open. "Saved copy from" needs `resultingClientId`, which Safari and Firefox lack.
- **Push needs the internet** (FCM, Mozilla's service). An offline editor sends nothing and does not retry a timer or a dinner's step (`dinner-clock.md`). An import from the CLI or MCP server runs in its own process, which has no push keys: the editor that shares its jobs directory watches for it to end and sends its alert (`controller/push/terminalImports.ts`), one for several that end within 15 seconds of each other. One that ends while the editor is down, or whose jobs are kept elsewhere, sends none.
- **The editor is dark by default (69x).** A dev server you start yourself and Playwright reuses needs `RECIPE_DEFAULT_COLOR_MODE=system`, or the light baselines fail.
- **The 67b takeover timing (T1) applies:** the update test runs under `/bookmarks`, never `/search`.

## Roger's steps for push (n06)

Keys on the workstation, then each device. Never paste a key anywhere; the command prints only the public key.

1. `pnpm recipes push-keys --subject mailto:<your address> --env-file ~/.config/recipe-deploy/workstation.env`
2. `systemctl --user restart recipe-workstation` (or `pnpm workstation update`).
3. On each phone or computer: the HTTPS address → Settings › Notifications → Turn on notifications → Send a test.
4. The Pi, if wanted: the same command with `--env-file ~/.config/recipe-deploy/uraninite.env`, then `pnpm deploy:pi`, then step 3 at the Pi's address. Each editor keeps its own devices.

## Roger to confirm

Ids only, with a gist. The full questions go on the confirm page; the wording is in each phase's section in `agent-epic-64.md`.

- **69b:** w01 shortcut order (Shopping list, Curator, Import; Android shows 3). w02 a kept page only when the fetch fails, not on a 5xx or after N seconds. w03 only an owner's pages kept; sign-in and guest pages purge. w04 offline `/search` and `/login` show the offline page. w05 limits of 60 pages and 600 static files. w06 `http://localhost:3000` never registers. w07 PR #42 (`claude/shopping-offline`) overlaps; close it or keep it as a reference.
- **69c:** c01 newest 100 saved recipes kept. c02 one photo size, 0.15–0.6 MB a recipe. c03 write controls inert offline, ⌘K without Ask. c04 `storage.persist()` asked once, never shown. c05 copies refreshed daily, per deploy and on visit.
- **69d:** d01 only the main list survives an offline reload. d02 signing out sends held ticks. d03 a tick, untick or need older than a week is dropped and named. d04 last change to reach the server wins. d05 a late replay never restores a removed typed line. d06 `/api/version` probed on load, return and reconnect. d07 the sync chip's wording. d08 the sign-out dialog signs out by itself once sent; "Sign out anyway" deletes.
- **69x:** x01 the editor now opens dark unless Light was saved (Dd-R2; System and Dark still win when saved, and the reader's toggle over that). OK?
- **69n:** n01 a timer goes only to the device that started it. n02 a missed timer is sent up to 10 minutes late. n03 the form's own reads send nothing. n04 the curator alert counts everything waiting and replaces the last. n05 CLI and MCP imports send no alert. n06 the steps above.

## Still owed

- **The Pi deploy,** on Roger's ask: the Pi is on `f8ffb02d`.
- **Push keys,** which are Roger's to add (the steps above). Push is off until then.
- **The qwen w03 rerun** in a GPU window, carried from epic 65 and 68. Never load a local model beside the transcription lane.
- **The confirm page** for the rows above.
- **64e** (a share target is already in from 65h; the rest of its row, `launch_handler` and a refresh control, is unproven on Chrome for Android) stays proposed.

## Close-out

- Code closed 2026-12-19: #79–#82 merged (main `9ccb6f39`). No reindex in any phase.
- This close-out: this doc, `agent-epic-64.md`'s roadmap marks and a pointer here, and CLAUDE.md.
