# Epic 64 — The editor as an installed app, offline where it matters

> **This is the durable source of truth for epic 64.** Read it before
> touching the web app manifest (`editor/src/app/manifest.ts`), the installed
> app's colours and icons (`editor/src/pwa/`, `scripts/generate-pwa-icons.ts`),
> or — once they exist — the service worker, the saved-recipe cache and the
> shopping outbox. Workers add their phase's **Results** and **Traps** under
> its heading, with decision amendments numbered by phase letter (`Da1`).

Status vocabulary: ✅ done · 🟡 next / in progress · ⏸️ deferred · ⤴️ superseded · 📝 proposed.

**Now:** 64a merged as PR #35 (main `c5a14dfe`, 2026-12-16) but not deployed: the ship runner's deploys were switched off, so neither the workstation nor the Pi runs it yet. 64a2, Roger's "Ledger card" logo in place of the placeholder icons, follows on `claude/pwa-ledger-icon`. 64b, 64c and 64d were built in epic 69 (PRs #79–#82, main `9ccb6f39`, 2026-12-19); see `agent-epic-69.md` for the short map, and the 64b, 64c, 64d and 69n sections below for the write-ups. 64e is still proposed.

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

### Roger's rulings, 2026-12-16 (first written in PR #42)

PR #42 (`claude/shopping-offline`, `82bc3bc8`, closed unmerged) carried three rulings. Two are built on main in 69x (`agent-epic-69.md`):

- **Dd-R2, dark by default:** the settings' default colour mode is Dark. So the manifest's colours, the splash, the status bar and the offline page are dark, and a saved Light choice still wins. Built in 69x (`editor/src/pwa/editorTheme.ts`).
- **Db-R3, updates reach the installed app** without a reinstall: built in 64b (69b). 69x adds its last piece, the visible build stamp in Settings.
- **Dd-R1, the newer change wins**, over D3's "last to reach the server wins": not built. Roger OK'd d04 (last to reach wins) on the 69 confirm page, and Dd-R1 is being asked separately. #42's branch is the reference build if he switches.

## Roadmap

| Phase | Branch                       | Status | What                                                                                                                                                                                                                                                                                                                                                |
| ----- | ---------------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 64a   | `claude/pwa-phase-0`         | ✅     | Installable: the manifest (standalone, `id`/`start_url`/`scope` `/`), placeholder icons (192, 512, maskable 512, apple-touch 180), the status bar in the theme's masthead colour per mode, `viewport-fit=cover` with side safe-area padding.                                                                                                        |
| 64a2  | `claude/pwa-ledger-icon`     | ✅     | Roger's "Ledger card" logo replaces the placeholder: every manifest icon, the apple-touch icon, a 16/32/48 `favicon.ico` and an SVG tab icon with a dark variant.                                                                                                                                                                                   |
| 64b   | `agent/69b-editor-sw`        | ✅ #79 | The service worker: versioned by build id; `/_next/static/` cache-first; navigations network-first, a cached copy only offline and only for `/`, `/bookmarks`, `/recipe/<slug>` and `/shopping`; an offline page for the rest; "New version — reload"; sign-out purges. Verify that a soft navigation that fails offline falls back to a full load. |
| 64c   | `agent/69c-saved-…`          | ✅ #81 | Saved recipes offline: saving caches the page and its images, unsaving drops them; refreshed in the background when online (and after a deploy); an "Offline copy from …" banner with write controls disabled; `navigator.storage.persist()`.                                                                                                       |
| 64d   | `agent/69d-shopping-offline` | ✅ #80 | The shopping list offline (D1–D4, D6, D8): the main list kept in IndexedDB, one outbox of absolute, id-keyed changes (held ticks folded in) replayed on load, when the editor answers again and by Background Sync; the client-id add on HTTP, CLI and MCP (D2); "Couldn't apply"; a sync chip; a 401 keeps the outbox; sign-out waits for it.      |
| 64e   |                              | 📝     | Installed-app polish: a share target into import-from-link, home-screen shortcuts (Shopping list, Saved, New recipe), `launch_handler: focus-existing`, a refresh control (no pull-to-refresh when installed), offline Playwright specs for 64c and 64d.                                                                                            |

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
- **The status bar follows the reader's own Light/Dark toggle only after
  hydration** (since 69x: `ThemeColorSync`, as the export's 67b). The
  server renders the `theme-color` meta from the theme, by media query or as
  one forced colour, and the page sets it to the mode it shows once React
  runs. Before 69x it never followed the toggle.
- **The manifest has one `theme_color`:** a theme that follows the system
  uses the dark colours there (69x, Dd-R2; the light ones before); the
  meta tags carry both modes.
- **Android updates the manifest on its own schedule** (from PR #42). An
  installed app on Android is a WebAPK. Pages, JS and CSS come through the
  service worker, with no reinstall. The **manifest** is different: Chrome
  re-checks it about once a day, when the app is launched. It mints a new
  WebAPK only if one of these fields changed: `name`, `short_name`, the
  icons, `theme_color`, `background_color`, `display`, `orientation`,
  `scope`, `start_url`, `shortcuts` or `share_target`. Chrome asks before
  it applies a new name or icon. So a new **splash** (`background_color`)
  or **title-bar colour** (`theme_color`), such as 69x's dark default, can
  arrive up to a day after the deploy. While a page is open, the status
  bar follows the page's `theme-color` meta at once. **`id` must never
  change:** a new `id` would make a different app.
- **The Shopping shortcut's cart is lucide 1.94's** (moved from 0.563's on
  Roger's pick, 2026-12-20; `SHORTCUT_GLYPHS` in `generate-pwa-icons.ts`, only
  the two `shortcut-shopping-*96.png` files changed). Installed apps pick up
  the new icon up to a day late: see the WebAPK trap above.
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

## 64b — The service worker (built in epic 69, phase 69b)

**What.**

- `editor/public/sw.js`, hand-written (D7), with its routing table in
  `editor/public/sw-routes.js` (a plain script `sw.js` loads with
  `importScripts`, and `test/editorServiceWorker.test.ts` loads in a
  sandbox). Each request is one of four kinds:
  - **none** — never handled, the network's alone: every `/api/*`,
    `/search/*` (r01: the search documents and `/search/version`),
    `/manifest.webmanifest`, the worker's own scripts, RSC fetches, non-GETs,
    `Range` requests, other origins, and every file that is not
    `/_next/static/` (photos, uploads, icons);
  - **static** — `/_next/static/*`, cache first in `static-v1`, one cache
    every build shares, trimmed to 600 entries and never a file a kept page
    names;
  - **page** — a navigation to `/`, `/bookmarks`, `/recipe/<slug>` or
    `/shopping` (any search). Network first, always. Only a whole,
    unredirected 200 is kept (`pages-v1`, the newest 60), and the copy is
    served **only when the fetch itself fails** — an error page from a live
    editor is that error page. Offline, `/recipe/x?scale=2` falls back to
    `/recipe/x`'s copy; `/shopping?list=…` never falls back to the main
    list's. A 404 or 410 drops the copy (a recipe's under every search; a
    list only its own). A kept page reached by a soft navigation (a
    `<Link>`, almost every move in the installed app; its search included,
    so `/shopping?list=…`) is kept too: the registrar sends "keep", and the
    worker fetches the page as HTML (`credentials: "same-origin"`,
    `redirect: "manual"`, the same checks) — unless its copy is under five
    minutes old (the full load that ran first). **Only an owner's pages are
    kept:** the page tells the worker its session each load, after a first
    registration and when a worker takes over ("session", Better Auth's
    `expiresAt`), and the worker keeps nothing for a guest, a session it was
    never told, or a record it can't read. Each copy carries `x-kept-at` and
    `x-kept-until` (that session's end); a copy past it is never served, and
    that copy alone is dropped;
  - **navigate** — any other navigation (`/login` and `/search` included):
    the network only, and offline the offline page.
- **The offline page**, `/offline` (`src/app/offline/page.tsx`): fetched into
  `shell-<build>` with its static files at install. Install fails without
  it, so the worker before stays in charge; an older build's shell is
  deleted when the new worker activates. If even that is gone, a plain inline
  page stands in.
- **Versioned by build:** `next.config.mjs` makes a stamp (commit, time to the
  second, a random suffix; or `RECIPE_EDITOR_BUILD_STAMP`) and inlines it as
  `NEXT_PUBLIC_BUILD_STAMP` (`src/pwa/build.ts`). The worker is registered as
  `/sw.js?build=<stamp>`, so each build is an update. `GET /api/version`
  answers `{build}` (signed out, `no-store`). `/sw.js` and `/sw-routes.js`
  are served `no-cache`.
- **The registrar**, `src/pwa/ServiceWorker.tsx` (rules in
  `serviceWorkerRules.ts`), mounted by the root layout — the export's 66d
  registrar with the editor's rules:
  - registers only on the HTTPS origin, or on loopback when the server runs
    under TEST_MODE (`canRegister`), in a production build. Plain
    `http://<host>:3000` has no `navigator.serviceWorker` (not a secure
    context) and the workstation's own `http://localhost:3000` is not tried:
    the editor works there exactly as before;
  - an old page never brings its older worker back (`shouldRegister`);
    `/api/version` is asked on visible, online and every 30 minutes, and a
    newer build's worker is registered to wait;
  - **New version — Reload** shows once that worker is installed; Reload asks
    first while kitchen timers run; a waiting worker also takes over quietly
    when the page is hidden, and one of the page's own build at once.
- **Sign-out purges (D8):** the page records who it was rendered for
  (`recipe-sw-session` in `localStorage`: `guest`, or `owner:<key>`, the key
  a hash of the user's id, so another account is another session). When that
  changes — signing out from the footer or ⌘K, a session that ran out or was
  ended from another device and noticed online, signing in, another
  account — the page writes `pending` and sends "purge". The worker, under
  `waitUntil`, starts a new generation, deletes every cache it keeps
  (`static-*`, `pages-*`, `meta-*`, `shell-*`; nothing else's), records the
  new session and replies, then fetches the shell again; only after the
  reply does the page record the new session (and never when the page has
  moved to another session since: a stale reply writes nothing). Purges and
  session words run in the worker one at a time, in the order sent, so two
  tabs can't interleave them. A tab closed mid-purge, or a purge that
  failed, leaves `pending`, and the next load purges again. A copy whose
  fetch began before the purge is never put, and one put in the gap between
  that check and the put is taken back (the generation). **The sign-out
  controls clear the device first:** the footer's Sign Out
  (`SignOutForm`) and ⌘K's write `pending` and wait up to 2 s for the
  worker's purge before the session ends, so a phone that goes offline
  right after signing out holds nothing (the next page's check is the
  backstop).
- **"Saved copy from <time>":** a page the worker answered with a kept copy
  says so, in a small status line by the update prompt with a Dismiss
  button, in a `role="status"` region that is always there. The worker
  remembers which page (its client id) it answered from the cache; the page
  asks on load ("kept-at"). It goes on the next page and when the device is
  online again.
- **Soft navigations offline (verified):** the worker never answers an RSC
  fetch, so it fails offline; Next then loads the page in full, a navigation
  the worker answers — the kept copy or the offline page.
- **Shortcuts (idea 4):** "Shopping list" (`/shopping`, lucide's
  `ShoppingCart`, the site nav's Shopping glyph, as `shortcut-shopping-96.png`
  and its maskable twin) leads the manifest's shortcuts, then the curator,
  then an import. Chrome on Android shows only the first three, and since
  Chrome 92 its own "Site settings" entry can take one of them (web.dev,
  "App shortcuts").
- **Playwright blocks service workers suite-wide**
  (`use.serviceWorkers: "block"`); `pwa-offline.spec.ts` allows them.

**Results.**

- Vitest: `test/editorServiceWorker.test.ts` — the routing table (the four
  pages and only those, r01, `/api/*`, the manifest, statics, non-GET,
  `Range`, other origins) and `sw.js` itself in a sandbox with an in-memory
  Cache Storage: install, online freshness (a changed page and a 502 are the
  network's), offline copies and the offline page, nothing kept from a
  redirect or an error, the network-only paths, cache-first statics; and the
  registrar's rules; and (review) nothing kept for a guest, an untold or
  unreadable session, the copies' stamps, a copy past its session never
  served (that copy alone dropped), "purge" replying before the shell is
  fetched again, a copy begun before a purge never put and one put in the
  gap taken back, purges and session words in turn (a guest tab's purge and
  a signed-in tab's session), "keep" and its five minutes, 404/410 dropping
  a copy (under every search for a recipe), and "kept-at".
  `test/pwaManifest.test.ts` checks the shortcuts' order and icons.
- Playwright: `pwa-offline.spec.ts` (production build only; it skips under
  `next dev`) — this build's worker and its shell; online every page fresh,
  offline the four kept pages and the offline page for the rest, after a
  soft navigation too; a new build ("deployed" through TEST_MODE's
  `/settings/test-build`) offering New version and Reload bringing its
  worker and dropping the old shell; signing out clearing what was kept (the
  marker reads "guest" only after the worker's purge); `/shopping` reached
  by a link kept and loading offline with "Saved copy from".
  `pwa-manifest.spec.ts` expects the new shortcut order.

**Traps.**

- **One stamp variable per app.** The editor's is
  `RECIPE_EDITOR_BUILD_STAMP`, not the export's `RECIPE_BUILD_STAMP`:
  `next start` loads `next.config.mjs` too, and the Export page's build of
  the reader site inherits the editor's environment, so a shared name would
  have given every export build the editor's stamp and no export update would
  have reached an installed copy.
- **`page.route` does not see a request the worker answers**, which is why
  the suite blocks workers unless a spec allows them. A spec that allows them
  and routes a navigation or a static file needs `serviceWorkers: "block"`.
- **A purge can land during an install or a keep.** The session check runs
  on the first render after signing in, maybe while the worker keeps its
  shell or a page. The worker's generation counter drops any put whose fetch
  began before the purge, a put that slipped in after the check is deleted
  again, and the purge fetches the shell itself; a page with no active
  worker yet waits for `serviceWorker.ready` (15 s), else deletes the caches
  itself.
- **A first visit keeps nothing until the worker is told.** The worker is
  registered after the page's session effect ran, so the page tells it again
  once `register()` resolves and on `controllerchange`; until it hears, it
  keeps nothing.
- **"Saved copy from" needs `resultingClientId`.** The worker matches the
  page it answered by `FetchEvent.resultingClientId`, which Safari and
  Firefox don't set: there the notice never shows (silently). It also lives
  only in the worker's memory, so a worker the browser stopped and started
  between the answer and the page's question forgets it.
- **A sign-out elsewhere can't reach an offline device.** "Sign out
  everywhere" from another device, or a revoked session, is noticed only
  when this device next loads a page online; until then its kept copies
  serve offline, up to the session's own end (`x-kept-until`, 90 days at
  most, rolled daily by Better Auth).
- **`/share` offline:** a link shared into the app while offline lands on
  the offline page, and the shared link is lost (the import needs the
  network anyway).
- **Lazy chunks can be trimmed.** Only the `/_next/static/` files a kept
  page's HTML names are spared by the trim; a chunk loaded later (a dialog's
  code) can go, and that dialog then fails offline.
- **A worker outlives a switch to `next dev`.** It registers only in a
  production build, and nothing unregisters it: an origin that ran a
  production build and then `next dev` keeps the old worker (cache-first
  static files from the old build) until it is unregistered in DevTools.
  Only loopback under TEST_MODE and the HTTPS address register at all.
- **The takeover timing (67b's T1)** applies here too: the update test runs
  under `/bookmarks`, a quiet page, never `/search`.
- **The offline page is served at the asked URL** (`/groups` shows
  `/offline`'s HTML with `/groups` in the address bar); its links are plain
  `<a>`s, so leaving it is a full load the worker answers.

**Decisions (Db).**

- **Db1** — the stamp's variable is the editor's own (the first trap).
- **Db2** — "the network fails" means the fetch throws: a 5xx from a live
  editor or the LAN proxy is shown as it is. (There was no timeout until w02's change, below.)
- **Db3** — the purge follows a change of session, not the buttons: one
  mechanism for every way out, another device's included; a first visit
  (nothing recorded) purges nothing.
- **Db4** — the registrar is a twin of the export's (66d), not shared code;
  the export is untouched.
- **Db5** — offline, `/recipe/x?…` falls back to `/recipe/x`'s copy;
  `/shopping?list=…` never to the main list's.

**Roger to confirm.**

- w01 — shortcuts in the order Shopping list, Curator, Import; on Android
  Import may be the one not shown. OK?
- w02 — a kept page only when the network is unreachable: a 502 from the
  proxy while the editor restarts shows the error, and a weak signal waits
  for the browser's own timeout. OK, or the copy on a 5xx / after N seconds?
  **After N seconds, since 2026-12-24:** with nothing back in 4 s a kept page
  shows its copy, any other page (and a Reload) goes to the offline page or
  the copy after 30 s, and a late answer still renews the copy. A 5xx is still
  an answer.
- w03 — only an owner's pages are kept (nothing signed out). Signing in, or
  as another account, also drops what was kept, and any guest page after an
  owner one purges (a session that ran out, "Sign out everywhere"
  elsewhere). A sign-out from another device reaches this one only when it
  next loads a page online; offline until then, its kept copies serve up to
  their session's end (up to 90 days). OK?
- w04 — offline, `/search` and `/login` show the offline page; `/search/*`
  is never touched (r01). OK?
- w05 — the newest 60 kept pages, 600 static files. OK?
- w06 — the workstation's own `http://localhost:3000` never registers a
  worker; only the HTTPS address does. OK?

## 64c — Saved recipes offline (built in epic 69, phase 69c)

**What.**

- **The worker keeps each saved recipe** (`public/sw.js`, "saved
  recipes"; one new cache, `saved-v1`, and two new messages). The page
  sends the saved set (`{type: "saved", recipes: [{slug, date,
dateShared}], widths}`,
  newest saved first) on each load, on each save or unsave in any tab, when
  the worker hears the session (a first install, a new build taking over, a
  purge: `WORKER_SESSION_EVENT`), and when the device comes back online
  (`src/pwa/SavedOffline.tsx`, mounted by the root layout for an owner
  only). For each of the newest 100 the worker keeps:
  - the recipe's page, fetched as a page (`credentials: "same-origin"`,
    `redirect: "manual"`), under 69b's rules — an owner session with a
    numeric end only, stamped `x-kept-at` / `x-kept-until`, every put fenced
    by the purge generation, deleted by any purge;
  - its photo at the one size this device shows upright: the page sends
    its screen's short side times its pixel ratio (`photoNeeds`), and the
    worker keeps, of the `srcset` on the "Photo of …" image, the smallest
    size covering it, never one over 2048 px (`pickPhotos` in
    `sw-routes.js`); turned sideways, the nearest kept size answers;
  - the page's `/_next/static/` files (the static trim now spares what a
    saved page names);
  - `/bookmarks`, while anything is saved.
- **Refreshed in the background:** a copy is fetched again when it is
  about a day old (its time is set back by up to a tenth of a day, so the
  copies don't all fall due together) or from another build, at most 20
  pages a sync, the rest at the next; its photo is then asked again by its
  `etag` / `last-modified` (`cache: "no-cache"`), so a photo replaced under
  the same name comes again. An online visit to the page refreshes it too
  (`refreshSaved`, from 69b's `keepPage`). A 404 or 410 drops it.
- **Never stalled by an unreachable editor.** Every saved-recipe write (a
  sync, a visit's refresh, the sweep of unused photos) runs in one queue.
  A background fetch gives up after 15 s (an `AbortController`; a LAN
  address on mobile data hangs until TCP gives up), and a sync stops
  fetching at the first fetch that fails. A newer saved set (an unsave, say)
  aborts the run in progress and runs next. A record, with its photo list,
  is written with its page before the photos are fetched, so no sweep takes
  a photo mid-save; a visit's refresh puts nothing once the recipe is
  unsaved.
- **Unsaving drops** the page, its record and its photos at once (a photo
  goes once no saved copy names it, `sweepPhotos`). **A followed rename
  (68b) moves the copy:** a dropped slug whose `date` is a new saved slug's,
  saved with `dateShared: false`, with no copy there yet, has its page and
  record moved to the new path (so `/bookmarks` links it offline), to be
  fetched again under the new name when the editor answers.
- **Saved offline:** a recipe saved with the editor out of reach takes its
  visited copy (`pages-v1`), if there is one, marked to be fetched again
  online; otherwise it is listed but not kept.
- **Offline, a saved recipe opens fully.** A navigation that fails is
  answered with the saved copy first (a visited copy only when the search
  has its own: `/recipe/x?scale=2`), so 69b's "Saved copy from …" shows. A
  recipe photo (`/image/uploads/recipe/…`, the routing table's new
  `photo` kind) is the network's, and the saved one when the network fails;
  on a page that is itself a kept copy, the saved one at once (no wait on a
  network that isn't there). A size not kept is answered with the nearest
  kept size of the same photo (`nearestPhoto`), so a list card or a turned
  phone gets a picture.
- **Write controls offline.** `src/pwa/offlineState.ts`: `useOffline()` is
  true when the browser is offline **or this page is a kept copy** (the
  registrar's `markKeptCopy`, from the worker's "kept-at") — a phone on
  mobile data is "online" but can't reach the LAN address. Back `online`,
  the kept-copy state clears only once `/api/version` answers
  (`src/pwa/editorReachable.ts`, a small probe the shopping outbox can
  share). On the recipe page, `OfflineGate` makes Delete, Edit, Copy,
  Feature and Group, and the ingredients' Add to shopping list, `inert` and
  dimmed with a one-line reason and a Reload button. ⌘K's Ask is not registered (`PaletteAsk`). Edit with AI lives on
  the edit page, which is not kept: offline it is the offline page.
- **`/bookmarks` offline** lists every saved recipe from its stored
  snapshot (as 68b already did), asks the worker which it can open
  (`saved-list`: a saved copy or a visited one), shows every card unlinked
  until it answers, then links only those, shows the rest as "Not kept on this
  device", and says "Offline: N of M saved recipes are kept on this
  device." The shared page gained a named `SavedRecipesPage({offlineKept})`;
  the export's default export is unchanged.
- **Persistent storage:** `navigator.storage.persist()` is asked once, on
  the first save under a worker (in the click, so a browser that prompts
  sees a gesture), and the answer recorded in `recipe-storage-persist`
  (`{at, persisted}`) — never asked again.

**Limits.** The newest 100 saved recipes (by `savedAt`; a bookmark from
before 68b counts as the oldest). Past that, the oldest are not kept and
their copies are dropped; `/bookmarks` offline shows them as not kept. A
copy is the page's HTML (100–200 KB with its inline data) and one webp
photo: 1080–1920 px on a phone (a 2× phone 390 pt wide needs 780 → 828; a
3× phone 1170–1290 → 1200 or 1920), at most 2048 px, roughly 50–400 KB at
q75. So a recipe is about 0.15–0.6 MB, and 100 about 15–60 MB, the high
end a 3× phone. A recipe saved with no photo is its page alone. The
estimate is from webp at q75, not measured on the content repo.
Saved copies are never trimmed by the 60-page limit. On a full disk the
keeps run newest first, so the newest saved are the ones kept.

**Decisions (Dc).**

- **Dc1** — one photo size by the device: the screen upright, at most
  2048 px, not every `srcset` size (the export's 66d keeps all; here a phone
  would have kept eight files a recipe, 3840 px included). Sideways, the
  nearest kept size answers, a little soft on a wide screen.
- **Dc2** — a saved copy is served before a visited one; a visit refreshes
  it, so they never drift.
- **Dc3** — "offline" for the write controls includes "this page is a kept
  copy", since away from home the browser says online.
- **Dc4** — the saved set travels in the worker's own queue, after any
  session word or purge sent before it, a newer set replacing one still
  waiting and superseding one running; a visit's refresh and every photo
  sweep run in the same queue; purges stay in 69b's `inTurn`.

**Results.**

- Vitest, `test/editorServiceWorker.test.ts`: the `photo` kind and nothing
  else; `photoCandidates`, `pickPhotos`, `nearestPhoto`; in the sandbox,
  keeping a page with its photo at the device's size (2048 at most) and
  `/bookmarks`, stamped; nothing for a guest or an untold session; a slug
  the editor would never make ignored; offline, the saved page, its photo
  at any size, a search on it, `/bookmarks`; photos from the network online
  and from the copy at once on a kept page; unsave dropping page, record
  and photos; the daily and per-build refresh with a photo revalidated by
  its etag (304, and a replaced photo fetched); a visit refreshing; a
  rename moving the copy offline and refetching it online, and a shared
  date not followed; a 404 dropping it; a save offline taking the visited
  copy; a visited copy counted as openable; 20 fetches a sync and the 100
  limit; a sync stopping at the first failed fetch; a hanging fetch timed
  out; a newer set superseding a stalled run (in real time, well under the
  15 s timeout); a refresh's sweep never taking a photo mid-save; a
  refresh racing an unsave, either way round; a copy or photo past its
  session neither served nor listed; a purge; a fetch begun before a purge
  never kept. The page's rules: the saved order with `dateShared`,
  `photoNeeds`, persist asked once.
- Playwright, `pwa-saved-offline.spec.ts` (production build only): save
  → page, `/bookmarks` and photo kept and the persist answer recorded →
  online with the recipe's fetch aborted (`context.route`), the saved copy
  opens with its controls waiting and a Reload → offline the recipe opens with its photo and "Saved copy from", its write
  controls inert with a reason → `/bookmarks` offline links the kept one
  and shows the other as not kept → online, unsaving drops the copy.

**Traps.**

- **Photos now pass through the worker.** Every recipe photo request is
  answered by the worker (network first), not left to the browser as 69b
  left every file. The network's answer is returned as is; only a failure
  falls back.
- **A photo shared by two saved recipes** is kept once and goes only when
  neither names it.
- **The saved set is this browser's (D5),** but its copies are one owner
  session's: signing in again (or as someone else) purges them, and the
  next load's "saved" fetches them again.
- **A refresh after each deploy fetches every saved page again** (one at a
  time, 20 a sync, photos revalidated): up to 100 page renders on the Pi
  over the first few loads after an update.
- **Playwright's role queries don't count `inert` as hidden.**
  `getByRole("link", {name: "Edit"})` still finds a link inside an inert
  block; check `closest("[inert]")` and focus in the page instead.
- **"Edit" is in "editor".** A `filter({hasText: "Edit"})` over the offline
  reasons matched both ("… need the editor."): match each reason by its
  own words.
- **`page.route` never sees a request the worker answers; `context.route`
  sees the worker's own fetches** (Chromium). To make the editor
  unreachable for one page while the browser stays online, route it on the
  context.
- **A probe must read its body.** A `fetch` whose response body is never
  read is never finished in Chrome, so the page never goes network-idle
  (69d's `@visual` tests timed out on `/shopping`): `editorReachable`
  always awaits `response.text()`, under `AbortSignal.timeout`.

**Roger to confirm.**

- c01 — the newest 100 saved recipes are kept offline; older ones are
  listed offline as "Not kept on this device". OK, or another number?
- c02 — one photo size, the one this device shows upright (at most
  2048 px), not every size; sideways or another size offline gets the
  nearest kept one. About 0.15–0.6 MB a recipe, 15–60 MB for 100. OK?
- c03 — offline (or on a kept copy), the recipe page's Delete, Edit, Copy,
  Feature, Group and Add to shopping list are dimmed and inert with one line
  of reason, and ⌘K has no Ask. The bookmark button still works (saving is
  this device's). OK?
- c04 — `navigator.storage.persist()` is asked once, on the first save,
  never again whatever the answer; the answer is recorded but not shown.
  OK, or show it on `/bookmarks`?
- c05 — saved copies are refreshed at most daily, after each deploy, and on
  any visit. OK?

## 64d — The shopping list offline (built in epic 69, phase 69d)

**What.**

- **One outbox** (`common/util/shoppingOutbox.ts`, pure; D4): an entry per
  item and list, keyed `<list>\n<id>`, holding what that item should end
  as — `checked`, `need`, `remove`, or a typed line's `add` — never a delta,
  so sending it twice is harmless (D3). A later change overwrites an earlier
  one; a removal clears the item's other changes; an add never sent and then
  removed is nothing. Ticks wait the 1.5 s quiet spell as before; every
  other change goes at once. A tick made while "Hold ticks" is on is a held
  entry (38d): kept, never sent, until Done shopping (that list's alone),
  turning holding off, or signing out. A tick, untick or need not sent
  within a week of being made (`tickAt`, `needAt`) is dropped and named,
  held or not (39-D3, widened in review), by that list's own page — another
  list's week-old part is held back from every send (`sendableNow`; an add
  beside it still goes) until its page names it; a held tick let go by an offline
  Done, or moved over from the old browser key, keeps its time. Adds and
  removals wait for as long as it takes.
  The two old browser keys (`shopping-pending-ticks`,
  `shopping-held-ticks`) are moved into it once and removed; `TickSync`
  is gone, `OutboxSync` (`shoppingOutboxSync.ts`) replaces it.
- **IndexedDB** (`shoppingOfflineDb.ts`, database `recipe-shopping`):
  `outbox`, `lists` (the main list's last state, D6) and `meta` (the notes,
  `owner` — whose outbox it is — and `session`, who the last page here was
  for). Every outbox change is one read-modify-write
  transaction, so two tabs never lose each other's changes; a tab tells the
  others on the `recipe-shopping` BroadcastChannel. Where IndexedDB can't
  open (a private window), the page keeps the outbox in memory instead.
- **Sending:** adds first (`POST /api/shopping` with `{id, text}` lines,
  200 at most a request), then one `PATCH` per list with the absolute sets
  (`check`, `uncheck`, `need`, `unneed`, `remove`). The answer's `unknown`
  and `gone` drop those entries with a note; an entry changed while its
  request was out stays for the next send. Replayed: when the page loads;
  when the editor answers again; when the page is hidden (`keepalive`); and
  by **Background Sync** (tag `shopping-outbox`) where the browser has it
  (Chrome on Android): `public/sw-shopping.js`, a plain-script twin of the
  outbox's sending rules that `sw.js` loads with `importScripts`, so a
  change made offline syncs with the page closed. Every sender — a page, a
  tab, the sign-out dialog, the worker — holds the `recipe-shopping-outbox`
  Web Lock and reads the outbox afresh inside it; a page going away sends
  only if the lock is free (`ifAvailable`; Background Sync is already
  asked for). The binding below and the sign-out clear take it too.
- **One account's outbox** (review): every page load writes `meta.session`
  (`bindShoppingSession`, from the registrar and `/shopping`); a page of
  another account clears the outbox and takes it over. The worker replays
  only while `owner` is `session`, and a page or the sign-out dialog only as
  the store's owner — never another account's changes with this cookie.
  Every outbox call says whose it is (`X-Shopping-Owner`, the
  `sessionKeyOf` hash); `/api/shopping` answers 409 `owner` from another
  account's session and changes nothing, and the sender keeps the outbox
  as if signed out. Without the header (the CLI, MCP, the API) nothing is
  checked. A store that fell back to memory keeps the owner and session it
  had, and counts as the page's own. A session's end keeps the outbox and
  its "couldn't apply" notes for the owner's next sign-in; a page bound to
  them with changes waiting asks Background Sync to send them.
- **"Reachable" is a probe, not `navigator.onLine`:** away from home a phone
  on mobile data is online and the LAN editor is still unreachable. The page
  asks 69c's shared `editorReachable()` (`GET /api/version`, the body read,
  5 s) on load, on `online` and on visible, and every 45 s while it is
  unreachable and shown; a send whose fetch throws or takes over 5 s marks
  the editor unreachable, and the probe's first answer sends what waits. A
  server action that throws asks the probe before saying "offline": a live
  editor's error is "couldn't do that just now".
- **Status codes:** 401/403 keep the outbox and say "Signed out · N changes
  kept on this device — Sign in to sync" (no retry until a page loads
  signed in); 5xx, 408, 409, 425, 429, `busy`, and a 200 that isn't the
  list (a captive portal's page) retry with backoff (1 s → 30 s); any other
  4xx (a list deleted elsewhere, say) drops that batch with a note, so
  nothing wedges the outbox — a refused POST drops only its adds, and the
  PATCH still goes.
- **The client-id add (D2):** `POST /api/shopping` `items` entries may be
  `{id, text}` (a lowercase ULID; capitals read as lowercase). An id on the
  list already is not added (`existing`); one removed since it was added is
  not put back (`gone`, read from the list's git history since the ULID's
  time less seven days, never more than 90 days back, `--full-history`).
  Same on `recipes shopping add <line…> --id <ulid>…`
  (one id per line, in order) and in the `shopping_add` tool's `items` —
  no new MCP tool.
- **Offline, the page** (`useShoppingList`): the list is the server's state
  with the outbox laid over it (`overlay`): ticks, needs, removals and
  typed lines show at once. A full load that is a kept copy older than what
  IndexedDB has (a reload offline under the worker) shows IndexedDB's. What
  can't work offline (D1: adding a recipe or plan, Split, Ask, merges,
  layers, Refresh, the switches, Tidy, the walkthrough, removing a
  sub-recipe) is disabled while the editor is unreachable or a write is
  running. Clear checked and Clear list go through the outbox as removals.
- **The sync chip** (`data-testid="shopping-sync"`, by the counts in Plan,
  in the top bar in Shop): "Offline · N changes kept on this device",
  "N changes not synced yet · retrying", "Signed out · … Sign in to sync".
  Nothing to say, it is an empty status region (no layout shift).
- **"Couldn't apply"** (`shopping-not-applied`): "Couldn't apply N changes:
  tick “10 eggs” (removed on another device) …", kept in IndexedDB until
  dismissed (50 at most).
- **Sign-out (D8):** `prepareSignOut` now answers whether to go on. With
  changes waiting, a dialog (`SignOutGuard`, mounted by the root layout for
  a signed-in page) sends them at once and every 5 s, and signs out by
  itself once they are sent; "Stay signed in" keeps them, "Sign out anyway"
  deletes them from this device. Held ticks are sent too. A session already
  over (a 401) stops trying and offers "Sign in to send", which keeps them
  and goes to sign in; changes the editor couldn't apply are listed, with
  Sign out, before they are deleted, and so is a count of week-old changes
  that won't be sent. Settings' "Sign out everywhere" goes through the same
  `prepareSignOut` as the footer's. Only a sign-out
  that goes on drops this device's push notifications (69n's
  `forgetPushDevice`, then `signOutAction` on the server); "Stay signed in"
  keeps them. Signing out clears
  the device's shopping data; a sign-out by any other path (a session that
  ran out) clears the kept list and notes but keeps the outbox for the same
  account's next sign-in, and a page of another account deletes it.

**Results.**

- Vitest: `test/shoppingOutbox.test.ts` — the pure rules (one entry per
  item, removal wins, an unsent add removed is nothing, held times),
  the overlay, requests (held or not, per list, 200 at a time), settle (a
  change made mid-flight stays, a confirmed add under a later tick, D3
  notes; a removal finding its item gone says nothing), refuse,
  release (times kept), expiry of ticks and needs, Done per list, the
  answers' outcomes, a refused POST's split, notes; and `sw-shopping.js` in a
  sandbox giving the same answers. `test/shoppingOfflineStores.test.ts` —
  both stores over fake-indexeddb (and in memory), the account binding, and
  the worker's `replay()` on the page's own database: sent, another
  account's (nothing sent), 401, 503/429/not-the-list (kept, tried again),
  a refused POST, a week-old tick left for the page, the lock. `test/shoppingOutboxSync.test.ts` — the quiet spell, an add's
  POST then PATCH, offline → probe → sent, a later page replaying an
  earlier one's, 401 kept with no retry, 5xx backoff, the D3 and refusal
  notes, held ticks and Done (refused, offline, this list only), expiry of unheld
  ticks and needs, another account's store, a refused POST, 408/425/429 and
  a non-list 200 retried, the timeout and the 45 s re-probe, two pages on
  one store, `keepalive` with Background Sync. `test/shoppingClientIds.test.ts`
  — through the route with a real token on a real repository: a replayed
  add adds nothing (one commit), capitals, removed-since not put back, bad
  and duplicate ids refused, signed out writes nothing; the CLI's `--id`.
  `test/editorServiceWorker.test.ts` loads `sw-shopping.js` and checks the
  `sync` listener.
- Playwright: `shopping-offline.spec.ts` — offline ticks, an add and the
  switches disabled, synced on reconnect with nothing doubled; a tick for a
  line removed elsewhere → "Couldn't apply"; the sign-out dialog (stay;
  asked again offline, then online with it open: it sends and signs out by
  itself, the outbox empty); a reload offline under the
  worker (production build). `shopping.spec.ts`'s 39-D3 test ages the held
  tick in IndexedDB.
- The 67t seam: the recipe, plan and curator pages take the shopping
  actions' answer types from `util/shoppingActionResult.ts`, so they don't
  reach the outbox's sender by import; only `shoppingOutboxSync.ts` (and
  `sw-shopping.js`) name the URL.

**Journalled first (69x, from PR #42).** Each change the person makes also
goes to `localStorage` synchronously, under a key of its own
(`recipe-shopping-journal:<name>`), before IndexedDB has it. The key is
removed once IndexedDB has the change, and what a page that went away left
is replayed at the next load. While IndexedDB works, a change goes into the
outbox at most once: its name is recorded in `meta.journalApplied` in the
same transaction. Each entry names its owner, so another account's entries
are dropped and never sent, and signing out clears the journal. See
`agent-epic-69.md`, "69x".

**Traps.**

- **`navigator.onLine` lies on mobile data** for a LAN-only editor: it is
  only a hint (an `offline` event marks the editor unreachable at once);
  reachability is the probe and the sends themselves.
- **A tab hears its own broadcasts** unless it checks the sender: each page
  stamps its messages with an id of its own and ignores its own.
- **A kept page is older than the device's state.** The worker serves the
  copy of `/shopping` from when it was last loaded online, so the page
  compares its render time with IndexedDB's snapshot and shows the newer,
  then lays the outbox over it.
- **A `keepalive` send and the page's next send can both land**: harmless,
  as every change is absolute, but the git log may show the same tick twice
  in two commits.
- **Background Sync is Chrome's.** Safari and Firefox replay only when a
  page is open.
- **Opening the database makes it.** Binding the session on every page
  load created `recipe-shopping` in every browser, and
  `search-cold-load.spec.ts` (a cold load stores nothing) failed. The
  registrar, the purge and sign-out first ask `indexedDB.databases()`
  (`shoppingDbExists`; where `databases()` is missing, the
  `recipe-shopping-kept` flag the first open sets) and leave a browser that
  never kept a list alone;
  `/shopping` binds the database it makes.
- **The worker replays with whatever cookie the browser has.** An outbox
  left by A, with B signed in since, would be sent as B: hence `owner` and
  `session` in `meta`, and nothing sent unless they match.
- **A `keepalive` send can't wait for a lock** on a page going away: it
  sends at once; a second sender's copy is harmless (adds carry ids, a PATCH
  says the end state).
- **Read every answer to the end.** The probe first awaited `fetch` and
  never read the body: Chrome then never finishes the request, the page
  never goes network-idle, and every `@visual` shopping test (which waits
  for `networkidle`) timed out.

**Decisions (Dd).**

- **Dd1** — D6 read as "the main list": a saved list (`?list=`) works
  offline only in a page already open; its changes go through the same
  outbox.
- **Dd2** — ticks, unticks and needs expire after a week, held or not (a
  week on is another trip); adds and removals wait for as long as it takes
  to reach the editor. (Changed in review: before, only held ticks
  expired.)
- **Dd3** — "removed since" is read from git, bounded by the id's own time
  less a week (a phone's clock may be off by that much) and never more than
  90 days back.
- **Dd4** — Tidy, the switches and the walkthrough are disabled offline, not
  queued.

**Roger to confirm.**

- d01 — only the main list is kept for a reload offline; a saved list
  (`?list=`) open in a tab keeps working, but a reload of it offline shows
  the kept page without this device's changes until it is online. OK?
- d02 — signing out sends held ticks (a sign-out is the end of shopping). OK?
- d03 — a tick, untick or "need" not sent within a week is dropped, and
  the page says so ("Dropped a tick this device kept for over a week…");
  a typed line or a removal waits with no time limit. OK?
- d04 — "last change to reach the server wins": a phone that was offline for
  a day can untick a line someone ticked at home since. OK?
- d05 — a typed line removed elsewhere is not put back by a late replay
  (git history, a week's slack on the phone's clock). OK?
- d06 — the page asks `/api/version` on each load, return and reconnect to
  know whether the editor is reachable. OK?
- d07 — offline, the chip says "Offline · N changes kept on this device";
  with nothing waiting, "Offline · changes are kept on this device". OK?
- d08 — the sign-out dialog signs you out by itself once the changes are
  sent, and "Sign out anyway" deletes them. OK?

## 69n — Push notifications (epic 69)

Roger: "push notifications, starting with a kitchen timer that alerts from
another app, plus import and curator alerts". Off unless the editor's env has
VAPID keys: without them no Notifications page, nav item or timer hook
renders, `/api/push/*` answers 404, and nothing is sent.

**Results.**

- **Keys.** `RECIPE_PUSH_VAPID_PUBLIC_KEY`, `RECIPE_PUSH_VAPID_PRIVATE_KEY`
  and `RECIPE_PUSH_SUBJECT` (`mailto:` or `https:`), all three or push is off
  (`controller/push/config.ts`; a set but malformed one is off too, said once
  naming the variable, never its value). `pnpm recipes push-keys --subject
mailto:<you> --env-file <file> [--replace]` makes a pair with `web-push`
  and writes the three lines into an env file, mode 600; it prints the public
  key and never the private one. The job log's secret-name rule now covers
  `PRIVATE_KEY`, and `deploy:pi` forwards the three from `uraninite.env` into
  the Pi's `.env` beside the `RECIPE_LLM_*` lines (all three or none).
- **Devices** (`controller/push/store.ts`): `<settings>/push/devices.json`,
  mode 600, one record per endpoint keyed to the signed-in user, with its
  switches (Timers, Imports, Curator, all on by default) and a label from
  the user agent. A device another user signs in on becomes theirs with every
  switch on; 20 per user (the oldest go). Dropped on a 404 or 410 from the
  push service, on sign-out from that device (`prepareSignOut` →
  `forgetPushDevice`, keepalive), and every device of the account on "Sign
  out everywhere".
- **Settings › Notifications** (`/settings/notifications`, in the "You"
  group): "Turn on notifications" asks the browser's permission on that click
  only, subscribes (`userVisibleOnly`) and saves the device; a switch per kind
  saves at once; "Send a test" sends one now whatever the switches; "Turn
  off on this device"; and the account's other devices, each with Remove. It
  says when the page is on plain HTTP, the browser can't, there is no worker
  yet, or permission was blocked.
- **Kitchen timers** (`controller/push/timers.ts`, `src/pwa/TimerPush.tsx`):
  `TimersProvider` reports start, resume, pause and cancel through a context
  the editor's layout provides only when push is on; the page sends
  `{timer, url, label, recipe, endsAt}` to `POST /api/push/timer` (pause and
  cancel: `DELETE`). The schedule is `<settings>/push/timers.json`; one
  `setTimeout` (capped at an hour) is armed for the soonest. On start
  (`instrumentation.ts`) what came due while the editor was down is sent,
  saying "N min late: the editor was restarting", unless over 10 minutes
  late. A timer goes only to the device that started it, and only while its
  Timers switch is on. The worker shows "Timer done: <label>" with vibration
  and `requireInteraction`; a tap focuses the recipe's window or opens
  `/recipe/<slug>?cook=1`.
- **No doubled alarm.** For a timer push, the worker asks each focused,
  visible window on the same recipe "timer-ringing?" (1.5 s); a page that
  still has that timer running or done answers yes and the notification is
  skipped. A page reloaded since (its timers lost) answers no, so the push
  still shows.
- **Import alerts** (`controller/push/alerts.ts`, from `record()` in
  `controller/jobs/run.ts`, fire and forget): `import-url`, `import-text`,
  `import-photo`, `import-list` and `form-batch` jobs that end done or failed.
  "Imported Onion Soup" → the recipe; "Imported 4 recipes, 1 failed" → the
  job; "Import failed: <why>" → the job. A dry run, a cancel, an interrupted
  job and the form's own reads (`form-url`, `form-text`, `form-photo`) say
  nothing. To every device with Imports on.
- **Curator alert:** an agent run that ends leaving held changes of its own
  still waiting sends "N waiting on you" (N: everything waiting, as the
  badge counts) → `/curator`, tag `curator-waiting` so a new one replaces
  the last. To every device with Curator on.
- **Sending** (`controller/push/send.ts`): `web-push` (3.6.7; 4.0.0 since
  wave 2c) with the VAPID
  details, a TTL per kind (timers 10 minutes, alerts a day), `urgency: high`
  for timers, a 15 s timeout. Never throws; a failure is warned once per
  kind (status and host only) until that kind goes through again.
- **The worker** gains one line in `sw.js`, `importScripts("/sw-push.js?…")`;
  the `push` and `notificationclick` handlers are all in `public/sw-push.js`.
- **Tests:** `test/pushNotifications.test.ts` (`web-push` mocked: config,
  store, 404/410, once-per-kind warnings, the timer clock's schedule, fire,
  restart, cancel and switches, the alert wording),
  `test/editorPushWorker.test.ts` (the handlers in a sandbox),
  `test/pushKeys.test.ts`, and `playwright/tests/push-notifications.spec.ts`
  (permission granted, a stand-in push manager, `/settings/test-push`
  turning push on with a recording sender under TEST_MODE).

**Review fixes (#82).**

- **Push services only.** An endpoint must be `https://` on the default
  port, no credentials, at `fcm.googleapis.com`,
  `updates.push.services.mozilla.com` / `*.push.services.mozilla.com`,
  `*.notify.windows.com` or `web.push.apple.com` / `*.push.apple.com`
  (`controller/push/endpoint.ts`). It's checked on save, on every read (a
  stored record that fails is dropped) and before each send. Sends go
  through an `https.Agent` whose DNS step refuses any private, loopback or
  reserved address (url-guard's `isBlockedAddress`). TEST_MODE's recording
  sender alone also takes `https://*.invalid`. A failed test send tells the
  page only "the push service refused it, or couldn't be reached"; the host
  and status stay in the editor's log. "Send a test" is limited to one per
  device per 10 s (429).
- **New keys.** The page compares the subscription's
  `options.applicationServerKey` with the editor's public key. On a mismatch
  it drops the old subscription and makes a new one, keeping the switches.
  This happens on Turn on and on every visit to Settings › Notifications. A
  401 or 403 whose body names a key mismatch drops the device, as a 404 or
  410 does.
- **Sign-ins.** A device records a hash of the session id that turned it on
  (and the user id). `signOutAction` drops that session's devices on the
  server, so a lost keepalive DELETE doesn't matter. A device whose session
  has ended (signed out elsewhere, expired) gets nothing until it's seen
  again from a live sign-in. A visit says the device again with `refresh`
  and never makes it again: a device removed from another device answers
  `{removed: true}`, and the page drops its subscription and shows Off.
- **Taps.** A timer focuses a window on its recipe, else opens the cook
  view. An import or curator alert focuses a window already on exactly its
  link, else opens a new one. A window in use is never navigated away.
- **Timer ends.** The page sends `remainingMs` and the editor sets `endsAt`
  on its own clock. Every change to `devices.json` and `timers.json` re-reads
  the file under a lock file beside it (the cms `fileLock`). Due timers are
  taken out under the lock and sent with `Promise.allSettled`, outside the
  queue of changes.
- **`push-keys`** writes a temp file at 0600 and renames it over the env
  file, and refuses a subject with a line break.

**Traps.**

- A subscription needs the worker, and 69b's registrar registers only on the
  HTTPS address in a production build: on `http://localhost:3000` or
  `next dev` the page says there is no worker yet.
- Sending needs the internet (FCM for Chrome, Mozilla's service for
  Firefox): an offline editor warns once per kind and sends nothing, and a
  timer that couldn't be sent is not retried.
- An expired session leaves the device subscribed: alerts keep coming until
  sign-out on it, Remove from another device, or "Sign out everywhere".
- Alerts come from the editor process. An import run by the CLI or MCP
  server in its own process sends none (the keys aren't in that process's
  env); queued `/curator` imports run in the editor and do.
- `web-push` stays 3.x: 4.0 is ESM-only, untyped and a month old; it is in
  `serverExternalPackages` so Next leaves it to Node.
  - **Since wave 2c (2026-12-19): 4.0.0, pinned exactly.** Its source differs from 3.6.7 in
    module syntax (named exports, no default), `new URL` for `url.parse`,
    `WebPushError` as a class (same `statusCode`, `headers`, `body`,
    `endpoint`) and `https-proxy-agent` 9 loaded eagerly; the payload
    encryption, TTL, urgency, timeout and the `instanceof https.Agent`
    check on `agent` are unchanged. `@types/web-push` (3.x) is gone; the
    editor's own `types/web-push.d.ts` covers `sendNotification`,
    `RequestOptions` and `generateVAPIDKeys` only. Still in
    `serverExternalPackages`. `test/webPushPackage.test.ts` runs it
    unmocked against a local server: an aes128gcm payload the device's keys
    decrypt, the VAPID header, TTL and Urgency, a 410/404's error shape, and
    `pushAgent()` refusing a name that resolves to loopback (`EPUSHREFUSED`,
    its DNS step's own code).

**Roger to confirm.**

- n01 — a timer's push goes only to the device that started it; import and
  curator alerts go to every device with that switch on. OK?
- n02 — a missed timer is sent up to 10 minutes late after a restart,
  saying how late; older ones are dropped silently. OK?
- n03 — the form's own reads (Import on the create page) send nothing, only
  jobs that write recipes (link, text, photo, roundup, `/import/batch`). OK?
- n04 — the curator alert counts everything waiting, not only that run's,
  and replaces the previous one. OK?
- n05 — imports from the CLI or MCP server in their own process send no
  alert. OK, or should the CLI read the keys too?
- n06 — Roger's steps: keys on the workstation (and, if wanted, the Pi), then
  Settings › Notifications on each device from the HTTPS address:
  1. `pnpm recipes push-keys --subject mailto:<your address> --env-file
~/.config/recipe-deploy/workstation.env`
  2. `systemctl --user restart recipe-workstation` (or `pnpm workstation
update` once merged).
  3. On each phone or computer: the HTTPS address → Settings › Notifications
     → Turn on notifications → Send a test.
  4. The Pi, if wanted: the same command with `--env-file
~/.config/recipe-deploy/uraninite.env`, then `pnpm deploy:pi`, then
     step 3 at the Pi's address (each editor keeps its own devices).
