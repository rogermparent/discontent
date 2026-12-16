# Epic 64 — The editor as an installed app, offline where it matters

> **This is the durable source of truth for epic 64.** Read it before
> touching the web app manifest (`editor/src/app/manifest.ts`), the installed
> app's colours and icons (`editor/src/pwa/`, `scripts/generate-pwa-icons.ts`),
> the service worker (`editor/public/sw.js`, `editor/src/pwa/ServiceWorker.tsx`),
> the shopping outbox (`common/util/shoppingOutbox.ts`,
> `common/util/shoppingOfflineDb.ts`) or — once it exists — the saved-recipe
> cache. Workers add their phase's **Results** and **Traps** under
> its heading, with decision amendments numbered by phase letter (`Da1`).

Status vocabulary: ✅ done · 🟡 next / in progress · ⏸️ deferred · ⤴️ superseded · 📝 proposed.

**Now:** 64a and 64a2 are on main (PRs #35, #36). 64b and 64d — the service worker, the list on the device and the outbox — are built as one lane on `claude/shopping-offline` (Roger, 2026-12-16: "all of it as ONE lane"), with the dark default and updates that reach the installed app. 64c (saved recipes offline) and 64e (polish) are next.

## Context

Roger, 2026-12-15. The workstation editor is served over HTTPS on the LAN with
a publicly trusted certificate (a TLS proxy beside it; see "The LAN HTTPS
address" below), so a phone can install it. Installed from Chrome on Android
it opened as a shortcut in a tab: the editor had no manifest at all. Roger
asked for a general sweep: install as an app, read saved recipes offline, and
work the shopping list offline with changes that sync back.

What the code had, going in:

- **Saved recipes** are the reader's bookmarks, in this browser's
  `localStorage` (`recipe_bookmarks`, `common/context/BookmarksContext.tsx`),
  as summary entries — not the recipe. Recipe pages are `force-dynamic`.
- **The shopping list** is one JSON file per item in the content repo, no
  timestamps, one commit per write (epic 35). `PATCH /api/shopping` takes
  absolute, id-keyed changes (check, uncheck, need, remove, set store) and
  reports ids another device removed instead of refusing. The page's tick
  sync (`common/util/shoppingTickSync.ts`) batches ticks, and "held ticks"
  (38d) keep them in `localStorage` for a week until Done shopping.
- Auth is password and token only (47e): nothing trusts a client address.

## Decisions (Roger, 2026-12-15: the recommended answer on all eight)

| #   | Decision                                                                                                                                                                                                                                                                                                                                                              |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | **Offline shopping ops:** tick, untick, need, unneed, remove and adding free-text items. Adding a recipe or plan, merges, layers, Tidy and Refresh stay online-only (they need the server's recipes or a model) and are disabled offline.                                                                                                                             |
| D2  | **Offline adds carry a client id:** the phone mints a lowercase ULID per new item and `POST /api/shopping` accepts an optional `id`, so a replayed add cannot duplicate. The CLI and MCP add paths gain the same optional field.                                                                                                                                      |
| D3  | **Conflicts:** the outbox replays each change as the absolute set it is; the last change to reach the server wins per item, removal wins over all else, and a change for an item removed elsewhere is dropped and listed in a "couldn't apply" note. No review screen. Ticking by ingredient name (`names`) is not offered offline: it reads the list at replay time. |
| D4  | **Held ticks fold into the outbox:** one queue, not two. Holding stays a UI choice (send on Done shopping vs. as you go).                                                                                                                                                                                                                                             |
| D5  | **Saved recipes stay per device**, as today. Syncing them to the server is out of scope.                                                                                                                                                                                                                                                                              |
| D6  | **Only the current list** is kept for offline use.                                                                                                                                                                                                                                                                                                                    |
| D7  | **A hand-written service worker** (`public/sw.js`), not Serwist: the caching scope is narrow and should be easy to audit.                                                                                                                                                                                                                                             |
| D8  | **Sign-out with unsynced changes** warns and waits until they have synced; signing out clears the caches.                                                                                                                                                                                                                                                             |

### Roger's rulings, 2026-12-16 (over D3 where they differ)

- **One lane:** the tick-loss fix, the service worker (64b), the list on the
  device in IndexedDB and one outbox (64d).
- **Dd-R1, conflicts (replaces D3's "last to reach the server wins"):** the
  **newer change** wins. The server keeps a change time per item, stamped by
  every write (the page, the CLI, the agent); each queued op carries its
  device time; replay applies an op only if it is newer than the item's
  change time. Older ops are skipped and named in a "couldn't apply" note. A
  removal beats everything. A clock-skew approach is decided and written
  down (Dd2 below).
- **Dd-R2, dark by default:** the settings' default colour mode is Dark, so
  the manifest's colours, the splash, the status bar and the offline page
  are dark; a saved Light choice still wins.
- **Db-R3, updates reach the installed app** without an uninstall and
  reinstall — new JS/CSS and manifest changes: a stable manifest `id`,
  `start_url`, `scope` and URL; the worker, the manifest and the HTML
  served no-cache and hashed files immutable; update checks on visibility
  change and periodically; a waiting worker takes over through "Update
  ready" or at a safe moment, never dropping queued ops; a visible build
  stamp in Settings.

## Roadmap

| Phase | Branch                    | Status | What                                                                                                                                                                                                                                                                                                                                                |
| ----- | ------------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 64a   | `claude/pwa-phase-0`      | ✅     | Installable: the manifest (standalone, `id`/`start_url`/`scope` `/`), placeholder icons (192, 512, maskable 512, apple-touch 180), the status bar in the theme's masthead colour per mode, `viewport-fit=cover` with side safe-area padding.                                                                                                        |
| 64a2  | `claude/pwa-ledger-icon`  | ✅     | Roger's "Ledger card" logo replaces the placeholder: every manifest icon, the apple-touch icon, a 16/32/48 `favicon.ico` and an SVG tab icon with a dark variant.                                                                                                                                                                                   |
| 64b   | `claude/shopping-offline` | ✅     | The service worker: versioned by build id; `/_next/static/` cache-first; navigations network-first, a cached copy only offline and only for `/`, `/bookmarks`, `/recipe/<slug>` and `/shopping`; an offline page for the rest; "New version — reload"; sign-out purges. Verify that a soft navigation that fails offline falls back to a full load. |
| 64c   |                           | 📝     | Saved recipes offline: saving caches the page and its images, unsaving drops them; refreshed in the background when online (and after a deploy); an "Offline copy from …" banner with write controls disabled; `navigator.storage.persist()`.                                                                                                       |
| 64d   | `claude/shopping-offline` | ✅     | The shopping list offline (D1–D4, D6, D8): the current list in IndexedDB, the outbox replayed on load, `online` and Background Sync, the client-id add (D2), the "couldn't apply" note, a sync chip, sign-in kept for the outbox on a 401.                                                                                                          |
| 64e   |                           | 📝     | Installed-app polish: a share target into import-from-link, home-screen shortcuts (Shopping list, Saved, New recipe), `launch_handler: focus-existing`, a refresh control (no pull-to-refresh when installed), offline Playwright specs for 64c and 64d.                                                                                            |

## The LAN HTTPS address

Not in this repo; recorded so the epic's premise is findable. On the
workstation, the user unit `recipe-https.service` runs
`~/.config/recipe-deploy/lan-https-proxy.mjs`: a dependency-free Node TLS
proxy from port 3003 to the editor's plain HTTP on 3000 (which keeps working).
It keeps `Host`, sets `X-Forwarded-Proto: https`, and overwrites
`X-Forwarded-For` with the real client address. A proxy is safe here because
the editor trusts no address (47e). The certificate is a wildcard renewed by
another service on the machine; the proxy re-reads it every minute. The
installed app's origin is that HTTPS address: plain `http://…:3000` is another
origin and can never have a service worker.

## 64a — Installable

**What.**

- `editor/src/app/manifest.ts`: `/manifest.webmanifest`, linked by Next from
  every page; `force-dynamic` so its colours follow the owner's theme and a
  build never reads the settings directory. Served signed out (Chrome fetches
  it without cookies). `id` is `/`: **never change it**, or installed copies
  become a different app.
- `editor/src/pwa/themeColor.ts`: `appColors(theme)` (the masthead's `--card`
  as `chrome`, the page's `--background` for the splash) and
  `themeColorMeta(theme)` (both modes by media query when the theme follows
  the system, else the forced one). `oklchToHex` in
  `packages/component-library/theming/contrast.ts` turns the derived OKLCH
  into sRGB hex.
- The root layout: `generateViewport` (`viewport-fit=cover`, the theme
  colours) and `appleWebApp` (iOS title "Recipes"). `globals.css` pads the
  body's sides by the safe-area insets for a landscape cutout; the bottom
  bars already padded themselves with `env(safe-area-inset-bottom)`, which
  was 0 until `viewport-fit=cover`.
- Icons: `scripts/generate-pwa-icons.ts` draws a placeholder pot in the
  default accent with sharp → `public/icons/icon-192.png`, `icon-512.png`,
  `icon-maskable-512.png` and `src/app/apple-icon.png`. Superseded by the
  "Ledger card" logo at the same names and sizes (64a2).

**Results.**

- Vitest: `test/pwaManifest.test.ts` (colours, the forced-dark manifest,
  every icon a PNG of its stated size) and `oklchToHex` in
  `test/theming.test.ts`.
- Playwright: `playwright/tests/pwa-manifest.spec.ts` (the link, the manifest
  signed out, every icon's size over HTTP, the viewport and theme-colour
  metas) passed against `next dev` and against a production build.
- Chrome's own check (CDP `Page.getAppManifest` and
  `Page.getInstallabilityErrors`): the manifest parses with no errors; the
  only installability error is `in-incognito`, which every Playwright context
  reports.

**Traps.**

- **An existing home-screen shortcut is not upgraded.** A phone that added
  the editor before 64a has a shortcut; remove it and use Chrome's menu,
  **Install app**. If the menu only offers "Add to home screen" / "Create
  shortcut", Chrome has not read the manifest. Once installed, later manifest
  changes update the app by themselves.
- **The reader's own Light/Dark toggle is not followed by the status bar:**
  the `theme-color` meta is server-rendered by media query. A follow-up could
  rewrite the meta from `ThemeToggle`.
- **The manifest has one `theme_color`:** a theme that follows the system
  uses the light colours there; the meta tags carry both modes.
- **Fixed overlays don't pad the sides:** `FocusView` (`fixed inset-0`) and
  the timers' card take the side insets from nowhere; only a phone held
  sideways with a cutout shows it.
- **This host's Playwright has no matching Chromium or ffmpeg** (1.64 wants
  builds that are not in `~/.cache/ms-playwright`). One spec runs on the
  host with a throwaway config that spreads `playwright.config.ts` and sets
  `launchOptions.executablePath: "/usr/bin/chromium"` and `video: "off"`;
  screenshot baselines still need the Docker image.

## 64a2 — The "Ledger card" logo

Roger picked the "Ledger card" mark (2026-12-15): a 24×24 stroke icon — a
card (`rect x=4 y=3 w=16 h=18 rx=2`), two ruled lines and a tick — at
stroke 2 with round caps and joins, on the accent tile. Colours: light tile
`oklch(0.53 0.16 50)` (`#b14700`) with the mark in `oklch(0.99 0.01 85)`
(`#fffbf4`); dark tile `oklch(0.7 0.16 55)` (`#e87f25`) with the mark in
`oklch(0.2 0.03 55)` (`#211208`). At 32 px and below the stroke is 2.4 so
the lines stay legible.

**What.** `scripts/generate-pwa-icons.ts` draws it (each size rendered at
its own pixel size, not downscaled) and writes:

| File                                 | Size       | Layout                                                                                      |
| ------------------------------------ | ---------- | ------------------------------------------------------------------------------------------- |
| `public/icons/icon-192.png`, `-512`  | 192, 512   | "any": rounded tile (22%), the 24-unit grid at 58% of it                                    |
| `public/icons/icon-maskable-512.png` | 512        | full bleed, grid at 50%: the ink's corners at 28% from the centre, inside the 40% safe zone |
| `src/app/apple-icon.png`             | 180        | full bleed, grid at 58% (iOS rounds the corners)                                            |
| `src/app/favicon.ico`                | 16, 32, 48 | PNG entries; rounded tile (20%), grid at 88%, stroke 2.4 ≤ 32                               |
| `src/app/icon.svg`                   | any        | the favicon layout at stroke 2.4, dark colours by `prefers-color-scheme`                    |

The manifest's icon paths are unchanged. Next links `favicon.ico`,
`icon.svg` and `apple-icon.png` from every page by file convention.

**Results.** `test/pwaManifest.test.ts` checks the ICO's three PNG entries,
both colour schemes in `icon.svg`, the touch icon's size and the stroke
rule. The Playwright spec gained the head's three icon links, each fetched
with its content type; it passed against `next dev` and a production build.

**Traps.**

- **The 16 px favicon is the weak size.** With the grid at 80% of the tile
  the two ruled lines blurred together; at 88% the card, top line and tick
  read. Browsers that take SVG favicons use `icon.svg` instead.
- **An installed app picks up a new icon on its own schedule.** Chrome on
  Android checks an installed app's manifest and icons when the app is
  launched (at most about daily) and may ask before changing a home-screen
  icon. The URLs did not change; the bytes did.
- **The dark variant reaches the tab icon only.** A manifest has one icon set
  with no colour-scheme switch, so the home-screen icon is the light tile.

## 64b + 64d — the service worker, the list on the device, one outbox

Built as one lane (Roger, 2026-12-16) on `claude/shopping-offline`.

### The server: client ids and change times (64d step 5)

- **Client-id adds (D2).** `POST /api/shopping` takes a typed line as
  `{id, text, at?}` beside a plain string; the CLI has `shopping add <line…>
--id <ulid>…` (one per line, in order) and the MCP `shopping_add` the same
  `items` entry. An id already on the list comes back in `existing` and is
  not added again — a replayed add cannot duplicate.
- **Change times (Dd-R1).** Every item write that changes what an op can
  change — added, ticked, unticked, flagged, moved to a store — stamps the
  item's change time; the stamps live in `shopping/changed/<host>.json`
  (and `shopping/lists/<id>/changed/<host>.json`), **one file per editor
  host**, so the workstation and the Pi never write the same file and a git
  sync never conflicts on it. A reader takes the latest time any host
  recorded. Refresh's rewritten words and a layer do not stamp: no op
  touches them. The host name is `RECIPE_HOST_ID`, else the machine's.
- **Removals are remembered** in the same file for `REMOVED_KEEP_DAYS` (30):
  an add replayed after its item was removed elsewhere comes back in
  `removedSince` and is not added — a removal beats everything, a late
  replay included.
- **`PATCH {ops, sentAt}`.** Each op is `{kind, id, at}` (`check`,
  `uncheck`, `need`, `unneed`, `remove`, `store` with `store`). An op whose
  time is older than the item's change time is skipped and listed in
  `skipped`; an op that would change nothing is not skipped; an op for an id
  not on the list is in `unknown`; a removal applies whenever it was made.
  The ops' own times are what is stamped, so the order of arrival does not
  matter.

### Dd2 — clock skew

A device's clock can be wrong by minutes, and its changes are compared with
times the server stamped. The rule:

- Every request that carries device times also carries `sentAt`, the
  device's clock as it sent the request. The server reads each op's time as
  `at + (server now − sentAt)` (`deviceTimeOnServer`): a device that is ten
  minutes slow has ten minutes added to every op it sends. The offset is
  measured on the same request, so it holds however long the device was
  offline.
- A time that would land in the future reads as the server's now.
- What is left over: the request's transit time (it makes a device's
  change look up to that much newer — milliseconds on the LAN), and a
  device clock corrected _between_ making a change and sending it (an NTP
  step while offline shifts the queued ops by the step). Both are far
  smaller than the gaps between two people's changes to one item.
- Server stamps use each host's own clock. The workstation and the Pi keep
  NTP time; a skew between them counts exactly as much as it is.

### 64b — the service worker

- **`editor/public/sw.js`**, hand-written (D7), registered by
  `src/pwa/ServiceWorker.tsx` in the root layout as
  `/sw.js?build=<build stamp>`, scope `/`, `updateViaCache: "none"`.
  Production only: `next dev`'s `/_next/static/` files are not hashed.
- **Caching:** `/_next/static/*` cache first, in one cache shared by every
  build (`static-v1`, trimmed to 800) so an old page still finds its chunks
  after a new worker takes over. Navigations network first; a copy is kept
  only of `/`, `/bookmarks`, `/recipe/<slug>` and `/shopping` (by full URL,
  so `?list=` is its own copy; trimmed to 60), with the static files their
  HTML names, and served only when the network fails. A redirect (signed
  out) is never kept. Any other page offline gets `/offline`, fetched (with
  its CSS) at install and hourly after; with no copy at all, an inline dark
  page. Never cached: `/api/*`, POSTs (server actions), RSC fetches,
  other origins.
- **A soft navigation that fails offline** (Next's RSC fetch) makes Next
  load the page in full, which the worker answers as a navigation — checked
  in `shopping-offline.spec.ts`.
- **Updates reach the installed app (Db-R3).** The manifest's `id`,
  `start_url` and `scope` are `/` and its URL is `/manifest.webmanifest`
  (unchanged since 64a). `next.config.mjs` serves `/sw.js` and the manifest
  `no-cache` (and `Service-Worker-Allowed: /`); pages are dynamic and
  `no-store`; Next serves `/_next/static/` `immutable`. The build stamp
  (`NEXT_PUBLIC_BUILD_STAMP`: `RECIPE_BUILD_STAMP` if set, else the commit
  and build time) is in the worker's URL, so each build is a new worker. An
  open app calls `registration.update()` and asks `GET /api/version` when it
  becomes visible and every 30 minutes; a newer build registers its worker
  at once and the page shows **Update ready — Reload**. The waiting worker
  takes over on Reload, or when the page is hidden — in both cases only
  after `runUpdateGuards()` (`common/util/appUpdateGuard.ts`): the shopping
  page's guard queues a clear still in its Undo window and waits for the
  outbox's writes to land. Taking over while hidden never reloads the page.
  Settings shows the build under the role line (`data-testid="build-stamp"`).
- **Sign-out (D8):** the footer's Sign Out and ⌘K's send each list's outbox
  (10 s at most); anything still unsent is named in a confirm, and only a
  yes signs out. Then the IndexedDB database, the journal, the old tick keys
  and every cache are deleted (`src/pwa/signOut.ts`). "Sign out everywhere"
  (Settings › Account) does not clear this device.

### What Android updates on its own schedule

An installed app on Android is a WebAPK. Pages, JS and CSS come through the
service worker as above — no reinstall, ever. The **manifest** is different:
Chrome checks it when the app is launched, about once a day, and mints a new
WebAPK only if one of these changed — `name`, `short_name`, the icons,
`theme_color`, `background_color`, `display`, `orientation`, `scope`,
`start_url`, `shortcuts`, `share_target` (Chrome asks before applying a new
name or icon). So this lane's dark **splash** (`background_color`) and
**title-bar colour** (`theme_color`) arrive with that check, up to a day
after the deploy; the status bar while a page is open follows the page's
`theme-color` meta at once. `id` must never change (64a): that would be a
different app.

**This change needs no reinstall** for an app installed with Chrome's
**Install app** (a WebAPK): the `id` is unchanged, and the first launch
after the deploy registers the worker. A home-screen _shortcut_ (made before
64a) still has to be removed and installed properly (64a's trap) — that is
the "one last reinstall", and only for a shortcut.

### 64d — the list on the device and the outbox

- **`ShoppingOutbox`** (`common/util/shoppingOutbox.ts`) replaces
  `TickSync` (D4: one queue). Ops: `check`, `uncheck`, `need`, `unneed`,
  `store`, `remove`, `add` (a typed line with an id minted on the device, a
  lowercase ULID). One op is kept per item and field; a removal drops the
  item's other ops, a queued add included (the removal is still sent). A
  change shows at once (`applyOps` over the list); ticks go after 1.5 s of
  quiet, everything else at once; adds as one `POST`, then one `PATCH {ops}`.
  An op leaves the device only when an answer settles it (`seq` checked, so
  a newer change made meanwhile stays). Offline: `offline`, retried with
  backoff, and sent on `online`, on becoming visible and on the next load.
  401/403: `signed-out`, kept, with a Sign in link. 5xx, busy, 409, 429:
  retried. Any other 4xx can never apply: dropped and named ("refused").
  Held ticks (38d) are tick ops not sent until Done shopping; other changes
  still go. A held tick over a week old is dropped and named (39-D3).
- **What goes through it (D1):** the page's ticks, typed lines, "Remove from
  list", Done shopping's clear and Clear checked, "Buy even if on hand" and a
  row's store. Recipe and plan adds, `removeSource`, names, merges, layers,
  rules, Tidy, Refresh and settings stay server actions: offline they refuse
  with "You're offline — this needs the editor…", and their buttons are
  disabled.
- **The store** (`common/util/shoppingOfflineDb.ts`): IndexedDB
  `recipe-offline`, `outbox` (every list's ops) and `lists` (the last list
  read — items, settings, layers, the page's whole state — with when).
  **Each outbox write is journalled to `localStorage` first**, synchronously,
  and taken out when its transaction completes; a page that dies mid-write
  replays the journal at the next load. Ticks left under the old
  `localStorage` keys are taken up once and cleared. Other tabs hear of a
  write on a `BroadcastChannel` and read the store again.
- **The list offline (D6):** the page stamps `servedAt` (the server's
  clock), and the kept list records the newest `servedAt` the device has
  shown. A page no newer than that is a copy the worker served from its
  cache, so the kept list — every answer since — is shown, with the outbox
  over it. Both times are the server's: a phone's wrong clock cannot pick
  the wrong one. Only the current list is kept.
- **"Couldn't apply":** `skipped` (a newer change elsewhere won),
  `unknown` (the line is gone; not for a removal) and `removedSince` (an add
  of a line removed since) are named in one dismissible line, e.g.
  "Couldn't apply 2 changes made on this device: milk (changed later on
  another device); eggs (no longer on the list)."
- **Status:** "Offline — 3 changes kept on this device; they sync when
  you're back." while offline, and the counts line's "Offline — saved on
  this device" / "Not saved — signed out".
- **Deferred:** Background Sync. Replay happens whenever the app is opened,
  comes into view or sees the connection return; a sync from a closed app
  would need the replay rules in the worker too.

### Dd-R2 — dark by default

`src/pwa/editorTheme.ts`: a theme saved with no colour mode, or none, is
**dark** — `AppLayout`'s `defaultMode`, the `theme-color` meta (one dark
colour), the manifest (`appColors` gives the manifest dark unless the mode
is Light) and so the splash, and the offline page, which is rendered by the
same layout. A saved mode wins: Light, Dark or System in Settings ›
Appearance (whose control now shows Dark for an unsaved mode), and a
reader's own toggle over that. `RECIPE_DEFAULT_COLOR_MODE` overrides the
default; the Playwright servers set `system`, so the suite's light-scheme
screenshots are unchanged.

### Results

- Vitest: `test/shopping.test.ts` (client-id adds, replays, newer-wins with
  a slow device clock, another host's time, a removal that always wins and
  is remembered 30 days), `test/cliJson.test.ts` (`shopping add --id`),
  `test/shoppingOutbox.test.ts` (coalescing, `applyOps`, batching with
  times, a reload offline, in-flight changes, the notes, 503, 401, 400,
  keepalive, the old keys, holding and expiry), `test/pwaManifest.test.ts`
  (dark by default, a saved Light wins).
- Playwright: `playwright/tests/shopping-offline.spec.ts` against
  `e2e-start` with `context.setOffline`: the list offline across a reload,
  synced back online; an older offline change skipped and named; the offline
  page and a soft navigation falling back to the kept page; the headers and
  the worker's build. `shopping.spec.ts`' 39-D3 case ages held ticks in
  IndexedDB now.

### Traps

- **`page.route` does not see a worker's requests**, and a worker's cache
  outlives a test. The suite sets `serviceWorkers: "block"`; a spec that
  needs the worker sets `test.use({ serviceWorkers: "allow" })`.
- **A path segment named `build` is ignored by ESLint** (`**/build/**`):
  the version route is `/api/version`, not `/api/build`.
- **The React compiler refuses a `useState` holder mutated by assignment**
  (`served.at = …`): mutate through a method (`ServedAt.set`), as
  `WriteCounter` does.
- **A server component may not call `Date.now()`** (react-hooks/purity):
  the page's `servedAt` comes from `requestTime()` after `connection()`.
