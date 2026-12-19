# Epic 70 — An app shell: one window, its own tabs, always resumes

> **This is the durable source of truth for epic 70.** Read it before
> touching link handling in the installed app, window or tab management,
> the saved session, drafts, or the prototype in `editor/src/pwa/shellSpike/`
> and `/test-shell`. Read `agent-epic-64.md` and `agent-epic-69.md` first:
> the manifest, the service worker and the sign-out purge this builds on are
> theirs. Workers add their phase's **Results** and **Traps** under its
> heading, with decision amendments numbered by phase letter (`Da1`, `Db1`).

Status vocabulary: ✅ done · 🟡 next / in progress · ⏸️ deferred · ⤴️ superseded · 📝 proposed.

**Now:** 70a (the spike) is in PR #87 with this doc, CI green. Nothing a user sees has
changed: the prototype is a test-only route. 70b is next once Roger has run
the manual checklist below and confirmed Da1.

## The ask

Roger, 2026-12-19. In the installed editor on his Linux desktop, a
middle-click on a link always opens a new app window, and that probably
differs between browsers. He wants the app to manage its own history, state
and tabs inside one instance of the page, and to save state so it can
always resume the same way. Both the editor and the read-only export site.

The plan page with his answers (p01–p10) is
https://claude.ai/artifact/KKtSsdRY4kTVK7dpVZAovY.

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

| #         | Decision                                                                                                                                                                                                                                                                        |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1 (p01)  | **One live page; tabs are remembered places.** Switching a tab brings its page back with its scroll and saved state; only the active tab runs.                                                                                                                                  |
| D2 (p02)  | **Opening from the icon resumes exactly where you were** (the same tabs, the same page). Shortcuts and shared links open as a new tab beside the others.                                                                                                                        |
| D3 (p03)  | **In the app window, middle-click and ctrl-click open a background tab; shift-click opens a tab in front.** In a normal browser tab nothing changes.                                                                                                                            |
| D4 (p04)  | **A second window that opens anyway hands its page to the first as a tab and closes.** Follow-up, decided with Roger's note ("Maybe we add a way to explicitly create a window or possibly replicate side by side viewing of two tabs in the one window app"): see D4a and D4b. |
| D4a       | **70b adds "Open in new window"**, from ⌘K and the tab menu. The window it opens is marked explicit and never hands off. Each window keeps its own tabs. Resuming from the icon reopens the main window's tabs; the Tabs sheet lists the other windows' tabs.                   |
| D4b       | **A new phase, 70g, after 70e: side by side.** Two tabs in one window, desktop only, on wide screens. The second pane must be a live page, so it is the app in a same-origin iframe, built on 70e's tab model and the 70a findings.                                             |
| D5 (p05)  | **The cook view keeps its step and ticks on resume, for 12 hours.** Today it uses sessionStorage `cook-view:<slug>` and starts clean each session.                                                                                                                              |
| D6 (p06)  | **The edit and create forms autosave drafts on the device**, kept 7 days, restored with a banner and Discard. Model-made changes keep their marks until approved (every model-made change is marked and approved before Save).                                                  |
| D7 (p07)  | **On a phone, a Tabs sheet from the bottom bar** (`PhoneTabBar`), not a strip.                                                                                                                                                                                                  |
| D8 (p08)  | **Sign-out clears the shell's saved session and drafts** (with 69b's kept copies) but keeps the per-device settings in localStorage: bookmarks, plan ticks, layout.                                                                                                             |
| D9 (p09)  | **The read-only export site gets the same shell** (70f).                                                                                                                                                                                                                        |
| D10 (p10) | **The order:** 70a first, then 70b → 70c → 70d → 70e → 70f, and 70g after 70e. Each a PR with a review.                                                                                                                                                                         |

**Amendment from 70a, for Roger to confirm:**

- **Da1: `launch_handler` is `focus-existing`, not `navigate-existing`.**
  Measured: `navigate-existing` loads the launch URL into the open window as
  a full page load, so the live page (and anything it had not saved) is
  gone. `focus-existing` focuses the open window without navigating and
  hands the URL to `launchQueue`, so the shell opens it as a new tab beside
  the others (D2) and the current page keeps running. The icon's launch
  arrives as `start_url`, which the shell reads as "resume" and opens no
  tab for.

## Roadmap

| Phase | Branch            | Status | What                                                                                                                                                                                                                                                                            |
| ----- | ----------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 70a   | `claude/70-shell` | 🟡     | The spike: go or no-go on link capture, the single-window hand-off, the shell's history beside Next's, and the saved session. A test-only prototype, a spec, a probe in an installed app, a manual checklist.                                                                   |
| 70b   |                   | 📝     | **One window.** Link capture in the app window (D3); the hand-off of a second window (D4); `launch_handler: focus-existing` with a `launchQueue` consumer for the icon, shortcuts and shared links (Da1); "Open in new window" from ⌘K and the tab menu, marked explicit (D4a). |
| 70c   |                   | 📝     | **Resume.** The saved session record, scroll per entry, and a small hook pages use to save their own state: the cook view (D5, 12 hours), the curator's typed ask and Build it panel, the shopping walkthrough, the search box. Restored from the icon.                         |
| 70d   |                   | 📝     | **Drafts.** The create and edit forms autosave (D6): "Restored unsaved changes from 10:42" with Discard; if the recipe changed since, a Before/After choice; model-made marks kept until approved. Sign-out clears them (D8).                                                   |
| 70e   |                   | 📝     | **Tabs.** On desktop a slim tab strip under the header, app window only; on a phone a Tabs sheet from `PhoneTabBar` (D7). Per-tab back and forward, close, reopen closed; other windows' tabs listed (D4a).                                                                     |
| 70f   |                   | 📝     | **The read-only site** gets the same shell (D9). No account there, so nothing to clear on sign-out.                                                                                                                                                                             |
| 70g   |                   | 📝     | **Side by side** (D4b): two tabs in one window on wide desktop screens, the second pane the app in a same-origin iframe.                                                                                                                                                        |

## 70a — The spike

**The question.** Before anything is built, a go or no-go with evidence for
four risky parts: (a) cancelling modified clicks in the app window, (b) the
single-instance hand-off, (c) the shell's history beside Next's, (d) saving
the session as the window goes and restoring it on launch.

### What was built

- **`editor/src/pwa/shellSpike/`**, framework-free modules a later phase
  can lift (see "Shared with the other app"):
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
- **Tests:** `test/shellSpike.test.ts` (the click rules, the stack, the
  record, the save triggers, and that only the gated route imports the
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

**The fallback in the plan** ("tabs keep their own stacks and the browser's
back only leaves the page") is not needed.

### How it shapes 70b–70g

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
- **70g:** the iframe pane is a same-origin page with its own history; it
  must not claim the single-instance lock (an iframe flag, like the explicit
  window's).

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

All in CI on PR #87 (the heavy slot was busy with other projects):

- Vitest: `test/shellSpike.test.ts` 9/9, and the 68r deploy scan.
- The editor typecheck; the export's PWA suite.
- Playwright: `shell-spike.spec.ts` 6/6 with no retry, in the whole suite
  (4 shards, 1,217 passed, `b191d9ed`).
- The first CI run failed (b) and the scroll checks of (c) and (d). Both
  causes were in the test, not the shell; they are in the traps.

The installed-app probe ran locally as described above on 2026-12-19.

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
- **Android ignores `launch_handler`.** A shortcut or a share there
  navigates the single app task; the shell reads the URL on load and opens
  it as a tab. Checklist steps 7–8.

## Shared with the other app

The Watch app has the same browser questions. Most of 70a doesn't depend on
Next.js and can be shared as one small framework-free module with its own
tests:

- the capture-phase link handler (middle, ctrl, shift; app window only);
- the single-instance lock, the hand-off message and the self-closing
  second window;
- the session record (tabs, per-entry state by Navigation API key, saved on
  `pagehide` and when hidden);
- `launch_handler: focus-existing` with a `launchQueue` consumer.

`editor/src/pwa/shellSpike/` holds the first versions. The 70a results
above (the table, the traps) are worth passing on as they are: they answer
the same questions for both apps.
