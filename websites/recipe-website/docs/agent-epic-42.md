# Epic 42 — The variants Roger picked: recipe page, /shopping, holidays, /drinks, homepage

> **This is the durable source of truth for epic 42.** Read it before
> touching the recipe page's layout (the cooking order, step↔ingredient
> matching, heads-up notes, the extra-wide three columns), the cook view,
> timer buttons in step text, `/shopping`'s layout, the holiday pages
> (`/holidays`, `/holidays/<slug>`) or their agent tools, `/drinks`, or the
> homepage. The orchestrator updates the roadmap **Status** column and the
> **Now** line at every phase boundary; workers add their phase's
> **Results** and **Traps** under their own headings, and decision
> amendments numbered by phase letter (`Da1`, `Dc1`; 42c1 and 42c2 use
> `Dc1…` and `Dc2-1…`). Earlier epics are cited by number with a prefix
> (`41-Dh2`, `40-D2`). Background: `agent-epic-41.md` (D6 hygiene, 41h's
> Make redesign — `Tape`, `MakeQuestion`, kinds — and its Close-out),
> `ui-overhaul.md` (the UI roadmap; "Usability pass (2026-10-15)").

Status vocabulary: ✅ done · 🟡 next / in progress · ⏸️ deferred · ⤴️ superseded
· 📝 proposed.

**Now:** closed (2026-10-19). Every phase landed (42a–42h, 42j, 42k, 42m,
42m2, 42n, 42s; the skeleton #281 and #282–#292); see the Close-out for
Roger's steps, the four new design canvases and the "Roger to confirm"
list.

## Context

Epic 41 closed 2026-10-18 (#270–#280, main `1086d1c3`); the workstation
was updated and the Pi deployed and verified. Overnight, Claude Design
canvases showed three variants of four pages — A = refine, B = rethink,
C = bold — on a design system built from this codebase:

- Recipe page + cook view: https://claude.ai/artifact/RbiFUFraxCDuafSxfyDLzA
- `/drinks`: https://claude.ai/artifact/UQuSp1kAHRwjX2iUxJSpy7
- Homepage: https://claude.ai/artifact/UE1hJeoVDzzNo3XMtRCdD2
- `/shopping`: https://claude.ai/artifact/2ipce45U8LHKUZmZg3yxpd
- Design system: https://claude.ai/artifact/E3EfALpFiMvnstFCunLocU

Roger's picks (2026-10-18):

- **Recipe page:** B, the cooking order; plus C's timer buttons; plus a
  three-column layout on extra-wide screens with a switch to turn it off.
  Ingredient↔step matching shows only confident matches.
- **`/drinks`:** B, "Pour from your shelf". C, "the menu", becomes a
  holiday-specific page that works for recipes too, with a kind toggle like
  Make's.
- **Homepage:** B, "Now and next". C, "the almanac", becomes a separate
  holiday view tied to the holiday pages.
- **`/shopping`:** B, "Plan at home / Shop in the store".
- **Holidays:** `/holidays` is the almanac, `/holidays/<slug>` the menu.

Epic 41 follow-ups he chose: per-item editing of the saved list on `/make`
comes back (reverses 41-Dh2); outline buttons and toggles go back to the
faint `--border`, only real fields keep the 3:1 border (41f); resume-builder
takes Tailwind 4.3's default font (reverses 41-Dd2). Every other "Roger to
confirm" item from epic 41 stays as is.

Later the same evening Roger asked for more work to fill the night: 42h
(holidays for the agents), 42j (canvases for the next four pages) and 42k
(holidays across the year, content) were added.

Intended outcome: the four pages as Roger picked them plus the holiday
view, built on the site's components and tokens, each reviewed against its
canvas with screenshots regenerated in Docker; the agents able to read the
holidays; the almanac spanning the year; and the next round of canvases
ready for Roger's picks.

## Decisions

### D1 — Unattended: nothing waits on Roger

Where a phase meets a choice, it takes the conservative, reversible option,
records it in its Results as **"Roger to confirm"**, and keeps going. The
close-out lists every such item. Deploys, the content repo's pushes and
`pnpm workstation update` stay Roger's.

### D2 — The canvases are the spec for look and copy, not for data

Workers read their canvas with the Artifact tool (`read` the URL, then
`path`s from a `files` listing), and the design system's
`project/README.md` and `project/tokens.json` first. They build with the
site's own components and tokens — `derive.ts`, `theme.css`, `ui/*`, 41h's
`Tape` and `MakeQuestion`, the font-role variables — so the user-selectable
accent, neutrals and fonts keep working. Numbers, counts and matches come
from real data and logic, never from the canvases' hand-worked figures.

### D3 — Only confident matches

The recipe page's step↔ingredient lists and heads-up notes show nothing
rather than a guess: a step lists a line only on a whole-word match of the
line's name (or its unambiguous head noun, shared with no other line), and
a heads-up shows only for a short list of unambiguous phrases, quoting the
sentence it came from.

### D4 — Holiday dates live in code

Dates come from `common/util/holidays.ts`'s `HOLIDAY_RULES`; terms get no
date field. A holiday term without a rule shows undated, last.

### D5 — /shopping changes are presentation

`buildShoppingView`'s shared outputs stay as they are — `view.checked`
feeds `formatShoppingText`, `counts.remaining`, `viewForStore` and the
CLI/MCP `shopping_get`. The page regroups from `row.aisle` and the items'
sources.

### D6 — Test and build hygiene carried from epic 41

41-D6 unchanged: heavy commands in the capped slot (`heavy.sh`,
`heavy-pw.sh` with `DOCKER=1`, `heavy-bg.sh`); visual baselines regenerated
only in the Playwright Docker image and each moved or new image opened and
compared with its canvas; a new or changed spec once in dev mode; a
dependency or Next change built in the main checkout's symlink shape. Axe
with the WCAG 2.2 tags, no sideways scroll at phone width, targets ≥ 24 px
on every new surface.

### D7 — Content under 40-D2's rules

42k creates holiday terms and attaches existing recipes only on a clear
reason, and imports at most 8 recipes under 40-D2 (a reputable page with
structured data and an image, Sally's first, no near-duplicate, grounded
without `--allow-partial`, skill-v4 facets, one commit each, ≥ 15 s per
host, at most one retry after a 403). Nothing deleted, features untouched.

## Roadmap

| Phase    | Size | Branch                     | Status | PR      | What                                                                                          |
| -------- | ---- | -------------------------- | ------ | ------- | --------------------------------------------------------------------------------------------- |
| 42a      | S    | `agent/42a-followups`      | ✅     | #283    | Per-item saved-list editing on `/make`, outline borders, resume-builder font, house-list e2e. |
| 42b      | S    | `agent/42b-tolerance`      | ✅     | #286    | Screenshot tolerance tightened (41-Tp1), proven 3× in dev and build mode.                     |
| 42j      | —    | (canvases)                 | ✅     | this PR | Design canvases for `/search`, `/tags` + a term page, the meal-plan page, the edit form.      |
| 42k      | S    | (content repo)             | ✅     | this PR | D7: holiday terms for New Year's, Valentine's, St Patrick's, Easter, July 4th.                |
| 42m      | M    | `agent/42m-bean-swaps`     | ✅     | #288    | Bean swaps on `/make`: their own tier, a switch, and `inventory make`'s `beanSwap`.           |
| 42m2     | M    | `agent/42m2-make-matchers` | ✅     | #288    | `/make`: tap a missing tape to add it, roomier further away, the `any bean` matcher.          |
| 42n      | S    | (content repo)             | ✅     | this PR | Many more bean salads: 18 imports, Bean Salads 29 → 48.                                       |
| 42c1     | L    | `agent/42c1-recipe`        | ✅     | #282    | Recipe page in cooking order: sticky ingredients, "uses:", heads-up, three wide columns.      |
| 42g      | L    | `agent/42g-shopping`       | ✅     | #289    | `/shopping`: in the store (aisle rail, aisle done) and at home (by plan and recipe).          |
| 42c2     | M–L  | `agent/42c2-cook`          | ✅     | #290    | Cook view one step at a time, timer buttons, the drink scaler counting drinks.                |
| 42e      | M–L  | `agent/42e-holidays`       | ✅     | #284    | `/holidays` (the almanac) and `/holidays/<slug>` (the menu), both apps.                       |
| 42d      | M    | `agent/42d-drinks`         | ✅     | #291    | `/drinks`: pour from your shelf.                                                              |
| 42f      | M    | `agent/42f-home`           | ✅     | #287    | Homepage: now and next.                                                                       |
| 42h      | S–M  | `agent/42h-holiday-tools`  | ✅     | #285    | Holidays for the agents: seat, CLI, API, MCP `holiday_list` / `holiday_get`.                  |
| 42s      | S–M  | `agent/42s-search`         | ✅     | #292    | Search without the IndexedDB wait: the index in memory, a palette loading state.              |
| 42-close | S    | `agent/42-close`           | ✅     | this PR | Close-out, CLAUDE.md bullet, backlog, memory, the morning report.                             |

Ordering, in waves: **1** 42a ∥ 42b (42j and 42k's dry run alongside —
neither uses the heavy slot); **2** 42c1 ∥ 42g; **3** 42c2 ∥ 42e; **4** 42d ∥
42f (both link into 42e's pages); **5** 42h; then 42-close.

Added during the night (Roger, 2026-10-18): 42h, 42j and 42k at 22:20
("Slot in more work to make enough for overnight"); 42s at 23:00, after
42j's canvas agents met the slow first search; 42m and 42n at 23:10 and
42m2 at ~23:50, his live asks about beans on Make.

## How it runs

- One orchestrating session; code phases go to worktree workers, each its
  own PR off fresh `origin/main`, opened ready after a local review. A
  read-only review agent reviews each M/L PR; a worker past ~300k tokens is
  replaced by a fresh finisher. Merge when every check that ran is green and
  the PR is `CLEAN`; merge commit; delete the branch. The next PR merges
  main before it merges. At most two PRs in CI at once.
- Machine memory: D6. At most two heavy workers at once, one queued heavy
  job each; the machine and the slot are shared with another session.
- Never deploy, never push the content repo, never `pnpm workstation
update`, never commit `editor/content`.

## Phases

### 42a — Epic 41 follow-ups (S)

- **Per-item saved-list editing on `/make`** (reverses 41-Dh2): a × on the
  outlined saved tapes (Saved / Both modes, signed-in editor only), each
  removal one commit through the existing per-item path (`patchInventory`,
  as `SavedInventoryEditor` used before 41h); an "Add to saved list" option
  in the shelf, signed-in only. The export and guests stay read-only; 41b's
  import guard (`test/exportInventoryGuard.test.ts`) stays green. Files:
  `common/components/MakePage/InventoryPanel.tsx`, `SavedInventory.tsx`,
  `Tape.tsx`, `index.tsx`.
- **Outline buttons and toggles use `border-border`** instead of
  `border-input` (`ui/button.tsx` outline variant, `ui/toggle.tsx`; 41f's
  outline note). Inputs, textareas and Select triggers keep 41f's
  `--input`. `test/theming.test.ts` changes only if it pinned buttons;
  moved baselines regenerated.
- **resume-builder** drops 41d1's font pin (41-Dd2) in its `globals.css`
  `@theme inline`.
- **41h's coverage gap:** an e2e for the export / editor-guest house list
  on `/make` (41h left it a render test).

#### Results (42a)

Branch `agent/42a-followups`. **Reindex needed: no. Deploy: yes** (the
`/make` shelf and outline borders change; no content or index change).

Roger chose all four on 2026-10-18 after reading epic 41's results; each
reverses or completes an epic-41 decision (`agent-epic-41.md`).

**1. Per-item saved-list editing back on `/make` (reverses 41-Dh2, "the
per-item saved-list editor is gone").**
Signed in, in Count from's Saved and Both modes, every outlined saved tape
(`data-kind="saved"`) has a × named "Remove <item> from the saved list".
It sends `{add: [], remove: [item]}` through the existing
`saveInventoryChanges` → `patchInventory` path — one commit,
"Update inventory: −gin" — and the label goes when the server's list comes
back. The toast says "Removed gin from the saved list." and its Undo (or
Ctrl+Z) sends `{add: [gin]}`, a second commit. Focus moves to the label
that took its place, or to the add field when the list is empty. Writes
run one after another (a promise chain in `MakePage`), and each sets the
saved list to the one the server answered with. A failure shows as an
alert under the group and leaves the list as it was. "Save to editor"
(41-Dh2's whole-list move) stays, and its diff reads the updated list. This
browser's own tapes keep their ×, which still edits only this browser's
list.

- **Da1 — "Add to saved list" is a small form in the saved group.** It
  sits under the saved labels (Saved and Both modes, signed in only): a
  field labelled "Add to saved list" (read as a list, like the add field)
  and an outline "Add". `savedAdditions` leaves out what the saved list
  already has, so "Campari, gin" adds Campari alone, in one commit
  ("Update inventory: +Campari"). Undo removes only what that add brought.
  Something already on the list gets a plain toast and no commit. I kept it
  out of the add combobox: that field is "Buy next as search" for this
  browser's list (41-Dh3), and a second target in it would make Enter
  ambiguous.
- **Da2 — non-optimistic.** A label leaves when the commit lands, not when
  it is clicked, so a refused write (mid-merge, `busy`) never shows a list
  the repo doesn't have. The cost is a commit's latency (≈ 0.1–0.5 s
  locally) before the label goes.
- The export and the editor guest stay read-only. `InventoryPanel` edits
  only a list of kind `saved`, and only when the page passes `savedEdit`,
  which `MakePage` does only with `saved` (the signed-in editor's route).
  A house list never gets × or the form, even if handed the edits (render
  test). `exportInventoryGuard` stays green: the export still reaches no
  editor code.

**2. Outline buttons and toggles back on `--border` (41f's Df1 and its
"Roger to confirm": the alternative of moving them to `border-border` to
keep their hairline).** `ui/button.tsx` outline and `ui/toggle.tsx` outline now use
`border-border`. Inputs, textareas, Select triggers and the shared `Form`
field class keep 41f's `--input` (≥ 3.1:1), and the checkbox keeps 40g's
`border-muted-foreground`. Their text
names them, so WCAG 1.4.11 doesn't ask for a 3:1 boundary. `theming.test.ts`
never pinned buttons, so only its comment (and `derive.ts`'s) changed.
Make's own `border-input` boxes (the Count from frame, the phone's shelf
toggle, the save confirm) are hand-written classes, not the kit's outline
variant, and stay as 41h drew them.

**3. resume-builder takes Tailwind 4.3's default sans (reverses 41d1's
Dd2, "resume-builder keeps Tailwind 4.1's default sans stack").**
The four-line `--font-sans` pin is gone from its `@theme inline`.
resume-builder has no screenshot baselines, so nothing moves there.

**4. The house list e2e (41h's "Coverage — the export / guest house list
is a render test, not an e2e").** A new `make.spec`
describe: with "Share my saved inventory on the export" off, nothing is
baked and a guest has no Count from. On (`writeSettings`), the snapshot is
exactly the saved list (gin, tonic water). The guest gets Count from (This
browser 0 / House list 2 / Both), House list counts Gin and Tonic, the
heading reads "House list shared with this site · 2", and the tapes are
outlined (`data-kind="saved"`), featurable (`ingredient:gin` joins the
query) and carry no ×, no "Add to saved list" and no "Save to editor".
Both gives the union with this browser's vodka. The export itself isn't
covered: `export-page.spec` never builds the static site. The guest page
renders the same `MakePage` with the same `secondary` prop, and
`exportHouseInventory.test.ts` pins the bake (Ta1).

**Roger to confirm.**

- Da1: "Add to saved list" lives in the saved group, which shows only in
  Saved or Both. The alternative is a second target in the shelf's add
  combobox.
- Da2: a removed saved label waits for its commit before it goes.
- Ta1: the editor guest's pages ignore the share setting. If an editor
  guest should see the house list whenever sharing is on, the guest branch
  of `make/page.tsx` and `drinks/page.tsx` would read the saved list when
  `shareInventoryOnExport` is true. That is a product change, so I didn't
  make it.

**Moved baselines** (Docker, build mode, `--update-snapshots=all` over
every recipe spec with screenshots, then a pixel diff of each rewritten PNG
against HEAD; the six with 0 changed pixels — `homepage-empty`,
`homepage-mobile`, `homepage-three-recipes`, `homepage-two-pages`,
`layout-footer-signed-{in,out}` — were byte-only re-encodes and were
restored). Twelve moved, each opened and checked against its diff. In every
one the changed pixels are outline-button or toggle borders, and nothing
else moved except the one noted:

- `make-page`, `make-page-specs`, `make-mobile`: Clear, Import / export and
  Buy next's "I have this" (0.06–0.07 % of pixels).
- `recipe-detail-signed-{in,out}`, `featured-recipe-detail-signed-in`,
  `recipe-6-multiplied`, `recipe-mobile`: the "Cook view" button (258 px).
- `git-page`: Checkout, Fetch, Pull, Push.
- `markdown-source-mode`: the instruction row's outline icon button.
- `edit-form-populated`, `edit-form-overwrite`: the same icon button, and
  also anti-aliasing along the edge of the "Recipe 6" preview image's
  lettering. That image isn't a control. Its edge noise was already stale
  in the old baseline and comes along because the page has to be
  regenerated anyway.

Portfolio: `visual.spec` (11 baselines) regenerated the same way in Docker,
and no PNG changed. resume-builder has no baselines.

**After merging 42c1 (#282).** Five baselines conflicted, the ones both
phases touched: `recipe-detail-signed-{in,out}`,
`featured-recipe-detail-signed-in`, `recipe-6-multiplied`, `recipe-mobile`.
I took main's side, then regenerated every screenshot spec again in Docker
build mode (`recipe-cooking-order` included) and pixel-diffed. Six moved,
each by the "Cook view" outline border alone (258 px), and I opened each:
those five on 42c1's new layout, plus 42c1's new `recipe-wide-columns`.
Noise-only rewrites were restored: `git-page` (5 px), both `edit-form-*`
(only the preview image's lettering), and the zero-pixel re-encodes.

**Gates** (every heavy step through the capped slot):

- `pnpm --filter recipe-editor typecheck` ✓,
  `pnpm --filter recipe-website exec tsc --noEmit` ✓, resume-builder
  `tsc --noEmit` ✓ (with its gitignored `next-env.d.ts` copied in).
- `pnpm exec vitest run`: **119 files, 2416 tests passed**, including
  `makeInventoryPanel` (+6: per-item edits, failure keeps the draft, never
  on a house list or without edits, `savedAdditions` ×2),
  `exportInventoryGuard` and `exportHouseInventory` unchanged and green.
- Playwright, Docker, build mode: `make.spec`, `accessibility.spec`,
  `export-page.spec` and every screenshot spec (`visual`, `mobile`,
  `recipe`, `yield`, `drinks`, `empty-state`, `footer`, `header`,
  `ingredient-preview`, `menus`, `command-palette`, `paste-replace`):
  **244 passed**, no retries.
- Playwright, Docker, dev mode (once, for the new checks): `make.spec` and
  `accessibility.spec` `--grep=make`: **42 passed**.
- resume-builder Playwright: **not run locally.** `.dockerignore` keeps
  resume-builder out of the Playwright image, and the host has no Chromium
  for Playwright 1.64 (`chromium_headless_shell-1248` missing; every test
  failed at launch). Its own CI job (path-filtered on
  `websites/resume-builder/**`) runs it on this PR. The change there is the
  `--font-sans` stack alone, and nothing in its specs asserts on fonts.
- lint-staged (prettier + eslint) ✓ on commit.
- After the 42c1 merge: both typechecks ✓. The regeneration run in Docker
  build mode had **255 passed, 1 flaky**: `visual` "search page with no
  query" saw two copies of the search field (a stale second page, the
  Tf5 shape) and passed on retry #2; this phase doesn't touch it. The
  check run without `--update-snapshots`, in Docker build mode, over
  `visual`, `mobile`, `recipe-cooking-order`, `recipe`, `make` and
  `accessibility`: **157 passed**, no retries.

**Backlog:** no row matches 42a, so nothing is struck.

#### Traps (42a)

- **Ta1 — the editor guest's house list is the process's, not the
  setting's.** An editor guest's `/make` and `/drinks` read
  `SITE_HOUSE_INVENTORY` from the editor process's own environment
  (`secondaryInventory()` with no reader), which only an export Build's
  child process is ever given. Ticking "Share my saved inventory on the
  export" changes the next export, not the editor's guest pages. An e2e of
  the house list therefore needs the variable in the server process:
  `/settings/test-house-inventory?bake=1` (TEST_MODE only) sets it from
  `exportBuildEnv`, and `afterEach` takes it away.

### 42b — Screenshot tolerance tightened (S)

41-Tp1's backlog row: 52 stale baselines still passed at
`maxDiffPixelRatio: 0.02`. Tighten the recipe and portfolio configs (e.g.
`0.002`, or `threshold` + `maxDiffPixels`), measured against
Docker-generated baselines so CI stays stable; run each screenshot spec 3×
in Docker in both dev and build mode; strike the backlog row.

#### Results (42b)

Branch `agent/42b-tolerance`. Test configuration only: **reindex no, deploy
no**. No baseline moved.

**What changed**

- **Recipe and portfolio configs:** `maxDiffPixelRatio: 0.02` becomes
  `threshold: 0.2` + `maxDiffPixels: 100`. The threshold is pixelmatch's
  default, now written out. Both configs also get
  `stylePath: "./playwright/support/screenshot.css"` (Db2). The CMS demo and
  resume-builder have no screenshot specs.
- **`playwright/support/screenshot.css` (new, both editors):**
  `nextjs-portal { display: none !important; }`.
- **`support/visual.ts` (both):** `SnapshotOptions.maxDiffPixelRatio`
  becomes `maxDiffPixels` (Tb3).
- **`visual.spec.ts` (recipe):** `EDIT_FORM_IMAGE = { maxDiffPixels: 1_500 }`
  for edit form populated, edit form with slug conflict, and markdown source
  mode (Db3). The search reveal control's 5 % override is gone (Db4).

**Method.** Measured in CI's Playwright image (`docker-pw.sh`, Playwright
1.64.1), against the committed 41d2 baselines. A temporary, uncommitted
change made every capture compare at threshold 0 and 0 px, with a soft
assertion so that each test reached all its captures. Every capture that was
not byte-identical left an `-actual.png`. A script then recounted each one
with Playwright's own comparator (`getComparator("image/png")`) at
thresholds 0, 0.05, 0.1 and 0.2. Runs: the 12 recipe screenshot specs with
`--repeat-each=3 --retries=0` (138 captures per run) in build mode, then in
dev mode before and after hiding the badge. Portfolio's `visual` spec ran
the same way (33 captures per run) in build and in dev mode.

**Measured noise.** Differing pixels against the baseline, worst of 3
captures; every capture not listed was byte-identical.

| Capture                                                | Build, t=0 | Build, t=0.2 | Dev, t=0 | Dev, t=0.2 |
| ------------------------------------------------------ | ---------- | ------------ | -------- | ---------- |
| `edit-form-populated`                                  | 13 034     | 206          | 12 703   | 10         |
| `edit-form-overwrite`                                  | 10 202     | 87           | 13 034   | 27         |
| `markdown-source-mode`                                 | 9 122      | 87           | 11 531   | 206        |
| `git-page`, `make-page-specs`, `yield-multiplied-half` | 1          | 0            | 0–1      | 0          |
| the other 40 recipe baselines                          | 0          | 0            | 0        | 0          |
| portfolio, all 11                                      | 0          | 0            | 0        | 0          |

- **The edit-form noise is the "Recipe 6" preview image.** The diff's box
  sits on the downscaled image (x 459–825, y 762–870) and nowhere else on
  the page. Chromium resamples it slightly differently from run to run.
  Across all 18 build and dev captures of these three pages, the most the
  image moved was **599 px at t=0.2**: a dev capture from the first dev run,
  with the badge's pixels counted separately.
- **Dev mode before the stylesheet.** Next's badge added a constant 912 px
  to every desktop capture, and 200–950 px on mobile (Tb2). The first fix,
  a `style` option, changed nothing (Tb1). The re-run with `stylePath`
  gave the table's dev columns.
- **A functional dev-only failure, not visual.** `command-palette.spec:151`
  ("live search … Enter navigates") failed once per full dev run, as the
  first test against a cold `next dev`. It took no screenshot, and CI
  retries it. It is outside 42b's scope and left as observed.

**Staleness caught (step 4).** I compared each of the 57 baselines as they
stood before 41d2 (`c3101dfd^`), as the expected image, against today's
41d2 baseline, as the actual image (today's page in CI's image). The
comparator was Playwright's, with each rule as the config would apply it.
50 of the 57 differ. The other 7 show no difference at threshold 0.2: the
three Make images, two palette rows, paste-replace, and the reveal control
(147 px at 0.1).

| Rule                                       | Old baselines that now fail |
| ------------------------------------------ | --------------------------- |
| `maxDiffPixelRatio: 0.02` (before)         | 0 of 57                     |
| `maxDiffPixelRatio: 0.002`                 | 32                          |
| `threshold 0.2` + `maxDiffPixels: 800`     | 32                          |
| `threshold 0.2` + `maxDiffPixels: 250`     | 44                          |
| **`threshold 0.2` + `maxDiffPixels: 100`** | **48**                      |

Examples that passed at 0.02 and fail now:

- `empty-state/homepage-empty`: 563 px. The diff is exactly 41f's 3:1
  search-input border.
- `visual/recipe-detail-signed-out`: 1 156 px, from 41f's input and
  checkbox borders.
- `empty-state/bookmarks-empty`: 17 592 px. This is July's "My Bookmarks"
  page from Tp1.

The two that still pass are `footer-mobile` (13 px) and `homepage-mobile`
(76 px). Both changed only text antialiasing: the wordmark is drawn
grayscale in one and subpixel in the other. A redesign moves more than
that.

**Decisions**

- **Db1 — One absolute budget, `maxDiffPixels: 100` at threshold 0.2.** A
  ratio scales the budget with page height: 0.002 of the 1280×3300 edit
  form is 8 400 px, and a redesigned input border is ~500 px. The noise
  outside one image is 0 px at t=0.2 (at most 1 px at t=0), so the margin
  is wide, and 100 px is still 5× under the smallest real change measured
  (563 px). A lower `threshold` (0.1) raised noise and real changes by
  about the same factor (edit-form noise 206 → 1 094 px,
  `homepage-empty` 563 → 3 238 px), so it bought no separation.
- **Db2 — Hide Next's dev badge from captures** with a `stylePath`
  stylesheet, not `devIndicators: false` in `next.config`. That keeps the
  change test-only: no Next or Turbopack config, nothing for the
  main-checkout build to trace, and Roger keeps the badge in his own
  `next dev`. In production the rule matches nothing.
- **Db3 — The edit form's image gets a per-call 1 500 px; it is not masked.**
  That is 2.5× the worst 599 px, and still about 13× under the ~19 000 px
  the edit form moved between July and 41d2. A mask would need three
  baselines regenerated, and 42a may regenerate the same edit-form PNGs
  for its outline borders. This choice touches no PNG.
- **Db4 — The reveal control's 5 % (`maxDiffPixelRatio: 0.05`, #132) is
  removed.** Its reason was host-drawn baselines against CI's fonts; since
  41b every baseline is drawn in CI's image. Its noise measured 0, and the
  config's 100 px is 2.4 % of that 118×36 element. Left in, Tb3 would have
  made it a no-op anyway.
- **Db5 — No baseline regenerated.** The measurement found none already
  off: every byte-different capture is the image noise above.

**Gates**

- Recipe, the 47 tests that take a screenshot, picked by a `--grep` over
  their titles in the 12 spec files (all 46 baselines), with
  `--repeat-each=3 --retries=0` in CI's image:
  - **build: 141 passed** (4.8 min).
  - **dev: 141 passed** (6.2 min).
- Portfolio `visual.spec` (11 baselines), `--repeat-each=3 --retries=0`:
  - **build: 33 passed**.
  - **dev: 33 passed**.
- **After merging main** (42a's outline borders, 42c1 and 42e):
  - Every runner above ran again. The recipe selection grew to 50 tests
    with `holidays.spec` and `recipe-cooking-order.spec` (51 baselines).
  - Recipe: **build 150 passed** (5.1 min), **dev 150 passed** (6.6 min).
  - Portfolio: **build 33 passed**, **dev 33 passed**. 42a's shared
    button and toggle change moves no portfolio capture.
- No retries anywhere; no flaky test, no exit 137.
- `pnpm --filter recipe-editor typecheck`: clean before and after the
  merge. It includes `playwright/**`, so it checks every
  `snapshotPage` / `snapshotLocator` caller against the new
  `SnapshotOptions`.
- `pnpm --filter recipe-website exec tsc --noEmit`: clean.
- Portfolio editor `tsc --noEmit`: clean.
- `pnpm exec vitest run`: **119 files, 2 410 tests passed**.
- Main-checkout-shaped build: not run. Nothing here is in Next's build
  graph.

**Roger to confirm**

- The 100 px budget. If CI's runners rasterise differently from this
  machine's Docker, the PR's own CI will be the first to say so: its Recipe
  shards run these specs in dev mode. No CI run was available before
  review.
- 1 500 px for the three edit-form pages, rather than masking the preview
  image. A mask would bring them under the 100 px rule, but needs three
  baselines regenerated.
- Hiding `nextjs-portal` in captures. That also hides a dev-mode error
  overlay from a screenshot; the specs' own assertions still fail on the
  error.

#### Traps (42b)

- **Tb1 — `toHaveScreenshot` has no `style` option.** That option belongs to
  `page.screenshot`; the matcher takes `stylePath` (a CSS file, relative to
  the config) and silently ignores an unknown `style` key. 42b's first
  attempt to hide Next's dev badge passed `style` and changed nothing, which
  cost a 27-minute rerun.
- **Tb2 — `next dev` draws a badge on every page.** It is the "N" at the
  bottom left, a fixed element: 912 px on every desktop capture, 200–950 on
  mobile, and it lands at the bottom of a full page that scrolled to its
  end. Baselines are production renders, while CI's Recipe shards and the
  Portfolio job run dev. So any budget under ~1 000 px fails every dev-mode
  page unless `playwright/support/screenshot.css` hides `nextjs-portal`.
- **Tb3 — `maxDiffPixels` beside `maxDiffPixelRatio` means the smaller one
  wins.** Playwright's comparator takes the minimum when both are set, per
  call and config alike. A per-call ratio "loosening" a page under the 100 px
  config would tighten nothing and loosen nothing. `SnapshotOptions` now
  offers `maxDiffPixels` only.
- **Tb4 — Staleness under the budget still hides.** Plain
  `--update-snapshots` (`changed`) never rewrites a baseline that passes,
  so a page can drift by up to 100 px per capture (1 500 on the three edit-form
  pages) unseen. That is a few glyphs, not an input border. Rewrite with
  `--update-snapshots=all` when in doubt (41-Dp1).

### 42c1 — Recipe page in cooking order (L)

Canvas B's recipe board, with C's three columns on extra-wide screens.

- **Layout.** Desktop: ingredients in a sticky side column, following the
  `.sticky-chrome` rules, never a raw `sticky` (`ui-overhaul.md` :1963).
  Steps carry a "uses:" list of their confidently matched lines (D3).
  Heads-up notes above the steps. Keep the meta bar, drink spec, jump
  links, Timeline and Appears in.
- **Matching:** a new pure `common/util/stepIngredients.ts` on
  `ingredientNames.ts` (`parseIngredientLine`, `toName`, `stripMarkup`),
  with unit tests on real-shaped fixtures, no-match cases included.
- **Heads-up:** only "the day before", "overnight", "1 day in advance",
  "chill … hours", "make ahead"-style patterns; show the matching sentence;
  a test list of positives and negatives.
- **Three columns at ≥ ~1600 px:** ingredients | steps | notes, Timeline
  and Appears in. A per-browser switch in the Appearance menu modelled on
  sticky chrome (`AppLayout/stickyChrome.ts`: key, pre-paint script, an
  `<html>` attribute; `useStickyChrome.tsx`; `nav.tsx`). Default on; below
  the breakpoint nothing changes.
- Files: `common/components/View/index.tsx` (`RecipeView`),
  `View/Ingredients/`, `View/Instructions/`, `View/shared.tsx`, the editor
  and export recipe routes.
- Tests: `recipe.spec`, `yield.spec`, `ingredient-preview.spec`,
  `timeline.spec`, `sticky-chrome.spec`; new specs for matches, heads-up
  and the wide switch. Baselines `recipe-detail-*`, `recipe-6-multiplied`,
  `recipe-mobile`, `yield-multiplied-half`,
  `featured-recipe-detail-signed-in`. The "Multiply" label and the testids
  stay.

#### Results (42c1)

**What changed.**

- `common/util/stepIngredients.ts` (pure): `matchStepIngredients(ingredients,
instructions)` → entry → step → line indices. Both sides go through
  `ingredientNames`' one pipeline (`parseIngredientLine` for a line's names,
  `toName` per clause of the step), and a name matches only as consecutive
  whole words inside one clause (the step is split at punctuation first).
  `stepNumbers` (its own module, so the client list doesn't ship
  `ingredientNames`) numbers steps straight through groups.
- `common/util/headsUp.ts` (pure): `findHeadsUps(instructions, timelines)` →
  up to 3 `{sentence, step?, source}`; `HEADS_UP_PATTERNS` is the whole list.
- `View/HeadsUp.tsx`: "Plan ahead" on `accent`, each note "Step N says
  “…”", the step a link to `#step-N`.
- `View/Instructions/`: every step a panel (number circle, checkbox + text,
  then its "Uses" list), a group as a heading with "steps a–b"; step ids
  `step-N`. `View/Ingredients/`: `IngredientLineText` (one rendering for the
  list and the "Uses" chips), the list labelled "Ingredients", and from `lg`
  the whole column is a sticky rail.
- `View/recipe.css` (both `globals.css` import it): one DOM, grid areas —
  one column below `lg`; from `lg` heads-up across the top, ingredients |
  steps (canvas B), body capped at 72rem; from 100rem, unless switched off,
  ingredients | steps | heads-up, cook schedule, Appears in (canvas C), cap
  102rem.
- `AppLayout/wideRecipe.ts` + `useWideRecipe.tsx`: the "Wide recipe columns"
  On/Off switch in Appearance (desktop popover and the phone sheet), key
  `recipe-wide-columns`, `data-recipe-columns="two"` on `<html>` only when
  off, a pre-paint script, `WideRecipeSync` in `AppProviders`.
- `RecipeView` computes matches and heads-ups on the server (both apps; the
  export renders them statically).

**Decisions.**

- **Dc1 — names, then a unique head.** A line goes by every alternative
  `parseIngredientLine` gives it (an infusion's loose flavour excluded) plus
  the text of any link in it (a sub-recipe's name). It matches on a whole
  name; or, for a name of 2+ words, on its head (the last word, or the word
  before a shape word: `half`, `piece`, `cube`, `chunk`, `strip`, `leaf`,
  `sprig`) when no other line's name contains that word. Heads never used
  alone: `ingredientNames`' generic heads (`juice`, `oil`, `water`…), its
  derived forms (`zest`, `wedge`…), and a short list of words that are verbs
  or the dish itself (`puree`, `paste`, `rub`, `glaze`, `cocktail`,
  `mixture`, `filling`, `frosting`, `wash`…). `pepper` stands for a name
  only when the name says black, white, ground or cracked: "salt and pepper"
  is never the bell pepper.
- **Dc2 — a shared name shows nothing.** A name is shared when another
  line's name _contains_ it as consecutive words, not only when it equals it
  (review of 0283b66f): two butter lines, salt in three places, eggs in the
  cornbread and the stuffing, "unsalted butter" beside "butter, for
  greasing", "bread flour" beside "flour, for dusting", "red bell pepper"
  beside "salt and pepper" — "the butter", "the flour", "the pepper" are
  listed for neither (D3). One exception, as confident as the rest: a step
  inside a group whose name is an ingredient heading's (`Crust` / `For the
crust:` / `Make the crust`, all `sectionKey` `crust`) weighs only that
  heading's lines against each other.
- **Dc3 — the longer name claims its words.** An occurrence inside a longer
  occurrence of another line's name belongs to that line ("brown sugar" is
  never also a bare `sugar` line's), counting ambiguous long names too.
- **Dc4 — `toName`'s synonyms apply to both sides.** "No synonyms" is read
  as no _new_ list: the step goes through the same `toName` the line does,
  so its existing rewrites (scallion → green onion) stay symmetric, and its
  compounds (`baking powder`, `egg yolk`, `ginger beer`) make "powder",
  "egg" and "beer" unable to match inside them.
- **Dc5 — the chip is the line, whole.** The "Uses" chip renders the stored
  line with the list's own `IngredientLineText` (Multiplyable, `markOunces`),
  so scaling and oz/ml/parts are identical by construction — no re-parse.
  The canvas's shortened names ("fresh thyme") would have needed a second
  reading of the line; not done. Consequence: a line's text is on the page
  twice, so unscoped `getByText(<line>)` in specs is ambiguous — two specs
  were scoped to `getByRole("list", { name: "Ingredients" })` (see Traps).
- **Dc6 — the rail is plain `sticky` at `--sticky-chrome-offset`.** Like
  portfolio's index plate and `/make`'s shelf (`InventoryPanel`): pinned
  beside the steps even when the masthead releases (Sticky headers Off, or a
  short viewport under Auto), its top then `1rem` instead of
  `header + 1rem`; it scrolls itself past the viewport's height. The
  Ingredients header inside keeps `.sticky-chrome` (so the policy, the print
  rule and `sticky-chrome.spec` are unchanged) and pins to the rail's top
  from `lg` (`lg:top-0`).
- **Dc7 — heads-up patterns.** "the day/night/evening before", "overnight"
  (not before oats, oatmeal, French toast, breakfast, casserole, chia,
  pudding, egg bake, cinnamon rolls), "N/a day(s) in advance|ahead|before",
  "make ahead / make-ahead / make it ahead", and "chill|refrigerate|marinate
  … N hour(s)" within one sentence and 60 characters, with N ≥ 2 or "at
  least N" — never "up to N hours" or "30 minutes to 1 hour". "Overnight"
  and the hours phrase don't count in a sentence about keeping what is made
  (leftovers, store, keeps). Read from step text
  and cook-schedule notes; not from the description (marketing copy: "Follow
  my make-ahead instructions below" is not a step). Each sentence once, at
  most 3, quoted with its step number.
- **Dc8 — steps number straight through groups** ("Stuffing · steps 3–7",
  canvas B), so a heads-up's "Step 4" and the list agree. Before, each
  group restarted at 1.
- **Dc9 — the third column is heads-up, cook schedule, Appears in.** The
  brief's "notes" read as the heads-up notes; the description stays in the
  hero. Below 100rem, and with the switch off, the two-column layout.
- **Dc10 — the switch's storage.** Default on and never persisted (the
  `useListMode` convention): only "off" is stored; the attribute is set only
  when off. Here the pre-paint script _is_ flash avoidance — the column
  count moves the layout.

**Deliberately not built (canvas B items that are 42c2's or later):** the
"Now" step, "Done — next step", a collapsed finished stage, stage chips, the
"Lit: what step 4 uses" highlight in the rail, and B's compact hero (176px
photo, action column) — the hero is unchanged.

**Matching on real shapes — true and false positives.** From the unit
fixtures (copied shapes of Sally's cornbread stuffing, a two-section pie, a
pumpkin pie with a linked crust, a Moscow mule, the linked-recipes fixture)
and the e2e fixtures' recipes run through the matcher:

- True: stuffing step 4 → onion, celery, thyme ("thyme leaves" headed by
  `thyme`), sage, parsley, black pepper, sausage (unique head of "uncooked
  mild Italian sausage"); step 3 and 5 → chicken broth (head `broth`); step 5
  → pecans (`pecan halves` headed by `pecan`). Pie: the crust's flour, salt,
  butter and the filling's eggs, brown sugar, salt, each by section. "roll
  out the chilled pie crust" → `[Pie Crust](…)`. "the kefir with the baked
  potatoes" → the kefir link and "mashed potatoes, leftover from [Baked
  Potatoes](…)". Mule: vodka, cranberry juice cocktail, lime juice, ginger
  beer. "the egg yolk" → "1 egg + 1 egg yolk" (head `egg yolk`). Carnitas
  (fixture): oil,
  pork shoulder, salt, onion, garlic, lime juice, chili powder, oregano,
  cumin, broth.
- True, but late: stuffing step 5's "sausage mixture" lists the sausage
  again; yogurt potato bread's last step "brush with melted butter" lists
  the dough's 2 tbsp butter (the brushing butter is extra). Kefir lists "1
  quart jar" (a jar listed as an ingredient, named in the step).
- Correctly none (D3): "Heat butter" and "whisk the broth and eggs" in the
  stuffing (two butter and two egg lines; no ingredient headings to scope
  by); "season with salt" outside the pie's sections; "the sugar" with
  granulated and brown sugar; "Top with beer" vs ginger beer; "a lime
  wedge" vs lime juice; "slice in half" vs pecan halves; "peppery" / "boil";
  "floured counter" vs flour; "the cornbread ingredients" names nothing.
- False negatives accepted: canvas B's step 4 butter and salt, step 3 eggs
  (shared names); "cream" for "heavy cream" (a compound); "olive oil" in a
  step when the line is "any cooking oil (… like olive oil …)" (aliases are
  not names here); "the egg" beside "1 egg + 1 egg yolk" and "1 egg, for the
  egg wash" (either); the kefir fixture's "milk" (inside "milk kefir
  grains"); "the sugar" beside "brown sugar" and "sugar".
- False positives: the first commit's matcher compared whole names for
  equality only, so a bare-name line won over the longer names containing
  it — the review found "butter, for greasing" listed for "Cream the
  butter", "flour, for dusting" for "Mix the flour", "sugar, for
  sprinkling", "salt and pepper" for "the bell pepper" and the green bell
  pepper for "season with salt and pepper", and the egg-wash egg for "add
  the egg". Fixed by Dc2's containment rule and the `pepper` qualifier;
  each shape is now a unit test. None left in the e2e fixtures beyond the
  "late" ones above.

**Heads-up, positives and negatives** — the test list in
`test/headsUp.test.ts` (17 positives, 19 negatives): "Prepare 1 day in
advance!", "Set aside to cool overnight.", "Chill 3-4 hours until firm.",
"Refrigerate at least 6 hours", "Marinate … 4 to 6 hours", "Make ahead: …",
"can be made 2 days ahead" count; "the overnight oats", "Let rest 5
minutes.", "Chill for 30 minutes.", "Chill the glass.", "Marinate for 20
minutes.", "Let the dough rise for 2 hours.", "Simmer for 2 hours.", and
(from the review) "Leftovers can be refrigerated for up to 48 hours.",
"Marinate for 30 minutes or up to 2 hours.", "Chill the dough for 30
minutes to 1 hour.", "Refrigerate for 1 hour, or until firm." don't.
No e2e fixture recipe has a heads-up; the new spec writes one through the
API.

**Also fixed:** a recipe with neither a photo nor a video drew an empty
16:10 (phone) / 24rem (desktop) frame above itself; it now draws none
(visible in the featured-recipe baseline and on the new spec's pie).

**Gates** (all through the capped wrappers):

- `pnpm --filter recipe-editor typecheck` ✅ and `pnpm --filter
recipe-website exec tsc --noEmit` ✅ (the export builds the same
  `RecipeView`).
- `pnpm exec vitest run`: 122 files, 2487 tests ✅ (new:
  `stepIngredients` 29, `headsUp` 42, `wideRecipe` 6).
- Playwright, Docker, build mode: `recipe`, `new-recipe`, `yield`,
  `ingredient-preview`, `timeline`, `sticky-chrome`, `bar-tools`,
  `accessibility`, `recipe-cooking-order`, `visual`, `mobile` — 202 passed;
  after the review fixes and the photo-frame fix, `recipe`, `new-recipe`,
  `recipe-cooking-order`, `visual`, `mobile`, `sticky-chrome`,
  `missing-media`, `youtube-video`, `yield` — 128 passed.
- Dev mode once (Docker), the new and changed specs (`recipe-cooking-order`,
  `sticky-chrome`, `recipe`, `new-recipe`): 84 passed, 1 flaky —
  `new-recipe.spec.ts:35` (naan import) timed out at 10 s waiting for
  "Multiply" on the first recipe-page visit of the run (dev's cold compile)
  and passed on retry.
- Baselines, regenerated in Docker only: `recipe-detail-signed-out`,
  `recipe-detail-signed-in`, `featured-recipe-detail-signed-in`,
  `recipe-6-multiplied`, `recipe-mobile`, and new `recipe-wide-columns`
  (1680 × 1000). `yield-multiplied-half` did not move. Compared with the
  canvas: B's two-column body (ingredients panel left, step panels with
  number circles and "Uses" chips, the accent heads-up with its calendar
  icon) and C's three columns match in structure; deliberately different —
  the hero (unchanged, not B's compact one), chips carrying the whole line,
  a checkbox beside the number circle (B ticks with the circle), no "Now"
  step. `recipe-mobile`'s full-page shot draws the sticky tab bar over the
  step (the known full-page trap; unchanged behaviour).
- Axe (WCAG 2.2 tags): the existing recipe-page sweeps (every preset ×
  light/dark) and the new spec's pie with heads-up and "Uses" in light and
  dark at 1680 — green. Phone: no sideways scroll (new `@mobile` check).

#### Traps (42c1)

- **A line's text is on the page twice now.** The "Uses" chips render the
  ingredient line itself, so an unscoped `page.getByText("1 1/2 tsp salt")`
  on a recipe page whose step names that line is a strict-mode violation.
  Scope to `getByRole("list", { name: "Ingredients", exact: true })` (the
  list is labelled for this) or to a step's `getByRole("list", { name:
"Uses" })`. `recipe.spec` and `new-recipe.spec`'s katsudon check were
  scoped; CI's full shards are the check for any other.
- **A pre-hydration assertion that polls proves nothing** unless the page
  cannot hydrate: the sync component sets the same attribute moments later.
  Abort `**/_next/static/**/*.js` first (both pre-paint specs now do).

**Roger to confirm.**

- The rail stays pinned with Sticky headers Off (Dc6) — or should Off
  release it too?
- The third column holds the heads-up, schedule and Appears in, not the
  description (Dc9).
- Shared names show nothing, even where canvas B listed them (Dc2).
- The "Uses" chip shows the whole line, not B's shortened name (Dc5).
- Phone: the "Uses" lists are shown, at 12px, rather than hidden as B's
  phone board does (no board drew a food recipe's steps on a phone).
- Step numbers run through groups (Dc8).
- B's compact hero not adopted; the hero is unchanged.

### 42c2 — Cook view, timers, drink count (M–L)

- **Timer buttons in step text:** `parseTimeText`
  (`editor/controller/llm/timeText.ts`) moves to `common/util/` and is
  re-exported so the editor's LLM code is unchanged. A markdown override
  like `VideoTime` turns "25 minutes" / "1 1/2 hours" into a timer button:
  tap to start, a visible countdown, sound and vibration after a user
  gesture; several timers at once, surviving navigation within the page; on
  the page and in the cook view.
- **Cook view (B)** (`View/FocusView/index.tsx`): one step at a time, Back
  / Done, the step's matched lines (42c1), a "show all steps" toggle; ticks
  persist per recipe in sessionStorage (D1: not localStorage); the wake lock
  and Esc stay.
- **Drink scaler counts drinks:** for a drink (drink spec or `drink` tag)
  the scaler reads "1 drink / 2 drinks / 4 drinks" over the same multiplier
  (`View/Multiplier/`, `ScaledYield`), units from the `UnitProvider`.
- Tests: `bar-tools.spec`, new cook-view and timer specs on a frozen clock,
  `parseTimeText` tests in its new home (`test/llmExtract.test.ts` and
  `tidyReading` keep passing).

#### Results (42c2)

**What changed.**

- `common/util/timeText.ts`: `parseTimeText` moved here from the editor's
  `controller/llm/timeText.ts`, which now only re-exports it (the LLM code
  and `llmExtract`/`tidyReading` are untouched). New beside it:
  `findStepTimes(text)` — every duration in a step's text, with its
  position, as a timer could run it; `durationWords`, `formatCountdown`.
- `common/util/kitchenTimers.ts` (pure): timers as a list with **end
  times** — `startTimer`, `pauseTimer` (keeps what is left), `resumeTimer`,
  `removeTimer`, `finishDue` (marks the ended ones done and answers them,
  once each), `remainingMs`. A tab that slept reads right on waking.
- `View/Timers/`: `TimersProvider` around the whole recipe view (page and
  cook view share it, so a timer outlives the view opening and closing,
  scrolling and the scaler); a 500 ms clock only while a timer runs, and a
  check on `visibilitychange`; the alarm — a Web Audio chime (the context is
  woken inside the tap that starts a timer), `navigator.vibrate`, and a
  visible done state that stays until cleared; one polite live region
  ("Timer started: …", "Timer done: …"), nothing per second.
  `StepText` renders a step's markdown with a **render rule** that splits
  text nodes around each duration into a `TimerButton` (idle → running with
  its countdown → paused → done). `TimerTray`: floating bottom-right on the
  page (above the phone tab bar), inline and sticky at the top of the cook
  view (canvas C), each row with the step and words, a `role="timer"`
  countdown, pause/resume and cancel/clear.
- `View/FocusView/` (canvas B): **One step / All steps**. One step: "Step 3
  of 9", B's step bar, the group name, the step big with its checkbox, "For
  this step" — 42c1's matched lines, scaled, as checkboxes — and "All
  ingredients" folded below; a bottom bar with Back and Done ("Done · step 4"
  and the next step's title or words; "Done · last step"; then "Last step
  done", disabled). Done ticks the step and moves on. All steps is the
  previous checklist view. The scaler sits once under the header in both.
  Wake lock, Esc, focus on Close, scroll lock unchanged.
  `cookProgress.ts`: ticks (steps and ingredients), the step on screen and
  the layout, per recipe under `cook-view:<slug>` in **sessionStorage**
  (D1), every read and write guarded, indices past the recipe's end dropped.
- Drinks: `common/util/drinkCount.ts` (`isDrinkRecipe`, `drinkYieldBase`,
  `drinkCountLabel`, `multiplierForDrinks`). `MultiplierProvider` takes a
  `drinkBase`; on a drink the scaler is a "Drinks" group — "1 drink · 2
  drinks · 4 drinks" — and a "Drinks" field over the same multiplier, and the
  meta bar's Yield reads "4 drinks". Food keeps "Multiply", ½× · 1× · 2× and
  every testid.
- `StyledMarkdown` (component library) passes a `renderRule` through.

**Decisions.**

- **Dc2-1 — a range starts its low end.** "45 to 50 minutes" runs 45
  (start checking at the earliest the recipe gives); the button shows the
  words as written and its name says "Start timer at 45 minutes: 45 to 50
  minutes". `findStepTimes` keeps the high end (`maxSeconds`). Times: hours,
  minutes, seconds, hyphenated ("a 10-minute rest"), compound ("1 hour 15
  minutes"), "30 minutes to 1 hour", "an hour", "half an hour", "an hour and
  a half"; not days, not over 24 hours ("marinate 48 hours" is a plan), not
  "a second" (the second egg), not "overnight", "350 degrees", "2 cups" or
  "minute 50". A hyphen before a fraction makes a mixed number, never a
  range ("1-1/2 hours" is 90 minutes, "2-1/2 to 3 hours" starts at 2½ —
  from the review), and a range's ends may be compound ("1 hour to 1 hour 30
  minutes"). A number written as `<Multiplyable>` before "minutes" is not
  read (it is a component, not text) — none of the fixtures does it.
- **Dc2-2 — the timer button's name.** The brief's example was "Start 25
  minute timer"; the name is "Start timer: 25 minutes" (running: "Pause
  timer: 25 minutes · 24:13 left"), so the visible words are inside the name
  (41f, WCAG 2.5.3) and it still says what it does. The button sits inside
  the step's checkbox label, so the step checkbox gets its own name, the
  step's plain words (`util/stepPlainText`) — otherwise it would include the
  button's name and change twice a second while the timer runs (review). A
  tap on the button is the button's (the label ignores taps on interactive
  content, and the handler stops it).
- **Dc2-3 — a render rule, not a text rewrite.** Injecting `<StepTimer>`
  tags into the markdown would meet 41c's Tc3 capture at a block's start;
  the rule works on parsed text nodes, so code spans and link text (a button
  in a link is invalid) are left alone. markdown-to-jsx's `state.inAnchor`
  is not set at render time, so the rule counts link depth itself. Ids are
  `step-<n>-<k>` (the k-th time in step n, numbered through groups as 42c1's
  Dc8), the same on the page and in the cook view.
- **Dc2-4 — the bar view opens on All steps.** A drink is a short list to
  pour; the cook view opens on One step. Either is one tap away, and the
  choice is kept per recipe with the ticks.
- **Dc2-5 — sessionStorage, and what it keeps.** Steps done, ingredients
  gathered, the step on screen and the layout, per recipe for the tab's
  session (D1). The page's own step checkboxes stay unpersisted, as before.
- **Dc2-6 — a drink's count comes from its yield.** "1 drink", "2
  servings", `<Multiplyable baseNumber="2" /> cocktails`, "Serves 4", "2" →
  that many drinks at 1×; no yield → 1. A yield that counts something else
  ("1 pitcher", "about 6 cups", "2 to 4 servings") keeps the batch scaler —
  "1 drink" would misname a punch bowl. The presets are counts (1, 2, 4), so
  with a yield of 2, "1 drink" is ½× and no preset is pressed at 1× when
  the yield is 3.
- **Dc2-7 — the trays' places.** Page: fixed bottom-right from `sm`, full
  width above the tab bar on a phone (canvas C's desktop bar sits above the
  steps; fixed keeps it in sight while scrolling). Cook view: sticky at the
  top of the overlay, as C's phone board. While a tray shows, the page's
  `scroll-padding-bottom` (or the cook view's `scroll-padding-top`) makes
  room for it, so a focused control scrolled into view is not under it
  (2.4.11).
- **Dc2-8 — focus in the cook view (review).** Back on the first step and
  Done on a finished last step are `aria-disabled`, not `disabled`, so the
  button in hand keeps focus instead of dropping it to `<body>` (and the next
  Tab out of the dialog). Done moves focus to the new step's section, so it
  is read out. The cook view has its own live region for the timers while
  open — one outside an `aria-modal` dialog may go unheard — and the page's
  stays quiet meanwhile, so nothing is said twice.

**Fixes from the gates.** The first Docker build-mode run (148 tests: 143
passed, 5 failed) found four real faults, fixed in 4f3a0ccf:

- **Sideways scroll on a phone** (`recipe-cooking-order` and the cook
  view's `@mobile` tests): a step's text pieces and timer buttons were
  separate items of the step label's no-wrap flex row (see Traps). The
  page's `StepText` now sits in one `<span>`, as the cook view's already
  did.
- **Two `id="multiplier"`** while the cook or bar view is open: both labels
  named the first field, so the page's scaler had no name. The field id now
  comes from `useId`.
- **Contrast**: Done's small "Done · step 2" line at 85% opacity was 4.34:1
  on the primary fill; it is full strength now.
- `cook-view.spec`: countdown reads allow two seconds (time flows under
  `clock.install`), a `filter({ has })` locator relative to the row, and the
  phone test pauses the clock (`pauseAt`) so its screenshot holds still.

**Gates** (all through the capped heavy slot; Playwright in Docker).

- `pnpm --filter recipe-editor typecheck` ✅ and `pnpm --filter
recipe-website exec tsc --noEmit` ✅ — after each merge of `origin/main`
  (42a/42e, then 42h).
- `pnpm exec vitest run`: 127 files, 2581 tests ✅ (on 4f3a0ccf, before
  the merges; new: `timeText`, `kitchenTimers`, `cookProgress`,
  `drinkCount`, `stepTimers`; `llmExtract` and `tidyReading` untouched).
- Playwright, build mode, after the fixes and the 42a/42e merge:
  `cook-view`, `visual`, `mobile` — 34 passed (writing the new phone
  baseline); `bar-tools`, `recipe`, `yield`, `accessibility`,
  `recipe-cooking-order`, `cook-view` — 152 of 153 passed, the one a moved
  baseline (below); regenerated, `recipe-cooking-order` 12 passed.
- Playwright, dev mode once: `cook-view`, `bar-tools` — 12 passed.

**Baselines** (Docker, build mode).

- New: `cook-view.spec.ts/cook-view-mobile-mobile.png` — the cook view on a
  phone at step 4 of 4 with a 50-minute timer 12 minutes in: canvas B's
  progress, step bar and Back / Done bar, C's tray at the top, a running
  and an idle timer button in the step.
- Moved: `recipe-cooking-order.spec.ts/recipe-wide-columns-e2e.png` —
  steps 1 and 4 show "2 hours" and "50 minutes" as timer buttons (C); the
  page is 2 px taller. No `visual` or `mobile` baseline moved (their
  fixtures' steps name no times), nor any drink page's.

**Roger to confirm.**

- A range runs to its low end (Dc2-1).
- The timer button's name wording (Dc2-2).
- The bar view opens on All steps (Dc2-4).
- A drink whose yield counts something other than drinks keeps "Multiply"
  (Dc2-6); presets are fixed counts 1 / 2 / 4.
- The page's timer tray floats bottom-right rather than sitting above the
  steps as in canvas C's desktop board (Dc2-7).
- Not built from the canvases: B's "1×" scale button in the cook view's
  header (the full scaler sits under the header instead), C's big "05/08"
  step numeral and dots, a step's ticks for ingredients in the page's own
  "Uses" chips.

#### Traps (42c2)

- **markdown-to-jsx unwraps a lone node.** A paragraph that is one text
  node comes back as that node, with no wrapper; when a `renderRule` turns
  it into a Fragment of pieces, the pieces land directly in the parent. In a
  flex parent each becomes its own item, their min-contents add up, and a
  no-wrap row overflows a phone. Give rendered markdown its own box inside a
  flex row.
- **A fixed id in a component rendered twice.** The page and the cook /
  bar view each render the scaler; `id="multiplier"` named only the first
  field. Use `useId` for anything the cook view can duplicate.
- **`page.clock.install` lets time flow.** After `fastForward` real time
  still passes before the read, and a rounded-up countdown can already be a
  second lower: allow it, or `pauseAt` first — and always pause before a
  screenshot of a running countdown, or `toHaveScreenshot` never sees two
  equal frames.
- **`filter({ has })` takes a relative locator.** One built from the outer
  locator (`tray.getByRole(…)`) carries its whole chain, so each row is
  searched for a dialog with a tray inside it, and nothing matches; build it
  from `page`.

### 42e — Holidays: the almanac and the menu pages (M–L)

- **Data:** the `holidays` root's children (Thanksgiving, Christmas with
  alias `christmas-cookies`, Halloween; more after 42k). Dates per D4
  (`nextOccurrence`, `countdownLabel`, `orderByNextOccurrence`,
  `withinComingUpWindow`).
- **`/holidays`, the almanac** (homepage canvas C): a to-scale timeline of
  the next ~12 months of holidays that have recipes, with countdowns
  (reusing `TimelineStrip/`); a card per holiday linking to its page; dates
  from the server's day first, then the browser's (the homepage ComingUp
  pattern; U1's masked `<time>` trap).
- **`/holidays/[slug]`, the menu** (`/drinks` canvas C, generalised): a
  printed-menu look, dot-leader columns grouped by course (the course
  facet) for dishes and by style for drinks; a kind toggle (recipes /
  dishes / drinks) reusing `MakePage/kinds.ts` and the `MakeQuestion`
  kind-menu pattern; the countdown, the term's description and image, a
  link to `/make?q=tag:<slug>`.
- Data reads reuse `resolveTermPage` (`readTermPage.ts`) or a slimmer read.
  Routes in both apps, `generateStaticParams` on the export. Linked from
  the term pages, the nav if there is room, and the footer.
- Tests: a new `holidays.spec` on a frozen clock (the `drinks-bar` fixture
  has Halloween and Christmas); unit tests for the view model; axe;
  baselines for both pages, e2e and mobile.

#### Results (42e)

**What changed.**

- **`/holidays`, the almanac** (homepage canvas C): a header ("The year
  ahead · N holidays", today's date), a ruler of the next 365 days from
  `md` up — a tick on the first of each month with the year on January,
  a dot per dated holiday, labels stacked in up to three lanes when they
  crowd (`rulerLanes`: Christmas and New Year's) — then **Next up**, three
  countdown cards (the soonest larger, its number in the accent; picture,
  date, "9 dishes · 3 drinks", its first three recipes pinned first, "The
  Halloween menu"), **Later in the year** as one row each, and **Any time**
  for holidays with no rule. Files: `common/components/HolidaysPage/`
  (`index.tsx`, `Almanac.tsx`).
- **`/holidays/<slug>`, the menu** (/drinks canvas C, generalised): the
  "Holidays · counts" eyebrow and the holiday's date over the headline
  "**13** days to Halloween.", the record's description and picture, four
  lead cards of the kind shown (pinned first), "Then Christmas, in 68 days
  — 1 drink." to the next holiday's menu, then **On the menu:
  _recipes_** — the kind word is `/make`'s kind menu — with dot-leader
  groups in newspaper columns: dishes by course, drinks by style, "More"
  for the rest, each line's right-hand side the dish's main ingredient or
  the drink's spirit. With both kinds shown, the groups sit under Dishes
  and Drinks. "What can I make?" goes to `/make?q=` + `withKind(tag:<slug>,
kind)`. Files: `HolidayMenu.tsx`, `HolidayMenuPage.tsx`.
- **Data:** `common/controller/holidaysPage.ts` (pure: `holidayEntries`,
  `holidayMenuData`, `almanacView`, `rulerLanes`, `holidayAfter`,
  `menuGroups`, `menuCourses`, `holidayAliasTarget`) and
  `controller/data/readHolidays.ts` (the tree, each holiday's record, one
  cached by-term row per key of the holidays' subtrees — `/drinks`' and
  the term page's pattern). `util/holidays.ts` gains `holidayRuleKey` (slug,
  then aliases), an optional `rule` on items for `orderByNextOccurrence` /
  `withinComingUpWindow` / `nextSeasonal` (unchanged without it),
  `formatDayShort`, `formatMonthTick`, `addDays`.
- **Routes in both apps:** `editor/src/app/(recipes)/holidays/page.tsx`,
  `holidays/[slug]/page.tsx`, and the export's, defined once in
  `HolidaysPage/routes.tsx`. The export's `generateStaticParams` emits
  every holiday and every alias of one; with none, one `_` placeholder that
  answers 404 (the `generateTagStaticParams` guard).
- **The kind menu** moved out of `MakeQuestion` into
  `MakePage/KindMenu.tsx` (Te1), markup and behaviour unchanged; `SLOT` is
  exported for the holiday heading.
- **Links:** a holiday's term page says "See the Halloween menu", the
  `holidays` root's "The almanac: every holiday, by date"
  (`TagPage/shared.tsx`); the footer's default Browse column gains
  Holidays after Drinks on a site that has a `holidays` root with a child
  (`AppLayout`, a cached tree read in a try/catch; `NAV_ICONS` gets
  `calendar-heart`). `TagAliasRedirect` takes a `base` for the export's
  alias pages.

**Decisions.**

- **De1 — dates per D4, by slug then alias.** A holiday child with no
  rule is undated and last ("Any time"); a holiday further than 365 days
  off (a late Easter after an early one) keeps its card but no dot.
- **De2 — today is the browser's (U1).** The server's day orders the
  first render; countdown numbers and today's date wait for the browser's
  day (`useToday(null)`), so the export's HTML never prints a stale number.
  Dates are `<time>` (masked in baselines).
- **De3 — only holidays with recipes** are on the almanac (plans alone do
  not count: the menu lists recipes). A holiday child with none still has
  a menu page that says so.
- **De4 — the kind lives in `?kind=<word>`** (`dishes`, `drinks`; none for
  recipes), read with `useSearchParams` under a `Suspense` whose fallback
  is the whole menu — the export's static HTML.
- **De5 — course order is a meal's** (`MENU_COURSE_ORDER`: breakfast,
  snacks, soup, salad, mains, sides, bread, sauces, desserts; other
  courses after, in tree order); styles keep `DRINK_STYLE_SLUGS`' order. A
  recipe in two courses goes under the earlier in that order, whatever
  order its tags are in (`earliestTerm`; a dessert-and-breakfast pie is
  breakfast); a drink in two styles likewise.
- **De6 — the right-hand side of a menu line** is the dish's main
  ingredient or the drink's spirit, not a time: the by-term rows carry no
  times, and adding them would change the tag index's projection (a
  reindex).
- **De7 — an alias redirects.** `/holidays/christmas-cookies` → the
  editor redirects; the export emits a page that sends the reader on. A
  slug that is neither a holiday nor an alias of one is a 404.
- **De8 — `TimelineStrip` was not reused.** It draws one recipe's
  schedule as proportional segments; the almanac is a calendar ruler with
  points. A new `Ruler` inside `Almanac.tsx` rather than a fork.
- **De9 — no masthead link.** Six destinations fill the masthead at `md`,
  and a masthead change moves every full-page baseline; the almanac is in
  the footer — only on sites with holidays, so only `drinks-bar`'s footer
  moved (both `drinks-page` baselines, e2e and mobile, regenerated) — and
  linked from the term pages.

**Roger to confirm.** De3 (plans don't put a holiday on the almanac);
De5's course order; De6 (main ingredient / spirit at the end of the
dotted line); De9 (footer only — a masthead or ⌘K palette entry is a
small follow-up); the homepage's "All holidays" still goes to
`/tags/holidays` — 42f's redesign links the almanac.

**Gates** (2026-10-19, all through the capped heavy slot).

- `pnpm --filter recipe-editor typecheck` and `pnpm --filter
recipe-website exec tsc --noEmit`: clean.
- vitest: 120 files, 2434 tests passed (new: `test/holidaysPage.test.ts` —
  rule lookup by slug then alias incl. 42k's `new-years` shape, almanac
  order and undated last, the 365-day ruler across a year end, a late
  Easter off the ruler, label lanes, the next holiday, menu grouping by
  course and style with More, pins first, a two-course dish under the
  earlier course, kinds, alias targets).
- Export build (`next build`, `output: "export"`) against a scratch copy
  of `drinks-bar`: `○ /holidays`, `● /holidays/halloween`,
  `● /holidays/christmas` prerendered as static HTML; the index's footer
  links `/holidays`.
- Playwright in Docker, build mode: holidays, accessibility, drinks, make,
  tag-pages, footer, homepage-browse, menus — **173 passed**. Dev mode
  once (Docker): holidays and accessibility — **76 passed**.
- Baselines (Docker): new `holidays-almanac` and `holidays-menu`, e2e and
  mobile, on the frozen clock; `drinks-page` e2e and mobile moved (the
  footer's Holidays link, nothing else). Each opened and compared with its
  canvas: the almanac is canvas C's "The season" (ruler, big countdowns,
  cards) as a page; the menu is the /drinks canvas C's hero and dot-leader
  menu. With the fixture's two holidays the Next up row has an empty third
  column, and every picture is a monogram (the fixture has no photos).

#### Traps (42e)

- **Te1 — `react-hooks/refs` refuses a ref inside an object.** The first
  cut of the shared kind menu was a hook returning `{open, wrapRef,
buttonRef, …}` and two components taking it as a prop; the React
  compiler's lint flags every property read on that object during render
  ("Cannot access refs during render"), even `menu.open`. Element state
  through callback refs trips `set-state-in-effect` instead. What passes:
  one component owning its refs, with the heading as a render prop
  (`KindMenu`'s `children(word)`).
- **Te2 — a holiday's alias can carry another holiday's rule.** 42k's
  `new-years` term lists `new-years-eve` as an alias, and `new-years-eve`
  has its own rule (31 December). The rule lookup is slug first, then
  aliases in order (`holidayRuleKey`), so New Year's is 1 January; a lookup
  that tried aliases first, or merged them, would date it a day early.
- **Te3 — the kind change is `history.replaceState`, not
  `router.replace`.** On the editor `router.replace("?kind=…")` re-requests
  the page's RSC payload for a change only the browser cares about; Next
  keeps `useSearchParams` in step with the History API, so the page
  narrows without a round trip, on the export too.

### 42g — /shopping: plan at home, shop in the store (L)

Canvas B, presentation only (D5).

- **In the store (phone):** one store at a time with an aisle rail (with
  the `stores` switch off, its default, one list with the rail); ticked
  rows stay in place, struck through, until their aisle is marked done
  (new per-browser state); on-hand rows collapse to one quiet line per
  aisle; a bottom bar with Add and Done shopping — with `holdTicks` off,
  Done clears checked, with Undo (recorded).
- **At home (desktop, or a Plan tab on the phone):** the list grouped by
  plan and recipe; "Remove these" per recipe or plan through the seat's
  `removeSource` `{recipe}` / `{plan}` (the page only sends `{for}` today);
  "Buy anyway"; the settings switches beside the list, each writing on
  change through the existing settings write (D1), the sheet kept for the
  phone.
- Native controls may move to Radix if keyboard and form semantics hold
  (40-Dc5). The `shopping-*` testids and `data-ready` stay.
- Tests: `shopping.spec`, `accessibility.spec`'s `/shopping`; vitest
  `shoppingView`, `shoppingTickSync`, `shoppingTickQueue`; the first
  `/shopping` baselines, e2e and mobile.

#### Results (42g)

Canvas B, presentation only (D5). `buildShoppingView`, `formatShoppingText`,
`viewForStore`, the tick queue and sync, and their three vitest suites are
unchanged. The CLI/MCP `shopping_get` reads `readShoppingView`, which is
also unchanged. The page regroups the view through new pure helpers in
`common/util/shoppingPage.ts`:

- `shopAisles`: rows in their aisles, with ticked rows put back in place.
- `listOrigins` and `removalPatch`: what is on the list by plan and recipe,
  and the one write that removes an origin's lines.
- `readDoneAisles`, `aisleIsDone` and `markAisle`: the per-browser "aisle
  done" state.
- `rowsHolding`: the row counter the page already used.

`test/shoppingPage.test.ts` covers them, including a check that the shared
view and its copy text come out byte-identical.

**What changed.** `ShoppingPage/index.tsx` now only chooses between two
layouts: `ShopView.tsx` and `PlanView.tsx`. The pieces both use moved,
unchanged in behaviour, to `parts.tsx`: Copy, the add box, the store
buttons, Clear checked, Done shopping, expired ticks, sub-recipes and the
confirm-in-place remove. The per-browser state lives in `shopState.ts`.

- **Shop, in the store (a phone's default):**
  - A sticky store bar holds the Plan/Shop switch, the store `<select>`
    when Stores is on, a "4 of 10 ticked · 6 left" progress bar and the
    aisle rail. Each rail chip jumps to its aisle, the aisle in view is
    `aria-current="location"`, and a done aisle shows a tick.
  - Rows are bigger: a 17 px label and a 24 px box. A ticked row stays in
    place, struck through.
  - Each aisle ends with "Aisle done". A done aisle folds into one line at
    the top, which can be opened, with Undo.
  - On-hand rows collapse to one quiet line in their aisle ("Probably at
    home already: olive oil"). It opens to each row, each with Buy anyway.
  - The bottom bar sits above the phone tab bar, in thumb reach, under the
    same sticky-chrome policy. It holds Add (opens the add box), the tick
    or held-tick status, Undo and Done shopping.
- **Plan, at home (a wide screen's default, or the phone's Plan tab):**
  - The header holds the title, the counts (unchanged text), the mode
    switch, Copy, Print and Settings.
  - The left panels are:
    - the add box;
    - **What's on it**: each plan, with its recipes linked beneath it,
      each recipe added on its own, and the typed lines, each with Remove
      these;
    - Sub-recipes, now a panel instead of a fold;
    - **Switches**: every feature as a `role="switch"` checkbox that
      writes on change, plus "Stores and aisles", which opens the
      settings sheet. Desktop only.
  - The main column holds the store buttons, the list by store and aisle
    (two columns from `xl`), "Probably on hand" with Buy anyway per row,
    and the Checked fold with Clear checked.
  - On a phone, Plan shows the panels and ends in **Start shopping**, a
    button per store with its count. The list itself is Shop's there.
- **Plan names:** `readShoppingPlanNames` in the seat reads the names of
  the plans in the items' `via[0]`. They go to the page as `plans` on its
  state, from both `page.tsx` and `loadShoppingList`. Nothing else reads
  them.

**Decisions.**

- **Dg1 — Mode is per browser, defaulting to the viewport.** It's stored in
  `localStorage` under `shopping-mode`. With no choice yet, `(min-width:
1024px)` gives Plan and anything narrower gives Shop. The server renders
  Shop, so the phone in the aisle never flashes; a desktop switches to Plan
  as it hydrates.
- **Amended 2026-12-21 (Roger) — ticked rows no longer stay in place.** In
  Shop they move to a folded "Ticked" list before the aisles, by aisle
  (`splitTicked`); an aisle with nothing left goes by itself, the bottom bar
  has Undo for the last tick, and "Aisle done" folds only the lines left. In
  Plan and on the export site the Checked fold sits above the list.
- **Dg2 — "Aisle done" lives in localStorage, not sessionStorage.** Phone
  browsers discard background tabs mid-trip, and a session-scoped state
  would lose the done aisles with the tab.
  - The key is `shopping-aisles-done`, scoped by store id, `"all"`, or
    `"list"` when Stores is off.
  - Each entry stores the item ids its rows held, so any new line opens
    the aisle again, even more eggs merged into the eggs row. Lines taken
    off leave it done.
  - Entries expire after 12 hours (a trip), so last week's done aisles
    never hide this week's eggs.
  - The entries are forgotten when Done shopping's clear lands.
- **Dg3 — "Grouped by plan and recipe" is the canvas's "What's on it"
  panel.** The list itself stays by store and aisle, as the canvas draws it.
  - Each plan is grouped by its outermost plan (`via[0]`), with the recipes
    it brought.
  - Remove these sends `removeSource {group}` or `{recipe}` when that takes
    exactly the lines shown, so the commit reads "-Week of Oct 19 (12
    items)". A recipe also on a plan, or a plan also nested in another on
    the list, goes by `remove: ids`, because `removeSource` would take
    more than is shown. Typed lines always go by ids.
  - Removal is confirmed in place, as sub-recipes are (39c). There is no
    Undo: the existing remove has none, and re-adding can't restore the
    items' ticks, scales or sources.
- **Dg4 — Done shopping in Shop finishes the trip.**
  - With `holdTicks` on, the held ticks are saved first, as one change
    (38d, unchanged).
  - Then, held or not, the ticked lines in this store's list are hidden at
    once and removed 8 s later as one commit ("−egg −onion"), unless Undo
    comes first.
  - When the window closes, Undo goes. The lines stay hidden until the
    write lands, or come back with the error if it fails. Until then Done
    shopping stays disabled, so there is only one clear at a time.
  - Hiding or leaving the page inside that window sends the removal at
    once, as a `keepalive` PATCH to `/api/shopping`. Either way, the
    trip's done aisles are forgotten.
  - Plan's Done shopping (`holdTicks` on) stays save-only, and Clear
    checked stays in the Checked fold, so both 38d/39 specs are unchanged.
- **Dg5 — Buy anyway is the existing per-item `need` flag** (`{need: ids}`,
  as the row menu's "Buy even if on hand" sets). The store's shape is
  unchanged.
- **Dg6 — Native controls kept (40-Dc5).** Checkboxes, the store
  `<select>` (the OS picker on a phone) and the switches, which are native
  checkboxes with `role="switch"` as on `/make`. `ui/` has no Switch.
- **Dg7 — Kept beyond the canvas:**
  - The Settings button stays in Plan's header on desktop too. The specs
    and the a11y sweep open the sheet by it, and "Stores and aisles" opens
    the same, now controllable, sheet.
  - Plan keeps the store buttons, for narrowing and per-store Copy.
  - Plan keeps the Checked fold, which is :109's contract.
- **Dg8 — Phone Plan hides the list on screen only** (the canvas). A
  printout is narrower than `lg` too and keeps it, through a
  `@media screen` arbitrary variant.
- **Dg9 — The rail lists aisles with rows to tick.** An aisle holding only
  on-hand rows gets no chip, and is never "done": it keeps its on-hand line
  and Buy anyway.
- **Dg10 — Focus follows what replaced the pressed control:**
  - "Aisle done" → the folded line.
  - The folded line's Undo → the aisle.
  - Done shopping → its Undo.
  - Undo → Done shopping.
  - The Plan/Shop switch → the new layout's pressed button.
  - Closing the sheet opened from "Stores and aisles" → that button.

  The bottom bar's live region announces only what Done shopping did, and
  a save that is retrying. It does not announce each tick's count.

- **Dg11 — The rail chips sit on the faint `--border`, like 42a's outline
  buttons and toggles.** The canvas drew them on `--input`. A done chip
  differs from an open one by its muted text and tick. The store
  `<select>` is a real field and keeps `--input` (41f).

**Spec changes and reasons.**

- `shopping.spec` :425 (mobile): a phone opens in Shop, so the add box is
  opened from the bottom bar's "Add an item" first. The test now also
  asserts the ticked line stays in place, checked, and that there is no
  Checked fold.
- The other `shopping.spec` tests run in Plan on Desktop Chrome, unchanged:
  the Checked fold :109, Done shopping :313, the week-old tick :368 and the
  stores :196.
- `accessibility.spec`'s `/shopping` test now also sweeps the in-store
  view. It covers the store select, a ticked row, an aisle folded as done,
  an on-hand line opened and the add box.
- New `shopping-modes.spec.ts`:
  - On mobile: the rail jump (the bar doesn't cover the target, no sideways
    scroll), the struck tick until "Aisle done" with Undo surviving a
    reload, the on-hand line with Buy anyway, one store at a time, Done
    shopping with `holdTicks` off plus Undo, and Plan on the phone with
    Start shopping.
  - On desktop: the grouping, Remove these for a plan and for a recipe,
    Buy anyway, the switches beside the list, and the mode remembered.
  - Four `@visual` baselines.

**Gates** (all through the capped slot):

- After `origin/main` (42a, 42c1, 42e) was merged in:
  - `pnpm --filter recipe-editor typecheck` and
    `pnpm --filter recipe-website exec tsc --noEmit` are both clean.
  - `pnpm exec vitest run`: **124 files, 2540/2540**.
  - Before the merge, the first full run was 2432/2433. The one failure
    was `inventory.test`'s boundary grep (Tg6), fixed by rewording two
    comments.
  - `shoppingView`, `shoppingTickSync` and `shoppingTickQueue` are
    unchanged and green.
- Playwright in Docker, production build (`DOCKER=1 heavy-pw.sh … shopping
accessibility.spec`): `shopping.spec`, `shopping-modes.spec` and
  `accessibility.spec`, e2e and mobile, **92/92** on the merged head. It
  was 87/87 before the merge; `accessibility.spec` gained tests on main.
- The same specs in dev mode (`docker-pw.sh` without `PLAYWRIGHT_BUILD`),
  before the merge: **87/87**.
- The CLI/MCP `shopping_get` path (`readShoppingView`) is untouched, so no
  byte check was needed.

**Baselines (new, Docker only):**

- `shopping-plan-e2e`: a full page, with the panels beside the list by
  aisle and Probably on hand with Buy anyway.
- `shopping-shop-e2e`: the viewport.
- `shopping-plan-mobile`: the viewport, panels and Start shopping.
- `shopping-shop-mobile`: the viewport, with the store bar, rail, progress,
  a struck row and the bottom bar above the tab bar.

Each one was opened and compared with B-desktop, B-phone and
B-plan-phone. The layout, order and copy follow the boards. The numbers
are the fixture's own. The baselines were rewritten with
`--update-snapshots=all` on the merged head, with 42a's faint outline
borders, so 42b's tighter tolerance meets exact images.

**Roger to confirm.**

- Dg1: the mode's default by viewport, and Shop as the server's first
  render.
- Dg2: aisle-done in localStorage with a 12-hour expiry.
- Dg3: "What's on it" as the at-home grouping, with confirm in place
  rather than Undo.
- Dg4: Done shopping in Shop clears the ticked lines after an 8 s Undo,
  including after saving held ticks. In Plan it is unchanged.
- Dg7: the extras kept beyond the canvas (the Settings button, the store
  buttons, the Checked fold).
- Dg8: the phone's Plan without the list.

#### Traps (42g)

- **Tg1 — `useShoppingList.ts` failed eslint on `main`.** The
  eslint-plugin-react-hooks 7 rule `react-hooks/refs` flags the `TickSync`
  made in a `useState` initializer: its `onItems` bumps a ref. Nobody had
  touched the file since the plugin update. lint-staged lints whole files,
  so the next phase to change it hit an error it didn't cause. 42g moved the
  counter to a tiny `WriteCounter` object held in state. A plain
  `{ current }` object fails a different rule, `react-hooks/immutability`.
- **Tg2 — A sticky bar's jump offset is its `top` plus its height.** The
  shop bar is `.sticky-chrome`. When the reader's setting or a short
  viewport releases it, the position is `static` and there is no offset.
  `pinnedBottom()` in `ShopView.tsx` reads both from computed style. Don't
  hard-code the masthead's height.
- **Tg3 — A scroll spy never reaches the last aisle on a short page.** The
  last section can't scroll up to the bar, so "the last section whose top
  passed the bar" stays on the one before it. When the page is scrolled to
  the end, the last aisle is current. The spy picks by position, not rail
  order, because done aisles fold away above the open ones.
- **Tg4 — An sr-only suffix across flex items gains a space.** Chrome reads
  `Buy anyway<span class="sr-only">: salt</span>` inside an `inline-flex`
  button as "Buy anyway : salt". An `aria-label` fixes the spacing, but
  only if its visible text is the start of the name. If the visible text
  sits elsewhere, as the rail's "Pantry" plus "4" did, axe's
  `label-content-name-mismatch` fails. The rail chips stay named by their
  content, with sr-only words, and their specs match the name with
  `/^Pantry ?4 left$/`.
- **Tg5 — Pinned bars break full-page screenshots and axe.** A full-page
  capture paints a sticky bar part-way down the page.
  - Shop's baselines are viewport captures taken from the top
    (`inView()` in `shopping-modes.spec.ts`).
  - Axe's `target-size` rule calls a control scrolled under a pinned bar
    "partially obscured", which depends on where the page stopped. The
    in-store a11y sweep runs in a viewport tall enough not to scroll.
- **Tg6 — `common/` may not contain the text "on-hand", not even in a
  comment.** `test/inventory.test.ts` greps every `common/` and `export/`
  source for it, as its boundary check that the export never reads the
  shared inventory. Write "probably on hand".
- **Tg7 — An optimistic control for Playwright's `check()`.** A controlled
  checkbox that waits for the server's answer fails `uncheck()` with
  "Clicking the checkbox did not change its state". Show the new state
  while the write is out.

### 42d — /drinks: pour from your shelf (M)

Canvas B. The opening question "What drinks can I make?" with 41h's
`MakeQuestion`, kind fixed to drinks; the shelf (the saved list as tape for
a signed-in editor, the house list on the export when shared, otherwise the
browser's list); Pour now and Buy next from `useMakeable`; the current and
next holiday side by side (`withinComingUpWindow` sliced to 2), each
linking to `/holidays/<slug>`; a dot-leader index of spirit & base, style
and classics. Tests: `drinks.spec` (seasonal, frozen clock), `make.spec`
links, baselines `drinks-page-{e2e,mobile}`.

#### Results (42d)

Branch `agent/42d-drinks`. **Reindex needed: no. Deploy: yes** (the
`/drinks` page changes in both apps; no content, index or settings change).

**What changed.** `/drinks` is canvas B, top to bottom:

1. **The question over the shelf** (`DrinksPage/MakePanel.tsx`,
   `DrinksShelf`). The eyebrow reads "Drinks · N in the book", and the h1
   is `MakeQuestion` with its kind fixed. Below them: whose list the shelf
   is ("From this browser's list — 2 things on the shelf. Tap a label to
   ask about it."), the labels as tape, `/make`'s ticker in the drinks
   word, Count from when the page has a second list, "Add to the shelf",
   and "Open in Make". Beside them are **Pour now** (the ready drinks,
   sources of one drink grouped by family as 38a did, with picture, name
   and base · style, and "Lavender Syrup first" when a sub-recipe comes
   first; up to 8 entries, then "+N more in Make") and **Buy next**
   (`/make`'s own `BuyNextList`, top 3).
2. **In season** (`Seasonal.tsx`, `SeasonPair`) shows the current and next
   holiday side by side: `holidayPair` keeps the holidays with drinks
   within 38a's 60-day seasonal window (Roger's) and cuts them to two. Each
   holiday has a badge ("Now", "Next"), a countdown and a date ("in 3 days
   · Sat 31 Oct"). Its name links to `/holidays/<slug>` and "All N" to
   `/holidays/<slug>?kind=drinks` (42e's menu, on its drinks). The sooner
   holiday shows four cards and the later one two, with "Also: …" naming
   the rest. On a phone each holiday is a row that scrolls sideways. When
   only one holiday is in season, the next one within 180 days gets a
   quiet line instead of cards: "Then Christmas, in 71 days — 1 drink.",
   in 42e's wording, linking to its menu.
3. **Browse the bar** (`BarIndex.tsx`) is spirit & base, style and classics
   as one dot-leader index of real terms and drink counts, each linking to
   `/tags/<slug>`, with "All N drinks" (and "All N" classics past 24)
   linking to `/tags/drink`. On a phone the three columns become
   disclosures, with Spirit & base open.

Removed, as B drops them: the spirit tiles, the style and classic chips,
"For Halloween" (`nextSeasonal` is no longer used by the page; the util
and its tests stay), "New drinks" (its role is now a NEW mark on a drink
dated within 30 days, judged in the browser), the "What's on your shelf?"
panel, and the U6 "Also makeable with…" group, which Count from replaces,
as it did on `/make` (41-Dh1). `DrinksPageData.latest` is gone. It gains
`meta`, the base and style lookup, so the server's cards and the browser's
Pour now rows share `drinkMeta`, and each holiday's `rule`.

**Decisions.**

- **Dd1 — the shelf follows Count from, not a role.** The brief listed the
  saved list for a signed-in editor, the house list on the export, and the
  browser's list otherwise. 41h already decided which list counts: a
  per-browser `source` in `make-settings-v1` that defaults to this
  browser's list (U6). `/drinks` reads that same setting (`useMakeable`
  now judges `countFromItems(source, have, second)`), shows the same Count
  from control whenever a second list exists, and shows the labels of the
  list that counts (`shelfLabels`). On the second list alone, this
  browser's labels follow muted and uncounted (`data-counted="false"`), as
  on `/make`, so "Add to the shelf" and Buy next's "I have this" (both add
  to this browser's list) always show where the item went. A signed-in
  editor who never chose therefore sees this browser's list first, with
  "Saved list · 23 items" one tap away, and a choice made on either page
  holds on the other. Signed in, the second list is the saved list even
  when it is empty, as on `/make`: a stored "Saved" then counts an empty
  list on both pages. Before 42d the editor route skipped an empty saved
  list.
- **Dd2 — the kind word links to Make** (`MakeQuestion`'s `kindHref`, no
  menu): "What **drinks** can I make?" goes to `/make?q=tag:drink`. A label
  links to `/make?q=tag:drink ingredient:<item>`, which is Make asking
  "What drinks can I make with lime?".
- **Dd3 — the saved list is read-only here.** Per-item editing (42a) stays
  on Make, so the saved and house labels have no ×. When Count from is on
  the saved list alone, a line says so and links to Make: "Counting from
  the saved list — edit it on Make. What you add here goes on this
  browser's list, not counted." On the house list it reads "Counting from
  the house list, which is read-only. …". "Add to the shelf" always adds
  to this browser's list, with Undo in `/make`'s toast. It is a plain
  field (comma lists work), without Make's suggestion combobox.
- **Dd4 — Roger's 60-day window stays** (38a). The pair is the holidays
  with drinks within 60 days, "Now" then "Next". With one holiday in
  season, the next one within the homepage's 180-day window gets the
  quiet "Then …" line, and with none in season there is no section. Only
  holidays with at least one drink count, and an undated holiday never
  does. The rule is looked up by slug, then by alias, with 42e's
  `holidayRule`.
- **Dd5 — the browser's day and clock.** The pair and its countdowns wait
  for `useToday(null)`, as the old row did, so the export's static HTML
  never names a holiday or a number of days; the section appears after
  hydration. NEW is judged against the browser's `Date.now()`, read once
  per load (`useNow`, `0` on the server), and never against a day key: a
  day key parsed as UTC midnight would make a drink added earlier today
  look like it is in the future, west of UTC.
- **Dd6 — Buy next is `/make`'s list**, cut to three. Its "I have this"
  adds to this browser's list, as on `/make`, and a tap on its label opens
  Make featuring that item.

**Roger to confirm.**

- **Dd1: a signed-in editor no longer sees what the saved list makes by
  default.** Before 42d, `/drinks` showed "Also makeable with your saved
  inventory" under the panel. Now the page counts this browser's list
  until Count from is switched to Saved or Both (once, per browser, shared
  with `/make`), and the canvas drew the saved list. The alternative is to
  default Count from to Saved when signed in, which would change 41h's
  rule on `/make` as well.
- Dd3: the saved list is edited on Make, not here (no × or "Add to saved
  list" on `/drinks`).
- Dd4: with one holiday in season, the next is a "Then …" line rather than
  a second column of cards.
- NEW lasts 30 days from a recipe's date (`NEW_DRINK_DAYS`).

**Gates** (2026-10-19, every heavy step through the capped slot).

- `pnpm --filter recipe-editor typecheck` and `pnpm --filter
recipe-website exec tsc --noEmit`: clean.
- `pnpm exec vitest run`: **123 files, 2526 tests passed**. In
  `test/drinksPage.test.ts`: the pair within 60 days, the "Then" line
  within 180, no section past 60, a pair item dated by `rule`, each
  holiday's rule by slug then alias (`xmas` → christmas; `new-years` keeps
  its own over the `new-years-eve` alias), the shelf per Count from with
  uncounted labels, the source line, `drinkMeta` (and the lookup), NEW at
  29/30 days and earlier today, and "Also: …".
  `exportInventoryGuard` and `exportHouseInventory` are unchanged and
  green: the export reaches no editor code.
- Playwright, Docker, build mode: `drinks`, `make`, `accessibility`,
  `export-page`: **112 passed, 9 failed**. All nine failures were axe's
  `link-in-text-block` on the "Then Christmas" line, which the live clock
  showed in accessibility.spec's `/drinks` sweeps; fixed by underlining
  links inside a line of text. After the fix, `drinks` + `accessibility`:
  **78 passed**, no retries.
- Playwright, Docker, dev mode (once, for the new spec): `drinks`: **12
  passed**.
- Baselines (Docker, build mode): `drinks-page-e2e` and
  `drinks-page-mobile` regenerated, and opened against canvas B. They
  match its order: eyebrow, the h1 question with the dotted accent word,
  tape labels, the mono ticker, "Add to the shelf" and "Open in Make" on
  the left; Pour now and Buy next on the right; "In season" with Halloween
  ("Now", four-card grid) beside Christmas ("Next", two-card grid, divider
  on the left); then "Browse the bar" in three dot-leader columns, with
  Classics in two. On the phone the index folds into three disclosures,
  Spirit & base open. The fixture has no photos, so every picture is a
  monogram; with a two-item shelf Pour now holds one row and the left
  column is short beside Buy next. In the narrow Next column the countdown
  and "All 1" wrap under the name.
- Phone: no sideways scroll (`drinks.spec` @mobile); axe target size
  (WCAG 2.2) passes with the chrome released.
- After merging `origin/main` (42e #284, 42b's tighter screenshot
  tolerance #286, 42h): both typechecks clean; `drinks` in Docker build
  mode **12 passed**, the baselines held under 42b's tolerance.

**Backlog:** no row matches 42d.

#### Traps (42d)

- **Td1 — `--update-snapshots` (changed) keeps a baseline whose change is
  under 42b's tolerance.** A one-space fix ("All1" → "All 1") passed the
  comparison, so the file wasn't rewritten and the PNG kept the bug. When
  a fix is small, regenerate with `--update-snapshots=all` and open the
  PNG.
- **Td2 — `inline-flex` trims the space between "All" and its count.** A
  flex container makes "All " an anonymous item, and its trailing space is
  dropped. Links that mix text and a `<span>` use `inline-block` instead.
- **Td3 — the masthead's brand is an h1 too.** Find the question by name
  (`getByRole("heading", {level: 1, name: …})`), never as "the" h1.
- **Td4 — a live clock shows what a frozen one hides.** accessibility.spec
  doesn't freeze the clock, so on 19 October it met the "Then Christmas"
  line, which `drinks.spec`'s 28 October never shows. The spec now runs
  axe at a date that shows the line.

### 42f — Homepage: now and next (M)

Canvas B. A real search field beside the Make tile (submits to
`/search?q=…`, with the palette shortcut hint); intents as `tag:` chips;
"This season" — dated rows for the coming holidays linking to
`/holidays/<slug>`, and a link to the almanac; a right rail with the newest
plan and, for a signed-in editor, a shopping-list link; about half today's
height, the duplicate holiday showings gone. Tests: `homepage.spec`,
`homepage-browse.spec`, `empty-state.spec`, baselines `homepage-*`.

#### Results (42f)

**What changed** (`common/components/Homepage/`, one component per part;
`route.tsx` still does every read, `index.tsx` only arranges).

- **The band** (`HomeIntro`): the date, "What are you making?" (still the
  `h2`), a real **search field** (`HomeSearch`: a `next/form` GET to
  `/search?q=…`, so it works before hydration and with no script; labelled
  "Search recipes", the placeholder "Search N recipes — a name, an
  ingredient, a tag"; the palette's `⌘K` / `Ctrl+K` chip from the
  masthead's `useShortcutModifier`, `aria-hidden`, `SearchShortcutHint`),
  the intents as **`tag:` chips** (`tag:quick 121`, a `nav` "Start a search
  from"), and the **Make tile** beside them from `lg` as the accent block
  (`MakeTile`, its count logic and `make-tile-status` unchanged).
- **"This season"** (`ThisSeason` + the client `SeasonSection`): the next
  three dated holidays within 180 days, each a row — a calendar leaf
  (`SAT / 31 / OCT`, a `<time>`), the name linking to `/holidays/<slug>`,
  the countdown, "32 recipes · 1 plan · featured", and a strip of four
  recipes (`seasonPicks`: photographed first, newest first, then
  monograms); "All holidays" goes to `/holidays`.
- **The right rail** from `lg`, spanning the main column's rows (rows
  `auto 1fr`, so a tall rail never opens a gap under the season): **"On the
  plan"** (`PlanPanel`: the newest plan, its first six lines with pictures
  through `resolveGroupItems`, "and N more", "Open the plan", "All plans",
  and "Shopping list" for a signed-in editor only) and **"Featured"**
  (`FeaturedPanel`'s rows in the client `HomeRail`: 44 px rows, the same
  `featured-*-card` / `card-meta` test ids).
- **"New this week"** (`NewThisWeek`): a compact two-column list (56 px
  picture, name, "Mains · 10/17"), still `data-testid="recipe-list"`.
- **"Browse"** (`BrowseTerms`): one cell per facet root, three to a row,
  the root's label and its three biggest children on one line.
- **Phone:** one column — band, season, the rail (plan, then featured),
  New this week, Browse; the season's strip drops under its row.
- **Removed:** `ComingUp` / `ComingUpCards` (now `ThisSeason` /
  `SeasonSection`), `FeaturedStrip` (`FeaturedPanel`), `PlansStrip`
  (`PlanPanel`), `tileStyles.ts`, the intents' descriptions and the drink
  intent's `/drinks` href.
- **Controller** (`homepageComingUp.ts`, pure): `seasonPicks`,
  `seasonRows` (`SEASON_LIMIT` 3), `datedHolidays`, `markFeaturedHolidays`,
  `withoutSeasonFeatures`, `featureCandidates`; `homepageIntents.ts`:
  `intentSearchHref`. `Monogram` and `TermPicture` take `small`;
  `RecipeThumb` is the one 160 px square every small picture uses (one
  transform per photo on the export).
- **Routes:** the editor's `/` reads the session (`showShopping: !!session`,
  as the masthead's `ownerOnly` link); the export's passes nothing.

**Decisions.**

- **Df1 — each holiday once.** A featured holiday term shows as its season
  row, marked "featured", and the featured list hides it while that row
  shows; the server hands over enough features (`featureCandidates`) that
  six remain after the hiding, so the list doesn't shrink. Browse keeps
  leaving the `holidays` root to the season.
- **Df2 — the browser's day decides the season, not the server's.** Which
  rows show, whether the section shows at all, and which features they
  stand in for are computed in the browser (`useToday`), the server's day
  only for the first render. Until now the server's day decided whether
  "Coming up" rendered, so a page served — or a spec run — after 25
  December with only Christmas tagged had no section whatever the
  browser's clock said (homepage-browse's Christmas test was a time bomb
  for 26 Dec – 27 Jun). The server only checks that some holiday with
  something under it has a date (`hasSeason`).
- **Df3 — intents are searches.** A chip opens `/search?q=tag:<slug>` (the
  canvas: "open search with the query"), the drink chip included; until
  now the tiles went to the term pages and `/drinks`. `tag:` search is
  hierarchy-aware (24d), so it finds the counted set. The four intents are
  unchanged; the canvas's extra `tag:thanksgiving` / `tag:cookies` chips
  were not added (no rule says which terms earn one).
- **Df4 — "Featured", not "Pinned".** The rail's list keeps the heading
  Roger chose on 2026-10-15 and every spec's region name.
- **Df5 — the masthead keeps its search trigger on `/`.** The canvas drops
  it on the homepage; it stays, so the masthead is the same on every page
  (and `header` / `command-palette` specs unchanged).
- **Df6 — no shopping count.** "Shopping list" is a plain link; the
  canvas's "On the list · 66 lines" would read the shopping store on every
  homepage render, which the route has never done.
- **Df7 — three holidays, four pictures, three children per facet**, the
  canvas's numbers (`SEASON_LIMIT`, `SEASON_PICKS`, `BROWSE_CHILD_LIMIT`).
- **Df8 — counts are recipes and plans.** The canvas's "16 sides · 7
  drinks" per holiday is 42e's menu data (`holidaysPage.ts`, unmerged at
  the time); the row says "N recipes · N plans · featured".
- **Df9 — the date on New this week's rows** is a `<time>` (masked), month/day in a fixed format (not the server's locale); the
  bookmark button on those rows is gone (the rows are a way in);
  `bookmarks.spec`'s hover check moved to `/recipes`.
- **Df10 — the export prints no build-day date, and leaves no empty box**
  (review round). A season row's calendar leaf stays empty, at its fixed
  size, until the browser's day is known. The season section and the rail
  are placed by the grid themselves (no wrapper), the laptop grid has no
  gaps (each part brings its margin) and the rail's column is `auto`, so a
  section the browser's day doesn't render leaves no empty track; the rail
  (`HomeRail`, client) renders nothing when there's no plan and every
  feature is an in-season holiday. The "featured" mark comes from the
  features the list could show (`featureCandidates`), not the whole head
  page. Plan lines link with the plan page's `scaleOf`.

**Gates** (after merging main with 42e, capped wrappers): editor
typecheck ✅; export `tsc --noEmit` ✅; vitest **123 files, 2524 tests**
✅. Playwright in Docker, build mode: homepage-browse, homepage, groups,
bookmarks, featured-recipes, empty-state, accessibility, visual, mobile,
api-write, reference-updates — **251/252** on the first run (e2e + mobile).
The one failure was the new phone check: axe's `target-size` counted a strip
link the fixed tab bar covered at that scroll as "partially obscured", so
the phone half now measures the season's links (≥ 24 px) instead. The rerun
of homepage-browse, visual and mobile passed **48/48**. homepage-browse in
dev mode (Docker) passed **18/18**.

**Baselines** (Docker, `--update-snapshots`, each opened): moved —
`homepage-three-recipes-e2e`, `homepage-two-pages-e2e`,
`homepage-empty-e2e`, `homepage-mobile-mobile` (the band and the compact
New this week), and `layout-footer-signed-{in,out}-e2e` (both are
full-page shots of the empty homepage). New — `homepage-season-rail-e2e`
(`drinks-bar` on 18 Oct with Halloween and a recipe featured: two season
rows, Halloween's marked "featured" and absent from the featured list) and
`homepage-season-mobile-mobile`. Against canvas B: the band, chips, Make
block, season rows and rail sit where the board has them. The fixtures
have no photos, so the strips and thumbnails are monograms.

**Heights** (full-page baselines, before → after): three recipes 1,172 →
876 px (−25%); seven recipes 1,172 → 953 (−19%); empty 964 → 826; phone,
three recipes 1,770 → 1,428 (−19%). The fixtures are short, so the
~350 px footer is most of each page; above the footer, the seven-recipe
page went from 822 to 603 px (−27%). The canvas measured the real corpus
at 2,734 → ~1,400 px (−49%). The real repo is off-limits to code phases,
so that page wasn't measured here — Roger's check after `pnpm workstation
update`.

**Roger to confirm.** Df3 (chips open search; the drink chip no longer
goes to `/drinks`); Df4 ("Featured" over "Pinned"); Df5 (masthead search
kept on `/`); Df6 (no line count on the shopping link); Df7's numbers;
Df8 (no per-kind counts on the season rows — a follow-up once 42e's
`holidaysPage` is on main); the phone order (the rail after the season,
the featured list before New this week — the canvas puts "Pinned" after
it).

#### Traps (42f)

- **`/holidays` had to be on main first.** "All holidays" and every
  season row link into 42e's pages; 42f merged main after #284. Its
  alias-aware lookup reaches the homepage too: `comingUpEntries` carries
  `rule` (`holidayRuleKey`: the slug, else an alias's), and
  `datedHolidays`, `seasonRows` and the row's date use `rule ?? slug`, so a
  holiday dated only through an alias gets a row.
- **`HOLIDAY_RULES[slug]` is an object lookup**: a term slugged
  `constructor` or `toString` would find `Object.prototype`'s.
  `datedHolidays` uses `hasOwnProperty`; `nextOccurrence` still indexes
  directly (unchanged, 42e touches it).
- **The palette baselines move with the homepage.** `command-palette.spec`
  opens the palette over `/`, and `snapshotLocator`'s default masks paint
  every `<time>` on the page — the homepage's date line and New this
  week's dates included — so the masked boxes show through the dialog's
  shot at the homepage's coordinates. 42f moved them: all seven
  `palette-*` baselines regenerated in Docker (the dialog itself
  unchanged), then 3× in build and dev mode, and every `@visual` once in
  dev (41/41). Any later homepage layout change moves them again; scoping
  the masks to the locator would end it.
- **A spec can't freeze the server's clock.** `page.clock` moves the
  browser only, so anything the server decides by date is decided by the
  real date — Df2 is what makes the season specs hold on any day.

### 42h — Holidays for the agents (S–M)

As 41i did for Make: a read-only seat — `holidayList` (each holiday term
with its next date, days until, countdown label, recipe counts per kind)
and `holidayGet <slug>` (the menu's grouping as data: courses for dishes,
styles for drinks) — the CLI `recipes holidays [slug] --json`, an API route
if the other seats have one, and MCP `holiday_list` / `holiday_get`,
pre-approved as read-only in `.claude/settings.json` and the skill's
frontmatter (CLAUDE.md's 57/43 become 59/45). The curator skill learns
"what's coming up?". Tests follow the `mcp`, `cliJson` and `curatorSkill`
suites.

#### Results (42h)

Branch `agent/42h-holiday-tools`, cut from `agent/42e-holidays` (#284).
**Reindex needed: no. Deploy: yes** (the editor: `/api/holidays` and the
MCP-over-HTTP seat; the stdio MCP and the CLI pick the tools up from the
checkout). No content, index or stored-format change; nothing is written.

**What shipped:**

- **The seat**, `editor/controller/curation/holidays.ts`: `holidayList(ctx,
{date?})` and `holidayGet(ctx, slug, {date?})`. Both are 42e's view model
  over Node-safe reads — the term tree aggregate, each holiday's record
  (`readContentFileOrNull`) and one by-term row per key of the holidays'
  subtrees (`readTaxonomyByTermEntry`), the pages' reads without
  `unstable_cache`; nothing creates an index (F30). The list is
  `holidayEntries` ordered by `almanacView`; the menu is `holidayMenuData`,
  "Then …" is `holidayAfter`, the alias is `holidayAliasTarget`.
  `holidayEntries` gains `includeEmpty` (default off, so the almanac is
  unchanged).
- **`holiday_list`** → `{today, total, link, holidays: [{slug, label,
dated, date?, days?, countdown?, rule?, counts: {recipes, dishes, drinks},
aliases?, top}]}`, soonest first, undated last. `date` is the next day
  (`YYYY-MM-DD`) on or after today, `countdown` is `countdownLabel`'s
  ("today", "tomorrow", "in 12 days"), `rule` appears only when another
  key dates it (an alias's), `top` is the almanac card's three names.
- **`holiday_get {slug}`** → `{today, slug, label, requested?, dated, date?,
days?, countdown?, description?, image?, aliases?, counts, courses, styles,
next?, link}`; `courses` (dishes, `MENU_COURSE_ORDER` then More) and
  `styles` (drinks, `DRINK_STYLE_SLUGS` then More) are `[{slug, label,
recipes: [{slug, name, date, tags?, image?, base?}]}]` — `recipe_search`'s
  compact row with the menu line's `base` (main ingredient or spirit).
- **CLI** `recipes holidays [<slug>] [--date YYYY-MM-DD]` with `--json`, a
  readable form ("Halloween — halloween: Sat 31 Oct, in 12 days · 1 dish ·
  1 drink"; the menu as Dishes / Drinks with course and style headings),
  its own `--help` with the JSON, and a "Holidays:" paragraph and usage
  line in the global `--help`.
- **API** `GET /api/holidays?date=` and `GET /api/holidays/<slug>?date=`,
  thin over the seat. The HTTP backend sends `date`, makes `link` absolute
  on the editor that answered, and names an editor from before 42h ("The
  editor at <origin> predates the holiday tools (42h) — update it, or run
  with --content-dir") when the route answers Next's own 404 rather than
  our `{error}`.
- **MCP** `holiday_list` and `holiday_get`, `readOnlyHint` (so a
  read-scoped token's session has them), `date` checked for its shape by
  the schema (`10/31` is the SDK's rejection, T28) and for being a real
  day by the seat (`2026-02-30` is `validation`). Pre-approved in
  `.claude/settings.json` and the skill's frontmatter: **59 tools / 45
  pre-approved** (CLAUDE.md updated; 14 held back, unchanged).
- **The curator skill**: description gains "what holidays are coming up?"
  and "plan for Easter"; a new **§7b Holidays** — "What's coming up?" →
  `holiday_list {}`, "Plan for Easter" → `holiday_get`, then the planning
  tools (reuse, `term_assign`, `group_create`), hand Roger the `link`; the
  fallback lists `recipes holidays [<slug>] --json`.
- The D8 boundary (`curation.test.ts`) admits
  `recipe-website-common/controller/holidaysPage` (pure; it imports
  `util/holidays`, `drinksPage`, `homepageComingUp`, `tagVocabulary` and
  types). `agent-mcp.md` enumerates only epic 23's tools, so it is
  unchanged (as at 41i).

**Dh1 — the list includes holidays nothing is filed under.** The almanac
leaves them out (De3); an agent asked "what's coming up?" should see that
Easter has a term and no recipes, so `holiday_list` keeps them with counts
of 0 (`includeEmpty`). "Then …" (`next`) follows the page: the next holiday
_with recipes_.

**Dh2 — today is the server's local day unless `date` says.** The pages
wait for the browser's day (De2); a seat has none, so it counts from the
machine's local calendar day and every answer names it (`today`). Over
`--remote` that is the editor's day — the Pi's, in its time zone.

**Dh3 — an alias answers its holiday, with `requested`.** The editor's page
redirects (De7); a tool answering `not_found` for `christmas-cookies` would
send an agent hunting, so `holiday_get` answers Christmas and says which
slug was asked. A slug that is no holiday (a recipe, a course, the
`holidays` root) is `not_found`, naming the holidays there are.

**Dh4 — public reads.** `/api/holidays` answers without a token, like
`/api/tags` and `/api/taxonomies/tag/<slug>`: the same data is on the public
`/holidays` pages and the export. (Make's `/api/inventory/make` needs a read
token because the inventory is private.)

**Dh5 — rows carry `tags`, not times.** "Compact rows like
`recipe_search`'s": `{slug, name, date, tags?, image?}` from the by-term
rows, plus `base`. `totalTime` is not on those rows (De6) and adding it
would change the tag index's projection (a reindex), so an agent wanting
times asks `recipe_search "tag:<holiday>"` or `recipe_get`.

**Smoke run** (scratch copy of the `drinks-bar` fixture under
`tmp/42/42h/fixture`, `CONTENT_DIRECTORY` set there, reindexed, plus
`easter` and `fall-favorites` terms, a `Christmas Cookies` alias on
`christmas` and `hand-pies` under `fall-favorites`, all through the CLI):

```
$ pnpm --silent recipes holidays --date 2026-10-19 --json
{"today":"2026-10-19","total":4,"holidays":[{"slug":"halloween","label":"Halloween","dated":true,"date":"2026-10-31","days":12,"countdown":"in 12 days","counts":{"recipes":2,"dishes":1,"drinks":1},"top":[{"slug":"hand-pies","name":"Hand Pies"},{"slug":"vodka-sour","name":"Vodka Sour"}]},{"slug":"christmas","label":"Christmas","dated":true,"date":"2026-12-25","days":67,"countdown":"in 67 days","counts":{"recipes":1,"dishes":0,"drinks":1},"aliases":["christmas cookies"],"top":[{"slug":"chamomile-collins","name":"Chamomile Collins"}]},{"slug":"easter","label":"Easter","dated":true,"date":"2027-03-28","days":160,"countdown":"in 160 days","counts":{"recipes":0,"dishes":0,"drinks":0},"top":[]},{"slug":"fall-favorites","label":"Fall favorites","dated":false,"counts":{"recipes":1,"dishes":1,"drinks":0},"top":[{"slug":"hand-pies","name":"Hand Pies"}]}],"link":"/holidays"}
$ pnpm --silent recipes holidays halloween --date 2026-10-19 --json
{"today":"2026-10-19","slug":"halloween","label":"Halloween","dated":true,"date":"2026-10-31","days":12,"countdown":"in 12 days","counts":{"recipes":2,"dishes":1,"drinks":1},"courses":[{"slug":"more","label":"More","recipes":[{"slug":"hand-pies","name":"Hand Pies","date":1790000420000,"tags":["dessert","halloween","fall favorites"]}]}],"styles":[{"slug":"sour","label":"Sour","recipes":[{"slug":"vodka-sour","name":"Vodka Sour","date":1790000060000,"tags":["drink","vodka","sour","shaken","halloween"],"base":"Vodka"}]}],"next":{"slug":"christmas","label":"Christmas","date":"2026-12-25","days":67,"countdown":"in 67 days"},"link":"/holidays/halloween"}
$ pnpm --silent recipes holidays christmas-cookies --date 2026-10-19 --json
{"today":"2026-10-19","slug":"christmas","label":"Christmas","requested":"christmas-cookies", … ,"styles":[{"slug":"collins","label":"Collins","recipes":[{"slug":"chamomile-collins", … ,"base":"Vodka"}]}],"link":"/holidays/christmas"}
$ pnpm --silent recipes holidays --date 2026-10-19
Holidays as of 2026-10-19 — on the site: /holidays
  Halloween — halloween: Sat 31 Oct, in 12 days · 1 dish · 1 drink
  Christmas — christmas: Fri 25 Dec, in 67 days · 1 drink
  Easter — easter: Sun 28 Mar, in 160 days · nothing filed yet
  Fall favorites — fall-favorites: no date · 1 dish
$ pnpm --silent recipes holidays nope --json            # exit 1
{"error":{"code":"not_found","message":"No holiday at slug \"nope\" — the holidays are halloween, christmas, easter, fall-favorites.","slug":"nope"}}
$ pnpm --silent recipes holidays --date 2026-02-30 --json   # exit 1
{"error":{"code":"validation","message":"\"2026-02-30\" is not a day: give it as YYYY-MM-DD, e.g. 2026-10-31.","issues":[{"path":"date","message":"A calendar day as YYYY-MM-DD"}]}}
```

(The fixture's `dessert` is not under a `course` root, so Hand Pies is
"More" — the menu page shows it the same way.)

**Tests:** new `test/holidayTools.test.ts` (the seat on a frozen day over a
tmpdir built with the real seats — Halloween with a pin, a dessert and a
warm drink; Christmas with a cookie filed under its alias; New Year's whose
alias `new-years-eve` has its own rule (Te2); Easter with nothing filed;
Fall favorites undated — order, counts, `top`, as of another day, "today",
no holidays root, bad days; the menu by course and style with tags, an
alias with `requested`, an undated and an empty holiday, `not_found`; both
routes in-process; the local link on `RECIPE_EDITOR_URL`; the readable
list and menu; over HTTP `date`, the absolute link, the pre-42h editor and
a real `not_found` kept); `mcp.test.ts` (both tools, alias, `not_found`,
`validation`, the SDK's shape for `10/31`, read-only annotations, the
read-scoped list; 59 tools); `mcpHttp.test.ts` (a read-scoped session lists
and calls them); `cliJson.test.ts` (list and menu as a process, `--date`,
two slugs `usage`, a bad day, `not_found`); `curatorSkill.test.ts` (59/45,
the two names, §7b and the fallback line; `holiday_` joins the tool-shaped
tokens); `curation.test.ts` (D8 allow-list).

**Gates** (2026-10-19, all through the capped heavy slot):

- `pnpm --filter recipe-editor typecheck` ✓ and `pnpm --filter
recipe-website exec tsc --noEmit` ✓ (before merging `origin/main` at
  3cedeea0, which merged cleanly — no conflicted file).
- Affected files after the merge (`holidayTools`, `mcp`, `mcpHttp`,
  `cliJson`, `curatorSkill`, `curation`, `holidaysPage`): **7 files, 226
  tests** ✓. Then `pnpm exec vitest run`: **124 files, 2534 tests** ✓.
- Lint-staged `eslint` and `prettier --check` ✓ on commit.
- No Playwright: no page changed (the two routes are covered in-process in
  `holidayTools.test.ts`, as 41i covered `/api/inventory/make`).

**Roger to confirm:**

- **Dh1:** `holiday_list` lists a holiday nothing is filed under (counts
  0); the almanac page still leaves it out.
- **Dh2:** the tools count from the machine's own day; on the Pi over
  `--remote` that is the Pi's local day.
- **Dh4:** `/api/holidays` is public, like `/api/tags`.

### 42j — Next-round design canvases (no code)

Four Claude Design canvases under epic 41's canvas brief, three variants
each (A refine, B rethink, C bold): `/search`; `/tags` with a term page;
the meal-plan (group) page; the recipe edit form. Nothing is implemented;
Roger picks in the morning.

#### Results (42j)

Four Claude Design canvases, made overnight by the orchestrator's canvas
agents under epic 41's canvas brief, on the same design system
(https://claude.ai/artifact/E3EfALpFiMvnstFCunLocU) and real content: real
counts and 49 real photos where a board shows the corpus. No board was
render-checked one by one. **Nothing is implemented.** The agents picked B
on all four. Roger picks.

- **`/search`**: https://claude.ai/artifact/42whDEiU23xTV8h9fc8Rbc
  - A, "Sharper results": results first. One line of in-result tags replaces
    the 219-chip rail, so the first card starts at 245 px instead of 938.
  - **B, "Sorted by what it is"** (the agents' pick): a facet-root column
    counted within the results, Drinks and Food bands (lime 108 = 73 drinks
    - 35 food), `tag:` opening on the term, and ⌘K ending in "All N
      results".
  - C, "The index": a back-of-book index, an 88 px query, and "Named for /
    Uses / Mentions".
- **`/tags` and a term page**: https://claude.ai/artifact/KBfnxjqGgAzsegiXMxcurh
  - A, "Sharper board": a ticker and a jump row, a four-column grid, Other
    tags folded. The term page puts its count and actions at the top.
  - **B, "Narrow it down"** (the agents' pick): a Find field and a Combine
    bar that goes to search (Mains + Chicken → 38), dot-leader shelves,
    Holidays dated and linked to `/holidays`, "Narrow Christmas" chips from
    the other facets, and a root page as a photo row per narrower term.
  - C, "The cookbook index": an A–Z index with see / see also, and a term
    page as a title page (112 px name, mosaic, contents).
- **The meal-plan (group) page**: https://claude.ai/artifact/X7m2vXCZ1Kskek2naGeY1t
  - A, "Sharper plan": one action row, time and yield on the cards, a
    ticker.
  - **B, "Plan at home, cook through it"** (the agents' pick): plan mode is
    an editable list with a scale per row, heads-up notes and a rail; cook
    mode is for the phone.
  - C, "The run sheet": a printed baking-day sheet with oven minutes per
    batch and a shopping docket.
  - One SAMPLE board (a Thanksgiving week) shows labels, scale and nesting.
- **The recipe edit form**: https://claude.ai/artifact/Ba1WK5PsrjWh7whdfrH6dF
  - A, "Sharper form": a third the length, one-row ingredients, tag
    type-ahead, a sticky save bar.
  - **B, "Review, then save"** (the agents' pick): a Start-from card with a
    live import, then a section rail with status and Save. Tags are picked
    by facet group, a duplicate warning shows during the import, and each
    step lists the ingredients it uses.
  - C, "Edit it where it reads": the cooking-order page (42c1) edited in
    place, with tape tags and a back-of-card panel.
  - The "today" board is drawn from the baselines, since the form needs
    sign-in. Its import step times are borrowed from a 17 October import,
    and the canvas says so.

**What the agents found** on the real pages (backlog rows in `backlog.md`,
"Recorded at" 42j):

- **Write controls shown to guests.** The editor's `/group/<slug>` and
  `/recipe/<slug>` show Delete (first), Feature and Edit to a signed-out
  visitor. The server actions check the session (`deleteGroup` →
  `authenticateUser`), so this is UX, not security.
- **`/shopping`.** Rows merged from "optional:" lines lose the optional
  mark, and "gel food coloring" shows as two rows (`buildShoppingView`; a
  bug fix outside 42g's D5).
- **The edit form.** Tags show as 219 "+ tag" chips. An ingredient card
  shows raw `<Multiplyable>` markup (~1,300 px, 12 lines). Re-importing a
  page you already have says nothing until the slug fails on Submit. The
  drink method and the `shaken` tag are set separately. Labels are in Title
  Case. Submit sits at the end with no Cancel, and "Video" appears twice.
- **`/search`.** About 220 tags sit above the results, 90 of them
  one-recipe drink-name slugs, so the first card starts at 938 px on a
  laptop and 2,108 px on a phone. Card tag chips are cut mid-word
  ("ristma"). The first free-text search in a fresh browser sat on
  "Searching…" for 10–31 s while ⌘K said "No results found" (fixed by
  42s). Completions offer both "pumpkin seed" and "pumpkin seeds". The tag
  `house` is on 18 recipes with no term record, and terms never appear as
  results.
- **`/tags` and term pages.**
  - `/tags` shows Christmas 42, but the term page shows no count (41
    recipes + 1 plan).
  - Card chips are clipped in the 864 px column and repeat the page's own
    tag.
  - `/tags/course` says "0 here · 571 including narrower", and the Narrower
    chips aren't sorted by count.
  - Feature, Edit and Add narrower sit ~3,300 px down the page.
  - The Drinks block mixes the method "Shaken" with the styles and 56
    drink-name families. Other tags holds 90 slug chips, 88 of them used
    once.
  - No food term has pins, and Sour's two pins have no photos.
- **The meal-plan page.** Card dates are import dates. The masthead doesn't
  mark Plans as current on a plan page. There's no Make link, though
  `/make?q=group:` works. `/groups` shows a lone home icon as its
  pagination. The sugar-cookie photo is a 225 px thumbnail.

### 42k — Holidays across the year (content)

`HOLIDAY_RULES` already dates New Year's, Valentine's, St Patrick's, Easter
and July 4th, but only three holiday terms exist, so the almanac would
cover October to December. D7: a term under `holidays` for each of those
with recipes (slugs from the rule keys), existing recipes attached on a
clear reason, at most 8 imports for holidays left thin. Dry run in scratch,
reviewed, applied through the CLI; `POST /api/revalidate` after.

#### Results (42k)

**Applied 2026-10-18, 22:36–22:42**, by the orchestrator through the CLI.
It followed the reviewed dry run, with the orchestrator's answers. The real
repo (branch `uraninite`) went from `34e72323` to `aacddf6f`: **19
commits**, `c1c059f9`..`aacddf6f`.

- 5 term creates, then `holidays`' description updated to name all eight
  holidays (`7f154cc6`).
- 8 recipe creates (`cb53dfa7`..`dcc01fe9`). Each touches its
  `recipe.json` and one image, 87–215 KB, the inspect's `images[0]`.
- 5 term assigns, one commit per term (`0a02614f`..`aacddf6f`).

The session pushed nothing and ran no git in the content repo. Afterwards
the tree was clean, `indexStale` and `indexVersionStale` were false, and
there were no `busy` answers. The workstation editor kept running; the
write lock was enough (41-Dg1). The workstation's sync carried the commits
to the Pi.

**Holidays** (counts from `term get`):

| Term (label)                          | Aliases                                | Recipes | Imported |
| ------------------------------------- | -------------------------------------- | ------- | -------- |
| `new-years` (New Year's)              | new-year, new-years-day, new-years-eve | 5       | 0        |
| `valentines-day` (Valentine's Day)    | valentines                             | 4       | 1        |
| `st-patricks-day` (St. Patrick's Day) | st-patricks, saint-patricks-day        | 5       | 2        |
| `easter` (Easter)                     | —                                      | 4       | 3        |
| `fourth-of-july` (Fourth of July)     | july-4th, independence-day             | 11      | 2        |

`holidays` `withDescendants` went **125 → 154**, and it now has 8 children.
The corpus went **799 → 807** recipes. With these terms the almanac (42e)
spans the year. 42e's Te2 is the `new-years-eve` alias carrying its own
rule.

**Imports (8, none skipped).** Each page was fetched once by `recipes
inspect <url> --llm off --out`, sequentially and at least 20 s apart, and
that inspect was the grounding. Every page had JSON-LD and came back
`partial: false`, so there was no model read and no `--allow-partial`. Each
draft got the skill-v4 facets, a `create --dry-run` and `create --file`, 20
s apart. A jwplatform `.mp4` was dropped and YouTube links kept (as 41g
did). The holiday tags came from `term assign`.

- Valentine's: Chocolate Covered Strawberry Cupcakes (Sally's).
- St Patrick's:
  - Slow Cooker Corned Beef and Cabbage (Spend With Pennies), renamed from
    "Corned Beef and Cabbage Slow Cooker Recipe".
  - Grandma's Irish Soda Bread (Sally's).
- Easter:
  - Hot Cross Buns (Sally's).
  - My Favorite Carrot Cake Recipe (Sally's).
  - Baked Ham with Brown Sugar Glaze (Spend With Pennies), with its first
    image only; the second was a site promo.
- July 4th:
  - Best Potato Salad (Love and Lemons).
  - American Flag Pie (Sally's). Its crust line links
    `/recipe/homemade-buttery-flaky-pie-crust-recipe`.

**Verified:**

- `POST /api/revalidate` on the workstation answered `{"revalidated":true}`.
- `/tags/<slug>` answers 200 for the five new terms and for `holidays`.
- The aliases redirect with a 307, for example `/tags/new-years-eve` →
  `/tags/new-years` and `july-4th` → `fourth-of-july`.
- All 8 new recipe pages answer 200.
- The orchestrator re-checked the counts and the alias redirect.

**Roger to confirm.**

- `new-years` is dated 1 January and keeps `new-years-eve` as an alias:
  midnight champagne drinks plus New Year's Day black-eyed peas. A
  separate New Year's Eve term would need that alias removed first.
- `shepherds-pie` has no image and leads the St Patrick's mains as it is.
  `cottage-pie`, its beef twin with an image, was left untagged.
- Optional Valentine's additions were left out:
  `deliciously-moist-chocolate-layer-cake` and `dubai-chocolate-tart`.
  Their pages don't say Valentine's.
- Two imports were edited: the corned beef is renamed, and the flag pie's
  crust line is a link. Sally's page warns that frozen fruit gives a soupy
  filling.
- No features changed; the new terms are not on the homepage strip.

### 42s — Search without the IndexedDB wait (S–M)

Added overnight after a design agent's first free-text search in a fresh
browser stayed on "Searching…" for 10–31 s, while ⌘K said "No results
found." The diagnosis (2026-10-18) traced it to FlexSearch's `IdxDB` adapter:
its commit does one `get` and one `put` per prefix key on the main thread,
18,257 gets and 18,881 puts for the 807-recipe corpus. That took 5–14 s on
the workstation, longer under load. It ran in every fresh browser and in
every browser after any content write, because the version marker moves on
each write, and search was gated on it. The server answers in under 0.8 s.
An in-memory build of the same index takes under 1.3 s, and a query about
1 ms. Scope: (A) build the index in memory and fetch `/search/ingredients`
lazily, (B) a palette loading state, (C) "Loading recipes…" in place of
"All 0 recipes".

#### Results (42s)

**What changed.**

- `common/components/SearchForm/searchIndex.ts` (new) is the engine, kept
  pure so it can be tested. `buildSearchIndex` builds the same FlexSearch
  `Document` as before (`tokenize: "forward"`; fields in the priority order
  name > tags > ingredients > description) in memory. It yields to the page
  whenever a slice passes a 10 ms budget, through `scheduler.yield()` or a
  `MessageChannel`, never `setTimeout`, which background tabs clamp.
  `searchSlugs` searches with `limit` set to the corpus size. `searchRecipes`
  looks the slugs up in the corpus the provider holds. `store` is off, so
  every hit carries the current `groups` and there is no stored copy that
  can go stale. `deleteLegacySearchIndex` removes the old databases and
  markers.
- `SearchContext.tsx` drops the `IdxDB` mount, the probe, the
  `/search/version` fetch and the populated-version marker. The
  ingredients, and the build after them, start on the first free text, on
  the ⌘K palette opening (`prefetchIndex`, a new context member), or on a
  filter that reads ingredients. A page that searches nothing never fetches
  `/search/ingredients`. The build waits for the ingredients to settle, so
  an ingredient-only word never gets a premature "No matches"; the previous
  build keeps answering during a rebuild (`keepPreviousData`, `gcTime: 0`).
  The search itself is a synchronous `useMemo`. The browse view's
  `displayedRecipes` stays `undefined` until `/search/all` lands, so the
  ticker says "Loading recipes…" instead of "All 0 recipes" (C).
  `indexReady` is gone from the context; nothing read it.
- ⌘K (B) has an always-mounted `role="status"` line above the listbox. It
  says "Searching recipes…" while text is typed, nothing has failed, no
  recipe hit is showing, and the index is unbuilt or the engine has not
  answered. Meanwhile the list is `aria-busy` and "No results found." is
  withheld. Opening the palette, from the shortcut or the trigger, calls
  `prefetchIndex`.
- The old persisted index is deleted once per browser, best effort. Where
  `indexedDB.databases()` exists, only names that are present are deleted;
  elsewhere only when an old marker is found. A fresh browser's IndexedDB
  is never touched. Route comments (`search/all`, `ingredients`, `groups`,
  `terms`, `version` in both apps) are updated. **The routes are
  unchanged.**

**Decisions.**

- **Ds1 — no persistence.** This reverses the IndexedDB persistence chosen
  in the original search overhaul (`ui-overhaul.md`, "Two latent IndexedDB
  bugs fixed": the `recipe-search-v2` rename, `clear()` before repopulate,
  `commit: false`). It also reverses what F4a and F27 built on it
  (`packages/cms/docs/incremental-regeneration.md` §12.8 and §12.12: "the
  version gate holds and the index is already in IndexedDB", so a repeat
  visit skips `/search/ingredients`). Those premises no longer hold, for
  three reasons. The editor re-downloads `/search/all` on every load
  anyway. Persistence saved only `/search/ingredients` (≈320 KB, ~30 ms
  from localhost) and a build of under a second. And it cost 5–30 s of
  serialized IndexedDB round trips in every fresh browser and after every
  content write, which on the workstation is often. The persisted index
  also brought two bug classes this removes: a marker outliving its
  database (`search-index-recovery.spec`), and a schema bump needing a DB
  rename (27d's `-v3`).
- **Ds2 — `limit` = corpus size (the 108 vs 103 discrepancy).** See below.
  Every query now returns every match.
- **Ds3 — lazy ingredients.** The triggers are free text, the palette
  opening, and an ingredient-reading filter. The palette prefetches on open
  rather than on hover, because open is the one signal that a search is
  coming. `/search` with no query no longer fetches them (F4a's saving, now
  on every cold load too).
- **Ds4 — the client stops reading `/search/version`.** Both apps keep the
  route (`measure-corpus-caching.ts` reads it, and it is the cheap "has the
  corpus moved" probe).
- **Ds5 — yielding by time budget (10 ms), not by recipe count**, per
  review: 100 recipes are ~100–150 ms on a desktop and several times that
  on a phone, while the user is typing after ⌘K.

**108 vs 103, explained.** Neither index was stale. FlexSearch's default
`limit` is 100 per field. For "lime" the ingredients field has 107 hits,
spread across nine resolution slots ([—, 2, 9, 9, 19, 16, 17, 19, 16]).

- The in-memory index honours the limit and cuts at 100, which gives 103
  merged hits.
- The `IdxDB` adapter's `get` (`src/db/indexeddb/index.js` l.218–250) takes
  `min(slot, limit)` from each slot and stops only when the count lands
  exactly on the limit. So for one-word queries it overshot to every hit:
  all 107, giving 108. "salt" got all 504 of its ingredient hits the same
  way, where the in-memory default answers 120.
- Multi-word queries go through `intersect`, which applied the limit in
  both engines.

The intended behaviour is every match: the ticker reports totals, and
`/search` reveals them 60 at a time. So the in-memory build was the one
missing hits, and passing `limit: corpusSize` fixes it. The vitest pins this
with 150 + 150 synthetic hits.

Measured against the old build in a browser on the real corpus (the
workstation's, `/search/all` 333 KB):

- One-word queries answer the same count and the same first 60 results: lime
  112 = 112, salt 525 = 525, sugar 308 = 308, chicken 100 = 100, creme 9 = 9.
- Multi-word queries now return their whole tail: "lime juice" went from 133
  to 272, with the first 60 identical.

Against a _capped_ search, ranks past ~100 regroup by field: every field's
hits now precede the next field's, so the name > tags > ingredients >
description tiering holds all the way down. The old build already behaved
this way for one-word queries. `store: true` with `enrich` and `store:
false` with slug lookup give identical results (six queries compared).

**Tests.** `test/searchIndex.test.ts` (new) pins the set and order for nine
fixture queries copied from `search-corpus`: accent folding, tag order,
ingredient-only, field priority, position ranking within a field, suggest,
and prefix. It also covers every match beyond 100 per field, the
time-budget yields, the real `yieldToMain`, the groups lookup, blank text,
and the legacy cleanup (present, absent, no `databases()`, blocked
storage). In Playwright: `search-cold-load.spec.ts` is new (a fresh
context's `/search?q=ginger` answers within 5 s of the corpus responses
with no IndexedDB database created; the browse view reads "Loading
recipes…" while `/search/all` is held; an old `flexsearch:recipe-search-v3`
plus marker is deleted on the next load). `search-corpus-split.spec.ts` is
rewritten: browsing skips the ingredients and free text fetches them; a
filter-only query fetches them; a query typed while they are held stays
"Searching…" and does not settle to "No matches"; the palette opening
fetches them; the bare negation. `command-palette.spec.ts` gains "a cold
palette says it is searching, never that nothing matched" (ingredients
held, status and axe, then rows, then a no-hit word shows "No results
found."). `drinks.spec.ts`' invitation test now opens the palette to
produce the failing ingredients request, which nothing on `/drinks` makes
unprompted any more. `search-index-recovery.spec.ts` is **retired**: its
subject, a localStorage marker vouching for an IndexedDB database it
outlived, no longer exists.

**Gates** (all through the capped wrappers):

- `pnpm --filter recipe-editor typecheck`: 0 errors.
- `pnpm --filter recipe-website exec tsc --noEmit`: 0 errors.
- `pnpm exec vitest run`: **123 files, 2,497 tests passed**, including
  `searchIndex.test.ts`'s 10.
- Playwright, Docker build mode, on `search-cold-load`,
  `search-corpus-split`, `command-palette`, `drinks`, `search-autocomplete`,
  `search-live` and `search-query-language`: **107 passed, 1 flaky**. The
  flaky one was `search-query-language` "a half-typed query…", which failed
  in its `beforeEach` on two tickers (42s-T1) and passed on retry.
- The four specs whose ticker is now scoped to `<main>`, rerun in build
  mode: **42/42 passed**.
- All seven specs once in Docker dev mode: **108/108 passed**.
- No baselines moved: every visual's end state is unchanged, and the new
  status line is `sr-only` and empty when idle.

**Timings**, before and after, back to back:

- **Before:** the workstation on `:3000`, the pre-42s production build.
- **After:** this branch's production build on `:3077`, against a scratch
  clone of the content repo (the same corpus: `/search/all` 333,084 B on
  both).
- Diagnosis script `repro.mjs`, one fresh context per run, headless Chromium
  at 1366 px.
- Load average 4.0–4.7 on 8 cores throughout. The diagnosis ran at 15–24,
  which is why its "before" was 5–7 s.

| run       | `/search?q=lime` → "112 results" (from navigation) | ⌘K "lime" → recipe rows (from Ctrl+K)               | warm reload          | IndexedDB after               | long tasks |
| --------- | -------------------------------------------------- | --------------------------------------------------- | -------------------- | ----------------------------- | ---------- |
| before    | 4.32 / 4.22 / 4.23 s                               | 2.27 / 2.14 / 2.26 s, "No results found." till then | 0.51 / 0.43 / 0.53 s | `flexsearch:recipe-search-v3` | 439–585 ms |
| **after** | **1.26 / 0.81 / 0.82 s**                           | **0.29 / 0.32 / 0.38 s**, never empty               | 0.76 / 0.58 / 0.68 s | none                          | 127–227 ms |

- **The cold first search is 3.4–5.2× faster.** What remains is the
  network plus a sub-second build.
- **⌘K is ready about 7× sooner**, and never claims "No results found."
  while it waits.
- **A warm reload costs ~0.1–0.2 s more** than restoring from IndexedDB,
  because each page load rebuilds the index. That cost now also replaces
  the 5–30 s full repopulate that every content write used to trigger.

**Traps.**

- **42s-T1 — a hidden second copy of `/search`.** Strict mode failed on
  two `search-ticker`s: the visible one read "All 67 recipes", and a hidden
  one stayed on "Loading recipes…". It is the same shape as 41-Th6 (there
  on `/make`, in dev) and was seen once, in build mode, in
  `search-query-language`'s `beforeEach`. The aria snapshot shows one
  ticker, so the copy is not exposed. It most likely predates 42s: a hidden
  copy before it would have read "All 0 recipes" and failed the same way. The fix:
  the search specs read the ticker inside `getByRole("main")`. Do the same
  in any new spec that reads a ticker.
- **42s-T2 — a production editor build against the real corpus can time
  out on `/tags/[tag]`.** At load ~30, the default 7 static-generation
  workers had three pages each take more than 60 s (`/tags/easy`,
  `/tags/holidays`), and the build failed. A scratch-only
  `experimental.cpus: 2` plus `staticPageGenerationTimeout: 600` built all
  292 pages in 71 s. The change was reverted and is not committed. It
  matters only for timing builds outside the workstation's own update.

**Roger to confirm.**

- Multi-word queries now return every match ("lime juice" 133 → 272). Ranks
  past ~100 group by field; the first 60 are unchanged in every query
  measured. One-word queries are unchanged against the old build. The
  alternative is a cap again (`limit: 100`), which gives the in-memory
  103-style truncation.
- Both apps keep `/search/version`, but the client no longer reads it
  (Ds4). Remove it in a later hygiene pass, or keep it?
- The palette prefetches on open only, not on hovering or focusing the
  trigger. A cold ⌘K waits ~0.3 s for the ingredients fetch and the build.
- A browser on the old build keeps its ~5.5 MB database until it next loads
  a 42s page, which deletes it.
- The warm reload is ~0.1–0.2 s slower (above). A Web Worker or an idle
  prebuild could hide it if it is ever noticed; neither was built.

### 42m — Bean swaps on Make (M)

Roger, 2026-10-18 (live): "Add many different bean salad recipes which I
will look up in the what can I make tool. I should be able to see many
recipes with different beans and be able to **loosen the bean restrictions
to substitute different beans if needed as a separate tier**." The salads
themselves are a content phase running alongside; this is the tier.

Strict and close matching stay as they were — `bean` is still out of the
same-head rule, so black beans never _meet_ a chickpea line. A bean family
(`common/util/beans.ts`) says which beans stand in for one another; a
recipe short only of family beans, each coverable by a bean on hand, is
listed in its own "With a bean swap" group with "Use [pinto beans] for
[black bean]". It never becomes "can make" and moves no other count. A
switch beside "Count close matches" turns it off, per browser; the agents'
`inventory make` returns the same group (41i parity).

#### Results (42m)

**What changed.**

- `common/util/beans.ts` (new, pure): `BEAN_KINDS` (the family, by kind),
  `beanKind` / `beanKindOf` (a name's kind, through `toName`, after a few
  leading "how it's sold" words — `cooked`, `canned`, `can of`, `15-ounce`,
  `low-sodium`, `no-salt-added`), `isBeanLine` (every alternative a family
  bean), `beanFor` (which bean on hand to swap in).
- `util/makeable.ts`: `MakeableOptions.beanSwaps` (default `false` in the
  pure judge; the page and the seat pass it), `RecipeMatch.swaps`, and
  `MakeableAnalysis.beanSwap` — the same match objects as in their bucket,
  sorted by name.
- `/make`: the "With a bean swap" section after "Can make now" (photo and
  spec cards: one "Use [have] for [needs]" line per swap, the bean on hand
  a `have` tape and the line's a dashed `missing` tape); in the bucket the
  recipe also sits in, "Needs [chickpea] (swap: black beans)"; the ticker
  adds "· N with a bean swap" when N > 0; the switch "Let beans stand in
  for each other" under "Count close matches" (`make-settings-v1`
  `beanSwaps`, stored only as `false`).
- Agents: `inventory_makeable` / `recipes inventory make` /
  `GET /api/inventory/make` take `beanSwaps` (`--no-bean-swaps`,
  `beanSwaps=0`), answer `beanSwaps: boolean` always and `beanSwap: [{slug,
name, swaps: [{line, use}]}]` while it is on (capped at `limit`); the
  CLI's text prints "With a bean swap (N)" after the buckets; the tool
  description, the CLI help and the curator skill's §8 say so. Existing
  fields keep their shapes.
- Fixture `make-beans` (four salads, copied shapes: Chickpea Cucumber
  Salad, Black Bean and Corn Salad, Two Bean Salad, Classic Three Bean Salad
  with green beans); indexes built on a scratch copy with
  `rebuildFixtureIndexes` (seeded from `make-food`'s index, since a type
  with no index is skipped) and copied back.

**The family (Dm1).** Black (black, black turtle); red (kidney — red, dark
red, light red — red, small red, adzuki/azuki); pinto (pinto, borlotti,
cranberry, anasazi, pink); white (cannellini, white, white kidney, navy,
great northern, haricot, flageolet, marrow); chickpea (chickpeas, garbanzo
— folded already — ceci); butter (butter, lima, baby lima); black-eyed peas
(and cowpeas); mung; fava (and broad); and "any": beans, mixed beans, bean
medley, bean mix, three/four/five bean mix. Bare varieties count where
they name nothing else, as an `(or …)` alternative leaves them ("black
beans (or pinto)"): pinto, borlotti, anasazi, kidney, red kidney,
adzuki/azuki, navy, great northern, cannellini, lima, fava, ceci — never
black, white, red, butter or cranberry. 42n's shapes read as members:
"cranberry beans (borlotti)", "fava beans (broad beans)", "kidney beans
(rajma)" (the parenthetical is an alias), and "black beans (or pinto or
cannellini beans)" (each of its beans). **Left out:** green, string,
wax and runner beans; edamame and soybeans; lentils and split peas; bean
sprouts; coffee, cocoa, vanilla and jelly beans; refried, baked and chili
beans (sauced); bean paste; romano beans (borlotti in Italy, a flat green
bean in the US).

**Decisions.**

- **Dm1 — The family is an exact list, by kind.** After the leading "how
  it's sold" words, a name must be one of the listed names exactly; no tail
  rule, which would let `beans` claim green, vanilla and coffee beans. The
  kind only orders the choice: the line's own kind first (navy for
  cannellini), then any named bean in list order, then a mix. An A-or-B line
  is a bean line only when every alternative is a family bean ("chickpeas or
  lentils" is not).
- **Dm2 — The tier is beside the buckets, not one of them.** A swap recipe
  stays in one/two/further away, its `missing` and `distance` unchanged, so
  every other count, the headings, the ticker's first four numbers and Buy
  next are exactly as before (Buy next still offers chickpeas for it). The
  card shows twice: in "With a bean swap" (what to swap) and in its bucket
  ("Needs chickpea (swap: black beans)").
- **Dm3 — "Every requirement met except beans"** is "every line in
  `missing` is a bean line", so it follows `countClose`: with close matches
  off, a close non-bean line keeps a recipe out. Staples count as on hand
  for the swap as they do for everything else, so an "Assume I always have"
  bean can be swapped in.
- **Dm4 — One bean may cover several lines**; a three-bean salad from one
  can is listed, saying the same bean for each.
- **Dm5 — Featuring follows the matcher, not the swap.** Featuring
  `chickpeas` keeps recipes whose required line chickpeas meet, and those in
  the tier show their swap; featuring `black beans` does not pull in
  chickpea recipes it could stand in for.
- **Dm6 — Defaults.** On by default on `/make` and in the seat; off by
  default in the pure `analyzeMakeable` (pages that show counts only — the
  homepage tile, `/drinks` — never ask, and pay nothing). The ticker leaves
  the tier out at 0, so a drinks scope reads as before.
- **Dm7 — A bare `beans` names only the family** (review, a pre-existing
  matcher gap fixed narrowly): an inventory item `beans` used to meet "1 lb
  green beans", "1 vanilla bean" and "coffee beans" strictly (`bean` is no
  vague head), and green beans on hand met a line asking for "beans". Now,
  in `namesMatch`, a name that is only `bean` meets a longer one only when
  that is a family bean (`isFamilyBeanWords`) — "black beans", "mixed
  beans", "canned beans" yes; green, wax, string, vanilla, coffee, cocoa and
  jelly beans no. It touches nothing but the word `bean`. It can lower
  can-make counts for a list holding plain "beans", and the shopping list's
  "probably on hand" fold (the same `satisfies`) no longer folds green beans
  under it.
- **Dm8 — An `(or …)` with `or` inside is read in the family only.** The
  parser leaves "black beans (or pinto or cannellini beans)" as two
  alternatives, `black bean` and `pinto or cannellini bean`, and a bare
  `(or pinto)` without the noun. `beanKinds` splits a name on `or` and
  lends the last part's noun to a part without it, so the line is a bean
  line naming black, pinto and white. Strict matching is unchanged:
  cannellini beans on hand meet it (the tail of `pinto or cannellini
bean`), but pinto beans don't, so with pinto it lands in the tier ("Use
  pinto beans for black bean or pinto or cannellini bean"). **Follow-up:** split
  `(or A or B C)` into alternatives and lend the noun in the parser
  (`alternativeParts` / `inheritTails`) — a matcher-wide change, out of this
  phase.

**Gates.**

- typechecks: recipe-editor ✅ and the export (`tsc --noEmit`) ✅, heavy
  slot, at 96dc9809;
- vitest 2432/2432 (120 files), heavy slot; the makeable suites alone
  212/212 (4 files) after the review fixes;
- Playwright, Docker build mode: `make.spec` + `accessibility.spec` 101/101
  (e2e + mobile), at 96dc9809; the two new bean tests (`make.spec`,
  `accessibility.spec`) once in dev mode (Docker) 2/2;
- baselines (Docker, build mode): `make-page-e2e` and `make-page-specs-e2e`
  unchanged; `make-mobile-mobile` moved (393×2162 → 393×2234: the new
  switch's three lines on the stacked shelf) and was regenerated, opened and
  checked by eye — nothing else on it moved;
- after merging origin/main (42a, 42c1; d16c80cc): typechecks ×2 ✅;
  vitest, the make/inventory/CLI/MCP files 198/198 (8 files);
  `make-mobile-mobile` conflicted, main's taken and regenerated in Docker
  (same picture: the switch added); `make.spec` + `accessibility.spec`
  104/104 in Docker build mode.

**Roger to confirm.** The family list and its exclusions (Dm1: chili beans,
romano beans, lentils as a later family of their own?); a swap recipe shown
in both the tier and its bucket (Dm2) rather than moved; the switch on by
default and its wording; featuring not widened by swaps (Dm5); a bare
"beans" on the list no longer meeting green/vanilla/coffee beans, which
can lower can-make counts (Dm7); the swap text's singular line name — "Use
pinto beans for kidney bean", matching "Needs chickpea" (`requirementLabel`).

### 42m2 — Make: tap to add, roomier further away, matcher ingredients (M)

Roger, 2026-10-18 (live): "If I click an ingredient in the 'further away'
list in what can i make, I want it added to the currently on hand
ingredients to help get started easy. The list should probably have fewer
items across at full width because ingredients get smushed. Also, I want to
be able to add ingredients as a matcher, e.g. add 'bean' which effectively
matches all beans and I can refine it later."

Built on 42m (branch `agent/42m-bean-swaps`): its bean family is the
matcher's member list.

#### Results (42m2)

**What changed.**

- **Tap a missing tape to add it.** Every result card's missing names —
  "Needs", and the line's bean in "With a bean swap" — are buttons, "Add
  chickpea to what I have" (`AddTape`), one per name of an A-or-B line. A
  tap adds the name to this browser's list with an Undo toast; focus goes
  to Undo, since the tape goes with the line it met. A card that moves up a
  bucket (further away → two away, two → one, one → can make) gets 41h's
  accent ring, off under reduced motion. On photo cards the note now sits
  **beside** the card's link, not inside it, so no button nests in a link.
- **Roomier groups.** "Can make now" keeps six photo cards across at `lg`
  (no tapes to squeeze); "With a bean swap", "One ingredient away" and "Two
  away" show at most four (`grid-cols-2 md:3 lg:4`); "Further away" is a
  list of wide rows — a small picture (decoration; the name is the link),
  the name, the tapes wrapping — one column, two from `xl`. The page is
  `max-w-7xl`, so the results column is ~880 px at 1366, 1600 and 1920
  alike. `RecipeGrid` / `SearchList` take an optional grid class; every
  other page keeps six across. Spec cards are unchanged (already ~3 across).
- **Matchers** (`common/util/matchers.ts`): `any bean` on the list meets
  every line naming a family bean (42m's `beans.ts`), strictly — so it counts
  for can make. `parseInventoryItem` reads it as an item with no names and a
  `matcher`; `satisfies` asks `matcherMeets` (any alternative a member,
  never a loose line, never non-alcoholic). It is never close to anything
  and never a bean to swap in.
  - **The add field** offers "✱ Any bean — matches N kinds in these
    recipes" when the typed text begins the family's word (`bea`, `bean`,
    `beans`, `any b…`), ranked by its what-if like any name, unless the list
    has it or the scope uses no bean.
  - **The tape** is marked ✱ with a rule under its words (`currentColor`,
    so every theme and state keeps its contrast) and shows its pull. On this
    browser's list its body opens **"Which beans do you have?"** — the
    family's specific members in the current scope, each with its recipe
    count and a checkbox; **Keep only these** puts the ticked beans in the
    matcher's place (one change, Undo restores it); **Feature it** features
    it from there. × removes it as any label. On the saved / house list it
    is an outlined ✱ label that features as before.
  - **Agents:** the seat reads the stored text, so `inventory_makeable` /
    `recipes inventory make` answer as the page does; `inventory add`
    stores `any bean` for any spelling, and `inventory remove` takes any
    spelling. The `inventory_add` description, the CLI usage line and the
    curator skill's §8 say so.

**Decisions.**

- **Dm2-1 — The syntax is text: `any <noun>`.** Canonical `any bean`;
  `matcherOf` also reads `bean`, `beans`, `any beans`, `all beans`, `any
kind/type/sort of beans`, `beans (any kind)`, `beans, any`. It
  round-trips through the browser list, `inventory/on-hand.json`, Import /
  export and the CLI/MCP with no format change; a list without one reads
  exactly as before. `black beans`, `mixed beans`, `canned beans` and
  `beans (Goya)` stay ordinary items.
- **Dm2-2 — Tapping a missing tape adds; it no longer could feature.**
  41h's result-card "Needs" tapes were static words (only Buy next's dashed
  tape features, and still does); 41h's "tapping the body features" (Dh7,
  Dh8) holds for shelf labels and Buy next. A matcher's body opens its
  popover instead, and featuring it moved into the popover ("Feature any
  bean", a fixed label with `aria-pressed`). Every missing tape is now a tab
  stop — further away's rows add one per missing name; Tab order follows
  the cards, and "Show all N" still caps a group at 12 cards.
- **Dm2-3 — The tap adds to this browser's list**, whatever Count from
  says (42a's saved-list editing is the shelf's, not the cards'). In Count
  from = Saved list that list isn't counted, and the toast says so ("not
  counted while Count from is the saved list"); no commit is ever made from
  a card.
- **Dm2-4 — Further away is rows; the other tape groups four across.**
  Rows read the whole missing list at a glance and never squeeze; photo
  cards stay where they carry one or two tapes.
- **Dm2-5 — A matcher meets strictly, so the swap tier has nothing to add
  for beans.** With `any bean` on hand every bean line is met, so no
  recipe's missing lines are beans and `beanSwap` holds none of them — no
  double count. After "Keep only these" the swap tier works as 42m built it.
- **Dm2-6 — A bare `beans` / `bean` is the matcher**, normalised on add
  (the page's `setHave`, the seat's `patchInventory` / `setInventory`), so
  the text says what it means; a stored "beans" from before reads as the
  matcher too — the browser canonicalises its list on read as well as on
  write, and the seat compares `patchInventory` and `setInventory` by the
  canonical key, so saving `any bean` over a stored "beans" is no change.
  The add field never offers a line's plain `bean` beside "Any bean".
  Against 42m's Dm7 (a bare `beans` names only the family) this widens one
  case: `beans` on the list now meets chickpeas and black-eyed peas too —
  every family member — as `any bean` does; green, vanilla and coffee
  beans stay out. A line asking for plain "beans" adds `any bean` when its
  tape is tapped. This settles 42m's review finding 2 on this branch: a
  bare "beans" on the list can't meet green, vanilla or coffee beans.
- **Dm2-7 — Beans only.** "Any cheese", "any vinegar", "any rum/whiskey"
  would need an exact member list like `BEAN_KINDS` — the head and
  class-noun rules don't define one (cream cheese is a cheese and no
  stand-in for parmesan; malt vinegar for rice vinegar) — so they are
  follow-ups, not shipped. `MATCHERS` takes one entry each when they are.
- **Dm2-8 — The refine list is specific members only** (`chickpea`, not
  "mixed beans" or a "beans" line), required lines only, most used first;
  a row is the family's own name without how the bean is sold (review:
  "2 cups cooked black beans" and "1 can low-sodium black beans" are one
  `black bean` row, `beanNames`), and keeping it adds that name, which
  meets both lines. A 42m Dm8 line ("black beans (or pinto or cannellini
  beans)") lists each of its beans; until the parser splits such lines
  (Dm8's follow-up), keeping `pinto bean` alone meets it only through the
  swap tier.

**Tests.** `makeMatchers.test.ts` (new: the syntax and its spellings, Export
/ Import round trip, family positives and exclusions on real line shapes,
A-or-B and loose lines, can make and staples, the shopping fold, pull and
what-if, no double count with the swap tier, the refine list with "cooked" /
"low-sodium" lines, `refineMatcher`, the add field's matcher suggestion);
`makeMatcherUi.test.tsx` (new: the ✱ tape and its popover, Keep only these,
Feature any bean, a stored "beans" read as the matcher, a typed "beans";
the cards' add buttons outside the link, further away as rows);
`inventory.test.ts` (+2: stored canonical, removed by any spelling, the
page's judge agreeing, an old "beans" list, `setInventory` no change);
`mcp.test.ts` and `cliJson.test.ts` (the matcher round trip); 42m's Dm7
test now expects a bare "beans" to meet chickpeas. E2e: `make.spec` (+5: a
further-away tap with Undo and the card moving up; "bean" → the matcher,
counts, refine to chickpeas, Undo; the layout at 1366 / 1600 / 1920, no
tape outside its card, rows two across, at most four photo cards across;
42m's swap-card lookups and one Roasted Vegetables check moved to the card
from its link); `accessibility.spec` (+1: a matcher with the refine popover
open); `visual.spec` (+1: `make-results-wide`).

**Gates** (capped wrappers; the last set after merging 42m's branch with
origin/main d16c80cc — 42a and 42c1):

- `pnpm --filter recipe-editor typecheck` ✓, `pnpm --filter recipe-website
exec tsc --noEmit` ✓.
- `pnpm exec vitest run`: **125 files, 2544 tests** ✓ (before the merge:
  122 / 2461 with 2 failures — the export boundary test, a comment naming
  the saved file in `common/`, and 42m's Dm7 assertion above — both fixed,
  their files rerun 4 / 78 ✓).
- Playwright, Docker, build mode: `make`, `accessibility`, `visual`,
  `mobile` — **138 passed, 1 flaky** (make.spec's "buy next follows the
  featured scope": two `make-ticker`s at page load, a strict-mode miss in
  `ready()` before any 42m2 code ran — 41h's Th6 seen in build mode —
  passed on retry). Before the merge: 111 passed + the moved phone shot,
  then 29 with `--update-snapshots`.
- Playwright, Docker, dev mode: `make`, `accessibility`, `visual` — **131
  passed**.
- **Final, one branch for 42m + 42m2** (42m's 1e6e2293 merged, then
  origin/main be8ba8ad with 42e and 42h; the one text conflict, the CLI
  help, kept both lines): typechecks ×2 ✓; vitest **127 files, 2585
  tests** ✓; Docker build mode `make`, `accessibility`, `visual`,
  `mobile`, `holidays` — **154 passed**, no baseline moved.

**Baselines** (Docker only, each opened): `visual.spec.ts/make-page-e2e`
**moved** (one-away photo cards four across, each "Needs" tape under the
card's link); `mobile.spec.ts/make-mobile-mobile` **moved** (42m's bean
switch, +72 px — the same picture 42m regenerated; no result card on it); `visual.spec.ts/make-results-wide-e2e`
**new** (1920 px: Buy next, the groups at most four across, further away as
a row; shot at 1920 × 2800 so the page fits, Th5). The results column is
~876 px at 1920, as at 1366: the page is `max-w-7xl`.

**Roger to confirm.** A card tap adding to this browser's list even in Count
from = Saved list (Dm2-3); further away as rows and the other groups four
across (Dm2-4); typing "beans" giving `any bean` rather than a plain item
(Dm2-6); beans as the only matcher for now, with cheese / vinegar / rum /
whiskey as follow-ups (Dm2-7); focus moving to Undo after a card tap.

#### Traps (42m2)

- **Tm2-1 — baselines from before a merge go stale where the old budget
  can't see it (Tb4 in practice).** #288's first CI run failed the four
  Make captures on Recipe shard 4/4 (`make-page` 1 474 px,
  `make-results-wide` 1 060, `make-page-specs` 7 333, `make-mobile` 416).
  The same count on every retry, and Docker reproduced it to the pixel in
  dev **and** build mode, so this was no dev-only motion or ticking number.
  The PNGs were drawn at 230f0bd3, before the branch merged 42a's outline
  borders (d16c80cc). The merge also kept main's 42a-era `make-page-specs`,
  which has no bean-switch row (42m) and none of 42m2's Needs tapes. Under
  41's 2 % ratio every "no baseline moved" gate after those merges passed;
  42b's 100 px budget, merged next, did not. Fix: those four regenerated in
  Docker, build mode, `--update-snapshots=all`, and opened. The diffs are
  outline-button borders ("I have this", Clear, Import / export), the bean
  switch row, and the Needs-tape layout. Then build ×3 and dev ×3
  (`--repeat-each=3 --retries=0`): **12 + 12 passed**; `make.spec` in dev:
  **47 passed**. Lesson: after merging main into a branch that owns
  baselines, regenerate those baselines with `=all`; don't trust a pass.

### 42n — Many more bean salads (content)

Roger, 2026-10-18 (live), with 42m: "Add many different bean salad recipes
which I will look up in the what can I make tool. I should be able to see
many recipes with different beans and be able to loosen the bean
restrictions to substitute different beans if needed as a separate tier."
42m is the tier; 42n is the salads. The target was about 20 (cap 24),
spread across the kinds of bean, under D7's import rules (40-D2). A dry run
in scratch was reviewed by the orchestrator, then applied through the CLI,
with `POST /api/revalidate` after.

#### Results (42n)

**Applied 2026-10-18, 23:37–23:53.** It applied the reviewed dry run,
minus the kosambari, which the orchestrator judged too light on legume to
read as a bean salad. The real repo (branch `uraninite`) went from
`aacddf6f` to `d53f9ce5`: **19 commits**, `7d79732c`..`d53f9ce5`.

- 18 creates. Each touches its `recipe.json` and one image.
- 1 assign: `term assign bean-salads --add ultimate-cowboy-caviar`
  (`d53f9ce5`).

The session pushed nothing and ran no git in the content repo. Afterwards
the tree was clean, `indexStale` and `indexVersionStale` were false, and
there were no `busy` answers; the write lock was enough with the
workstation running (41-Dg1). Nothing was deleted, no feature was touched,
and no existing recipe was edited beyond the cowboy caviar's tag.

**Method.**

- Each page was fetched once with `recipes inspect <url> --llm off --out`,
  sequentially and at least 20 s apart, with no 403s.
- Every accepted page had JSON-LD and came back `partial: false`: no model
  read, no `--allow-partial`.
- A script edited the drafts:
  - the skill-v4 facets plus `bean salads`;
  - generic-first bean lines;
  - an explicit slug;
  - the three approved renames and two written descriptions;
  - jwplatform `.mp4`s dropped and YouTube links kept.
- Each draft got `create --file --dry-run` and then `create --file`, 20 s
  or more apart.

**Imports (18, none skipped at apply).**

- Pinto:
  - Pinto Bean Salad (The Plant Based School).
  - Pinto Bean Salad with Corn (Glow Diaries).
  - Cornbread Salad (Taste of Home, with bacon).
- Black, pinto or cannellini: Dense Bean Salad (The Kitchn).
- Black-eyed peas:
  - Senegalese Black-Eyed Pea Salad (Cookie and Kate).
  - Mediterranean Black Eyed Pea Salad (The Mediterranean Dish), renamed.
  - Easy Black Eyed Pea Salad (A Couple Cooks).
- Butter and kidney: Mediterranean Dense Bean Salad (A Couple Cooks),
  renamed; its YouTube video is kept.
- Butter: Marinated Butter Bean Salad (Moon and Spoon and Yum).
- Fava:
  - Fava Bean Salad (The Clever Meal).
  - Broad Bean Salad (Veggie Desserts).
- Borlotti:
  - Cranberry Bean Salad with Basil, Mint and Feta (The Kitchn).
  - Easy Borlotti Bean Salad (Micaela's Kitchen, with anchovies), renamed.
- Edamame:
  - Edamame Salad (A Couple Cooks).
  - Easy Japanese Edamame Salad (Sim's Home Kitchen).
- Lentil: Moroccan Lentil Salad (Feasting at Home).
- Chickpea: Mediterranean Farro Salad with Spiced Chickpeas (Budget Bytes).
- Kidney: Indian Rajma Salad (Indian Veggie Delight).

**Dropped:**

- The kosambari, at review.
- In the dry run:
  - near-duplicates (the cowboy caviars and three-bean salads);
  - The Kitchn's succotash, which is corn-led;
  - two Food Network fava salads and Food.com's Italian bean salad, which
    have generic site images;
  - Jovial's borlotti, which has no ingredients;
  - Not Quite Nigella's borlotti, which has no steps.

**After, per bean** (before → after): chickpea 8 → 9, black 7 → 9, kidney
5 → 7, pinto 1 → 4, white 5 → 5, butter/lima 2 → 4, black-eyed pea 1 → 5,
borlotti/cranberry 0 → 2, fava 0 → 2, edamame 1 → 3, mixed (two or more
beans) 4 → 6, lentil 4 → 5. `term get bean-salads` gives own **48**
(was 29), and the corpus went **807 → 825**.

**Verified:**

- `POST /api/revalidate` answered `{"revalidated":true}`.
- All 18 new recipe pages and `/recipe/ultimate-cowboy-caviar` answer 200
  on the workstation.
- `/tags/bean-salads` lists them.

**Roger to confirm.**

- `ultimate-cowboy-caviar` (Texas caviar with chips) is now under Bean
  Salads and keeps its `snack` tag.
- Three renames:
  - `mediterranean-black-eyed-pea-salad`, because `black-eyed-pea-salad`
    was taken;
  - "Mediterranean Dense Bean Salad", so it doesn't read as The Kitchn's;
  - "Easy Borlotti Bean Salad", from a long page title.
- Two descriptions are written by the session: The Kitchn's cranberry bean
  page has none, and Micaela's named lemon and red onion, which the recipe
  doesn't have.
- Two aren't vegetarian and aren't tagged so: the cornbread salad (bacon)
  and the borlotti salad (anchovies).
- The Kitchn's line "black beans (or pinto or cannellini beans)": Make
  matches black beans, and the swap tier covers the rest (42m Dm8).
- The farro salad's image is 640×480, the page's largest.
- `french-lentil-salad-with-goat-cheese` carries the tag `bean-salads` (the
  slug form) where the others carry `bean salads`. The term counts it either
  way, so it was left alone.
- No features changed.

### 42-close (S)

Close-out here, a CLAUDE.md "Durable docs" bullet, backlog rows, memory.
The morning-report artifact in epic 41's style: what to look at first (each
page with before/after screenshots from the Docker runs), what merged, the
canvases, "Roger to confirm", Roger's steps (`pnpm workstation update`,
`pnpm deploy:pi`; reindex only if a phase changed an index version — none
expected). The session's `content-engine-playwright:*` Docker tags removed.

## Verification

- **Every PR:** typecheck ×2 and vitest (with counts) through the capped
  wrappers; the touched specs in Docker build mode, new specs once in dev
  mode; CI green and `CLEAN` on every check, the main-checkout-shape build
  job included.
- **Per surface:** moved and new screenshots (Docker only) opened and
  compared with the canvas; axe with the WCAG 2.2 tags green; no sideways
  scroll at phone width; targets ≥ 24 px.
- **42b:** each screenshot spec passes 3× in dev and in build mode at the
  new tolerance. **42c1:** matching and heads-up unit tests, true and false
  positives listed in Results. **42c2:** timer specs on a frozen clock,
  `parseTimeText` tests in its new home. **42e:** a frozen-clock almanac;
  the export builds `/holidays/*` statically. **42g:** `shopping_get`, the
  copied text and the counts unchanged (the existing vitest is the
  contract); the first `/shopping` baselines.
- **After merge:** Roger checks each page on the workstation after `pnpm
workstation update`, from the morning report's list.

## Close-out

Closed 2026-10-19 after an overnight run. Every phase landed:

- the skeleton #281;
- 42c1 #282, 42a #283, 42e #284, 42h #285, 42b #286, 42f #287;
- 42m + 42m2 #288, 42g #289, 42c2 #290, 42d #291, 42s #292;
- and this close.

Beside them, the orchestrator ran 42j (four canvases) and two content
rounds, 42k and 42n: 38 commits on the content repo's `uraninite` branch.
Their Results are recorded here. Nothing was deployed and the content repo
was not pushed; the workstation's sync carried 42k's and 42n's commits to
the Pi.

**No reindex is needed.** No phase changes an index version: a grep of
every merged diff (`1086d1c3..`) finds no change to `indexVersion`,
`ENGINE_INDEX_FORMAT`, a config's `version`, a spec version, a pagination
index or an aggregate. 42s's `fetchIndexVersion` is the browser's
`/search/version` read, and that was removed, not the server's index stamp.

### For Roger's morning

The morning report gathers it in one page:
https://claude.ai/artifact/5BY2PY7STnvb4wxEmV6WCG.

- **The pages Roger picked, built.** After `pnpm workstation update`, look
  at:
  - a recipe page in cooking order (42c1), then its cook view and a timer
    in a step (42c2);
  - `/holidays` and `/holidays/halloween` (42e);
  - `/shopping` on a phone (Shop) and a desktop (Plan) (42g);
  - `/drinks` (42d) and the homepage (42f);
  - `/make` with "bean" on the list (42m, 42m2);
  - a first search in a fresh private window (42s).
- **Content, live now.** A holiday for every season: New Year's,
  Valentine's Day, St Patrick's Day, Easter and the Fourth of July, with 29
  recipes, 8 of them imported (42k). 18 more bean salads: Bean Salads went
  29 → 48 (42n).
- **Four new design canvases to judge** (42j), three variants each (A
  refine, B rethink, C bold), on the same design system. The agents picked
  B on all four. Nothing is implemented until Roger picks.
  - `/search`: https://claude.ai/artifact/42whDEiU23xTV8h9fc8Rbc
  - `/tags` + a term page: https://claude.ai/artifact/KBfnxjqGgAzsegiXMxcurh
  - The meal-plan page: https://claude.ai/artifact/X7m2vXCZ1Kskek2naGeY1t
  - The recipe edit form: https://claude.ai/artifact/Ba1WK5PsrjWh7whdfrH6dF

### What shipped, phase by phase

- **42a, epic 41's follow-ups (#283, `d16c80cc`).** Per-item saved-list
  editing is back on `/make`, reversing 41-Dh2: a × on each saved tape and
  an "Add to saved list" field, one commit each with Undo. Outline buttons
  and toggles are back on the faint `--border`; real fields keep 41f's
  `--input`. resume-builder takes Tailwind 4.3's default sans, and the
  shared house list has its e2e.
- **42b, screenshot tolerance (#286, `35c4ac93`).**
  - Both configs compare at `threshold 0.2` with `maxDiffPixels: 100`. The
    edit form's three pages get 1,500 px for the preview image's
    resampling.
  - Next's dev badge is hidden from captures by a `stylePath` stylesheet.
  - The rule fails 48 of the 50 stale pre-41d2 baselines, where the old 2 %
    failed none. Every screenshot spec passed 3× in dev and build mode.
  - The same night it caught four stale Make baselines (Tm2-1).
- **42c1, the recipe page in cooking order (#282, `a4c6381c`).**
  - Ingredients sit in a sticky rail beside the steps, and each step lists
    its "Uses": only whole-word matches of a name no other line shares (D3,
    Dc1–Dc4).
  - A "Plan ahead" note quotes the step that needs time (Dc7).
  - Steps number straight through groups.
  - At 100rem and wider there are three columns, with a "Wide recipe
    columns" switch in Appearance.
  - Both apps compute the matches on the server.
- **42c2, the cook view, timers and drinks (#290, `83095c42`).**
  - The cook view shows one step at a time, with Back and Done, the step's
    matched lines, and All steps a tap away. Ticks are kept per recipe in
    sessionStorage.
  - Durations in step text are timer buttons: several at once, end-time
    based, a chime, vibration and a tray.
  - A drink's scaler counts drinks (1 · 2 · 4) when its yield is a count.
- **42e, holidays (#284, `3cedeea0`).**
  - `/holidays`, the almanac: a ruler of the next 365 days, Next up
    countdown cards, Later in the year and Any time.
  - `/holidays/<slug>`, the menu: a countdown headline, lead cards, "Then
    …", and dot-leader groups (dishes by course, drinks by style) under
    `/make`'s kind menu.
  - Both apps, with static export pages and alias redirects. Linked from
    the footer and the term pages.
- **42g, `/shopping` (#289, `10defdcd`).**
  - Shop, in the store: one store and an aisle rail, ticks struck in place
    until "Aisle done", on-hand rows folded to one line, and a bottom bar
    with Add and Done shopping (an 8 s Undo).
  - Plan, at home: "What's on it" by plan and recipe with Remove these,
    sub-recipes and the switches beside the list.
  - The shared view, the copy text and `shopping_get` are unchanged (D5).
- **42d, `/drinks` (#291, `f94a8d37`).**
  - "What drinks can I make?" over the shelf, which follows `/make`'s Count
    from, then Pour now and Buy next.
  - In season: the current and next holiday side by side, inside 38a's
    60-day window, linking to their menus.
  - Browse the bar: a dot-leader index of spirit & base, style and
    classics. A NEW mark replaces "New drinks".
- **42f, the homepage (#287, `3a51cfbe`).**
  - A search field beside the Make tile, with the intents as `tag:` chips.
  - "This season": rows for the next three dated holidays, linking into
    42e's pages.
  - A rail with the newest plan, the featured list and a shopping link for
    the signed-in editor, then New this week and Browse.
  - Each holiday shows once, and the browser's day decides the season
    (Df2).
  - 19–27 % shorter on the fixtures; the real page is Roger's check.
- **42h, holidays for the agents (#285, `be8ba8ad`).** A read-only seat:
  `holiday_list` / `holiday_get`, `recipes holidays [<slug>] --json`, and a
  public `GET /api/holidays[/<slug>]`. The curator skill gained §7b, "What's
  coming up?" and "Plan for Easter". MCP now has **59 tools, 45
  pre-approved, 14 held back**.
- **42m + 42m2, Make: bean swaps and matchers (#288, `8aa5ccff`).**
  - A bean family (`beans.ts`) and a "With a bean swap" tier, "Use pinto
    beans for black bean", beside the buckets with a switch. The agents'
    `inventory make` returns `beanSwap`.
  - A bare "beans" no longer meets green, vanilla or coffee beans (Dm7).
  - A tap on a missing tape adds it, with Undo. "Further away" is roomy
    rows, and the other groups are at most four across.
  - `any bean` is a matcher that meets every family bean. Its tape opens
    "Which beans do you have?" to narrow it.
- **42s, search without the IndexedDB wait (#292, `7c5d3b96`).**
  - The FlexSearch index is built in memory, with no IndexedDB, and
    `/search/ingredients` is fetched lazily. The old database is deleted.
  - ⌘K shows "Searching recipes…" instead of "No results found."
  - Every query returns every match: `limit` is the corpus size, which
    explains lime 108 vs 103.
  - A cold `/search?q=lime` takes 0.8–1.3 s (was 4.2 s), and ⌘K is ready
    in 0.3 s (was 2.2 s).
- **42j, design canvases (no code).** The four canvases above, and what the
  agents found on the live pages (42j Results, now backlog rows).
- **42k, holidays across the year (content).** Five holiday terms with
  aliases and 29 recipes, 8 imported (`c1c059f9`..`aacddf6f`). `holidays`
  went 125 → 154.
- **42n, bean salads (content).** 18 imports and the cowboy caviar
  (`7d79732c`..`d53f9ce5`). Bean Salads went 29 → 48, with at least four
  each for chickpea, black, kidney, pinto, white, butter and black-eyed
  pea.

### Roger to confirm

Each item is one line here; the reasons are in the phase's Results.

- **42a:**
  - "Add to saved list" lives in the saved group, so it shows only in
    Saved or Both (Da1).
  - A removed saved label waits for its commit before it goes (Da2).
  - An editor guest's `/make` and `/drinks` ignore the share setting (Ta1).
- **42b:**
  - The 100 px budget.
  - 1,500 px for the three edit-form pages rather than masking the image.
  - Hiding `nextjs-portal`, which also hides a dev error overlay, in
    captures.
- **42c1:**
  - The rail stays pinned with Sticky headers Off (Dc6).
  - The third column is heads-up, schedule and Appears in, not the
    description (Dc9).
  - A shared name shows nothing (Dc2).
  - The chip is the whole line (Dc5).
  - "Uses" stays shown on a phone, at 12 px.
  - Steps are numbered through groups (Dc8).
  - B's compact hero was not adopted.
- **42c2:**
  - A range starts at its low end (Dc2-1).
  - The button reads "Start timer: 25 minutes" (Dc2-2).
  - The bar view opens on All steps (Dc2-4).
  - A drink whose yield isn't a count keeps "Multiply"; the presets are 1 /
    2 / 4 (Dc2-6).
  - The page's tray floats bottom-right (Dc2-7).
  - Not built: B's 1× button, C's big step numeral, ingredient ticks in the
    "Uses" chips.
- **42e:**
  - Plans alone don't put a holiday on the almanac (De3).
  - Courses run in meal order (De5).
  - A dotted line ends in the main ingredient or spirit, not a time (De6).
  - The almanac is linked from the footer only; a masthead or ⌘K entry
    would be a small follow-up (De9).
- **42g:**
  - The mode's default follows the viewport, and the server renders Shop
    first (Dg1).
  - "Aisle done" lives in localStorage for 12 hours (Dg2).
  - "What's on it" confirms in place, with no Undo (Dg3).
  - Shop's Done shopping clears the ticked lines after an 8 s Undo (Dg4).
  - The Settings button, the store buttons and the Checked fold are kept
    beyond the canvas (Dg7).
  - The phone's Plan shows no list (Dg8).
- **42d:**
  - A signed-in editor counts this browser's list until Count from is
    switched; before, the saved list's makeables showed by default (Dd1).
  - The saved list is edited on Make only (Dd3).
  - With one holiday in season, the next is a "Then …" line (Dd4).
  - NEW lasts 30 days.
- **42f:**
  - The chips open search, and the drink chip no longer goes to `/drinks`
    (Df3).
  - "Featured", not "Pinned" (Df4).
  - The masthead keeps its search on `/` (Df5).
  - The shopping link has no line count (Df6).
  - Three holidays, four pictures and three children per facet (Df7).
  - No per-kind counts on the season rows (Df8).
  - On a phone the rail follows the season.
- **42h:**
  - `holiday_list` includes holidays with nothing filed, at 0 (Dh1).
  - The tools count from the machine's day; over `--remote` that is the
    Pi's (Dh2).
  - `/api/holidays` is public (Dh4).
- **42m:**
  - The bean family and its exclusions: chili beans, romano, and lentils as
    a later family of their own (Dm1).
  - A swap recipe shows in both the tier and its bucket (Dm2).
  - The switch is on by default, and its wording.
  - Featuring isn't widened by swaps (Dm5).
  - A bare "beans" no longer meets green, vanilla or coffee beans, which
    can lower counts (Dm7).
  - The swap text uses the singular line name.
- **42m2:**
  - A card tap adds to this browser's list even when Count from is the
    saved list (Dm2-3).
  - Further away is rows, and the other groups are four across (Dm2-4).
  - Typing "beans" gives `any bean`, which also meets chickpeas and
    black-eyed peas (Dm2-6).
  - Beans are the only matcher for now (Dm2-7).
  - Focus moves to Undo after a card tap.
- **42s:**
  - Multi-word queries return every match: "lime juice" went 133 → 272,
    with the first 60 unchanged.
  - `/search/version` is kept but no longer read (Ds4): remove it, or keep
    it?
  - The palette prefetches on open only.
  - An old browser keeps its ~5.5 MB database until its next load of a 42s
    page.
  - A warm reload is 0.1–0.2 s slower.
- **42k:**
  - `new-years` is dated 1 January, with `new-years-eve` as an alias.
  - `shepherds-pie` has no image, and `cottage-pie` is left untagged.
  - The Valentine's chocolate extras were left out.
  - Two imports were edited.
  - No features changed.
- **42n:**
  - The cowboy caviar is under Bean Salads.
  - Three renames and two written descriptions.
  - The cornbread salad (bacon) and the borlotti salad (anchovies) aren't
    vegetarian.
  - The farro image is 640×480.
  - One recipe carries the `bean-salads` slug form.
  - No features changed.
- **42j:** pick a variant on each of the four canvases.

### Roger's steps

1. **`pnpm workstation update`** (main checkout), **on a quiet machine**.
   At load ~30, 42s's production build against the real corpus failed:
   some `/tags/[tag]` pages took over 60 s with 7 workers (42s-T2). If it
   times out, rerun it when the machine is quiet; the backlog has the
   `next.config` follow-up. **No reindex** (above).
2. **Look at the pages** in "For Roger's morning".
3. **`! pnpm deploy:pi`** when happy. Until then, the CLI and MCP with
   `--remote` against the Pi answer the holiday tools with "predates the
   holiday tools (42h)".
4. **Pick variants** on the four 42j canvases.
5. Docker disk: the session's `content-engine-playwright:agent-*` tags are
   removed by the orchestrator at close; older images and the build cache
   are Roger's call.

### Backlog

Rows added in `backlog.md`, each "Recorded at" its 42x phase:

- Write controls shown to signed-out visitors.
- `/shopping`'s lost "optional" mark and duplicate row.
- The edit form's findings.
- `/search` and `/tags` findings.
- The meal-plan page's findings.
- The `(or A or B C)` alternatives split (42m Dm8).
- Matchers beyond beans (42m2 Dm2-7).
- Per-kind counts on the homepage's season rows (42f Df8).
- An almanac link in the masthead or ⌘K (42e De9).
- The warm-reload cost of the in-memory search (42s).
- The real-corpus build timeout under load (42s-T2).
- The dev-mode `command-palette.spec:151` cold start and the duplicate
  ticker (41-Th6, 42s-T1).
- resume-builder's Playwright, which can't run locally.

The visual-tolerance row was struck by 42b.
