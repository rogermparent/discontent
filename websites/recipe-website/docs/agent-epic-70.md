# Epic 70 — An app shell: one window, its own tabs, always resumes

> **This is the durable source of truth for epic 70.** Read it before
> touching link handling in the installed app, window or tab management,
> the saved session, drafts, or the prototype in `editor/src/pwa/shellSpike/`
> and `/test-shell`. Read `agent-epic-64.md` and `agent-epic-69.md` first:
> the manifest, the service worker and the sign-out purge this builds on are
> theirs. Workers add their phase's **Results** and **Traps** under its
> heading, with decision amendments numbered by phase letter (`Da1`, `Db1`).

Status vocabulary: ✅ done · 🟡 next / in progress · ⏸️ deferred · ⤴️ superseded · 📝 proposed.

**Now:** 🟡 70d, drafts, 70e, tabs, 70f, the export site, and 70i, the menu on a
link, are **built** (not deployed).
70a (#87, `3deac662`), 70b (#103, `90f0da79`) and 70c (#105, `126f7466`) are
merged. 70g, views and layouts, is next.

## The ask

Roger, 2026-12-19. In the installed editor on his Linux desktop, a
middle-click on a link always opens a new app window, and that probably
differs between browsers. He wants the app to manage its own history, state
and tabs inside one instance of the page, and to save state so it can
always resume the same way. Both the editor and the read-only export site.

The plan page with his answers (p01–p10) is
https://claude.ai/artifact/KKtSsdRY4kTVK7dpVZAovY.

Later the same day, while 70a ran, Roger widened it (D11–D14): views side
by side in one app with no iframe and no second copy, N of them, a tablet
kiosk ("a one stop recipe, cooking, and shopping center"), presets for
browsing beside a plan and for a recipe beside its editor as a live
preview, and how views get their data: "Server render initially and then
use endpoints for live changes since the shell should be loaded at that
point."

## What the browsers do (checked 2026-12-19)

| Fact                                                                                                                                                                                                                                                                                                                                                                                                                                   | Status                     | Source                                                                                                                                        |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| **A modified click opens a new window.** In an installed Chromium app window, a middle-, ctrl- or shift-click on an in-app link opens a second app window (standalone, one history entry, no opener). The manifest's `launch_handler` does not apply to clicks inside the app. The page can cancel those clicks in the capture phase; it cannot cancel the context menu's "Open link in new window".                                   | measured (70a)             | 70a probe below; MDN `launch_handler` (it governs launches only)                                                                              |
| **Next.js `<Link>` ignores modified clicks** on purpose, so the browser's default runs and the shell needs its own handler.                                                                                                                                                                                                                                                                                                            | fact                       | `next/dist/client/app-dir/link.js` (`isModifiedEvent`)                                                                                        |
| **No built-in app tabs except on ChromeOS.** Chromium's tabbed application mode shipped on ChromeOS only. On Linux, Windows, macOS and Android, tabs have to be built in the page.                                                                                                                                                                                                                                                     | fact                       | https://developer.chrome.com/docs/capabilities/tabbed-application-mode                                                                        |
| **`launch_handler` is desktop Chromium's.** It decides where a launch from outside lands (the icon, a shortcut, a shared link, a captured link): `navigate-new`, `navigate-existing` (focus the open window and navigate it) or `focus-existing` (focus it, don't navigate, hand the URL to `window.launchQueue`). Chrome on Android ignores it outside a Trusted Web Activity (epic 69's research); Firefox and Safari don't have it. | fact; modes measured (70a) | https://developer.mozilla.org/en-US/docs/Web/Manifest/Reference/launch_handler, https://developer.chrome.com/docs/web-platform/launch-handler |
| **The Navigation API is Baseline** (January 2026: Chromium, Safari 26.2, Firefox 147). Each history entry has a `key` that `navigation.traverseTo(key)` goes back to.                                                                                                                                                                                                                                                                  | fact                       | https://developer.mozilla.org/en-US/docs/Web/API/Navigation_API                                                                               |
| **An entry's key survives `replaceState`; its state does not.** `history.replaceState` keeps `navigation.currentEntry.key` but resets the entry's Navigation API state (`updateCurrentEntry`) to undefined.                                                                                                                                                                                                                            | measured (70a)             | 70a probe below                                                                                                                               |
| **Next writes `history.state` on every navigation.** Push and replace write a fresh `{__NA, __PRIVATE_NEXTJS_INTERNALS_TREE}`; only refresh, server actions and a traverse's restore keep other fields (`preserveCustomHistoryState`). Next patches `pushState`/`replaceState` and passes a state carrying `__NA` straight through.                                                                                                    | fact (Next 16.4.6)         | `next/dist/client/components/app-router.js` (`HistoryUpdater`, `copyNextJsInternalHistoryState`)                                              |
| **A window opened by a click, a launch or the context menu is script-closable** while its history has one entry.                                                                                                                                                                                                                                                                                                                       | fact; measured (70a)       | https://developer.mozilla.org/en-US/docs/Web/API/Window/close                                                                                 |
| **Android Back** honours entries made in response to taps; Back from the first entry closes the app; a page can't block Back.                                                                                                                                                                                                                                                                                                          | fact                       | the plan's research; to see in the manual checklist                                                                                           |
| **Two windows of one app can find each other** (Web Locks, BroadcastChannel). A page cannot bring another window to the front.                                                                                                                                                                                                                                                                                                         | fact; measured (70a)       | Web Locks API, BroadcastChannel (same origin, same profile)                                                                                   |
| **`--app=<url>` is not an installed app.** Its window reports `display-mode: standalone`, but a modified click there opens a normal browser window, not an app window. Only an installed app shows Roger's bug.                                                                                                                                                                                                                        | measured (70a)             | 70a probe below                                                                                                                               |

## Decisions (Roger, 2026-12-19)

| #         | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1 (p01)  | **One live page; tabs are remembered places.** Switching a tab brings its page back with its scroll and saved state; only the active tab runs. Since D11 a tab is a view whose route is shell state, which allows two ways to keep a background tab: unmounted and remembered (the default, as p01 says) or kept mounted, which is cheap for a view already rendered. A second live view is what side by side and the kiosk presets need (70g).                  |
| D2 (p02)  | **Opening from the icon resumes exactly where you were** (the same tabs, the same page). Shortcuts and shared links open as a new tab beside the others.                                                                                                                                                                                                                                                                                                         |
| D3 (p03)  | **In the app window, middle-click and ctrl-click open a background tab; shift-click opens a tab in front.** In a normal browser tab nothing changes.                                                                                                                                                                                                                                                                                                             |
| D4 (p04)  | **A second window that opens anyway hands its page to the first as a tab and closes.** Follow-up, decided with Roger's note ("Maybe we add a way to explicitly create a window or possibly replicate side by side viewing of two tabs in the one window app"): see D4a and D4b.                                                                                                                                                                                  |
| D4a       | **70b adds "Open in new window"**, from ⌘K and the tab menu. The window it opens is marked explicit and never hands off. Each window keeps its own tabs. Resuming from the icon reopens the main window's tabs; the Tabs sheet lists the other windows' tabs.                                                                                                                                                                                                    |
| D4b       | **A new phase, 70g, after 70e: views and layouts.** The shell positions N views in one app (D11); no second copy of the app (Roger, 2026-12-19, replacing the first answer).                                                                                                                                                                                                                                                                                     |
| D5 (p05)  | **The cook view keeps its step and ticks on resume, for 12 hours.** Today it uses sessionStorage `cook-view:<slug>` and starts clean each session.                                                                                                                                                                                                                                                                                                               |
| D6 (p06)  | **The edit and create forms autosave drafts on the device**, kept 7 days, restored with a banner and Discard. Model-made changes keep their marks until approved (every model-made change is marked and approved before Save).                                                                                                                                                                                                                                   |
| D7 (p07)  | **On a phone, a Tabs sheet from the bottom bar** (`PhoneTabBar`), not a strip.                                                                                                                                                                                                                                                                                                                                                                                   |
| D8 (p08)  | **Sign-out clears the shell's saved session and drafts** (with 69b's kept copies) but keeps the per-device settings in localStorage: bookmarks, plan ticks, layout. (Bookmarks go with the account since `saved-everywhere.md`.)                                                                                                                                                                                                                                 |
| D9 (p09)  | **The read-only export site gets the same shell** (70f).                                                                                                                                                                                                                                                                                                                                                                                                         |
| D10 (p10) | **The order:** 70a first, then 70b → 70c → 70d → 70e → 70f, and 70g after 70e, then 70h. Each a PR with a review.                                                                                                                                                                                                                                                                                                                                                |
| D11       | **Views.** "Does the second pane really need a full copy? What if we deliberately just build a shell that can position two views within one app?" The shell positions N views in one app. Each view renders a page and keeps its route in shell state, not in the address bar; only the focused view's route is mirrored to the URL. A tab is a view too (70e).                                                                                                  |
| D12       | **The kiosk.** "Think of the app as needing to be able to be useful as a permanent kiosk fixture on a tablet should one use it like that, a one stop recipe, cooking, and shopping center." N views in named presets, and a kiosk mode (70h).                                                                                                                                                                                                                    |
| D13       | **Two more presets:** "Browse recipes on one half, building a plan or shopping list on another pane" and "View recipe on one side and load editor on the other (doubles as edit preview)".                                                                                                                                                                                                                                                                       |
| D14       | **How views get their data:** "Server render initially and then use endpoints for live changes since the shell should be loaded at that point." The first load of a URL is server-rendered; every later view and every live change comes from endpoints. Pages split into a server loader plus a client view (70a's e3, with server rendering kept for the first paint). Roger: "Challenge me if anything gets in the way of that" (see "Challenges for Roger"). |

**Amendment from 70a, confirmed by Roger (2026-12-21):**

- **Da1: `launch_handler` is `focus-existing`, not `navigate-existing`.**
  Measured: `navigate-existing` loads the launch URL into the open window as
  a full page load, so the live page (and anything it had not saved) is
  gone. `focus-existing` focuses the open window without navigating and
  hands the URL to `launchQueue`, so the shell opens it as a new tab beside
  the others (D2) and the current page keeps running. The icon's launch
  arrives as `start_url`, which the shell reads as "resume" and opens no
  tab for. **Settled:** Roger, asked on PR #87, chose to keep
  `focus-existing` rather than `navigate-existing`. 70b builds it so.

## Roadmap

| Phase | Branch                         | Status | What                                                                                                                                                                                                                                                                            |
| ----- | ------------------------------ | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 70a   | `claude/70-shell`              | ✅     | The spike: go or no-go on link capture, the single-window hand-off, the shell's history beside Next's, and the saved session. A test-only prototype, a spec, a probe in an installed app, a manual checklist.                                                                   |
| 70b   | `claude/70b-one-window`        | ✅     | **One window.** Link capture in the app window (D3); the hand-off of a second window (D4); `launch_handler: focus-existing` with a `launchQueue` consumer for the icon, shortcuts and shared links (Da1); "Open in new window" from ⌘K and the tab menu, marked explicit (D4a). |
| 70c   | `claude/70c-resume`            | ✅     | **Resume.** The saved session record, scroll per entry, and a small hook pages use to save their own state: the cook view (D5, 12 hours), the curator's typed ask and Build it panel, the shopping walkthrough, the search box. Restored from the icon.                         |
| 70d   | `claude/project-thread-gzkrqh` | 🟡     | **Drafts.** The create and edit forms autosave (D6): "Restored unsaved changes from 10:42" with Discard; if the recipe changed since, a Before/After choice; model-made marks kept until approved. Sign-out clears them (D8).                                                   |
| 70e   | `claude/70e-tabs-09ez0g`       | 🟡     | **Tabs.** On desktop a slim tab strip under the header, app window only; on a phone a Tabs sheet from `PhoneTabBar` (D7). Per-tab back and forward, close, reopen closed; other windows' tabs listed (D4a).                                                                     |
| 70f   | `claude/project-thread-i1cdcx` | 🟡     | **The read-only site** gets the same shell (D9). No account there, so nothing to clear on sign-out.                                                                                                                                                                             |
| 70j   |                                | 🟡     | **The middle button scrolls** in the installed app, where the browser doesn't do it, and knows the app's own areas. See "70j — Middle-button scrolling".                                                                                                                        |
| 70g   |                                | 🔨     | **Views and layouts** (D4b, D11–D14): N views in one app, presets (Cooking, Planning, Shopping, Browse + build, Recipe + editor), views that talk to each other, the live edit preview, pages split into loader + client view with endpoints. See "70g — Views and layouts".    |
| 70h   |                                | 📝     | **Kiosk mode** (D12): fullscreen, wake lock, shell-owned timers, a kiosk lock, resume after a power cut, long-running health. See "70h — Kiosk mode".                                                                                                                           |
| 70i   | `claude/project-thread-w0qufh` | 🟡     | **The menu on a link:** held down on a phone or right-clicked in the app's window, with actions by what the link leads to. See "70i — The menu on a link".                                                                                                                      |

## 70a — The spike

**The question.** Before anything is built, a go or no-go with evidence for
five risky parts: (a) cancelling modified clicks in the app window, (b) the
single-instance hand-off, (c) the shell's history beside Next's, (d) saving
the session as the window goes and restoring it on launch, and (e) views:
N routes shown at once in one app (D11–D14), with what it costs per page.

### What was built

- **`editor/src/pwa/shellSpike/`**, framework-free modules a later phase
  can lift (see "A module of its own"):
  - `capture.ts`: `classifyClick` (pure) and `installLinkCapture`, capture
    phase on `click`, `auxclick` and middle `mousedown`; in-app links only
    (same origin, in scope, not `/api/` or `/uploads/`, not `download`,
    alt-click or a named target); `isAppWindow` by `display-mode`.
  - `instance.ts`: `claimInstance` — the primary holds a Web Lock for its
    life; a second window posts its URL on a BroadcastChannel, waits for an
    ack (1.5 s) and calls `window.close()`; with no ack it stays and waits
    for the lock. An explicit window never claims.
  - `stack.ts`: a tab's own stack, fed by the Navigation API's
    `currententrychange` (push, replace, traverse, reload) and keyed by
    `navigation.currentEntry.key`.
  - `session.ts`: the session record (`localStorage`, versioned, max age)
    and `saveWhenHidden` (on `visibilitychange` hidden and on `pagehide`).
  - `spikeShell.ts` and `ShellSpike.tsx`: the prototype wiring and its page.
- **`/test-shell/<a|b|c>`** (`src/app/test-shell/[[...page]]/page.tsx`):
  `notFound()` unless the server runs with `TEST_MODE`, read per request
  after `connection()`, so no build can bake it on. Only Playwright's
  `dev:test` and `start:test` set `TEST_MODE`, and 68r's deploy scan
  (`test/urlGuard.test.ts`) fails if any deploy path names it. Query flags
  for the spec: `app=1` (act as the app window), `window=explicit`,
  `launch=1` (a launch from the icon), `scroll=browser` (leave scroll alone).
- **Item (e)'s probes:** `/test-views` (parallel routes),
  `/test-shell/views` and `/test-shell/recipe` with `ViewsSpike.tsx`,
  `RecipeViewsSpike.tsx`, `SlotProbe.tsx`, `SpikeServerView.tsx` and
  `viewActions.tsx`; see "Item (e)".
- **Tests:** `test/shellSpike.test.ts` (the click rules, the stack, the
  record, the save triggers, and that only the gated routes import the
  spike) and `playwright/tests/shell-spike.spec.ts` (one test per item, in
  CI's Chromium; Playwright's pages are browser tabs, so `app=1` stands in
  for the app window there).
- **The installed-app probe** (not committed: it needs a headed Chromium and
  installs an app). A throwaway static page beside a manifest, served on
  loopback; Playwright's `launchPersistentContext` on the system Chromium
  (159) under `xvfb-run`, with a **fresh profile and `HOME`/`XDG_*` pointed
  at a temporary directory** (so no `.desktop` file reaches the real
  desktop; checked before and after), the app installed with CDP
  `PWA.install`, set to open in a window with `PWA.changeAppUserSettings`,
  launched with `PWA.launch`, uninstalled and the directory deleted at the
  end. `PWA.*` is only answered over Playwright's pipe connection: over
  `--remote-debugging-port` every `PWA.*` call is "wasn't found".

### Results

| Item                       | Verdict           | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| -------------------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| (a) cancel modified clicks | **Go**            | Installed app window, no handler: middle, ctrl and shift each opened a second app window (`display-mode: standalone`, `history.length` 1, `opener` null) — Roger's bug, reproduced. With the capture-phase handler: no window at all; the handler saw `auxclick` button 1, `click` + ctrl, `click` + shift. In CI (`shell-spike.spec`, item a): the same four clicks (plus a `_blank` in-app link) become tabs, behind or in front, and no page opens; in a browser tab a ctrl-click still opens the browser's own tab.                                                                                                                                                                                                                                                                                                                                |
| (b) single-window hand-off | **Go**            | Installed app, no capture: each modified click's window handed its URL to the first and closed itself 118–186 ms after it opened (its own page load included). A second launch with no `launch_handler` opened a window that handed off and closed in 108 ms. `window.close()` works because such a window has one history entry. In CI (item b): a second window opened without an opener hands off and closes; an explicit window stays. A window with two history entries can't close itself ("Scripts may close only the windows that were opened by them"), which is why the hand-off must run on the window's first load. What a page can't do: raise the first window (see the checklist).                                                                                                                                                      |
| (c) history beside Next's  | **Go, by key**    | Raw probe: `navigation.currentEntry.key` is stable across `replaceState` and comes back on traverse, but `replaceState` wipes the entry's Navigation API state. Next's source: push and replace write a fresh `history.state`. So a mark kept in `history.state` or in Navigation API state is lost on Next's next `router.replace` (or traverse restore); **only the key is safe**, and a page's state lives in the shell's own store by key. In CI (item c): Next's back and forward render the right page with `__NA` and its tree intact; the key survives `router.replace`; a page's note comes back on back and forward; scroll comes back with `scrollRestoration = "manual"` and the shell restoring by key; `navigation.traverseTo(key)` renders the right page (a tab's own back button); the shell's stack equals the browser's entry list. |
| (d) save and restore       | **Go**            | Installed app window closed (as the close button does, unload handlers run): `pagehide` fired, then `visibilitychange` hidden; both saves landed in `localStorage`. A full navigation away fires both too. In CI (item d): the record written as the page closes is read by a launch at the start URL, which goes to the saved page with its note, its scroll and its background tab. Not automatable: hidden on minimise (Xvfb has no window manager, so a minimised window stays "visible") and on a phone switching apps; both in the checklist.                                                                                                                                                                                                                                                                                                    |
| launch_handler             | **Measured; Da1** | `navigate-existing`: the open window loads the launch URL (a full load, `history.length` 2), `launchQueue` gets it. `focus-existing`: the window stays on its page, `launchQueue` gets the URL. None: a new window (which hands off under (b)). `launchQueue` also fires on the first launch with the start URL.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| (e) views in one app       | **Go, as e3**     | A page split into a server loader (the first paint; an endpoint later) and a client view whose route is shell state. Parallel routes (e1) and raw RSC payloads (e2) ruled out; a Server Function returning JSX is the fallback. See "Item (e)" below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

**The fallback in the plan** ("tabs keep their own stacks and the browser's
back only leaves the page") is not needed.

### Item (e): views in one app

**The question** (D11, D12, D14): can one App Router app show N routes at
once as views, each moving on its own, able to talk to each other and to
render another view's unsaved state; and, since D14, can a page be
server-rendered on first load and then opened in another view from an
endpoint. Three ways were tried, in the order asked, with no Next
internals.

**What was built** (all test-only, 404 without `TEST_MODE`; the server
functions refuse without it, checked in `test/shellSpike.test.ts`):

- **e1, parallel routes:** `src/app/test-views/` — a layout with
  `{children, side}`, `default.tsx` for both, `m/[name]` in the main slot
  and `@side/s/[name]` in the side slot (`SlotProbe.tsx`: a note, the
  slot's `usePathname`, links into both slots).
- **e2, a route's server render on demand:** `GET /test-shell/b` with the
  `RSC: 1` header (the raw payload), and a React Server Function that
  returns JSX (`viewActions.tsx`: `renderSpikeView`, and `renderRecipeView`
  for the real recipe page), a public API.
- **e3, a loader plus a client view:** `/test-shell/views`
  (`ViewsSpike.tsx`): N views, each a `ViewContext` with its own route;
  `ViewLink` moves only its view; the focused view's route mirrored with
  `history.replaceState`; data from a server function loader
  (`loadSpikeView`) or rendered by one (a mixed view); a shared store for
  drafts and a "basket" (the bus); "Add a view".
- **D14 on the real recipe page:** `/test-shell/recipe?slug=<slug>`
  (`RecipeViewsSpike.tsx`): the page's own `RecipeView`, server-rendered
  as the first view; then the same recipe opened in a second view from a
  server function, and from the existing JSON endpoint
  (`GET /api/recipe/<slug>`) into a client view; and a draft (the record
  with an edited name) held in memory, rendered by the client view as you
  type and by the server function by sending it.

**Results** (CI, `shell-spike.spec.ts`, "70a (e)" blocks; times from a
production build on CI's runner, the server on loopback):

| Way                                    | Verdict                                          | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| -------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **e1** parallel routes                 | **Works for two fixed panes; no-go for N views** | A soft navigation from the main slot to `/test-views/s/x` kept the main slot mounted, its note intact (Next keeps an unmatched slot's last page on soft navigation). But the main slot's `usePathname()` then read `/test-views/s/x`: slots share one URL, so pages reading the URL see the other pane's. A reload rendered `main-default`: a hard load matches each slot to the one URL and every slot it doesn't match falls to `default.tsx`, so a reload keeps only one pane. Existing pages don't mount in a slot without moving: a slot is a folder (`@side`) with its own copy of the route tree, so every page a pane can show needs a second route under the slot, and N views need N slot folders fixed at build time. Presets with three or four panes mean a slot per position and every page under each. Views talking and rendering a draft: only through client state above the slots (the layout), as e3 does anyway. |
| **e2** raw RSC payload                 | **No-go**                                        | `GET /test-shell/b` with `RSC: 1` answered 200, `text/x-component`, a Flight stream (`0:…` rows) of the **whole route tree** with Next's router state. Rendering it in a view needs Next's internal Flight client and router-tree handling (`next/dist/client/components/router-reducer/*`, not a public API).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| **e2** a Server Function returning JSX | **Works; a fallback for a later view**           | `renderRecipeView(slug)` returned the real `RecipeView` (an async server component with images, grams and nutrition) into a second view in **27 ms**, with its client parts live. It can't see unsaved client state: a draft renders only by sending it (**32 ms** a round trip, every change). Not cacheable by the service worker (a POST), so no offline view.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| **e3** loader + client view            | **Go: the recommendation**                       | Four views (one added at run time) each rendered; a link in v2 moved v2 alone and v1 kept its note; v3's server-rendered content moved v3 alone; the address bar followed the focused view; v1's unsaved draft rendered live in v2 and "send" added to v2's basket without either view moving. Scales to N: a view is data in the shell's state, not a folder. A reload is the one page at the mirrored URL until 70c's record brings the rest back.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| **D14 on the recipe page**             | **Go, with the challenges below**                | First paint of the server-rendered page: response end **20 ms**, first contentful paint **132 ms**, hydrated **229 ms**. Then the same recipe in a second view: from the server function **27 ms**, from `GET /api/recipe/<slug>` into a client view **31 ms** (a stand-in view; `RecipeView` itself can't render on the client, challenge 1). A draft in memory rendered by the client view on each keystroke, no request. Duplicate ids with two copies: `appears-in-heading` (challenge 3). Console during all this: no React or Next warnings or errors. Rerun on 16.5.3: first paint 60 ms, hydrated 103 ms, server function 30 ms, JSON 33 ms, a draft sent to the server 47 ms.                                                                                                                                                                                                                                                |

**Ranking under D14** (server render first, then endpoints): **e3** is the
model: the page's loader renders the first paint on the server and answers
the view's endpoint later, and the client view renders from that data,
from a draft, or from what another view sent. **e2's Server Function** is a
fallback for a view whose page is still a server component (render it on
demand until its split is done), at the cost of a round trip per change
and no offline copy, and its calls queue behind every write (actions
run one at a time per client, below). **e1** is out: a fixed slot per pane, a copy of each
page's route per slot, panes that read each other's URL, and a reload that
keeps one. It does not serve the first render better either: the first
paint is the page as it is today in all three. **e2's raw payload** is out:
Next internals.

### Server actions from a view (settled: not an obstacle)

Roger, 2026-12-19: "surely we can just minimally tweak the function to be
able to be called in JS without a submission, I believe we've done it
before. Take full advantage of the built-in Server Actions helpers Next
provides, and read the latest documentation to keep up because they can
change easily."

**The house pattern already does it.** The recipe page's Group picker
calls `addRecipeToGroup(group, recipe)` (`editor/controller/actions/groups.ts`,
a `"use server"` file) with plain arguments from a click and awaits an
`{ok} | {error}` answer (`common/components/GroupPicker/index.tsx`, `pick`);
"Add to list" calls `addToShoppingList(list, input)` the same way
(`ShoppingPage/AddToShopping.tsx`). Each action checks the session itself
(`authenticateUser`), validates its arguments and returns only what the
UI shows. A view does the same: it imports the action and calls it.

**Proved in 70a.** The recipe views probe calls `addRecipeToGroup` from a
view, no form, as the picker does; on `ok` it announces `{kind: "group",
slug}` on the bus, and the plan view, rendered from `GET /api/group/<slug>`,
refetches. **Measured** (CI, 16.5.3): the action answered in 65 ms, the plan
grew by one, the plan view refetched once more and the unsaved draft kept its
value. **The window's own route was rendered again** by the action (its server
stamp changed). With a view's route mirrored to the URL, that render is of the
mirrored page, so expect it to act as `router.refresh()` does in "Router
traps": the shell must be held in a layout.

**What the docs say** (read 2026-12-19; nextjs.org serves the latest docs,
16.5, and keeps no per-minor copy, so each behaviour below was checked
against the installed 16.4.6 too: `next/cache` exports `refresh`,
`updateTag`, `revalidateTag` and `revalidatePath`, and the client's action
queue is in `app-router-instance.js`):

- _Calling from JS._ "invoke it from a form, or from an event handler or
  `useEffect` wrapped in `startTransition`"; event handlers may await it
  directly ([Mutating data](https://nextjs.org/docs/app/getting-started/mutating-data),
  updated 2026-10-14; [Server Actions](https://nextjs.org/docs/app/guides/server-actions),
  2026-11-11). `useActionState` gives a pending flag and works with
  `startTransition(action)` outside a form; `<form action>` keeps
  progressive enhancement ("forms … will be submitted even if JavaScript
  hasn't loaded yet"), which a view, living in the loaded shell, doesn't
  need.
- _One at a time._ "Next.js dispatches Server Actions one at a time per
  client … do not rely on `Promise.all`"; for reads, "use a Route Handler
  for non-mutation requests" (Server Actions guide). **So views read
  through endpoints (Route Handlers) and write through actions**, which is
  D14 exactly. It also demotes e2's Server Function as a way to fill a
  view: its reads would queue behind every write.
- _What an action's response re-renders._ `updateTag`, `revalidatePath`,
  `refresh()`, an expiring `revalidateTag`, a cookie change or `redirect`
  make the response carry "a newly rendered RSC Payload for the **current
  route**", committed in the same round trip; "Client state is preserved
  for re-rendered components" (Server Actions guide; Mutating data).
  `revalidateTag(tag, "max")` marks stale and skips the re-render. The
  current route is the window's (the first view), never another view, so
  other views refresh by the bus, and an action used only from views can
  use `revalidateTag(tag, "max")` or `updateTag` for the server cache and
  skip `revalidatePath`, which "currently … causes all previously visited
  pages to refresh when navigated to again"
  ([revalidatePath](https://nextjs.org/docs/app/api-reference/functions/revalidatePath),
  2026-12-15). `updateTag` and `refresh` work only in Server Actions
  ([updateTag](https://nextjs.org/docs/app/api-reference/functions/updateTag),
  2026-11-11; [refresh](https://nextjs.org/docs/app/api-reference/functions/refresh),
  2026-11-07); a Route Handler uses `revalidateTag`.
- _Redirect._ "Calls `redirect`. The response navigates the router and
  streams the destination's RSC Payload": called from an event handler,
  it still moves the **window**. The engine's create and update actions
  end in `redirect` (`packages/cms/content/genericActions.ts:167`,
  `handleContentSuccess`). **The minimal tweak:** split each into a
  plain-arguments core that saves and returns `{slug, previousSlug}`, and
  the form-data wrapper the edit form's `useActionState` already uses,
  which calls the core and then redirects. A view calls the core and moves
  itself. About ten actions (recipes, groups, terms, featured); the tag
  and group actions that redirect too (`tagTerms.ts`, `groups.ts`) the
  same way.
- _Security_ ([Data security](https://nextjs.org/docs/app/guides/data-security),
  2026-11-11; Server Actions guide): every action is a public POST
  endpoint; "verify authentication and authorization inside each one",
  validate arguments, return only what the UI needs. The framework adds
  encrypted, rotating action ids and dead-code elimination, closure
  encryption, the `Origin` vs `Host` check (with
  `experimental.serverActions.allowedOrigins` for proxies; the editor
  sets only `bodySizeLimit`, `next.config.ts`), and a 1 MB body limit (the
  editor's is 100 MB for phone photos). A new build's ids make an old
  page's calls fail ("Failed to find Server Action"): a kiosk left open
  across a deploy must catch that and reload at an idle moment (70h).
- _`after()`_ ([after](https://nextjs.org/docs/app/api-reference/functions/after),
  2026-12-01) works in Server Functions and Route Handlers: work after
  the response (a reindex nudge, a push), best-effort, not retried.

### Next.js version (16.4.6 at the survey; 16.5.3 since the upgrades)

Checked 2026-12-19 against the 16.5.0–16.5.3 release notes, for item (e):

- **Nothing in 16.5 renders a route's server content outside the current
  URL.** Parallel routes and interception are unchanged in kind (16.5.0
  "Resolve parallel route params from the URL when predicting routes");
  the shell's views stay e3 either way.
- **`<Activity>`** is React's (19.3.1 here; exported), so the shell can
  keep a hidden tab or view mounted with `<Activity mode="hidden">` today,
  with no Next change (D1's "kept mounted" option). Next's own use of it,
  keeping recently visited routes hidden on navigation, comes with
  `cacheComponents` ([cacheComponents](https://nextjs.org/docs/app/api-reference/config/next-config-js/cacheComponents),
  2026-10-12), which this editor doesn't enable; it is per route, not per
  view, so it doesn't replace the shell's.
- **`refresh()`, `updateTag`, `revalidateTag(tag, profile)`** are in
  16.4.6 already. 16.5.0 adds `router.experimental_prepare()` and
  `<Link prefetch="navigation">`, and fixes "cache revalidation queued
  during streaming"; nothing the views need.
- **16.5.2 is a security release** (2026-12-15): among others "Platform
  credential disclosure via Server Action redirect chains",
  "Unsafe distDir exposes … Server Action encryption keys", a denial of
  service in streaming Route Handlers' HEAD handling and two in image
  optimisation. There is no 16.4.7. **Done:** #91 moved the
  editor to 16.5.3, for those fixes, not for RSC features.

### The cost survey: what reads the URL or the router, per page

Method: for each page, every file it imports (followed through the
workspace's own packages, not `node_modules`), counted for
`useSearchParams`, `usePathname`, `useParams`, `useRouter`, `redirect` /
`notFound`, `window.location`, `history.*` and `<Link>`. 131 files across
the editor read one of them. Most are only `<Link>` (`List/shared.tsx` is
in 23 pages, Markdown in 16); a link inside a view needs the view's
navigate, which one `ViewLink` wrapper gives every one of them at once
(70a's probe did exactly this). The work is in the rest, named per page.

Size: **S** a day or less, **M** two or three days, **L** a week, for the
page's split into loader + client view with its URL state moved into the
view.

| Page                                                                                   | Files (links only) | Beyond `<Link>`: what reads the URL or router                                                                                                                                                                                       | Size   | Loader / view split today                                                                                                                                                        | Endpoint today                                                                                                                                                              |
| -------------------------------------------------------------------------------------- | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/recipe/[slug]`                                                                       | 14 (6)             | `Choices` (`window.location` 5, `history` 4: the picks in the URL); `FocusView`, the cook view (location 2, history 2); `Multiplier/Provider` (`useSearchParams`: `?scale`); `AddToShopping` (`router.refresh` ×2); page `notFound` | M      | **Partly.** The page reads, then `RecipeView` (an async server component) works out image props, grams and the nutrition panel on the server and hands them to client providers. | **Partly.** `GET /api/recipe/<slug>` is the raw record: no image props, grams or nutrition panel; `…/groups` exists.                                                        |
| cook view                                                                              | (in the recipe)    | `FocusView`: its open state and step in the URL and `history`; sessionStorage `cook-view:<slug>`                                                                                                                                    | S      | Client already, fed by the recipe page.                                                                                                                                          | As the recipe.                                                                                                                                                              |
| `/recipe/[slug]/edit`                                                                  | 8 (3)              | `useActionState` form; the save's `redirect` (engine, `genericActions.ts:167`); `FillFromSource` (`history` 4); `Choices`, `Multiplier`                                                                                             | M      | **Yes:** the page loads, a client form renders.                                                                                                                                  | **Partly.** `GET /api/recipe/<slug>` gives the record; the form's extras (tag terms, group choices, lists) have endpoints (`/api/tags`, `…/groups`, `/api/shopping/lists`). |
| `/new-recipe`                                                                          | 14 (9)             | form (`history` 2); `LinkBatchStart` (`useRouter`); the create's `redirect`                                                                                                                                                         | S      | **Yes** (client form).                                                                                                                                                           | Writes: `POST /api/recipes`; nothing to read.                                                                                                                               |
| `/search`                                                                              | 9 (5)              | `useSearchURLSync` (the query is the URL), `searchSelectContext` (location 4, history 2), `askClient` (location 5)                                                                                                                  | M      | **Yes:** search runs in the browser over `/search/*` data.                                                                                                                       | **Yes:** `/search/all`, `/search/groups`, `/search/terms`, `/search/version`.                                                                                               |
| `/group/[slug]` (plans)                                                                | 16 (7)             | `planState` (location 2, history 2), `PlanRail` and `PlanList` (`useRouter` ×2 each), `AddToShopping`; page `notFound` ×2                                                                                                           | M      | **Partly:** server page, client plan modes.                                                                                                                                      | **Yes:** `GET /api/group/<slug>`; items `POST/DELETE`.                                                                                                                      |
| `/shopping`                                                                            | 8 (3)              | `index` (`useRouter`), `ListSwitcher` (`?list=` via `useRouter` ×2), `Tidy` (`history` 2)                                                                                                                                           | M      | **Partly:** server read, client list.                                                                                                                                            | **Yes:** `GET /api/shopping` (+ `lists`, `layers`, `rules`).                                                                                                                |
| `/make`                                                                                | 5 (3)              | `index` (`useSearchParams`, location 2, history 4)                                                                                                                                                                                  | S      | **Yes:** client (`useMakeable`).                                                                                                                                                 | **Yes:** `/api/inventory`, `/api/inventory/make`.                                                                                                                           |
| `/curator`                                                                             | 25 (16)            | `CuratorApp` (`useRouter`, location), `links.ts`, `RecentRuns` (`usePathname`, `useRouter`), `RunView`; page `redirect`                                                                                                             | M      | **Yes:** a client app.                                                                                                                                                           | **Yes:** `/api/agent/*`.                                                                                                                                                    |
| `/` (home)                                                                             | 29 (18)            | `HomeAsk`, `askClient`, `searchSelectContext`, the plan parts (`planState`, `PlanRail`, `PlanList`), `AddToShopping`, the header's ⌘K (`usePathname`, `useRouter`)                                                                  | M      | **No:** a server page composing many reads.                                                                                                                                      | **Partly:** `/api/featured`, `/api/groups`, `/api/holidays`; no one home read.                                                                                              |
| `/holidays/[slug]`                                                                     | 9 (6)              | `HolidayMenu` (`useSearchParams`, `usePathname`, `history` 2), `AliasRedirect` (`useRouter`), route `redirect` ×3                                                                                                                   | S      | Partly.                                                                                                                                                                          | **Yes:** `/api/holidays/<slug>`.                                                                                                                                            |
| `/tags/[tag]`                                                                          | 10 (7)             | `Board` (`useRouter`), `AliasRedirect`, route `redirect` ×3                                                                                                                                                                         | S      | Partly.                                                                                                                                                                          | **Partly:** `/api/taxonomies/tags/<slug>`; the board's subtree list is search data.                                                                                         |
| `/drinks`                                                                              | 8 (6)              | `MakePanel` (`useRouter`)                                                                                                                                                                                                           | S      | Partly.                                                                                                                                                                          | **Partly:** search data and `/api/inventory`.                                                                                                                               |
| `/featured-recipe/[slug]`                                                              | 23 (14)            | page `redirect` / `notFound` ×5; the recipe's and the plan's parts                                                                                                                                                                  | S      | As the recipe.                                                                                                                                                                   | `/api/featured/<slug>`.                                                                                                                                                     |
| `/groups`, `/recipes`, `/bookmarks`, `/jobs`, `/import/batch`, `/tags`, settings pages | 0–10, mostly links | small: `planState` and `AddToShopping` on `/groups`, `LinkBatchStart` on `/import/batch`                                                                                                                                            | S each | Mostly server lists.                                                                                                                                                             | **Yes** for groups, recipes, jobs, import-list; bookmarks are on the device.                                                                                                |

Shared pieces that carry most of the cost, done once: `Multiplier/Provider`
(10 pages), `Choices` (the recipe, edit and new), `planState` /
`PlanRail` / `PlanList` (home, groups, plans, featured), `AddToShopping`
(the bus), `askClient`, and `ViewLink`. The ⌘K palette is shell-level and
stays on the window's router. Server actions that `redirect` are listed in
"Challenges for Roger".

### Endpoints the views need

Reused as they are (session or token; `requireCurationContext` takes
either, so a view's fetch is signed in by its cookie):

- search: `/search/all`, `/search/groups`, `/search/terms`,
  `/search/ingredients`, and `GET /search/version` for freshness (67r);
- plans and groups: `GET /api/group/<slug>`, `/api/groups`, items
  `POST`/`DELETE` (the bus's add-to-plan);
- shopping: `GET /api/shopping` (read scope), `lists`, `layers`, `rules`,
  `refresh`; `POST /api/shopping` (the bus's add-to-list);
- pantry and Make: `/api/inventory`, `/api/inventory/make`;
- holidays: `/api/holidays`, `/api/holidays/<slug>`;
- the curator: `/api/agent/*`, `/api/agent/waiting` (65e);
- jobs: `/api/jobs`, `/api/jobs/live`;
- terms: `/api/taxonomies/tags/<slug>`, `/api/tags`.

Missing, to add in 70g (each a read beside the existing route, read scope):

- **A recipe view read:** `GET /api/recipe/<slug>/view` → what the page's
  loader gives `RecipeView`: the record, image props (`srcset`, sizes),
  the grams estimates, the nutrition panel, step uses and heads-up notes,
  appears-in groups; with a session, the shopping lists and group choices.
  The plain `GET /api/recipe/<slug>` keeps its shape (the featured picker
  reads it).
- **A draft's server-only parts:** `POST /api/recipe/view-parts` with a
  draft body → its nutrition panel and grams (the USDA seed stays on the
  server, 58b), for the live preview, debounced (see the challenges).
- **The home read:** `GET /api/home` → today's plan, the featured strip,
  holidays near, for a home view opened later (or the home view composes
  the three existing reads).
- **The cook view** needs nothing new: it is the recipe view's data plus
  its saved step (70c).
- **A plan view's times** need nothing new: `planTimes` runs in the plan's
  client parts (`CookList`, `RunSheet`) from the group read.

Auth and scope: views fetch with the session cookie, as the pages do; a
read token (the kiosk, 70h) gets read endpoints only, plus the new kiosk
scope for ticking the list and the plan. Offline: 69b keeps pages and
69c keeps saved recipes' pages and data, 69d queues shopping writes; the
view endpoints are `/api/*`, which the worker leaves to the network
today, so 70g adds the recipe view read to 69c's kept set (a saved
recipe's view must open offline in a pane, as its page does now).

### How it shapes 70b–70h

- **70b:** the handler as built (capture phase, `auxclick` for middle, ctrl
  or ⌘ behind, shift in front, `_blank` in front), on in the app window
  only (`isAppWindow`). The hand-off as built, with the explicit flag for
  "Open in new window" (D4a). `launch_handler: { client_mode:
"focus-existing" }` (Da1) and one `launchQueue` consumer: the start URL
  resumes, anything else opens a tab. The context menu's "Open link in new
  window" can't be cancelled: the hand-off covers it.
- **70c:** never store the shell's or a page's state in `history.state` or
  Navigation API state; keep it in the shell's store keyed by
  `navigation.currentEntry.key` and saved in the session record. The shell
  owns scroll (`history.scrollRestoration = "manual"`) and saves it on
  `navigate` events that leave an entry, **not on replace**: Next calls
  `replaceState` after every traverse, when the window still has the old
  page's scroll. What it saves is the last `scroll` event's position, not
  `scrollY` at the event: Next may have swapped the DOM before its
  `pushState`, and a shorter page clamps `scrollY` at once. Save on `visibilitychange` hidden and `pagehide`; on a
  phone hidden is the one to trust.
- **70e:** one browser history list per window, shared by its tabs. Each
  entry belongs to the tab that made it (by key). Switching tabs pushes an
  entry, so the browser's back (and Android's) returns to where you were,
  the previous tab included. A tab's own back and forward use
  `navigation.traverseTo(key)` while the entry is still in
  `navigation.entries()`, else push its URL. Tab keys can't be Ctrl+W or
  Ctrl+T (the checklist confirms which keys reach the page).
- **70f:** the modules have no Next or editor imports, so the export site
  can use them as they are.
- **70c, 70d, 70e** for views: the session record holds N views per
  window; the shell owns the timers (D5, and the kiosk's rail); 70d's draft
  store is shared and readable by other views from the start; a tab is a
  view. Details in "What 70g needs from 70b–70e".
- **70g:** views are one page's components, so they share the window's one
  single-instance lock and one history list; the focused view's route is
  the URL (item e). Pages split into loader + client view as each joins a
  preset, in the cost table's order of need.
- **70h:** kiosk mode on 70g's presets; see its section.

### Router traps (measured on 16.5.3)

The shell writes the URL itself (it mirrors the focused view's route), and
Next's router then acts on that URL. Both issues are open upstream.

| Case                                                                   | Shell inside the page (`/test-shell/views`)                                                                       | Shell in a layout above the routes (`/test-held`)                                                            |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Mirror a view's route, then `router.refresh()` (vercel/next.js#103384) | **Reproduced:** Next renders the mirrored page in place of the views; the views and their state are gone.         | Views, routes and a typed note all kept; only `children` changes.                                            |
| `pushState`, `router.refresh()`, then Back (vercel/next.js#103461)     | **Reproduced:** the refresh replaces the views, and after Back the URL is right but the views don't return (8 s). | Views kept throughout. `children` still **doesn't follow Back**: Next goes on showing the pushed page there. |

**So the shell lives in a layout above every route it mirrors** (70b on), and
once loaded it never shows a view from `children`, which can be the wrong page
after a Back: the page gives the shell its first paint and loader data, and
the shell renders the views from its own state. The spec asserts that the
held views are kept, and logs the rest.

An earlier run on 16.4.6 logged #103384 as "views kept". That was the probe's
fault: it mirrored `/test-shell/d`, which has no page, so a 404 in place of the
views was missed.

### Hidden views (measured on 16.5.3)

Five copies of the recipe page under `<Activity mode="hidden">` cost about
150–230 KB of heap and 47 DOM nodes each (two CI runs; the test recipe is
small, so a real one costs more). Memory is no reason to unmount a handful.

- **D1 stays as decided:** only the active tab runs. A hidden `<Activity>`
  keeps state and has its effects cleaned up, so 70e may keep the few most
  recent tabs mounted that way, and remember the rest.
- **The kiosk** (70h) unmounts views that have been idle for hours, for
  freshness and slow leaks rather than for this cost.
- An embedded video keeps playing when hidden (react.dev, Activity caveats):
  the recipe view pauses it in a layout-effect cleanup.

### Manual checklist (about 2 minutes, for Roger)

These are things no automated run can show: a real window manager, a real
phone, and the keys the browser keeps. Run them in the **installed editor as
it is today**. Nothing in this PR changes it. They check the facts 70b–70e
rest on. Note anything that differs from "Expected".

**Linux desktop, the installed editor (Chromium):**

1. Middle-click a recipe card. _Expected:_ a second app window opens. This
   is today's bug; 70b stops it. Close that window.
2. Right-click a recipe link. _Expected:_ the menu offers "Open link in new
   window" (and perhaps "Open in Chromium"). 70b can't remove it, so a
   second window from here must hand off. Note the exact entries.
3. With the app open, open it again from the launcher icon. _Expected:_
   a second app window. 70b's `focus-existing` turns this into the first
   window coming to the front. Note whether the first window, the second,
   or neither is in front.
4. In the app window, press Alt+1, then Alt+W. _Expected:_ nothing
   happens. If something does (a menu, a tab switch), note it: those are
   70e's planned tab keys. Then press Ctrl+T. _Expected:_ a normal Chromium
   browser window or tab opens, confirming Ctrl+T can't be the app's.
5. Minimise the app window for a few seconds and restore it. _Expected:_
   the same page, unchanged. Today this proves nothing is lost on minimise;
   in 70c it is when the session saves.

**Android phone, the installed editor (Chrome):**

6. Open a recipe, scroll halfway, switch to another app for 30 seconds,
   and come back. _Expected:_ the same recipe at the same scroll (the page
   stayed alive).
7. With the recipe open, long-press the icon and pick **Shopping list**.
   _Expected:_ the same app task, now on `/shopping`. Press Back once and
   note whether it returns to the recipe or closes the app.
8. Share a link from Chrome to the editor while it is open. _Expected:_
   the import opens in the same app task. Press Back and note where it
   goes.
9. Swipe the editor away in Recents, then open it from its icon.
   _Expected (today):_ it starts at the home page. 70c changes this to
   resume the recipe.
10. On the home page (the first page), press Back. _Expected:_ the app
    closes. A page can't stop this.

**Android results (Roger, 2026-12-21):** steps 6–10 as expected. For the
open question in 7 and 8: **after entering through a share or an icon, Back
consistently closes the app**; it doesn't return to the page that was open.

What it means for the build:

- On Android the browser's history can't be relied on to lead back to what was
  open before a share or a shortcut. The page before it has to come from the
  session record (70c), with the shared page or shortcut opened as a new tab on
  top (D2), and be reachable from the Tabs sheet (70e).
- Back straight after such an entry will probably still close the app:
  Chromium skips history entries a page adds without a tap. So 70c must have
  saved the session by then, and the next open from the icon resumes it.
  70b/70c check this on the phone.

**Linux results (Roger, 2026-12-21, under Sway, a tiling window manager):**

| Step                 | Seen                                                                                   | For the build                                                                                                                                                                                                                                                                                                      |
| -------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1 middle-click       | As expected: a second app window.                                                      | 70b stops it.                                                                                                                                                                                                                                                                                                      |
| 2 right-click a link | Three entries: a new Chromium tab, a new incognito window, a new Recipe Editor window. | Only the last opens an app window, so only it hands off (D4). A Chromium tab is an ordinary browser tab: 70b must check `isAppWindow` before it claims or hands off, or that tab would send its page to the app and close (D3: nothing changes in a browser tab).                                                  |
| 3 launch again       | A second, new window, in front. "That might be Sway."                                  | It is what an app with no `launch_handler` does (measured in 70a); `focus-existing` replaces it. Whether Sway then brings the first window forward is **not known**: `focus_on_window_activation` is unset there, and its default, `urgent`, marks a window instead of focusing it. 70b checks it on this desktop. |
| 4 keys               | Alt+1 and Alt+W: nothing. Ctrl+T: a new, empty browser tab.                            | Alt+1…9 and Alt+W are free for 70e; Ctrl+T can't be the app's.                                                                                                                                                                                                                                                     |
| 5 minimise           | As expected: unchanged.                                                                |                                                                                                                                                                                                                                                                                                                    |

### Traps

- **`--app=<url>` is not an installed app** for link behaviour: its
  modified clicks open a normal browser window. Use an installed app (CDP
  `PWA.install` over the pipe, in a throwaway profile) to see Roger's bug.
- **`PWA.*` over `--remote-debugging-port` answers "wasn't found".**
  Playwright's `launchPersistentContext` (a pipe) is a trusted client and
  gets them. An app installed by CDP opens in a browser tab until
  `PWA.changeAppUserSettings({ displayMode: "standalone" })`.
- **Installing writes desktop files.** On Linux, Chromium writes `.desktop`
  files under `$XDG_DATA_HOME/applications`; point `HOME` and `XDG_*` at a
  temporary directory for any probe, never the real profile.
- **Every `history.replaceState` wipes the Navigation API entry state**, and
  Next calls it on every replace and traverse. Use the key, never
  `updateCurrentEntry`, for anything that must last.
- **React remounts a dynamic page on every navigation;** the shell must
  install once per document (module state), never per mount, and the Web
  Lock it holds must be releasable (React's dev remount would otherwise
  leave a held lock behind).
- **A page Playwright opens itself can't close itself.** `context.newPage()`
  then `goto` leaves two history entries (`about:blank`, then the page), so
  `window.close()` is refused. The spec opens the second window with
  `window.open(url, "_blank", "noopener")`, one entry, as a click does.
- **Playwright scrolls a click's target into view.** A scroll-per-entry check
  whose links sit at the top of the page measures 0; the spike's controls
  are a fixed panel for that reason.
- **Under Xvfb a minimised window stays `visible`:** there is no window
  manager. Hidden-on-minimise is a manual check.

### Gates

All in CI on PR #87 (the heavy slot was busy):

- Vitest: `test/shellSpike.test.ts` (11 since item e: only the gated
  routes import the spike, the views layout is gated, the server functions
  refuse), and the 68r deploy scan.
- The editor typecheck; the export's PWA suite.
- Playwright: `shell-spike.spec.ts` 6/6 with no retry, in the whole suite
  (4 shards, 1,217 passed, `b191d9ed`).
- The first CI run failed (b) and the scroll checks of (c) and (d). Both
  causes were in the test, not the shell; they are in the traps.
- Rerun on Next 16.5.3 (`0faeedb2`, 2026-12-21): the unit tests, the
  typecheck, the export's PWA suite and all four Playwright shards passed,
  every `shell-spike.spec.ts` test with them, the action, the router traps,
  the held shell and hidden views included.

The installed-app probe ran locally as described above on 2026-12-19.

## 70b — One window

### What was built

`editor/src/pwa/shell/`, framework-free (`capture.ts`, `instance.ts` and
`navigationApi.ts` moved there from the spike, which now imports them):

- `shell.ts`: one shell per document, running only in the installed app's
  window. In a browser tab it takes no lock and acts on nothing.
- `pages.ts`: the window's open pages, pure. An entry of the browser's
  history belongs to the page that made it, by key, so Back past a switch
  returns to the page that was there.
- `launch.ts`: the `launchQueue` consumer, and which launches are only the
  document's own.
- `shellInstance.ts` gives it this app's rules; `AppShell.tsx`, in the root
  layout, gives it Next's router and draws **Open pages**.
- The manifest has `launch_handler: { client_mode: ["focus-existing",
"auto"] }`.
- ⌘K has **Open in new window** in the app window on a desktop, through a
  registry (`CommandPalette/actionSlot.ts`), so the export has none.

### Decisions

- **Db1: an "Open pages" list until 70e.** 70b opens pages behind the live
  one, and the tab strip comes later, so a button at the bottom left lists
  them (only when there is more than one), with Close and Open in new window
  on each row (D4a's "tab menu" for now). 70e replaces it.
- **Db2: a page that may hold unsaved work is never left on another's
  account.** The forms, imports, Settings, the curator (`heldPages.ts`) and
  any page with a kitchen timer going: a launch, a hand-off or a `_blank`
  link opens behind it, with a notice. Drafts (70d) can relax this.
- **Db3: only a window that has just opened hands off.** One with a record,
  with more than one history entry, or that was a browser tab a moment ago
  keeps its page.
- **Db4: the list is `sessionStorage`'s**, per window, and dropped on
  sign-out or when another person signs in (D8). It lasts through a reload,
  not a close: resuming is 70c's.
- An address already open is that page, not a second one. A launch or
  hand-off to the start URL from outside opens nothing (D2).

### Results: the real installed app

Chromium 159, a throwaway profile, `next dev` on fixture content, inside a
private headless Sway (its own `XDG_RUNTIME_DIR` and `HOME`), 2026-12-22.

| What                                             | Result                                                                                                                                                                                                                                                     |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Middle-click, shift-click                        | No new window; behind, and in front.                                                                                                                                                                                                                       |
| A window that opens anyway (`_blank`, no opener) | Its page opens in the first window; it closes itself about 1 to 2.5 s after the click, the dev server's page load included.                                                                                                                                |
| Open in new window                               | A second app window (`standalone`), which stays, with its own list.                                                                                                                                                                                        |
| The icon again, from another process             | No new window; the page stays.                                                                                                                                                                                                                             |
| A shortcut's address, from another process       | No new window; it opens beside the others.                                                                                                                                                                                                                 |
| Reload after a shortcut                          | The same list; the shortcut is not opened twice.                                                                                                                                                                                                           |
| **Does Sway bring the window forward?**          | **No.** From another workspace the window is marked urgent and the workspace doesn't change. `focus_on_window_activation focus` made no difference in this test, but a headless Sway has no keyboard or mouse, so that isn't settled for the real desktop. |

### Traps

- **`stopPropagation` doesn't stop another listener on the same target.** Two
  capture listeners on `window` both run, in the order they were added.
- **A switch may become a full page load** (Next does it when the build
  changed), so the page it was going to is in the record too.
- **`window.open` copies `sessionStorage`** to the new window when it keeps
  its opener. The record names its window, so a copy is not taken for its own.
- **An app window tiled below `md` has the phone's masthead**, which matters
  to a probe under a tiling window manager.
- **`next dev` writes `editor/AGENTS.md`** (Next 16.5's upgrade reminders).
  Never commit it.

### To check by hand, once deployed

1. In the app, middle-click a recipe: no window; Open pages (2).
2. Right-click a link, Open link in new window: it closes itself and its page
   shows in the first window.
3. Launch the app again from rofi: no second window. Does it come forward, or
   is it only marked urgent?
4. ⌘K (Ctrl+K), Open in new window: a second window that stays.
5. On the phone, share a link while a recipe is open: the import opens.

**Checked (Roger, 2026-12-22, workstation, after the deploy):** all five as
expected. The icon with the app open on another workspace opens no window and
doesn't bring its workspace forward: that is Sway's, and Roger's launcher
already lists open windows, so no helper (declined; don't offer it again).

## 70c — Resume

### What was built

In `editor/src/pwa/shell/`, framework-free:

- `pages.ts`: every history entry has a **place**, its scroll and what the
  page kept. A page left behind takes its place with it, and a switch or a
  resume gives it back.
- `session.ts`: the saved session, `recipe-shell:session:v1` in
  `localStorage`: `{owner, by, active, pages: [{id, url, title, place}],
wide}`. Saved as things change (at most every 300 ms), on hidden and on
  `pagehide`, so a power cut costs a moment.
- `scroll.ts`: holds a position while the page is still growing, until it has
  stood for 400 ms or the reader takes over.
- `shell.ts`: from the icon the start page is replaced by the page you were
  on. An address of its own (a shortcut, a share) opens in front of the saved
  pages. A script before first paint keeps the start page out of sight on
  the way, three seconds at most.

For the pages, in `common/`, which knows nothing of the shell:

- `context/PageKeeper.tsx`: `useKeptState(name, value, restore, {forMs})`.
  Without a shell (a browser tab) it does nothing.
- The cook view (open, step, ticks) and the recipe's scale, 12 hours (D5);
  the curator's ask, Build it panel and picks; the shopping walkthrough's
  card and answers, 12 hours; the search box, per page.
- **Kitchen timers are above the pages** in the editor (`KitchenTimers`):
  they run on across pages, in a tray on each that links back to the recipe,
  and come back with the session (now from the app's stored state:
  `app-state.md`).

### Decisions

- **Dc1: only the window with the app's lock writes the session.** Explicit
  windows keep their own pages while they live (D4a), and closing one leaves
  nothing. 70g's layouts add to this record; its pages are the views.
- **Dc2: the start page is never one of your pages** when it was only passed
  through, and Back doesn't return to it.
- **Dc3: what a page keeps goes with it across its own addresses**
  (`/curator` to `?run=`): it stays mounted. Two open pages at one path are
  told apart by mounting the page anew on a switch between them.
- **Dc4: timers in a browser tab outlive their page too**, but are not kept
  (since 2026-12-31 they are, everywhere: `app-state.md`, "Kitchen timers").
  A page with a timer no longer holds a launch back (Db2): leaving it loses
  nothing now. Forms and the curator still do, until 70d.
- **Dc5: a timer that ended or was paused over 12 hours ago is dropped;** one
  that ended while the app was closed says Done as it opens.
- **Dc6: a guest's session is kept too.** Signing in keeps it, signing out
  clears it in every window (a `storage` event tells the others), and another
  person's is never shown (D8). A sign-in that only **ran out** is not a
  sign-out: the saved session waits, unwritten, for the same person.
- **Dc7: without the Navigation API** (an older Safari or Firefox) a page has
  one place, not one per entry, and Back's scroll stays the browser's.
- The version is in the key, so an older build never overwrites a newer
  record.

### Results: the real installed app

Chromium 159, a throwaway profile in a private headless Sway, `next dev`,
2026-12-22. The window was closed by the window manager each time.

| What                               | Result                                                                                 |
| ---------------------------------- | -------------------------------------------------------------------------------------- |
| The icon, a recipe scrolled to 300 | The recipe at 300, the other pages in the list, one history entry; about 1.7 s in all. |
| The icon, the cook view at step 2  | The cook view, step 2.                                                                 |
| A shortcut                         | Its page in front, the saved ones behind.                                              |

### After it: what Back closes, and the ticks (2026-12-24)

- **Android's Back closes what is open first**: the cook view, dialogs,
  sheets, menus and selects, the newest first, then it goes back. It is the
  browser's own close request (`CloseWatcher`, `useCloseOnBack` in the
  component library), so it makes no history entry and the shell's tabs and
  their back and forward never see it. Suggestions under a search field are
  left out. Safari and Firefox have no such request: Back leaves, as before.
  A new overlay outside `components/ui/` calls the hook itself.
- **The page's ticks and the cook view's are one set**, kept as the scale is
  (`app-state.md`), in a browser tab too. Ticking steps on the page moves the
  cook view to the first one not done.

### Traps

- **A page can't tell its own first state from a change** unless it is told:
  `useKeptState` never writes the state a page starts with, or it would
  overwrite what it is about to restore. State an address sets on mount
  (`?scale=`) must be left out of the kept value for the same reason.
- **Next keeps a page mounted across its search params**, and gives it the new
  ones in the same commit as the `pushState`, or after a traverse's
  `currententrychange`. A switch between two pages at one path would let the
  first write its state into the second's place, so what is mounted can't
  write from the moment the entry moves until the page is mounted anew.
- **Next scrolls a pushed page to its top as the page mounts**, so the scroll
  is put back in a layout effect rendered after the page, then held.
- **A push notification for a timer asks the window in front**, whatever page
  it shows, now that the timer isn't the page's.
- **The worker's offline page is one copy for everyone**: it can't say who is
  signed in, so the shell takes the session it had.

## 70d — Drafts

### What was built

What is typed in a form is written to the app's stored state (`app-state.md`,
"Drafts") as it is typed, and is there when the form is opened again: after
leaving the page, a tab switch, a reload, or the app closed.

- **The forms:** a recipe's edit, copy and new; a plan's and group's edit and
  new; terms, featured recipes, pages and menus. A recipe's marks (what a
  model wrote and nobody has approved, what a page's groups added, Get ready
  to cook, grams) are in its draft, so Save still asks about them.
- **The bar** (`DraftBar.tsx`): "Restored unsaved changes from 10:42" with
  Discard, and Undo after it. A new item's has **Start a new one**, and lists
  the others that wait, each with Open.
- **A recipe or plan that changed since:** the panel of `ChangedSinceOpened`
  says what each side changed, and Keep both joins them. The form shows
  what was typed, and Save is refused until one is chosen. Terms, pages,
  featured recipes and menus show the newer version, with Use mine and
  Discard.
- **The tab switch asks nothing** where a draft is kept (De5): `shell/work.ts`
  reads `data-draft-kept`. A picked file, or a device with no room, still
  asks (`data-holds-work`).
- `packages/cms/forms/readFormFields.ts` reads a plain form's fields; the
  recipe form's are TanStack Form's values (`recipeDraft.ts`).

### Decisions

- **Dd1: nothing is written until the person does something**, and typing
  taken back takes the draft away. Opening a form to look leaves none.
- **Dd2: every open form has a draft of its own.** Opening the form again
  takes over the newest; the window that had it notices at its next change
  and goes on under a new id. Neither writes over the other, and the older
  one is listed.
- **Dd3: Cancel on an edit form keeps the draft.** It is a link away from the
  page like any other; Discard is what throws away.
- **Dd4: files aren't kept**, only their names, so the bar says which to pick
  again. `localStorage` has room for words.
- **Dd5: only a save that went through ends a draft.** One that is refused,
  or that never reached the server, leaves it.
- **Dd6: an import fills a new recipe over what was typed**, and what was
  typed waits as another draft. A form an import opened (`?import=`, a job,
  a batch) only offers the older ones.
- **Dd7: one person's.** Drafts are read and written only while the person
  signed in is known. Sign-out clears them (D8); a sign-in that ran out
  leaves them for the same person (Dc6).

### Left out

- "Edit with AI" and roundup fields that aren't the form's own, and Settings.
- Photos in IndexedDB.
- A list of every draft in one place.

### Traps

- **The markdown editor reads its value once.** Filling a form again mounts
  its fields anew.
- **A server action's redirect reaches the page as a thrown error**
  (`NEXT_REDIRECT;` in its `digest`): that is a save that went through
  (`savesDraft`).
- **A pending write must not land after sign-out**: the keeper asks who is
  signed in at each write, not once.
- **A rename moves the item**: an edit form also looks under the recipe's
  former slugs.
- **A form is left after the address has changed**, so what it writes last
  goes by the address it opened at (`useDraftMemory`).
- Seen on the way, and left to 70e: a tab whose page was loaded whole is
  called by its address ("/new-recipe") until the page's head changes. The
  shell reads the title when the router moves, and that was before it began.

### To check by hand, once deployed

1. Phone: type in a recipe's edit form, swipe the app away, open it from the
   icon: the form, the words, and the bar.
2. Phone: start a new recipe, go and look at another, come back.
3. Edit one recipe on the phone, leave it unsaved, change it on the desktop,
   open the edit form on the phone: both changes are shown.
4. Sign out and in: no draft.

## 70e — Tabs

### What was built

70b's pages are the tabs; they have a strip now, a sheet and a history each.

- `TabStrip.tsx`: under the masthead, from `sm` up, in the app's own window
  only. The live tab's back and forward, the tabs (a middle click closes
  one), **New tab**, and **All tabs**: the list with Open in new window, the
  tab closed last, and the app's other windows' tabs (D4a).
- `PhoneTabs.tsx`: below `sm`, a fifth button in `PhoneTabBar` with the
  count, and a sheet with the same list (D7). It is `AppLayout`'s
  `phoneTabs`, which the export doesn't pass.
- Alt+1 to Alt+8 a tab, Alt+9 the last, Alt+W closes the live one (free on
  Roger's desktop, 70a's checklist). Not on a Mac, where Option types.
- Ctrl+Tab the tab after, Ctrl+Shift+Tab the one before, in the strip's order
  and round at the ends (added 2026-12-30, Roger's ask), on a Mac too. Pressed
  again before the page has changed, it counts from the tab on its way.
  Chromium reserves no key in an installed app's window
  (`IsReservedCommandOrKey`); in a browser tab it keeps Ctrl+Tab, and the app
  has no tabs there. It is heard before the page's own keys, because a field
  that takes a suggestion on Tab would take one on Ctrl+Tab as well.
- In `shell/`, framework-free:
  - `pages.ts`: a tab has `back` and `forward`, each a list of steps with an
    address, a title, a place (70c's) and the browser's entries that show
    it. This replaces the `owners` and `places` maps.
  - `work.ts`: whether the page holds typing that leaving would drop.
  - `windows.ts`: what the app's other windows have open, over a
    BroadcastChannel. `keys.ts`: the keys.
- `pageTitle.ts`: the forms, the search and Settings have only the site's
  title, so tabs get a name from the address ("Edit onion soup").

### Decisions

- **De1: the strip is always there in the app's window**, with one tab too.
  Its room is kept from the first paint (`data-app-window`, `globals.css`),
  so the page never moves as the shell starts. `--header-height` is the
  masthead and the strip together, so all that pins under one pins under
  both; the masthead's own is `--masthead-height`. A window under 600 px
  high pins neither, as before.
- **De2: a tab's Back is not the browser's.** It goes to the tab's own page
  before, by `navigation.traverseTo` while the entry exists, else by a push
  of its address. The browser's Back (and Android's) still goes back past
  switches. A tab remembers 20 steps, and they come back with the session.
- **De3: closing the live tab shows the one after it, else before.** The
  closed tab's history entry becomes that one's, so Back isn't to it. The
  last tab can't be closed. The ten closed last can be reopened, with their
  place and history, until sign-out (D8).
- **De4: another window's tab opens here too.** A page can't bring a window
  forward, and moving the tab would take it from under whoever uses it.
- **De5: a switch asks before it drops typing** that no draft keeps: on
  the forms any typing or press in the form; elsewhere a text field that
  says something else than it did; or a page that says so
  (`data-holds-work`, a plan's reordered rows). What 70c keeps is marked
  `data-shell-kept`, and a search field never counts. It can't tell what
  a form has saved in place (Settings), so it may ask once too often. A page
  whose typing is a draft (70d) doesn't count. Db2 stands: what opens from
  outside still waits behind such a page.
- The per-window record is `v: 2`. An older one is dropped, and the saved
  session (`session:v1`, which only gained fields) brings the tabs back.

### Left out

- Dragging tabs into another order, and tabs kept mounted in the background
  (`<Activity>`, "Hidden views"): D1's remembered places are what is built.
- "Open in a new tab" on a link held down on a phone: 70i, below.

### Traps

- **An unlayered `display` beats Tailwind's `hidden`**, `print:hidden`
  included: the strip's rule is for `screen` only.
- **`scrollIntoView` on a tab scrolls the page too**, to a strip that isn't
  pinned; the strip scrolls its own row instead.
- **A step can have several history entries**: leaving a tab and coming back
  pushes a new one. The newest that still exists is the one to go to.

### To check by hand, once deployed

1. Desktop: the strip under the masthead; Alt+2, Alt+W, Ctrl+Tab.
2. Desktop: close the app with two tabs and open it from the icon: the same
   tabs, and each tab's own Back.
3. Phone: Tabs in the bottom bar; New tab; share a link while a recipe is
   open, then find the recipe in Tabs.
4. Phone: Android's Back after switching tabs goes to the tab you were on.

## 70f — The read-only site

### What was built

- **One shell, in `common/`.** The framework-free modules moved from
  `editor/src/pwa/shell/` to `common/shell/`, and the strip, the sheet, the
  list and the provider from `editor/src/pwa/` to
  `common/components/AppShell/`, with their CSS (`shell.css`, which both
  apps' `globals.css` import). Earlier sections name the old paths.
- `common/shell/appShell.ts`: the document's one shell. An app says what its
  shell is with `defineShell` in its `src/pwa/shellInstance.ts`, and its
  layout takes the components from `src/pwa/shell.ts`, which imports that
  first.
- **The export's layout** has the strip, the phone's Tabs button, the
  provider and the shell, as the editor's does, and its manifest has
  `launch_handler`. So the installed site has one window, tabs, its own back
  and forward per tab, Alt+1 to 9 and Alt+W, and opens where it was left:
  the cook view's step, the scale and the search too (70c).
- **Kitchen timers are above the pages there too**, in a browser tab as well
  (Dc4).

### Decisions

- **Df1: nobody's session.** Nobody signs in there, so the record's owner is
  always null and nothing clears it but the browser's site data.
- **Df2: no form pages.** `holdsWork` is always false there: a launch opens
  in front. A line typed on `/shopping`, or a new list's name, is still seen
  (`work.ts`), and leaving asks.
- **Df3: a page that sends the reader on is no step.** The export's page at a
  former slug does a `location.replace`; the new document has the old one's
  history key, so it takes the old address's place in the tab, whose Back
  would otherwise lead to it and straight on again.
- **Df4: the worker's offline page doesn't rename a tab** (the editor's
  neither): the tab keeps the name it had, not "Offline".
- No shortcuts on the icon: 66d left them out, and nothing here needs them.

### Traps

- **Import the components through the app's own `src/pwa/shell.ts`.** Straight
  from `common/` nothing has said what the shell is, and it stays null.
- **Offline, a switch is a full page load**: Next can't fetch the page's data
  and loads the page, which the worker answers. The record says where it was
  going, so the tab is right.

### To check by hand, once published

1. Phone: install the site, open two recipes with Tabs, close it in Recents,
   open it from its icon: the same tabs, the same place.
2. Phone, in aeroplane mode: the icon opens the last recipe.
3. Desktop: the strip, a middle click, Alt+2.

## 70j — Middle-button scrolling

Roger, 2026-12-24: "Can we recreate middle click scroll on the pwas? It's
missing in chrome and the flag makes an obnoxious warning." Going further than
Chrome, he named one thing: "better handling of using it on different
containers we know about".

### What was built

- `common/autoscroll/`, started by `ShellProvider` on both sites: press the middle
  button on open ground, move away, and what is under the press scrolls, faster
  the farther you go. Let go in place and it runs until a press, a key or the
  wheel; press, drag and let go, and it ends as you do.
- The feel is Chromium's: its still zone (15 px), its curve (`speed.ts`) and
  its hold or click rule, read from `autoscroll_controller.cc`.
- **Areas** (`areas.ts`). Each direction has its own: over a sideways row (the
  aisles, the timeline, the day grid, wide tables) left and right move the row
  while up and down move the page. An area is taken as the pointer sets off and
  kept until it turns. So the ingredients rail stops at its end, and setting off
  again moves the page; a list that loads more goes on. A dialog, a sheet or the
  cook view never moves the page behind it.
- **A link:** a click still opens its tab. Dragging off from one scrolls, since
  a page of cards is nearly all links.

### Decisions

- **Dj1.** Only in the app's own window (`data-app-window`), and not on Windows,
  where Chromium has it. That is by the platform's name, as no API says so. With
  the flag on, this one replaces the browser's: the press is cancelled.
- **Dj2.** Less motion (`prefers-reduced-motion`) lowers the top speed. It is
  still on: it moves only as the hand says, and the marker never animates.
- **Dj3.** A press in a text field, on a scrollbar, or one something else
  cancels (the tab strip) is left alone.

### Traps

- **A cancelled press leaves the caret in its field**, and Linux pastes the
  selection there as the button comes up. `paste` is refused from the press
  until 400 ms after the release.
- **The ending press must land on nothing.** The shell's link capture is on the
  window's capture phase too and may be first, so stopping the event isn't
  enough: the pane stays until the button is up.
- **`overflow-x: auto` makes `overflow-y` `auto` as well.** A row with room for
  a focus ring then "scrolls" 3 px up and down. Under 8 px is no area.
- Playwright's "Desktop Chrome" says it is Windows: the spec sets its own.

### To check by hand, once deployed

1. Desktop: middle click on a recipe page's margin, then move; on a card, a
   middle click (a tab) and a press and drag (a scroll).
2. Select some words, put the caret in a field, middle click beside it: nothing
   is pasted. Middle click in the field: it is.

## 70g — Views and layouts

> **Begun 2026-12-25**: a meal plan and a recipe side by side, in both apps
> ([side-by-side.md](side-by-side.md)). It is simpler than what follows: the page
> in front stays the router's, and the one beside it is an address on the tab's
> step, drawn from the library (72a) instead of an endpoint a page. The other
> presets, the view bus and the live edit preview are not built.
> The tabs can also be the window's title bar ([title-bar.md](title-bar.md)).

**The ask** (D4b, D11–D14). One app window shows N views at once. A view is
a page whose route is shell state; the shell lays views out, and only the
focused view's route is in the address bar. No iframe and no second copy of
the app: views are components of the one page, sharing one React tree, one
service worker, one sign-in and one single-instance lock.

### The view model

- **A view** is `{id, route, history (its own stack, 70a's `stack.ts`),
saved state by entry key, live | remembered}`. A tab (70e) is a view the
  layout shows one at a time; a pane is a view the layout shows beside
  others. One model serves both, so 70e builds it and 70g only adds
  layouts.
- **Routes in shell state, the focused one mirrored.** A link inside a view
  moves that view only. The shell mirrors the focused view's route with
  `history.replaceState(null, "", route)` (measured in 70a (e3): v2's link
  moved v2 only, and the URL followed focus), and a push for a step the
  browser's back should undo. Reload or resume opens the session record
  (70c), not just the URL, so every view comes back.
- **Live or remembered** (D1). The default stays "only the active tab
  runs": a background tab is unmounted and remembered. A view shown in a
  layout is live. Keeping a background tab mounted is allowed where it is
  cheap (a view already rendered with no timers or polling), with React's
  `<Activity mode="hidden">` (React 19.3 here): state kept, effects
  cleaned up while hidden.
- **Data** (D14, Roger: "Server render initially and then use endpoints
  for live changes since the shell should be loaded at that point"):
  - the first load of a URL is server-rendered as today: fast first paint,
    and a reload or resume of the focused view;
  - after that the shell is loaded, and every later view and every live
    change comes from endpoints: opening another view or preset, switching
    tabs, the live edit preview (the editor's unsaved draft rendered
    client-side), adding across views, content freshness;
  - each page splits into a **server loader** (used for the first render,
    and behind the page's endpoint) and a **client view** that renders from
    that data and takes its route from the view's context, not from
    `useSearchParams` or `usePathname`. The same loader output reaches a
    later view through the endpoint, so the first render and a later view
    show the same thing.
- **Views talking** (D13's Browse + build). A **view bus** in the shell:
  "Add to plan" or "Add to list" on a recipe card, or a drag, sends
  `{kind: "recipe", slug}` to the focused target of that kind (the open plan
  view, the open shopping view) without navigating. With no such view
  open, the action does what it does today. What exists:
  - `AddRecipeToShopping` (35d, 50d) calls the `addToShoppingList` server
    action, then `router.refresh()`; on the bus it posts to the open
    shopping view, which writes through the same action (or
    `POST /api/shopping`) and refetches its own data; no refresh of the
    whole page. Writes go through the actions, called from JS ("Server
    actions from a view"); reads through endpoints.
  - The recipe page's `GroupPicker` (#362) calls `addRecipeToGroup`; the
    plan view on the bus takes the slug and writes `group_add_item` through
    `POST /api/group/<slug>/items`.
  - 65j's select on `/search` (make or add to a group) is the multi-recipe
    form of the same message: `{kind: "recipes", slugs}`.
  - The bus is a small store in the shell (`useSyncExternalStore`), the
    same one the 70a (e3) probe used for "send to v2".
- **The live edit preview** (D13's Recipe + editor). The recipe view
  renders from the **draft store** instead of the saved recipe while a
  draft is open for it. The draft store is 70d's: **70d builds it shared
  from the start** — keyed by recipe slug (or a new-recipe id), readable by
  any view through a hook, written by the form (TanStack Form's values,
  debounced), with the model-made marks carried on the draft so the preview
  shows them marked until approved (every model-made change is marked and
  approved before Save). Measured in 70a (e): a client view renders a draft
  held in memory on every keystroke with no request; a server-rendered view
  can only show it by sending the draft to the server.

### Presets and layouts

Sizes are for a landscape tablet (about 1280×800 CSS px, 10–11") and a
desktop window (1440×900 and up). Below 900 px wide every preset falls back
to one view at a time, with the others as tabs (the phone, D7).

| Preset               | Views                                               | Tablet (1280×800)                                                                | Desktop (1440+)                               | Why each view earns its place                                                                                                                                            |
| -------------------- | --------------------------------------------------- | -------------------------------------------------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Cooking**          | cook view · timers · next up (or the shopping list) | cook 2/3; timers and next up stacked in 1/3                                      | cook 1/2; timers 1/4; next up or the list 1/4 | The step is the job; timers must stay in sight whatever the cook view shows; "next up" (the plan's next dish) or the list is what you reach for while something simmers. |
| **Planning**         | plan · search · recipe                              | plan 1/3 · search 1/3 · recipe 1/3 (recipe as a sheet over search below 1200 px) | the same three, recipe widest                 | Build the plan without losing the search results; check a recipe without leaving either.                                                                                 |
| **Shopping**         | the shopping list · what's on hand                  | 1/2 · 1/2                                                                        | 1/2 · 1/2                                     | Ticking what you have off the list while looking at the pantry is one task.                                                                                              |
| **Browse + build**   | search or a tag page · a plan or the shopping list  | 3/5 · 2/5                                                                        | 2/3 · 1/3                                     | Roger's: browse on one half, build on the other; "Add to plan / list" and a drag land in the other view (the bus).                                                       |
| **Recipe + editor**  | the edit form · the recipe from the draft           | 1/2 · 1/2                                                                        | 1/2 · 1/2                                     | Roger's: the editor on one side, the recipe on the other, which is the edit preview (the draft store).                                                                   |
| **One view** (phone) | any one; the others as tabs (D7's sheet)            | —                                                                                | —                                             | Under 900 px a second view is too narrow to read.                                                                                                                        |

Layouts are a few fixed splits (1, 1|1, 2|1, 1|1|1, 2 over 1|1), with a
drag handle between panes and a per-window choice saved in the session
record. Presets are named layouts with their views' starting routes.

### What 70g needs from 70b–70e

- **70b:** one lock per window, held by the shell, not by a view; a view's
  "open in new tab" goes through the bus to the shell.
- **70c:** the session record holds N views per window (`{windows: {id:
{layout, views: [{id, route, stack, focused}]}}}`), and the page-state
  hook keys by view as well as by entry. Timers move to the shell in 70c
  (D5 already needs them to outlive the cook view), so the Cooking
  preset's timers view is a view of the shell's timers.
- **70d:** the draft store shared and readable by other views (above).
- **70e:** tabs are views; the strip shows a window's views, and a layout
  shows several of them at once.

## 70h — Kiosk mode

**The ask** (D12): the app as a permanent fixture on a tablet in the
kitchen, a one-stop recipe, cooking and shopping centre. A kiosk is a
window in a preset that stays up for days.

What the shell needs, and where it comes from:

- **Display.** Fullscreen (`document.documentElement.requestFullscreen()`
  on a tap, and `display: fullscreen` for a kiosk install); the screen kept
  on (the recipe page's Keep screen on, 65h, moved to the shell: the Wake
  Lock is released when the page is hidden and taken again when shown);
  large touch targets (a kiosk density: 48 px targets, larger type); a dim
  or idle mode after a quiet spell (a clock, the next timer, today's plan),
  woken by a tap, never while a timer runs.
- **Timers always in sight**, owned by the shell (from 70c), shown in a
  rail every preset keeps; 69n's push alerts stay as the backstop.
- **A kiosk lock.** In kiosk mode: no sign-out, no leaving the app (links
  out open nothing, or a QR code to read on a phone), no delete, no edit
  forms, no settings; leaving kiosk mode or changing its preset is behind a
  PIN or a long-press with a PIN, set on the device. The lock is shell
  state the views read (a `kiosk` flag in the view context), plus the same
  checks server-side where it matters: a kiosk device signs in with a
  **read token plus a shopping-and-plan scope**, not Roger's session, so
  the server refuses a delete even if the UI is bypassed.
- **Resume after a power cut or reboot.** The session record (70c) brings
  back the preset, every view's route and state, and the timers with their
  end times (a timer that ended while the power was off says so). The
  tablet's own kiosk setting (Android's screen pinning, or launching the
  installed app at boot) is the device's job; the checklist names it.
- **Long-running health:**
  - views idle for hours unmount and are remembered (D1); a kiosk's live
    set is its preset's views;
  - freshness through 67r's stamps: `GET /search/version` and the views'
    own endpoints, polled while visible, so a recipe edited on the desktop
    shows on the tablet without a reload;
  - a new version applied only at an idle moment, every view's state kept
    (the session record is written, the page reloads, the record is
    read); 69b's update prompt is already held while timers run;
  - a nightly safe reload at a quiet hour (no timers, no draft open, idle
    for an hour), through the same path, so memory never creeps for weeks.
- **Offline.** 69c's kept recipes and 69d's shopping outbox: a kiosk on a
  flaky Wi-Fi keeps cooking and ticking, and says so in the rail.
- **A long-lived session.** A kiosk's credential is a device token (47e's
  "remember this device", or an API token with the kiosk scope above) that
  lasts months. When it expires or is revoked, the kiosk keeps showing
  what it has (read-only, offline copies), the rail says "Signed out —
  ask Roger", and writes queue in the outbox until it is signed in again.

What 70h needs from earlier phases: 70c's timers in the shell and N views in
the record, 70e's views, 70g's presets and bus, 69c/69d offline, and a
token scope that can tick the shopping list and the plan but can't delete
(new server work, sized in 70h).

## 70i — The menu on a link

Roger, 2026-12-23: "is it possible to open pwa "tabs" on mobile given there's
no middle click?", and then "An app specific context menu would be a great
place for a lot of operations that take something clickable as input, like
adding to a plan or group, without cluttering the visible ui".

### What was built

- **In the app's own window, an in-app link's menu is the app's**: a sheet
  from the bottom on a phone (a held link), a small menu at the pointer on a
  desktop (right-click, the Menu key, Shift+F10).
  `common/components/AppShell/LinkMenu.tsx`, on both sites.
- `classifyMenu` in `common/shell/capture.ts` says which links: those a middle
  click opens as a tab, but for one within the page it is on. Other sites,
  downloads, uploads, marked text and every link in a browser tab keep the
  browser's menu. The shell only holds which link it is (`snapshot.menu`).
- **Every link:** Open in new tab (behind, as D3's middle click, with the
  notice's Go to it), Open in new window (desktop, D4a), Copy link, and
  Share… where the browser has it.
- **`itemActions.ts`: actions by kind.** `menuItem` reads what an address is
  (a recipe, a plan, a tag, else a page). `useRegisterItemActions` offers more
  while it is mounted, each for the kinds it names; an action runs at once
  (`run`) or asks something in the menu's place (`panel`).
- **The editor's first: "Add to a plan…"** on a recipe, for a
  signed-in owner (`editor/src/pwa/OwnerItemActions.tsx`, mounted by the
  layout): the recipe page's picker rows (`GroupChoiceList`) and its action.
  The export registers nothing and can't import it.
- **Then "Add to shopping list"** (Roger's pick, 2026-12-24): the recipe page's
  add (`addAndSay`, now `common/util/shoppingAddAndSay.ts`), at the scale the
  recipe would open at (`openingScale`). With one list it is added at once;
  with several the menu asks which, the one used last first.
- **Then what the recipe's page has buttons for** (Roger, 2026-12-25):
  Start cooking and Save on both sites, for anyone
  (`AppShell/RecipeItemActions.tsx`), and Edit and Feature for an owner
  (`OwnerItemActions`), which go while the editor can't be reached. Start
  cooking opens the cook view at the scale and picks the link carries; a dish
  on the go says "Carry on cooking" and opens as it was. A row's words can
  depend on the item (`label` as a function), read as the menu opens.
- ⌘K has "Copy link to this page" in the app's window, which has no address
  bar. So nothing is in the menu alone: a tab is in Tabs, a group on the
  recipe's page.

### Decisions

- **Di1: right-click too**, in the app's window only (D3). One menu to learn,
  and the actions are as useful there. Shift with a right-click always gets
  the browser's (Inspect, Save image).
- **Di2: a card's picture is part of its link**, so holding it opens the
  app's menu: it is most of the card. A picture that is no link, or links to
  its file, keeps the browser's.
- **Di3: one row for plans and groups.** They are one list in the app: new
  groups are meal plans (31c).
- **Di4: a search result held down still starts selecting** (65j), for an
  owner: it cancels the event first. So a held result offers no new tab; the
  same card anywhere else does.
- **Lost next to Chrome's menu** (to confirm on the phone): Preview page, Open
  in Chrome, Copy link text, Download link, and a linked picture's Save, Copy,
  Share and Search.

### Traps

- **`contextmenu` is heard on the way up**, on `window`, after React's own
  handlers; the clicks are taken on the way down.
- **Android starts a drag on a held link beside the menu** (Chrome 100 on):
  a touch's `dragstart` is cancelled, or the link's picture hangs under the
  finger.
- **An action's panel may render many times** as the shell says things. What
  it does unasked (the add to the only list) is guarded to happen once.
- **A closing dialog hides `role="status"` from screen readers** but not
  `aria-live`: the notice says both.
- iOS has no `contextmenu` on a held link: Safari's own menu stays there.

### To check by hand, once deployed

1. Phone: hold a recipe card: the app's sheet, not Chrome's. Lift the finger:
   it stays, and nothing opens. Open in new tab, then Tabs.
2. Phone, signed in: hold a recipe, Add to a plan…; hold another,
   Add to shopping list.
3. Phone: Share… and Copy link. Scroll with a finger that starts on a card:
   no menu. Hold a step's text: it is marked as before.
4. Phone, with TalkBack: double-tap and hold a recipe.
5. Desktop: right-click a recipe; Shift+right-click for Chrome's.

## Challenges for Roger

Roger: "Challenge me if anything gets in the way of that" (D14). None of
these stops the model; each has a cost and a recommendation. Server
actions are not here: Roger settled them (call them from JS; see "Server
actions from a view"), and 70a proved it.

1. **The recipe page's work is done on the server, and the live preview
   needs it on the client.**
   - _What:_ `RecipeView` is an async server component: it works out the
     image (`sharp`, from the file on disk), "Show grams" and the
     Nutrition panel on the server, the last "so the USDA seed never ships
     to the browser" (58b; `common/components/View/index.tsx`, the
     `nutritionBank` prop). A client view can't call it. For a saved
     recipe that is fine: the view endpoint returns the worked-out parts.
     For a draft (the live preview) the grams and nutrition depend on
     lines being typed.
   - _Evidence:_ 70a (e) on the recipe page: a client view renders a draft
     held in memory on every keystroke with no request; the server
     function renders `RecipeView` for a draft only by sending the draft
     there, one round trip per change (times in item (e)). The seed is
     136 KB, **29 KB gzipped** (`common/util/nutritionSeed.json`).
   - _Cost:_ either the preview's grams and nutrition lag behind typing by
     a debounced request, or the seed ships to the browser when a preview
     opens.
   - _Recommendation:_ the preview renders everything else from the draft
     at once, and asks `POST /api/recipe/view-parts` for grams and the
     nutrition panel, debounced (about 500 ms), marked "updating" until it
     answers. **Settled (Roger, 2026-12-21): this one.** Shipping the seed
     (29 KB gz) is out, so 58b's "never ships to the browser" stands.

2. **Shared components read the window's URL, so a view sees another
   view's route.**
   - _What:_ `Multiplier/Provider` (`useSearchParams().get("scale")`, 10
     pages), `Choices` (`window.location`, `history`), the cook view,
     `planState`, `HolidayMenu`, `ListSwitcher`, `useSearchURLSync`.
   - _Evidence:_ 70a (e3): with v2 focused on `/test-shell/d`, v1's
     `usePathname()` read `/test-shell/d`, not v1's own route.
   - _Cost:_ the table's "Beyond `<Link>`" column: about 28 client files.
   - _Recommendation:_ a `useViewLocation()` hook (the view's route and
     its search params, and a `setSearch` that moves only the view) that
     falls back to Next's hooks outside a view; move those files onto it
     in 70g, page by page. Mechanical, but it touches each page.

3. **Two copies of the same page share element ids.** _(Measured in 70a
   (e): see the duplicate-id result there.)_ The recipe page uses fixed
   ids for its jump links and headings (`INGREDIENTS_ID`, `NOTES_ID`,
   `appears-in-heading`), so a recipe in two views (Planning, or Recipe +
   editor) has duplicate ids: the jump links and `aria-labelledby` find
   the first copy. _Recommendation:_ prefix ids by view (`useId` or a view
   prefix in the context). S.

4. **Route-bound server code** (`redirect` / `notFound` in pages and
   routes: the recipe and group pages' `notFound`, `/tags` and
   `/holidays`' alias redirects). In a loader behind an endpoint these
   become `404` and `{redirect: "<slug>"}` answers, and the view follows
   the redirect itself. Small and mechanical; no challenge to D14.

Checked and **not** in the way:

- **Auth in layouts.** The root layout reads the session only for the
  header; the 41 pages that need a session call `auth()` themselves, and
  the API routes check through `requireCurationContext` (a session or a
  token). The endpoints a view uses already check what their page checks
  (`GET /api/recipe/<slug>` and `GET /api/group/<slug>` are open as the
  pages are; shopping needs a session or a read token).
- **TanStack Query.** Its keys are data keys, not URLs (search, Make,
  tags, bookmarks), and the client is one per window, so views share its
  cache, which helps.
- **The ⌘K palette** is the window's, not a view's; it opens a result in
  the focused view through the bus.
- **Bundle size:** not measured in 70a. Each view kind's client view
  loads with `next/dynamic` when first opened, so the first load is
  unchanged; 70g measures a preset's total.

5. **A read in flight during a save can be cached stale**
   (vercel/next.js#102637, open).
   - _What:_ `updateTag` drops a tag's entries, but a read that started
     before the save and finishes after it is stored as fresh. The engine's
     reads go through `unstable_cache`
     (`packages/cms/pagination/next/cachedReads.ts`), and views refetch right
     after saves, so they make this more likely.
   - _Evidence:_ the issue's author reproduced it on 16.4.6. 16.5.3's
     `file-system-cache.js` still stamps an entry when it is written. **Not
     reproduced in this editor.**
   - _Recommendation:_ view endpoints key their reads by 67r's version stamp
     (`GET /search/version`), so a stale entry is never asked for again. 70g
     adds a test that saves during a slow read.

6. **The shell must sit in a layout above every page it can show** ("Router
   traps"). It moves where the shell is mounted, not what it does.
   _Recommendation:_ 70b mounts it there from the start. No choice needed.

## Risks

- **Next.js owns `history.state`.** Settled by 70a: the shell keys by
  `navigation.currentEntry.key` and keeps its own store. A Next upgrade that
  moves to the Navigation API (its source has "TODO: Use Navigation API if
  available") needs the spec rerun.
- **Keyboard.** Ctrl+W and Ctrl+T belong to the browser in an app window,
  so tab keys need other bindings (Alt+1…9, Alt+W). Checklist step 4.
- **Background tabs don't run.** Only the active tab's page is live. Kitchen
  timers already alert through push (69n); the cook view's in-page timers
  move to the shell so they keep counting.
- **A second window can't raise the first.** With `focus-existing` the
  browser does it for launches; for the context menu's new window the
  first window may stay behind other apps after the hand-off. Checklist
  step 3.
- **Two routers in one window.** Next's router owns the window's URL and
  the first view; the shell owns the views. An action's re-render and
  `redirect` act on Next's ("Server actions from a view"), so view writes
  call a no-redirect core and refresh other views by the bus, and the spec
  keeps a test that a write in one view leaves the others where they were.
- **The split is page by page.** Until a page has its loader + client
  view, it opens in a view through the Server Function fallback (no
  offline, a round trip per change); the presets wait for their pages'
  splits.
- **Android ignores `launch_handler`.** A shortcut or a share there
  navigates the single app task; the shell reads the URL on load and opens
  it as a tab. Checklist steps 7–8.

## A module of its own

Most of 70a doesn't depend on Next.js and can be one small framework-free
module with its own tests:

- the capture-phase link handler (middle, ctrl, shift; app window only);
- the single-instance lock, the hand-off message and the self-closing
  second window;
- the session record (tabs, per-entry state by Navigation API key, saved on
  `pagehide` and when hidden);
- `launch_handler: focus-existing` with a `launchQueue` consumer.

`editor/src/pwa/shellSpike/` holds the first versions. The 70a results
above (the table, the traps) hold for it as they are.
