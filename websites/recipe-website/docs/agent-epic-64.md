# Epic 64 — The editor as an installed app, offline where it matters

> **This is the durable source of truth for epic 64.** Read it before
> touching the web app manifest (`editor/src/app/manifest.ts`), the installed
> app's colours and icons (`editor/src/pwa/`, `scripts/generate-pwa-icons.ts`),
> or — once they exist — the service worker, the saved-recipe cache and the
> shopping outbox. Workers add their phase's **Results** and **Traps** under
> its heading, with decision amendments numbered by phase letter (`Da1`).

Status vocabulary: ✅ done · 🟡 next / in progress · ⏸️ deferred · ⤴️ superseded · 📝 proposed.

**Now:** 64a merged as PR #35 (main `c5a14dfe`, 2026-12-16) but not deployed: the ship runner's deploys were switched off, so neither the workstation nor the Pi runs it yet. 64a2, Roger's "Ledger card" logo in place of the placeholder icons, follows on `claude/pwa-ledger-icon`. 64b is next.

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

## Roadmap

| Phase | Branch                   | Status | What                                                                                                                                                                                                                                                                                                                                                |
| ----- | ------------------------ | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 64a   | `claude/pwa-phase-0`     | ✅     | Installable: the manifest (standalone, `id`/`start_url`/`scope` `/`), placeholder icons (192, 512, maskable 512, apple-touch 180), the status bar in the theme's masthead colour per mode, `viewport-fit=cover` with side safe-area padding.                                                                                                        |
| 64a2  | `claude/pwa-ledger-icon` | ✅     | Roger's "Ledger card" logo replaces the placeholder: every manifest icon, the apple-touch icon, a 16/32/48 `favicon.ico` and an SVG tab icon with a dark variant.                                                                                                                                                                                   |
| 64b   |                          | 🟡     | The service worker: versioned by build id; `/_next/static/` cache-first; navigations network-first, a cached copy only offline and only for `/`, `/bookmarks`, `/recipe/<slug>` and `/shopping`; an offline page for the rest; "New version — reload"; sign-out purges. Verify that a soft navigation that fails offline falls back to a full load. |
| 64c   |                          | 📝     | Saved recipes offline: saving caches the page and its images, unsaving drops them; refreshed in the background when online (and after a deploy); an "Offline copy from …" banner with write controls disabled; `navigator.storage.persist()`.                                                                                                       |
| 64d   |                          | 📝     | The shopping list offline (D1–D4, D6, D8): the current list in IndexedDB, the outbox replayed on load, `online` and Background Sync, the client-id add (D2), the "couldn't apply" note, a sync chip, sign-in kept for the outbox on a 401.                                                                                                          |
| 64e   |                          | 📝     | Installed-app polish: a share target into import-from-link, home-screen shortcuts (Shopping list, Saved, New recipe), `launch_handler: focus-existing`, a refresh control (no pull-to-refresh when installed), offline Playwright specs for 64c and 64d.                                                                                            |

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
