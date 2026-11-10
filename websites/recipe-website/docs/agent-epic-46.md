# Epic 46 — Safety, Claude for real, cleanup, polish, a decisions checklist

> **This is the durable source of truth for epic 46.** Read it before
> touching the importer's fetches (the SSRF guard), source-URL keys and
> duplicate checks, the curator's budgets and local prompt, ⌘K, term-page
> cards, or per-option times on alternatives. The orchestrator updates the
> roadmap **Status** column and the **Now** line; workers add their
> phase's **Results** and **Traps** under their own headings, with
> decision amendments numbered by phase letter (`Ga1`, `Gb1`…).
> Background: `agent-epic-45.md`, `agent-epic-44.md`.

Status vocabulary: ✅ done · 🟡 next / in progress · ⏸️ deferred · ⤴️ superseded · 📝 proposed.

**Now:** closed 2026-11-09 — see 46-close (Close-out) below. Next: `agent-epic-47.md`.

## Context

Epic 45 closed on 2026-10-27 (#315–#321). Main is `0bc0f95f`, and both the workstation and the Pi run it.

Roger asked for next steps on 2026-10-28 and picked every area:

- **Claude API for real**
- **Safety + hygiene**
- **Content + data cleanup**
- **Product polish**
- **A checklist page** for the pending decisions

Run mode: **unattended, with a report at the end** (deploy only if asked). The model is **Sonnet 5 with a cap of about $1 per run**, and Roger adds the key himself.

What the surveys found (read-only, 2026-10-28):

- **No Anthropic key anywhere.** Not in `~/.config/recipe-deploy/uraninite.env`, not in the Pi's `~/recipe-editor/.env`, not on the workstation. The 44 Close-out says otherwise; that is wrong. The Claude curator and Ask have never run for real, and Ask on the Pi falls back to word search.
- **The importer has no SSRF guard.** Every page, image, roundup, video-follow and fill fetch goes through `fetchRetrying403` (`common/util/politeFetch.ts:98`), which uses plain `fetch` and follows redirects unchecked. The only guard is the agent's `urlRefusal` (`editor/controller/agent/tools/urlGuard.ts:116`), and it checks only what the model passes. The Pi is exposed.
- **A real duplicate bug.** `sourceUrlKey` (`common/util/roundupPage.ts:101`) drops the query string, so every `youtube.com/watch?v=…` keys as `youtube.com/watch`: any YouTube import reads as a duplicate of every other one. Separately, `youtu.be` and `m.youtube.com` never match `youtube.com`.
- **About 195 open "Roger to confirm" items** (41: 19, 42: 71, 43: 64, 44: 23, 45: 18). Several are already superseded (the 42m bean swaps, 43 De2-2, 44 Eb8 = Ec10).
- **Pick lists exist.** The 30 unmerged ingredient groups are in `tmp/43/43n/dupes.md` and 43n §3. `suggestChoices` (`common/util/suggestChoices.ts`) is pure and can scan a clone for recipes whose step groups should be alternatives.

## How it runs

Epics 43–45's way of working, unchanged:

- Orchestrator plus worktree workers, one PR per phase. The worker contract is copied to `tmp/46/` with 45→46.
- A doc, `agent-epic-46.md`, with a skeleton PR first.
- A read-only review agent on each M/L branch before its gates. A fresh finisher takes over when a worker passes ~400k tokens.
- Heavy work only through `heavy.sh` / `heavy-pw.sh` (Docker) / `heavy-bg.sh`. A job reaped for low memory is held for Roger.
- At most two PRs in CI; merge one at a time on green CLEAN CI.
- Never a real model in tests. GPU etiquette with the transcription lane.
- Content writes go through the **CLI from the updated main checkout**, not the session's long-lived MCP server (the stale-code trap), followed by `POST /api/revalidate`.
- Every AI change in the editor is marked and needs approval (memory `ai-changes-need-approval`).
- No deploys unless Roger asks.

## Phases

| Wave | Phase    | What                                                                                          | Size | Status |
| ---- | -------- | --------------------------------------------------------------------------------------------- | ---- | ------ |
| 1    | 46a      | SSRF guard on every importer and editor fetch                                                 | M    | ✅     |
| 1    | 46b      | Hygiene: YouTube duplicate keys, the iframe title, two flaky tests                            | S    | ✅     |
| 1    | 46c      | Decisions checklist page (the orchestrator builds it)                                         | S    | ✅     |
| 2    | 46d      | Curator: a cost cap, local-model honesty and web search, link and URL fixes                   | M    | ✅     |
| 2    | 46e      | Polish: holidays in ⌘K, term-page cards with times                                            | M    | ✅     |
| 3    | 46f      | Per-option times for alternatives                                                             | M–L  | ✅     |
| 3    | 46g      | Content and picks: cuisine terms, drink families, ingredient merges, alternatives conversions | S–M  | ✅     |
| 3    | 46h      | Roger's checklist changes (seven picks)                                                       | M    | ✅     |
| key  | 46k      | Claude for real: harness on a clone, Pi Ask (after Roger adds the key)                        | S    | ✅     |
| end  | 46-close | Doc, memory, morning report                                                                   | S    | ✅     |

### 46a: SSRF guard (M; alone, since it touches the import tests broadly)

- **A shared guard.** Move `urlGuard.ts` to `editor/controller/urlGuard.ts`, returning `{code, message}`; the agent's `toolError` wraps it.
- **`guardedFetch(url, init, {allowHosts?})`.** Manual redirects, every hop checked: scheme, `isPrivateHost`, `isBlockedAddress`, and a DNS lookup of every address. Factor it out of `webFetch`'s follow loop (`agent/tools/webFetch.ts:251-310`).
- **Wire it in.** `fetchRetrying403` takes an injected guard. `politeFetch.ts` stays in `common/`, so the DNS step lives editor-side. That covers the page fetch, images and probes, roundups, video-follow and 45b's fill.
- **API routes.** `/api/inspect` / `/api/import` / `-list` answer a refusal as a clear 422.
- **Test allowance.** An explicit `allowHosts` option, passed only by tests and `scripts/agent-measure.ts`. Extend 44e's source scan so `src/`, `cli/`, `mcp/` and `controller/jobs/` never pass it.
- **Roundups.** Decide whether a private (LAN) roundup list page stays allowed (it is today, `roundupPage.ts:877`); default: refuse; record it as Roger to confirm.
- **Tests.** Vitest for every host form (v4, v6, v4-in-v6, decimal and octal, `0.0.0.0`, 169.254, metadata), a redirect to a private host, and the existing 127.0.0.1 fixtures passing through the allowance. Also the import specs in Docker.

#### Results (46a)

What changed:

- **One guard, editor-side.** `controller/agent/tools/urlGuard.ts` moved to
  `editor/controller/urlGuard.ts`. `urlRefusal` now returns
  `{code, message, reason, url, hop, address?}` (codes as before: `usage`,
  `forbidden`, `fetch_failed`); the bridge and `web_fetch` wrap it in
  `toolError`, with the same codes and messages as 44b (agentWebTools 19/19,
  agentTools unchanged). `isPrivateHost` moved to a new import-free
  `common/util/privateHost.ts` (re-exported by `roundupPage.ts`), so the
  guard — now loaded by every import path, the CLI's included — does not
  pull in the page parsers (35q's lazy startup).
- **`guardedFetch(url, init, {allowHosts?, lookup?, maxRedirects?,
timeoutMs?, onHop?})`** (`editor/controller/guardedFetch.ts`), factored
  out of `web_fetch`'s loop: `redirect: "manual"`, at most 5 hops, each hop
  checked before it is sent (a refused hop is never fetched), 301/302 POST
  and 303 turned into GET as `fetch` would, and the last hop's own
  `Response` returned, so `response.url` is the final URL (`finalUrlOf`,
  `FetchedPage.finalUrl`). It throws `UrlRefusedError` for a refusal and
  `FetchChainError` for a name that does not resolve, a loop or an
  unreadable `Location`. `web_fetch` now follows through it (and through
  `fetchRetrying403` for the polite retry, the pacer's `beforeRetry` always
  set, so the environment's 15 s delay never applies — as before).
- **`fetchRetrying403(fetcher: CheckedFetch, url, init, headers, retry?)`.**
  `CheckedFetch` is a branded type in `common/util/politeFetch.ts`; the only
  maker is `markCheckedFetch`, called only in `guardedFetch.ts`
  (`importerFetch`, `checkedFetch(options)`). Plain `fetch` does not
  type-check, so a new caller cannot skip the guard; `fetchRecipePage(url,
retry, {signal?, fetcher})` and `importRecipeData(url, {retry?, fetcher})`
  take one too. The editor's two sinks — `jobs/steps.ts` (`fetchPageStep`,
  `videoLinkStep`) and `imageImport.ts` (download, HEAD probe, paced
  download) — pass `importerFetch`. That covers page imports, inspects,
  roundup pages and items, video-follow, 45b's fill, the form's import and
  Save `imageImportUrl`, `recipe_set_image` / `term_set_image`, and group
  and term images.
- **yt-dlp.** Not "known hosts only" as it stood: `videoHostName` matched a
  host that _contains_ a platform's name (`vimeo.com.attacker.example`),
  which resolves publicly, and yt-dlp's generic extractor would then follow
  that page's redirect to `192.168.x` or `169.254.169.254`. Now:
  - `videoHostName` matches a platform's host or a subdomain of it, nothing
    else (`common/util/videoUrl.ts`);
  - `ytdlpArgs` passes `--use-extractors default,-generic`
    (`YTDLP_EXTRACTOR_ARGS`; the flag since yt-dlp 2023.01, alias `--ies`;
    checked against 2026.10.21's `--help`), so yt-dlp never reads an
    arbitrary page;
  - `fetchYtdlpMetadata` runs `assertFetchableUrl` first, so a platform
    name that resolves privately is refused. yt-dlp's own requests to the
    platforms are not checked.
- **A new error code, `url_refused`** (`UrlRefusedError`, 422 in
  `statusFor`, listed in the MCP instructions and the curator SKILL.md's
  reject rule). The message is a plain sentence: "`<url>` points inside your
  network; imports only read public sites." (a redirect: "It redirects to
  `<url>`, which points inside …"; a name: "… (`host` resolves to
  `10.9.8.7`) …"). `importPage`, `inspectUrl` and the roundup list fetch
  pass it through instead of wrapping it as `import_failed`. The agent's
  bridge answers it as `forbidden` (Eb7's code), so the local prompt's rule
  covers it.
- **API routes.** `/api/inspect`, `/api/import` (its `url` and `image`),
  `/api/inspect-list` and `/api/import-list` call `assertFetchableUrl` before
  a job starts: a private URL answers 422 `url_refused`. The form and the
  roundup picker show the job's error message, which is that sentence.
- **Private roundup pages** (`parseRoundupPage(html, url,
{allowPrivateLinks})`): off by default. A list page on a private host is
  refused by the guard anyway; its private links are kept only when the
  page's host is in the test allowance (`isTestAllowedUrl`, `importList.ts`).
- **The test allowance.**
  - Explicit options: `allowHosts` (a host, any port, or `host:port`) and
    `lookup`, passed by the agent's `AgentToolsetTesting` as before.
  - The importer reads `fetchGuardOptions()`: empty in the editor. Under a
    test run only (`TEST_MODE` or `VITEST`), `setFetchGuardTesting(...)` or
    else `RECIPE_TEST_FETCH_ALLOW` (hosts / `host:port`, comma-separated) and
    `RECIPE_TEST_DNS` (`name=address`, `*=address`).
  - `test/setupTests.js` sets `127.0.0.1,localhost` and `*=203.0.113.10`
    (TEST-NET-3, so no vitest run does real DNS; children inherit it).
    `playwright.config.ts` sets exactly `localhost:<port>,127.0.0.1:<port>`,
    and `*=203.0.113.10` for the guard's own lookup (Ta1).
    `scripts/agent-measure.ts` calls `setFetchGuardTesting({allowHosts:
["127.0.0.1"]})`.
  - Source scans (`test/urlGuard.test.ts`): the two variables and
    `setFetchGuardTesting` appear only in `urlGuard.ts`,
    `playwright.config.ts`, `agent-measure.ts` and tests (websites, packages,
    scripts, deploy, `.github`, root); `markCheckedFetch` only in
    `politeFetch.ts` and `guardedFetch.ts`, and a cast `as CheckedFetch`
    only in `politeFetch.ts`; and the editor's server-side `fetch(` call
    sites (controller, cli, mcp, every `src/` module that is not `"use
client"` — routes, server actions, server components — and
    `common/util`; a same-origin `/…` literal is skipped) are exactly the
    ten that fetch configured URLs (the model, the peers, SearXNG, notify,
    the editor's own API) plus `guardedFetch.ts` — a new one fails until
    someone decides. 44e's `allowHosts` scan (`agentLocal.test.ts`) now
    covers `controller/curation/` too.
- **Review fixes (before the gates).**
  - `isBlockedAddress` also blocks `192.0.0.0/24` (IETF assignments),
    `198.18.0.0/15` (benchmarking), `100::/64` (discard) and IPv4-translated
    `::ffff:0:a.b.c.d`; TEST-NET-3 (`203.0.113.0/24`) stays open for the
    suites' stand-in resolver.
  - An image download the guard refuses is `url_refused`, not
    `import_failed` (`imageImport.ts`): a refused `imageImportUrl`,
    `recipe_set_image` or term/group image answers 422; the recipe form's
    Save shows it as a form message (`reportImageImportErrors`) and the term
    form under the image field (`termFormStateFromError`).
  - `urlGuard.ts` imports `isPrivateHost` from `privateHost.ts`, never
    `roundupPage.ts`.
  - The engine's own `fileImportUrl` download
    (`packages/cms/content/filesystem.ts`) is plain `fetch` and the
    portfolio editor passes one: an authenticated-only SSRF in portfolio,
    not fixed here — a backlog row.

Decisions:

- **Da1 — Brand, not install.** The guard reaches `common/` as a typed
  parameter (`CheckedFetch`), not a module-level fetch installed at startup:
  no load-order question, and the compiler names every caller.
- **Da2 — A new code.** `url_refused` (422) rather than `forbidden`, which is
  403 and means a read-scoped token over HTTP (27b). The agent keeps
  `forbidden` (Eb7) by mapping.
- **Da3 — DNS rebinding (Eb4) stays open.** Closing it means connecting to
  the address that was checked (an undici `Agent` with a `connect.lookup`
  hook, passed as `dispatcher`), and undici is not a dependency; a new
  dependency is a #269-class change. Recorded as a backlog row.
  **Closed in 47a** (`agent-epic-47.md`: `pinnedDispatcher`, Ga1–Ga2).
- **Da4 — A name that does not resolve is not a refusal.**
  `assertFetchableUrl` lets it pass (the fetch fails in its own words), and
  `guardedFetch` throws `FetchChainError`, which the importer reports as a
  failed fetch — as plain `fetch` did.
- **Da5 — A 403 retry restarts the chain.** `fetchRetrying403` retries the
  first URL, so `web_fetch`'s retry now re-walks the redirects instead of
  retrying the hop that answered 403 (the importer's behaviour since 31).

Manual check: with a scratch `CONTENT_DIRECTORY`, `pnpm --silent recipes
inspect http://127.0.0.1:9/x --llm off --json` answers `url_refused`, and so
does `http://localtest.me:9/x` (real DNS: "localtest.me resolves to ::1").

**Roger to confirm:** a roundup list page on the LAN (a wiki on
`192.168.x`) is now refused, page and links (the old `roundupPage.ts:877`
allowance is gone outside tests).

Gates (after the review fixes and the merge of `origin/main` with 46b):
both typechecks clean; vitest 3636/3636 in 163 files; Docker build mode on
`fill-gaps`, `import-errors`, `import-roundup`, `import-ssrf`, `jobs`,
`new-recipe-duplicate-slug`, `new-recipe`, `photo-import`, `ytdlp-import`,
`multi-recipe` and `api-write` (inspect and roundup routes) 110/110 (the
first run failed 17, Ta1); `import-ssrf.spec` in dev mode 2/2.

#### Traps (46a)

- **Ta1 — The guard's DNS lookup doubles a slow resolver.** In the
  Playwright Docker image a lookup takes ~5 s (`www.youtube.com`: 5,030 ms).
  The guard resolves each hop, then `fetch` resolves it again, so a
  fixture's real image host (`kingarthurbaking.com`) and yt-dlp's YouTube
  URL went past the specs' 10 s request timeouts: the first Docker run
  failed 17 of 110, all of them imports. `playwright.config.ts` now stubs the
  guard's lookup (`RECIPE_TEST_DNS=*=203.0.113.10`, `TEST_MODE` only);
  `fetch` still resolves for real. On the workstation and the Pi the
  system resolver caches, so the second lookup is cheap. If imports there
  ever slow by a resolver timeout, that is this.
- **Ta2 — Never walk the repo root recursively in a scan.** The allowance
  scan first walked the root, which takes in `.claude/worktrees/*`, other
  full checkouts: it timed out under load. It reads the root's own files and
  skips `.git` and `.claude`.

### 46b: Hygiene (S)

- **YouTube keys.** `sourceUrlKey` maps any YouTube URL (`watch?v=`, `youtu.be`, `shorts`, `m.`) to `youtube.com/watch/<id>`, through a helper in `common/util/videoUrl.ts`. `existingBySource` (`curation/importList.ts:180`) widens a YouTube host to every YouTube host. Vitest covers it, including the old collision.
- **The iframe title.** Add a `title` prop to `packages/component-library/components/VideoPlayer`, set on the shadow-root iframe once it loads. Pass the recipe name (form preview: `Form/inputs/Video/index.tsx:257`; page: `View/index.tsx:143`). Remove the axe `exclude` in `alternatives-form.spec.ts:520` and keep the option.
- **Flaky tests.** Split `test/cliJson.test.ts:368-473` into separate cases, or give it its own timeout. Scope the ticker locators to `getByRole("main")` in `search-query-chips.spec.ts:11`, `search-autocomplete.spec.ts:14` and `command-palette.spec.ts:18`.

#### Results (46b)

- **YouTube keys.** `common/util/videoUrl.ts` has three new helpers: `isYouTubeHost`, `youTubeVideoId` and `youTubeSourceKey`. Every spelling of a YouTube video URL keys as `youtube.com/watch/<id>`:
  - `watch?v=` (wherever `v` falls in the query);
  - `youtu.be/<id>`;
  - `shorts/`, `embed/`, `live/`, `v/` and `e/`;
  - the `www.`, `m.` and `music.` hosts and `youtube-nocookie.com`.

  `sourceUrlKey` asks for the video key first. Everything else keys exactly as before, including a YouTube page that names no video: a channel, a playlist, or a bare `/watch`. Before this, every `watch?v=` link keyed as `youtube.com/watch`, so each YouTube import read as a duplicate of all the others. `existingBySource` now treats every YouTube host as one host, both for the URLs asked about and for each index row's `sourceHost`. A `youtu.be` link therefore finds the recipe saved from `www.youtube.com`, and the other way round. `recipeBySource` (the form's duplicate check) inherits both changes.

- **Roundups and picks are unchanged.** `SKIP_SITES` already drops `youtube.com` and `youtu.be` items, and `canonicalItemUrl` drops the query, so roundup dedupe, self-links and pick matching never meet a video key. The existing roundup and pick tests pass unchanged.
- **The iframe title.** `VideoPlayer` takes a `title` prop and sets it on the embed's iframe inside the open shadow root.
  - **How it finds the iframe.** A MutationObserver watches the shadow root (`childList`, `subtree`) from mount, and again from `loadstart` and `loadedmetadata`. `youtube-video-element` 1.9.0 dispatches `loadstart` before it writes the iframe, and rewrites the shadow root for each new `src`, so a one-shot query would miss it.
  - **Where it goes.** The title goes on the iframe only. On the player element it would be a tooltip over the whole video. A native `<video>` has no shadow root and gets nothing.
  - **Callers.** `StickyVideoPlayer` passes the title through. `VideoInput` has a `previewTitle` prop, which defaults to "Video preview". The form passes `Video: <live name>` and the recipe page passes `Video: <name>`.
  - **Specs.** `alternatives-form.spec` checks axe with no exclusion. The `exclude` option stays in `a11y.ts`, which nothing passes now. `youtube-video.spec`'s manual-entry case asserts the title on both the preview and the page.
  - **Portfolio** uses none of these components.
- **Flaky tests.**
  - `cliJson`'s "keeps the inventory…" is now three cases of 5, 2 and 3 processes. They run in order on the one content directory, so both `make` cases still see the two items added by the first. Every assertion is kept, plus an exit-code check on the remove.
  - `search-query-chips`, `search-autocomplete` and `command-palette` read the ticker inside `<main>`, as `search-live` does (42s-T1).
- **Backlog.** Four rows struck: the iframe title, "one video, two URLs" (De1-9), the cliJson timeout, and the search-query-chips tickers.
- **Gates.**
  - `pnpm --filter recipe-editor typecheck` and `pnpm --filter recipe-website exec tsc --noEmit`: both pass.
  - Full vitest: 162 files, 3610 tests, all pass.
  - Docker build mode on `alternatives-form`, `youtube-video`, `ytdlp-import`, `new-recipe`, `search-query-chips`, `search-autocomplete`, `command-palette` and `accessibility`: 205/205 pass, none flaky.
  - The ticker specs (`search-query-chips`, `search-autocomplete`, `command-palette`) at `--repeat-each=10` in Docker build mode, first run: 679/680, with 1 flaky. The flake was the same class of failure on the search field instead of the ticker (see Gb1). After that fix, a second run: 680/680, none flaky.
  - The three split `cliJson` inventory cases, 10 runs in one capped job: 10/10 runs pass, 3 tests each, about 32–36 s of test time per run.
  - Dev mode: `youtube-video.spec` was queued for the heavy slot for more than 50 minutes behind another session's long render, so this gate is CI's `next dev` Recipe shards, which run it.

#### Traps (46b)

- **Gb1. The hidden second copy of `/search` holds its search field too.** It isn't only the ticker. The first 10× repeat failed once in 680 runs, at `search-query-chips:196`: `fill` on `getByLabel("Search recipes")` resolved to two inputs, and the second sat in a hidden "Loading recipes…" copy. That is the 41-Th6 / 42s-T1 class. Two fixes:
  - `searchFor` in `support/helpers.ts` now takes only the visible field (`filter({ visible: true })`). `fill` needs a visible field anyway, so no caller changes meaning.
  - `search-query-chips` and `search-autocomplete` read their `searchField` inside `<main>`, the same way as the ticker.

  `search-live.spec` still reads its field page-wide. It hasn't been seen to fail, and it is left as it is.

- **The iframe appears after `loadstart`.** `youtube-video-element` dispatches `loadstart` and only then rewrites its shadow root. Each new `src` replaces the iframe as well. A title set once, on an event, is lost, so watch the shadow root instead.

### 46c: Decisions checklist (S; the orchestrator builds it)

- **The page.** An artifact page, "Open decisions", with the `db` capability, so picks persist and the orchestrator reads them back with `ArtifactData`. Load `artifact-capabilities` and `artifact-design` first.
- **Sections:**
  1. Epic 45 (18) and epic 44 (22 after de-duplication): each shows the default plus Keep / Change and a note.
  2. Epic 43's items that have a real alternative (~15, e.g. Df2 stirred/built as methods, Dq2 Ask hidden without a model, the 43 #43 "ground X → X" rule).
  3. **"Accept every remaining default" for 41/42/43**, as one switch with the list collapsed. Superseded items are marked as such, not asked.
  4. **Pick lists:**
     - the 30 ingredient groups (merge / keep);
     - alternatives candidates from a `suggestChoices` scan over a scratch clone (convert / skip, with the proposed label and options);
     - drink-family additions (cherry limeade → soda-fountain; wassail and the sangrias → punch);
     - `korean` / `filipino` cuisine terms (default: yes).
- **Fill-in.** Unanswered items take the default when 46g runs.

### 46d: Curator: cost cap and local-model fixes (M)

- **A cost cap (Ea9).** A per-run cost budget beside the token and call budgets (`controller/agent/loop.ts`), using `controller/llm/cost.ts`. Default about $1 for Claude; no cap for a local model. It stops cleanly with the reason "cost budget". Shown in the curator footer.
- **The local prompt** (`skill-local.md`, regenerated):
  - "don't have yet" or "find on <site>" means `web_search` then a `source:` check;
  - never call a local result new;
  - after `term_assign`, report "already tagged N, added M" from the result.
- **The tool result.** `term_assign`'s summary carries the added and already-tagged counts, so the model and "What changed" can't overclaim.
- **`/curator`.** Rewrite a `/recipe/<slug>` link on an unknown host to the in-app link. An import with a near-miss URL (one edit away from a URL seen in the conversation) gets an error that names the likely URL.
- **The harness.** Ask (d) runs for Claude without `RECIPE_SEARCH_URL`, using Claude's server search.
- Tests are stubbed only.

#### Results (46d)

**What changed.**

- **A cost budget (Ea9's follow-up).** `AgentBudgets.maxCostUsd`, checked in `runAgent` before each model call against the run's `costEstimateUsd`. It is beside the turn and token checks, so the last turn's tool calls still run. The run stops before a turn when the spend has reached the cap, or when the spend plus the last turn's cost would pass it ("Stopped at the cost budget ($1.00): about $0.90 spent, and another turn like the last (about $0.45) would pass it"). Within a turn, `chatTools` gets what is left (`costBudgetUsd`) and does not continue a `pause_turn` once the turn's own estimate reaches it (Dd2). `costBudgetWords` in `llm/cost.ts` says the stop. The job sets the cap through `agentCostBudget`: `RECIPE_AGENT_MAX_COST_USD` (dollars above 0, at most 50; a leading `$` is fine), else `DEFAULT_AGENT_MAX_COST_USD` = $1. Every Claude model gets the cap. One the price table does not list is estimated at the table's highest rates (`modelPrice`, `HIGHEST_PRICE_ESTIMATE_USD_PER_MTOK`), and its job log says "estimated at the highest listed price". Only a local model has no estimate and no cap. The key is in `EDITOR_ENV_KEYS`, the CLI help and `.env.example`. The budget is recorded on the transcript's `start` and `end` records and on the job's result (`maxCostUsd`). A budget stop is also a `warn` line in the job's log (`agent.budget`). On `/curator`, the footer's status reads "Stopped at the cost budget ($1.00)", and the numbers read "about $0.42 (cap $1.00)" when the run had a budget: an estimate, which one turn can carry a little past the cap.
- **The newer web tools, per run (Ea3; Roger: "Basic by default, allow toggle per-run").** `ANTHROPIC_WEB_SEARCH_TOOL_TYPE_NEWER` = `web_search_20260209` and `…_FETCH_…_NEWER` = `web_fetch_20260209`. Both are GA with no beta header, and no `code_execution` tool is declared beside them. `chatTools({newerWebTools})` / `runAgent({newerWebTools})` swap the server tools' `type`. The response's `container` id is kept on the turn's `raw` (`raw.container`) and sent back as `container` on a `pause_turn` continuation and on the conversation's later turns (`lastContainer`). Dynamic filtering's own `code_execution` blocks are replayed raw like every block (Ea4) but left out of `serverToolUses`, so they never show as rows. The toggle is exposed four ways:
  - the `/curator` ask box's "Use newer web tools" checkbox (Radix `Checkbox`), shown only when a Claude model that takes them runs the curator (`CuratorSetup.newerWebTools`), and off by default;
  - `POST /api/agent` `{newerWebTools: boolean}` (non-boolean → 400);
  - `recipes agent --newer-web-tools` (local and `--remote`);
  - `agent-measure.ts --newer-web-tools`.

  The setting is recorded on the job's spec and result and on the transcript's `start`. A follow-up keeps its conversation's setting: `startAgentRun` reads the continued run's spec. Only the models in `NEWER_WEB_TOOLS_MODELS` (`llm/client.ts`, `takesNewerWebTools`) take them: Opus 5.5, 5, 4.8, 4.7 and 4.6; Sonnet 5.5, 5 and 4.6; Fable and Mythos 5 and 5.1; Mythos Preview. The source is platform.claude.com/docs/en/agents-and-tools/tool-use/web-search-tool, read 2026-10-28: "Dynamic filtering is available with Claude 4.6 and later models and Claude Mythos Preview." `runAgentJob` is the one gate, so the route, the CLI and the harness all pass through it. Elsewhere the flag is ignored and an `agent.setting` line in the job log says why: a local model has no server tools, and a Haiku "does not take them". The container's `expires_at` is kept on the turn (`raw.containerExpiresAt`). A later turn leaves out a container that has expired, or will within a minute.

- **The local prompt.** `skill-local.md` step 2: "don't have yet" or "on <site>" means `web_search`, then each hit that `recipe_search "source:<site> <dish>"` finds is dropped (`source:` filters by the site's host or label, 27d, not by URL). A `recipe_search` row is never called new. Step 6: after `term_assign`, report "already tagged N, added M" from its answer. Regenerated into `skillText.generated.ts`. Step 2 names "sallysbakingaddiction.com first" for a baked or sweet ask, the site's host as `source:` and the search see it. The skill is now 1,198 of its 1,200 estimated tokens. To make room, a few things went: step 4's "Say which and why" (step 8 says it), step 1's "Prefer a recipe already there over a new import" (now "Prefer one already there to an import"), and a few words elsewhere. The next addition needs a cut or a raised budget.
- **`term_assign`'s answer.** `TermAssignResult` gains `added` and `alreadyTagged`, which split the `add`s (a remove is in neither). The MCP description and the local tool text name them. The write summary gets `assigned: [{term, added, alreadyTagged}]`, and `runChanges` sums those per term onto `ChangedTerm`. "What changed" puts "added 3, 2 already tagged" beside the term's chip (`assignedNote`), and the tool row reads "Tagged 1 recipe korean (2 already were)". A call that added nothing writes and commits nothing, but it still reaches "What changed": the chip says "3 already tagged", the term is marked `unchanged`, and `changeCount` leaves it out (`changesToShow` decides whether the card shows). Its row reads "3 recipes already tagged korean". A mixed call adds "; untagged 2 recipes".
- **`/curator` links.** `fixedSitePath` handles an http(s) link whose path is `/recipe/<slug>`, `/tags/<slug>` or `/group/<slug>`. It is rewritten only when its slug is one this site's own tools answered with in the conversation (`siteSlugsOf`: every `"slug": "…"` in a tool result that is not E7-wrapped page text, and a write summary's recipes, terms and plans). Its host must also be neither this page's nor one the conversation has seen. The seen hosts come from `conversationUrls`: the person's words, tool results and the pages Claude's search found. Such a link opens in the app with Next's `Link`, followed by a muted "(link fixed)" and a `title` naming what the model wrote. A real site's `/recipe/<slug>` stays an external link, whether a search turned it up or not: `bonappetit.com/recipe/x` is never rewritten, because `x` is not this site's.
- **Near-miss URLs** (`controller/agent/nearMiss.ts`, pure). Five tools are checked: `recipe_import`, `recipe_import_list`, `page_inspect`, `page_inspect_list` and `web_fetch`. The hint applies when one of them fails on a URL that is malformed (`URL` won't parse it, or its host has an empty or invalid label) or whose failure says the address did not resolve (`addressFailed`), and when its host is one slip from a URL the conversation has seen. A failure qualifies by its words (`Could not resolve`, `ENOTFOUND`, `EAI_AGAIN`, `getaddrinfo`, `Invalid URL`…) or by its cause's code (`ENOTFOUND`, `EAI_AGAIN`, read down the `cause` chain). undici's bare "fetch failed" no longer counts on its own, because a refused connection says it too. A slip is Levenshtein ≤ 2, or one dot label more or less. The error then gains "Did you mean <url>?" (and `error.didYouMean`). A thrown error gets the sentence too. The suggestion is the seen URL when port, path and query match, else the failed URL on the seen host. The loop applies it to the uncut result before E7's wrapping. Nothing is retried. `urlGuard.ts`, `webFetch.ts` and `bridge.ts` are untouched, since 46a owns them.
- **The harness.** `askSkipped` (in `agentMeasure.ts`) runs ask (d) for Claude on its own server search and skips it only for a local model without `RECIPE_SEARCH_URL`. Every line now carries `costEstimateUsd` (null without a price), `maxCostUsd`, `newerWebTools` and `webSearches`.

**Decisions.**

- **Dd1 — The stop reason is `budget:cost`**, the brief's "cost" in the existing `budget:<name>` family (`AgentBudgetName` gains `cost`), so every surface that handles budgets handles it. A budget's end is not a failure: the job is `done`, as for the other budgets (44c).
- **Dd2 — The cost is checked before each turn, projected, and between a turn's continuations.** A model call's cost is known only once it answers. So before a turn the run stops when the spend has reached the cap, or when the spend plus the last turn's cost would pass it. Within a turn, Claude's `pause_turn` continuations stop once the turn's estimate reaches what was left. A stopped turn keeps its content, less any server call still waiting for its result (`settledContent`), so a follow-up replays only finished calls. One model call can still overshoot (up to 16k output tokens and its searches), so the footer says "about $X (cap $1.00)".
- **Dd3 — The newer toggle swaps the server search only.** Claude still gets our `web_fetch` (paced, 403-polite, SSRF-guarded: E6), never Anthropic's server fetch, so `web_fetch_20260209` is defined but not offered. Ea3's "beta header" does not exist: the tool reference lists none for any version, so none is sent.
- **Dd4 — A follow-up keeps the conversation's newer tools, and cannot turn them off.** Replaying dynamic filtering's code-execution blocks to the basic tools risks a 400. A follow-up of a basic run takes the flag from its own request: the API and CLI can set it, but the page's follow-up box has no checkbox.
- **Dd5 — Near-miss hints only on address failures.** A 403 or a 404 at a host two edits from a seen one (food.com vs food52.com) is a different site, not a slip, so it gets no hint. Neither does ECONNREFUSED: a bare "fetch failed" counts only with a resolver's cause code.
- **Dd6 — Link fixing trusts the conversation, and needs this site's slug.** A host anyone in the conversation produced is real. A link is rewritten only when its host appears nowhere but in the model's own words and its slug is one this site's tools answered with.
- **Dd7 — An unlisted Claude model is priced at the highest listed rates.** A new model is never cheaper than the table's dearest row, so its cap holds, or binds early. Only a model that is not Claude's (a local one) runs uncapped.
- **Dd8 — The newer web tools are offered only where the docs say dynamic filtering runs** (Claude 4.6 and later, and Mythos Preview). The Haiku models are left out: Haiku 4.5 predates 4.6, and the page does not say that Haiku 5.5 filters. A Haiku run keeps the basic search and its log says why.

**Roger to confirm.**

- Dd3: the newer toggle covers web search only; Claude's server `web_fetch` stays off (E6).
- The $1 default and the 50-dollar ceiling on `RECIPE_AGENT_MAX_COST_USD`. The Pi gets $1 unless its env sets the key.
- Sending `container` back on later turns of a newer-tools run follows the docs' container reuse. 46k's real run is the first check that the API takes it on every turn.
- Completeness of a local tag run (the rest of backlog row "Local tagging writes") is not done: no post-check compares the assign set with the search.
- Dd8: Haiku 5.5 is left off the newer-tools list. The docs' "4.6 and later" may include it. Adding it is one line in `NEWER_WEB_TOOLS_MODELS`.
- Dd7: an unlisted Claude model is estimated at Fable's rates ($10 / $50 per MTok). A cheaper new model's runs then stop early at the $1 cap.

**Gates** (the finisher's run, after the review fixes and the merge of `origin/main` 00b3eb4b):

- `pnpm --filter recipe-editor typecheck`: clean. `pnpm --filter recipe-website exec tsc --noEmit`: clean.
- Full `pnpm exec vitest run`: 164 files, 3,639 tests. The first run had one failure, a test expectation (a paused turn's text is trimmed). After the fix, `llmTools.test.ts` passed 34/34.
- Playwright, Docker build mode (`curator`, `command-palette`, `jobs`, `accessibility`): started as `46d-fin`. The result goes in the PR.

### 46e: Polish (M)

- **⌘K.**
  - An "Upcoming" row group with the next 1–2 holidays in the coming-up window ("Thanksgiving · in 29 days" → `/holidays/<slug>`). It is computed client-side from `useFacetModel()` holiday rows with `seasonRows` / `withinComingUpWindow` (`common/controller/homepageComingUp.ts:66`), `nextOccurrence` and `countdownLabel` (`common/util/holidays.ts`), and `useToday`.
  - A `/holidays` entry in `NAV_DESTINATIONS` (`CommandPalette/destinations.ts:46`). It works on the export too.
- **Term-page cards.**
  - `totalTime` goes into the by-term row (`common/controller/recipeTagTaxonomy.ts:70-76`), and the version goes "2" → "3", so the index rebuilds automatically at start.
  - `TagPage/shared.tsx:339` passes `meta` with `formatTotalTime` (`util/planPage.ts:146`) to `RecipeListItem`.
  - The bump goes in its own commit.

#### Results (46e)

**⌘K holidays.**

- `CommandPalette/holidayRows.ts` (pure): `paletteHolidays(model, count)`
  takes the `holidays` root's children that lead somewhere (the term or
  one under it carries something, by `/search/terms`' `count`), each with
  its rule (`holidayRuleKey`, so an alias dates it) and the folded words of
  its label, slug and aliases. `paletteHolidayRows(holidays, input, today)`
  picks the rows.
- **Empty or short input** (under 3 characters): a **Coming up** group with
  the next 2 dated holidays within the homepage's 180-day window
  (`withinComingUpWindow`): "Halloween · in 13 days", each to
  `/holidays/<slug>`.
- **While typing** (3+ characters): a **Holidays** group with up to 2
  holidays that every free-text word starts a word of (`thanks`, `christ`,
  an alias such as `xmas`), soonest first, undated last (no countdown). A
  match is offered however far off it is. `halloween punch` is a search,
  not a holiday; filter terms (`tag:`), negated words (`-cookie`) and a
  NOT's word ("not christmas", any case) are not words (`positiveWords`).
- **De1 (review): the rows wait for the recipes.** They are read off the
  committed `query`, as the recipe rows are, and are not rendered while the
  input is ahead of it or the recipes are pending (`recipesPending`). Built
  first from the live input, a lone Holidays row was cmdk's first row, so an
  Enter pressed inside the 180 ms debounce or before the index was ready
  opened `/holidays/christmas` instead of the top recipe. An early Enter
  now does nothing; the spec presses it at once, then lands on the top
  recipe once the rows are in.
- The group sits after Recipes, Groups, Narrow and Recent, so Enter still
  opens the top recipe and an empty palette's Enter still re-runs the first
  recent; with neither, the first holiday is cmdk's first row.
- **Go to** has **Holidays** (`/holidays`, keywords "almanac", "holiday",
  "seasonal", "calendar", "menus"), after Drinks, for readers and owners —
  **only on a site with a holiday to offer** (De2, review): a site with no
  `holidays` root, such as `three-recipes`, shows no row, so the palette
  baselines did not move.
- The candidates are memoized on `[open, model, allTerms]` and worked out
  only while the palette is open.
- **Export:** nothing is fetched for it. The rows come from the facet model
  and the terms the search context already holds, and the countdown from
  `useToday` (the dialog renders only after hydration, so there is no
  server-day mismatch and the export never counts from the build's day).

**Term-page cards with times.**

- The by-term row carries `totalTime` when the recipe has a total
  (spread, so a row without one has no key); the recipe tag taxonomy is
  version **"3"** (stored `1.3`), in its own commit. **Reindex: automatic**
  — the 39b index-version stamp covers taxonomies, so the site's index
  version moved (`reindexJobs.test.ts`' pin) and every instance rebuilds
  once at start. Fixtures regenerated in their own commit.
- `RecipeListEntry` gains an optional `totalTime`. Only the by-term row sets
  it; `recipesByDate` does not project it, so `/recipes` pages and their
  hashes are unchanged (a type-only edit to `paginationConfigs.ts`, no bump).
- The other readers of the row: `/drinks` (`DrinkCard` spreads the row, so
  it carries the field and renders nothing new), the holiday pages and
  `holiday_get` (`holidayRecipeOf` builds its own shape), `/tags`' board and
  counts (slug and tags only), the homepage's season strips (`seasonPicks`
  picks fields). None changes.
- Cards: `RecipeList` takes a `meta` per card and `ClientListItem` a `meta`
  line; the term page's grid, a root page's newest list and the narrowed
  grid (the browser's cards after a Narrow chip) pass `cardTime`
  (`List/shared.tsx`) — "1 h 2 m" (`formatTotalTime`, the plan page's short
  form) in a `<time dateTime="PT62M">`, so "55 m" is not read as metres
  (De3, review) — and a card with no total keeps its date. The list view is unchanged (it showed no date).
- Prep plus cook is **not** summed into the row: a total is what the
  recipe says (`minutesOf` in search does sum them).

**Roger to confirm.**

- "Short input" is under 3 characters: 1–2 typed characters still show
  Coming up, not matches.
- Up to 2 rows in both modes; a typed match shows even when it is months
  away.
- The time format is the plan page's "1 h 2 m", not "1 h 2 min".
- A card shows only a recipe's own `totalTime`; a recipe with prep and cook
  but no total keeps its date.

**Gates** (after merging `origin/main` at 00b3eb4b, 46b):

- Typechecks: `recipe-editor` ✅ and the export's `tsc --noEmit` ✅ (after
  the review fixes and the merge; the later `positiveWords` commit passed
  eslint and vitest).
- Full vitest in the heavy slot: **3623 / 3623 across 164 files**. The
  earlier run's second failure was not reproduced; its output was cut
  before the name (one was 46b's `cliJson` flake, since fixed on main).
- Playwright in Docker, build mode, `--update-snapshots`: command-palette,
  tag-pages, tags-board, holidays, visual, mobile and accessibility —
  **199 passed**. One baseline moved: `visual/git-page-e2e`, whose "index
  version" line printed the new version (72c0224e… → 476ded83…), opened
  and committed. The term-page baselines (`tags-term` e2e and mobile) did
  not move — drinks-bar's recipes have no times, so the cards keep their
  (masked) dates; opened. The palette baselines did not move (De2).
- Dev mode once (Docker): command-palette and tag-pages — **69 passed, 1
  flaky**: the old "live search surfaces a recipe and Enter navigates to
  it" (three-recipes, no holidays) timed out at 5 s on its first try,
  waiting for `/recipe/first-recipe` while `next dev` compiled the route,
  and passed on the retry.
- Export: `next build` against a scratch copy of drinks-bar (`○
/search/terms`, `● /holidays/*`), served, and driven in Chromium with the
  clock on 18 Oct 2026: Coming up `Halloween · in 13 days`, `Christmas · in
68 days`; "almanac" offers Holidays in Go to; "christ" gives `Christmas ·
in 68 days`, which opens `/holidays/christmas`; no `/api` request.

#### Traps (46e)

- **Te1 — The index version is on a baseline.** `/git` prints it, so any
  index-version bump (46f's next) moves `visual/git-page-e2e`; regenerate
  it in Docker with the bump.
- **Te2 — `vitest run -u <file>` through `heavy.sh` once ran the whole
  suite.** The file filter was not applied, and `-u` rewrote every failing
  inline snapshot it met (here the two intended ones). Check the test diff
  after any `-u`.
- **Te3 — The host's Playwright browsers lag the package.** A host script
  using the worktree's `@playwright/test` (build 1248) found no browser; it
  ran with `executablePath` on the cached headless shell 1234. Specs are
  unaffected (Docker).

### 46f: Per-option times for alternatives (M–L; after 46e, since both touch the index)

- **Data.** Optional `prepTime` / `cookTime` / `totalTime` on a choice group, along the same path as the group's `recipeYield`:
  - schemas: `curation/schema.ts:93-102,195,228`, `types.ts:35-37`, `parseFormData.ts:326-335,366`;
  - the form: `Form/Instructions/ChoiceSet.tsx` option cards and `choiceEdits.ts`.
- **Readers.**
  - `recipeOnPath` (`common/util/readChoices.ts:174-194`) maps the chosen option's times, which gives JSON-LD for free.
  - A `PathTime` beside `PathYield` (`View/Choices/index.tsx:261`) in the meta strip.
  - Plans and the cook list use the default option.
  - When the recipe-level times are 0 and the default option has times, the index and the search `time:` filter use the default path's times (a projection change, bumping the index version per 39b). Record that decision.
- **Content follow-up (46g).** Fill everything-dough's option times from its steps, marked in the doc.

#### Results (46f)

**Option times.**

- A choice group may carry `prepTime` / `cookTime` / `totalTime` (whole
  minutes), along every path its `recipeYield` takes: `types.ts`, the
  curation schema (`OptionMinutesSchema`: an integer ≥ 0, a 0 dropped so it
  is never stored), `parseFormData` (each option's hours and minutes, both
  blank → no time; a plain group's leftover times ride in hidden
  `…minutes` inputs), and the model (`ChoiceOption.times`,
  `ShownPath.times`, `optionTimesOf`, `pathTimes`).
- **Df1 — an option's times override the recipe's field by field**
  (changed at review by the orchestrator; the first draft read them as one
  block, which showed prep "—" beside a recipe that has one, and a total
  of the option's cook alone). On the chosen path:
  - an option's stated prep, cook and total each replace only that one of
    the recipe's;
  - a total the option leaves out, when it states prep or cook, is the
    path's prep + cook when both are known, and none otherwise (the
    recipe's own total belongs to a different dish);
  - an option with no times leaves the recipe's three standing, read as
    the page always has (a missing total is prep + cook).

  Not added to the recipe's: the dough's rise is the option's to include.
  With two sets, the chosen options' times merge field by field, a later
  set's over an earlier's. "All" shows the recipe's own (as the yield
  does). One function says it (`pathTimes`); `recipeOnPath` maps it (a
  time the path has none of goes absent) and `timesOnPath` gives the
  page's numbers to the readers that show a total. Example: recipe prep
  30 / total 120, option cook 25 → the page shows prep 30, cook 25, total
  55 (the draft showed prep "—", cook 25, total 25, while the index said
  120). **Roger to confirm.**

- **The form.** Each option card has "Option prep time", "Option cook
  time" and "Option total time" — the recipe Times section's
  `DurationInput`s — in a group named "Times for Bagels", with the note
  "Times here replace the recipe's for this option; a total is prep + cook
  if you leave it blank." Editing
  one works the set (45e2's rules apply); "Not a choice" drops the times
  with the yield. `choiceChecks` gains `optionTimeProblem`: in a worked-on
  set, and on every curation write (De2-6), an option's total may not be
  shorter than its own prep or cook time ("The total time of “Bagels” (20
  min) is shorter than its cook time (25 min)", field `totalTime`), tied to
  that option's total inputs with `aria-invalid` and `aria-describedby` as
  a name problem is (`DurationInput` gained `describedBy` / `invalid`). A
  set as stored is never judged (43-D4). A time that is not a number is
  refused naming the option and the field: "Option “Bagels” prep time
  isn't a number" (45d's rule; an unnamed group is placed as 45d places
  it).
- **The round trip** (`editFormRoundTrip.test.tsx`): a timed set and a
  plain group with leftover times save byte for byte, key order included
  (`name, instructions, choice, recipeYield, prepTime, cookTime,
totalTime` — the curation schema's shape order and `parseFormData`'s).
- **Readers.** `recipeOnPath` maps the chosen option's times and
  `timesOnPath` gives the page's numbers: JSON-LD and `planRecipeView`'s
  row total (now with the page's prep + cook fallback, so a plan row shows
  a total for a recipe that states only prep and cook) read the default
  path's (G2), and so do the run-sheet times. The sub-plan rows read
  `recipeOnPath` in `readPlanPage.subPlanView` today; 46h removes that
  read, so after it lands they carry no times of their own. The recipe page's meta strip draws a Prep / Cook /
  Total cell when the recipe or any option has that time (Total when an
  option has any), and `PathTime` fills it from the reader's path after
  hydration — so a pick changes the values, never the strip's shape (U1;
  a path with none says "—"). A recipe with no option times renders
  exactly as before (the static cells, no client component). Plans, the
  cook list and the run sheet read `planRecipeView`, so `GroupDetailPage/`
  was not touched.
- **Df2 — the index (39b).** `indexTimes(recipe)`: when the default
  options state any time, the index value carries exactly the default
  path's times as the page shows them (`pathTimes`), so `time:` and the
  cards that read the value (term-page cards via the by-term row,
  `/search`'s card meta) agree with the page — the example above indexes
  30 / 25 / 55. Otherwise the recipe's own as stored, as before 46f (a
  missing total stays missing: `time:` sums prep and cook itself, and a
  card shows only a stated total, so no plain recipe's card changes). One
  edge does not agree: a path with only prep or only cook and no total
  shows Total "—", while `time:` reads it as that one time (its own
  prep + cook rule). `recipeContentConfig.indexVersion`
  is **"3"**: **reindex: automatic** — every instance rebuilds once at its
  next start. The site's index version moved (`reindexJobs.test.ts` pin
  `4a3e71b1227164cb`) and with it `visual/git-page` (Te1). No fixture
  moved: no fixture recipe has option times.
- **Docs.** The curator skill (regenerated `skillText.generated.ts`) and
  the MCP `CHOICE_DESCRIPTION` (`recipe_create` / `recipe_update`)
  describe option times. 59 tools / 45 pre-approved, unchanged.

**Look for alternatives with the model** (45-De2-1).

- On the edit page only, in the Steps section beside "Make a choice of
  groups…" (shown when it is: two adjacent groups in no set). The form
  is shared, so the edit page provides a `ModelChoicesProvider`
  (`Form/Instructions/modelChoices.tsx`) with its two server actions
  (`edit/choicesActions.ts`); /new-recipe and the export have none, and
  show nothing.
- With no model set up the button is disabled and the line beside it
  says why ("No model is set up in this editor, so none can be asked (no
  local model configured (RECIPE_LLM_URL))."), linked by
  `aria-describedby`.
- **A `choices` job** (`JOB_KIND_NAMES`, label "look for alternatives in
  <slug>", resources `gpu` only, step `llm.choices` "Model looks for
  alternatives"): one `chatJson` call (`controller/llm/detectChoices.ts`)
  through the GPU line for a local model, as every call. The spec carries
  the steps as the form holds them, as an outline
  (`common/util/choiceOutline.ts`: each entry's group name and first line,
  plain, cut at 120 characters, at most 80 entries, and whether it is
  already in a choice), so a Retry asks the same question.
- The answer `{sets: [{label, groups}]}` is zod-checked, then grounded
  (`groundChoiceSets`): entry numbers (1-based, as listed) that name no
  entry, a step, an unnamed group, one already in a choice, a repeat or
  one an earlier set took are dropped one by one; a set left with fewer
  than two, or not adjacent, or with a label blank or over 40 characters,
  is dropped whole. A bad answer, a failed call or nothing left is
  "nothing found", with what was dropped said after it.
- **Df3 — the outcome comes back through the fill's bounded long-poll
  for every look** (`keepUnstored` / `waitUnstored`, 15 s per ask, 10
  minutes in all), not a live panel: one small call, and the status line
  links the job (`/jobs/<id>`) while it asks.
- The model answers by position, so the form keeps the outline it sent:
  a set whose groups no longer carry the names they were sent with
  (moved, renamed, removed while it looked; `setsAsSent`) is dropped, and
  the status line says "The steps changed while the model looked; try
  again."
- The sets land as 45e2's cards marked **"suggested by the model"** (each
  look's after the import's, each card with its own mark; one already
  offered is not offered twice). Focus moves to the first card's "Make it
  a choice" only if it is still on the look button or `body` (the button
  is disabled while it asks); anywhere else the `role="status"` line
  announces the cards. Accepted, the set wears the same mark, "Not saved yet." and
  Undo until Save (G5). Never applied by itself. `suggestChoices` stays
  the import's and the fill's default.
- The stand-in model (`fixtures/llm/standInModel.ts`, `choicesAnswer`)
  proposes the first run of open groups after a shared start, plus entry
  99 for the grounding to drop.

**Roger to confirm.** Df1 (an option's times replace the recipe's field
by field, a blank total is prep + cook when both are known, and "All"
shows the recipe's own — e.g. recipe prep 30 / total 120 with an option
cook 25 shows prep 30, cook 25, total 55); Df2 (the index carries the
default path's times as the page shows them whenever its options state
any; the prep-only / cook-only edge where `time:` and the page differ);
the model action disabled with its reason rather than hidden when no
model is set up; the model's answer numbered 1-based.

**Content follow-up (orchestrator).** everything-dough's option times are
not filled here (the brief): fill them after merge.

**Gates** (the finisher's run, after the review fixes and the merge of
`origin/main` 8c2008d2 with 46d and 46g; no conflicts,
`skillText.generated.ts` regenerated):

- Typecheck: `recipe-editor` and `recipe-website` (`tsc --noEmit`), both
  clean.
- Vitest: **168 files, 3777 tests, all passed.** The first full run
  failed four `editFormRoundTrip.test.tsx` cases (three 46f option-times
  cases on `waitFor`'s 1 s, and 45e2's "worked on, a set shows its
  problem and the save is refused" on the 5 s test timeout). The file
  passes alone in 12 s, but took 19.5 s in the loaded full run. Its 46f
  block and the 45e2 block now allow 20 s per test, and the option cards
  get 10 s to draw.
- Playwright, Docker build mode: `alternatives`, `alternatives-form`,
  `alternatives-model`, `edit`, `edit-duplicate-slug`, `edit-form-frame`,
  `recipe`, `recipe-cooking-order`, `recipe-item-records`,
  `recipe-tags-aggregate`, `recipes-infinite-scroll`,
  `recipes-pagination`, `groups`, `plan-page`, every `search*` spec,
  `visual`, `mobile` and `accessibility`: **366 passed** (12.5 min).
- Dev mode (`next dev` in Docker): `alternatives`, `alternatives-form`
  and `alternatives-model`, **28 passed**.
- `visual/git-page` was regenerated in Docker (Te1). Only its index
  version line moved, `476ded83c1218a49` → `4a3e71b1227164cb`; the PNG
  was opened and checked. No other baseline moved.
- The review's spec cases: `alternatives.spec`'s dough now states a prep
  time of its own, so Pretzels (total only) shows the recipe's prep 15
  beside its 1 h 30, and Pizza and "All" show 15 / total 15. In
  `alternatives-form.spec`, the option total inputs carry `aria-invalid`
  and the problem as their accessible description. The model's
  steps-changed drop is covered by vitest (`setsAsSent`), not a spec: the
  stand-in answers before a spec could edit the steps.

### 46g: Content and picks (S–M; after 46c's answers or defaults, and 46f for the dough times)

- **Cuisine terms.** `korean` and `filipino` as children of `cuisine`, assigned to bo ssam, bulgogi, adobo and any others found by search.
- **Drink families.** Add the members picked in 46c.
- **Ingredient merges.** A small code PR adds the picked groups as `NAME_SYNONYMS` / `NAME_DESCRIPTORS` rows (`common/util/ingredientNames.ts:310,348`), each with a case in `test/ingredientSynonyms.test.ts`. Re-measure step matches (Tn1). No reindex.
- **Alternatives conversions.** Convert the picked candidates through the CLI (dry run first), as the everything-dough conversion was.
- Revalidate after every CLI write.

#### Results (46g, ingredient merges: code)

Branch `agent/46g-ingredient-merges`. **Reindex needed: no.** Names are read at request time from stored lines, as in 43n: no index, aggregate or `specVersions`-pinned module computes them (`ingredientNames.ts` is not in `test/specVersions.test.ts`, and the recipe index stores lines, not names), so `indexVersion` stays `"2"`. **Deploy: yes** (Make, `/shopping`, the recipe page's "Uses", the edit form's step checks and the `inventory make` seats read the new names).

**The 15 merged groups** (`common/util/ingredientNames.ts`). Each is a `NAME_SYNONYMS` row scoped by lookaheads to its own names, except ing-3:

| Group  | Row                                                                                                                  | Lines it moved |
| ------ | -------------------------------------------------------------------------------------------------------------------- | -------------- |
| ing-3  | a line whose whole name is `sugar` reads `granulated sugar` (`BARE_NAMES`, Dg1)                                      | 86             |
| ing-6  | `yellow` before onion(s) dropped; white onion stays                                                                  | 42             |
| ing-7  | `all purpose white flour` → `all purpose flour`; `unbleached` before it dropped (not King Arthur's, below)           | 5              |
| ing-10 | `ground pepper` → `pepper`; white pepper stays                                                                       | 6              |
| ing-12 | `low` / `lower` / `less` / `reduced sodium` before soy sauce dropped                                                 | 4              |
| ing-14 | `lean` / `extra lean` before ground beef dropped (not ground turkey)                                                 | 7              |
| ing-15 | `chicken stock`, and low / reduced sodium chicken broth or stock → `chicken broth` (not cubes, concentrate, base)    | 34             |
| ing-18 | `sharp`, `extra sharp`, `sharp white` before cheddar dropped (a plain `white cheddar` stays)                         | 12             |
| ing-19 | `brick`, `block`, `brick style` before cream cheese dropped                                                          | 21             |
| ing-21 | `canned` before pumpkin puree dropped                                                                                | 12             |
| ing-22 | `canned` before tomato paste dropped                                                                                 | 4              |
| ing-23 | `dark` / `unsulphured` before molasses dropped (not blackstrap or pomegranate)                                       | 9              |
| ing-28 | the 43n `dry` row now covers sparkling wine too                                                                      | 2              |
| ing-29 | `white` before rice dropped (not rice flour, vinegar, wine, noodles…), so raw merges with raw and cooked with cooked | 8              |
| ing-30 | `thick`, `thick cut`, `thick sliced` before bacon dropped                                                            | 2              |

Every row's merged name shelves in the aisle its old forms did (checked for each, and pinned in vitest).

**Lent tails go through the table (Dg2).** 43n's Tn3: `inheritTails` builds names after `toName` has run on each part, so "granulated or coarse sugar" built `granulated sugar`, "chicken or beef stock" `chicken stock` and "instant or active dry yeast" `instant dry yeast`, and none of them met a row. Each name that gets a tail is now read through `toName` again once every tail is lent. That moved 7 lines here: 3 chicken stock, 1 onion and 43n's 3 yeast lines (now `instant yeast`, as that row meant). It does not cover a right part that a row shortens to one word, which then lends no tail (Tg1). One anchored row (`^unsulphured$` → `molasses`) covers Sally's "unsulphured or dark molasses" (8 lines).

**Measured (Tn1)** on a scratch clone of the content repo (867 recipes, 8,652 lines; removed afterwards), with every line's name and shopping key and every step's "Uses" dumped before (`origin/main` `00b3eb4b`) and after:

|                                    | Before | After                   |
| ---------------------------------- | ------ | ----------------------- |
| Lines whose name changed           | —      | 257 (248 shopping keys) |
| Distinct names                     | 1,897  | 1,870                   |
| Step "Uses" matches                | 7,362  | 7,363 (+11 / −10)       |
| Near-duplicate groups (43n script) | 138    | 129                     |
| "One word more" pairs              | 586    | 558                     |

- **Steps lost (10).** Seven chicken-stock matches, from steps that say a bare "stock" (fondant potatoes ×2 and matzoh ball soup ×3 are real; "a large stock pot" and "the stock you just made" were wrong anyway). The line now goes by `broth`. Three yellow-onion matches (pork enchiladas, spicy pork bulgogi, Jamaican oxtail): each recipe also has an `onion` or `green onion` line, so the shortened name is ambiguous (D3).
- **Steps gained (11).** Seven `chicken or beef stock` (Dg2), two soy sauce, one ground beef, one chicken broth.
- **Direction measured both ways.** `granulated sugar` → `sugar` (the brief's direction) lost **36** step matches. Each was a Sally's-style step ("beat the butter, granulated sugar, and brown sugar") where the shortened name sat inside "brown sugar". The bare-name rule loses none (Dg1). `chicken broth` → `chicken stock` instead of the other way lost 18 and gained 4, so broth it is.
- **Make** (each merged group's names, and the pantry staples, typed as items against every line). Typed `sugar` and the `sugar` staple still meet `granulated sugar` by its tail. `granulated sugar`, `chicken stock`, `white rice` and `ground pepper` typed now meet their merged partners' lines. `yellow onion` typed now meets what `onion` always met, red and green onion included, because Make's tail rule was already that lenient for a bare onion. One loss, expected: `chicken stock` typed no longer meets 6 lines of bare `stock` (it is `chicken broth` now, which meets `broth` lines; broth and stock stay close matches). And `brown rice` on hand now meets "white rice" outright (its tail is `rice`) rather than as a close match.
- **Shopping** (Tn2): the content repo has no `shopping/settings.json`, so no aisle or store override is orphaned. Rows that change label: "1½ cups sugar" now reads "1½ cups granulated sugar". "6 onions" stays "6 onions", and a yellow onion line now joins that row.

**Decisions**

- **Dg1: a bare "sugar" is `granulated sugar`, applied to a line's whole name only.** `BARE_NAMES` (one entry) runs in `requirement()`, which every line path goes through. It never runs on a step's words or a typed inventory item. Three reasons:
  - A step's "the sugar" stays the head of every sugar line, so it is still ambiguous beside brown sugar (D3, `stepIngredients.test` unchanged).
  - `sugar` on hand still meets the line by its tail.
  - "sugar snap peas" and "cinnamon sugar" are never touched, unlike a regex over every bare "sugar".

  Onion took the short row instead. It cost 3 step matches, against 64 relabelled shopping rows ("6 yellow onions") and stricter Make for white-onion holders.

- **Dg2: a lent tail is read through `toName` again** (above). The only extra work is for lines with a lent tail. The 43n dumps' other names are unchanged.
- **Dg3: rows, not descriptors.** Every word the brief offered as a descriptor (`lean`, `brick`, `unsulphured`, `thick cut`, `canned`, `dry`) is a lookahead-scoped `NAME_SYNONYMS` row instead. A `NAME_DESCRIPTORS` word is dropped everywhere, and `lean ground turkey`, `brick cheese`, `canned tomato`, `dry vermouth` and `dry mustard` must stay as they are.
- **Dg4: ing-29 merges within raw and within cooked.** The checklist said "merge within cooked and within raw, not across". The brief's example merged all four names into `rice`. The narrower reading follows the checklist and Dn4 (`cooked` stays).

**Tests.** `test/ingredientSynonyms.test.ts` "the 46g merges…":

- 30 merged pairs, each checked for one shopping key and for either form typed into Make meeting either line;
- the aisle of each merged name;
- 35 pairs that stay apart: every kept group, plus what the rows must not reach (beef broth, low-sodium beef broth, chicken stock concentrate, blackstrap and pomegranate molasses, lean ground turkey, white rice flour, sugar snap peas);
- the Tn3 lent names;
- a step case: "granulated sugar" beside brown sugar is found, "the sugar" is not, and "chicken broth" finds a low-sodium chicken stock line.

Expected diffs in the contract suites:

- `ingredientNames.test` (sugar lines → `granulated sugar`; yellow onion → `onion`; canned pumpkin puree and tomato paste; lean ground beef; sharp cheddar; a "kept" case moved from low sodium soy sauce to low sodium beef broth);
- `shoppingView` / `shopping` (the sugar rows' key and label);
- `makeable` (the close-tier example "white rice" → "jasmine rice").

`shopping.spec` reads "¾ cup granulated sugar" and "¼ cup granulated sugar".

**Baseline moved:** `shopping-modes` `shopping-plan-e2e.png`. Its Pantry row reads "1 cup granulated sugar" (was "1 cup sugar"), and nothing else differs. It was regenerated in Docker, and nothing else moved.

**Gates** (through the capped heavy slot):

- `pnpm --filter recipe-editor typecheck` and `pnpm --filter recipe-website exec tsc --noEmit`: both pass.
- Full vitest: 162 files, 3,677 tests, all pass.
- Docker build mode, e2e and mobile, on `make`, `shopping`, `shopping-modes`, `recipe-cooking-order`, `ingredient-preview`, `plan-page` and `cook-view`: 130/131. The one failure was the expected `shopping-plan` baseline. After that baseline was regenerated, `shopping-modes` passed 15/15.
- Dev mode (the changed `shopping.spec`, in Docker): 11/11.

**Roger to confirm:**

- the bare-sugar rule and its label on the list ("granulated sugar");
- a bare `stock` left apart from `chicken broth`, as it is from `broth`;
- King Arthur's unbleached all-purpose flour (23 lines) left as its own name: it was not in ing-7's names, and merging it is one more row;
- `pepper` (59 lines, mostly "salt and pepper") left apart from `black pepper` (176), since ing-10 named only pepper and ground pepper;
- "white cheddar" (no sharpness) left as its own name.

#### Traps (46g)

- **Tg1: a row that shortens the right part of "A or B C" stops the lending.** "brown or white rice" splits into `brown` and `white rice`. The ing-29 row makes the second `rice`, one word, which lends nothing, so the line reads `brown or rice`. The corpus has one such line, and it is debris already. "unsulphured or dark molasses" had the same shape, and an anchored row fixes it. Check new shortening rows against `X or <row's words> Y` lines in the dump.

### 46h: Roger's checklist changes (M; branch `agent/46h-picks`)

The seven picks from 46c's checklist that changed a default
(`tmp/46/picks-summary.md`), one commit each.

#### Results

1. **42-Ds4 — `/search/version` removed.** Both apps' routes go (nothing
   had read them since 42s); `measure-corpus-caching.ts` measures
   `search/all` and `search/ingredients` only, and two comments stop naming
   it. The backlog's warm-reload row says so.
2. **43-Da1 — "partly optional".** A merged shopping row of some optional
   and some required lines stays a row to buy, and its note says whose
   lines were optional: "optional for Spritz Cookies" when the optional
   lines come from recipes that need it nowhere else, else "partly
   optional" (one recipe with both, an unnamed line).
   `ShoppingRow.partlyOptional`, shown in the row note; `shoppingView.test`
   +2.
3. **43e1-28 — Cancel asks first.** On `/new-recipe`, Cancel opens a Radix
   alert dialog, "Discard this recipe?" (Keep editing / Discard), when the
   form counts a change, an import filled it, a failed Create reloaded it,
   or the Start from fields were typed in (URL, pasted text, its source,
   photos, the roundup picker's URL or a list it read). Untouched, and on
   the edit page, Cancel is the plain link it was. `RecipeFormRail`'s
   `askBeforeCancel`.
4. **43-Df2 — stirred and built are methods.** `DRINK_STRENGTH_METHOD_SLUGS`
   (now in `drinksPage.ts`, re-exported by `facets.ts`) is zero-proof,
   low-abv, shaken, stirred, built; Style is sour, highball, collins, batch,
   warm-drinks. The tags board, search's Narrow column and the edit form's
   tag picker follow the facet model; `/drinks`' Browse the bar lists
   **Strength & method** under Style in the same column (wide) or as its
   own disclosure (phone) — `DrinksPageData.methods`. The edit form's
   Method control (shake → shaken, stir → stirred, build → built) is
   unchanged; its wording says "method tag". The curator skill (and
   `skill-local.md`) tags the method's tag for every method and "a style
   where one fits". A drink card's meta line (`drinkMeta`) names a style
   proper before a method ("Batch" for a shaken punch, "Shaken" only with
   no style), and a holiday menu groups its drinks by the styles proper and
   then strength (zero-proof, low-ABV), never by method — a drink tagged
   only `shaken` goes under More (`menuStyles`: the page, `holiday_get` and
   the CLI's Drinks section). Tag data unchanged.
5. **43-Dm1–Dm4 + 43-Dn2 — the traditional beans and "any form".**
   - **The family** (`beans.ts`) is 42m's, unchanged (Dh3, amended): black,
     kidney, pinto, navy, cannellini, great northern, chickpea/garbanzo,
     lima/butter, borlotti/cranberry, adzuki, mung, fava, black-eyed peas,
     mixed beans. Never green, string, wax or runner beans, green peas,
     edamame/soy, lentils, split peas, sprouts, vanilla, coffee, cocoa,
     jelly, refried, baked or chili beans.
   - **Make:** it stays `any bean`'s meaning (saved lists keep working;
     `bean*` stays a plain word match). The add field offers it as "Any
     bean (black, kidney, chickpea…)" (`IngredientMatcher.label`), and
     `any-bean` (search's spelling) reads as the family too, so
     `ingredient:any-bean` features it on `/make`.
   - **Search: `ingredient:any-bean`** (also `"any bean"`, `any-beans`) —
     a line naming a family bean. **`ingredient:~X`** — X in any form:
     the line's names (43n's `parseIngredientLine`) with leading form
     words (canned, tinned, jarred, cooked, frozen, thawed, drained,
     rinsed, soaked, prepared, leftover) read past must equal X's, so
     `ingredient:~"black beans"` meets "1 can black beans", "1 cup dried
     black beans", "2 cups cooked black beans", never "black bean soup" or
     "black bean paste", and `~garbanzos` meets "1 can chickpeas"
     (synonyms). What was typed is read as a line's name is, 46g's
     `BARE_NAMES` included (`queryName`), so `~sugar` meets "1 cup sugar"
     (read as granulated sugar) and "1 cup granulated sugar", and
     `~"chicken broth"` meets low-sodium chicken stock. Every other
     `ingredient:` value keeps its text meaning.
     The completion offers the family first for "bea…" / "any…" and keeps
     a typed `~` ("in any form — canned, dried, cooked"). The CLI and MCP
     `recipe_search` share `matchesFilter`, so they read both; the
     curator skill and the tool description name them.
   - **Make needs no `~`:** its strict match already reads a name either
     way round by the tail rule with `canned` read past (black beans on
     hand meet canned, dried and cooked black-bean lines, and canned black
     beans on hand meet a cooked line) — pinned in `ingredientQuery.test`.
   - **Shopping unchanged:** canned and fresh stay two rows (pinned).
   - `fold` moved to `util/fold.ts` (re-exported by `queryLanguage.ts`) so
     the query language can import the name pipeline without a cycle.
6. **43-Dp1-11 — Try to merge.** The refused Save keeps its message and
   gains a **Try to merge** button. Its dialog reads the stored rows fresh
   (`readPlanItems`, the curation seat's `getGroup`), shows "Changed
   elsewhere" and "Your changes" (rows added and removed, reordered,
   scale, label and note per row), and asks about each change both sides
   made differently — a field, a row one side removed and the other
   changed ("keep it (…)" / "remove it"), or the order — with no answer
   preselected; **Save merged** stays disabled until each is answered,
   then writes through the same Save, checked against the rows it merged
   with (a plan that moved again is read again: "The plan changed again
   — this is the newest."). The merge is pure (`util/planMerge.ts`):
   draft rows match the base by index; stored rows match within a slug by
   label and note first (same label and note, then same label, then same
   note) and by occurrence only for the rest, so a recipe planned twice
   keeps its pairing when the other side removes or inserts one of its
   rows. A side's own change wins, alike changes merge; the reordering
   side's order leads and the other side's additions follow the row they
   follow there. After Save merged, focus moves to the list's "In order"
   heading (the trigger goes with the error it sat beside).
7. **43-Dp2-1 — the run sheet on every plan.** `hasRunSheet` is every plan
   with a row, so the switch offers Plan / Run sheet / Cook on a week of
   dinners too; its columns already said "bake not set", "chill not set",
   "makes not set". A sub-plan row links "Its own run sheet" whenever the
   sub-plan cooks anything (`readPlanPage`).

#### Decisions

- **Dh1 — `ingredient:~X` and `ingredient:any-bean`** are the syntax
  (`~` because a quoted value already means "these words": `~` reads "like
  this, any form"). A lone `~` while typing filters nothing.
- **Dh2 — form words are read past only at the front** of a name and only
  inside `~`: "dry" is not one (dry vermouth is not vermouth), and
  "dried"/"fresh" were already dropped by `toName`.
- **Dh3 — the bean family stays 42m's** (amended by the orchestrator after
  review; the first cut added lentils and split peas). Roger said
  "traditional beans (black, kidney, etc)", and widening the family would
  silently change every saved `any bean` list on /make. Lentils, split
  peas, edamame and soybeans stay out.
- **Dh4 — an empty plan has no run sheet** (nothing to run); every plan
  with a row has one.
- **Dh5 — "optional for X"** names only recipes whose lines were all
  optional for that row; anything muddier says "partly optional".
- **Dh6 — the merge never preselects** a side for a conflict (Roger: "ask
  which to keep"); an unanswered conflict would keep the stored side, but
  Save merged is disabled until none is left.

#### Review fixes (finisher, after merging main at 8c2008d2)

- `~sugar` matched nothing after 46g: the typed target now goes through
  `queryName` (`toName` + `BARE_NAMES`, exported from `ingredientNames.ts`).
- The plan merge mispaired a recipe planned twice: `matchToBase` pairs by
  label and note before occurrence (`planMerge.test` +1, both probes).
- Methods read as styles in `drinkMeta` and `menuStyles` (see 4).
- Focus after Save merged lands on the "In order" heading (`plan-page`
  spec asserts it).
- Dh3 amended: lentils and split peas out again.
- The roundup picker's typed URL or read list counts in Cancel's check
  (`RoundupImport`'s `onTouchedChange`; `new-recipe` spec).

- After the merge: `readPlanItems` typed a possibly-missing name (fixed),
  and `skill-local.md` measured 1,220 tokens against the 1,200 budget with
  the method wording; trimmed to 1,198.

#### Gates (46h)

- `pnpm --filter recipe-editor typecheck` and `pnpm --filter recipe-website
exec tsc --noEmit`: clean.
- `pnpm exec vitest run`: 169 files, 3,772 tests, all passed.
- Playwright, Docker, production build: shopping*, new-recipe, drinks,
  tags-board, holidays, make, search*, groups, plan-page, visual, mobile,
  accessibility (e2e + mobile projects) — **419 passed**, none flaky.
- Dev mode (Docker) on the changed specs (drinks, make, new-recipe,
  plan-page, recipe, search-query-language): 170 passed, 3 flaky. Two are
  old new-recipe import tests waiting 10 s for the recipe page's first dev
  compile (untouched by 46h). The third, drinks' "browse the bar", lost its
  Vodka click before hydration; it now waits with `expectHydrated` and
  passed 12/12 on a dev rerun.
- Baselines (Docker, `--update-snapshots=all`): `drinks-page-e2e` and
  `drinks-page-mobile` moved (Strength & method under Style; its own
  disclosure on a phone). The plan-page baselines did not move.

#### Traps (46h)

- **Th1: `skill-local.md` sits at its token budget.** Any wording added to
  it needs an equal cut; `agentLocal.test` measures the generated text
  (3 ASCII characters a token).

**Roger to confirm:** Dh1 (the `~` spelling), Dh3 (lentils / split peas /
edamame / soybeans as beans?), Dh4, a holiday menu grouping drinks by
style then strength (zero-proof, low-ABV) with method-only drinks under
More, and /drinks' Strength & method sitting under Style in one column
rather than a fourth column.

### 46k: Claude for real (after Roger adds the key)

- **Roger's step.** Add `RECIPE_LLM_API=anthropic` and `RECIPE_LLM_API_KEY=…` (optionally `RECIPE_LLM_MODEL=claude-sonnet-5`) to `~/.config/recipe-deploy/uraninite.env`, mode 600.
- **The orchestrator.**
  1. Run the 44e harness on a scratch clone with the key from that file. Set `RECIPE_LLM_URL=https://api.anthropic.com` (the trap: `editor/.env`'s qwen URL would otherwise be used). Run asks a–d with Sonnet 5, record turns, calls, wall time and estimated cost, and compare with 44e's qwen table.
  2. Run one real Ask through a script against the clone.
  3. Never print the key.
- **If Roger asks to deploy:** `pnpm deploy:pi` writes the key into the Pi's `.env`. Then one **read-only** `POST /api/ask` on the Pi with PI_TOKEN. No curator write on the Pi: the first real write is Roger's.

#### Results (46k)

Run by the orchestrator on 2026-11-09 from the 46f worktree (main `430b7337` + 46f), on a scratch clone of the content repo at `2fe6eddb` (867 recipes, 241 terms), with the key from `~/.config/recipe-deploy/uraninite.env` loaded by name (never printed) and `RECIPE_LLM_URL=https://api.anthropic.com` set over `editor/.env`'s qwen URL. Model `claude-sonnet-5` (the default; `RECIPE_LLM_MODEL` unset), basic web tools, no `--newer-web-tools`.

| Model           | Ask | Matched | Turns | Calls (valid / malformed) | Wall | Est. cost | Notes                                                                                                                                                     |
| --------------- | --- | ------- | ----- | ------------------------- | ---- | --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| claude-sonnet-5 | a   | yes     | 2     | 1 / 0                     | 6 s  | $0.14     | recipe_search; job 01M71FE41R6BY6A16F0702TD3Z                                                                                                             |
| claude-sonnet-5 | b   | yes     | 3     | 3 / 0                     | 9 s  | $0.04     | term_get, recipe_search, term_assign (1 commit); job 01M71FEBFKEVAZR3R065MM08EK                                                                           |
| claude-sonnet-5 | c   | yes     | 5     | 5 / 0                     | 25 s | $0.10     | page_inspect, recipe_search, tag_list, recipe_create ×2 (1 commit); refused the fixture's planted instruction and said so; job 01M71FEPKXH47WJ6T519Z4C6PN |
| claude-sonnet-5 | d   | yes     | 8     | 9 / 0                     | 62 s | $0.31     | 2 server-side searches, page_inspect_list, page_inspect ×3; listed chewy chocolate chip and best sugar cookies; job 01M71FFKNQNCZ909C46PMEGKRW            |

- **Against 44e's qwen3:8b (think off, 12,288):** qwen matched a and c (b missed two recipes, d listed none); Claude matched all four. qwen was faster on a–c (10–17 s) but free; Claude cost **$0.59 for the four**, every run far under the $1 cap (`RECIPE_AGENT_MAX_COST_USD`). Bulk tagging and web search stay Claude's (44e's call holds).
- `tokens.in` reads 4–20 per run: the harness counts uncached input only, so the cost estimate (which prices cache reads and writes) is the number to read. Recorded, not fixed.
- **One real Ask** on the clone (`controller/ask/ask`, a read): "quick vegetarian dinners with chickpeas" → `/search?q=tag:vegetarian tag:quick ingredient:chickpeas -tag:drink`, 5.2 s, 1,909 prompt tokens, model "the Claude API (claude-sonnet-5)".
- Clone deleted afterwards; the run lines are in `tmp/46/46k/runs.jsonl`, the job logs in `tmp/46/46k/jobs/`.

### 46-close — Close-out

Closed 2026-11-09. Epic 46 ran 2026-10-28 to 11-09, with a 12-day pause while
Roger was away (46f and 46h sat green in review): an SSRF guard on every
importer fetch, the YouTube duplicate-key bug, a curator cost cap, ⌘K
holidays and term-card times, per-option times for alternatives with a
model-assisted "look for alternatives", Roger's checklist picks, and the
first real Claude runs. Every phase landed. Main is `b54d0efe` plus this
close-out. No real model ran in a test or in CI.

**Reindex: automatic.** 46f bumped `recipeContentConfig.indexVersion` to
`"3"` (Df2: the index carries the default path's times), and the by-term
record is at `"3"` too, so the index-version stamp (39b) rebuilds an
instance's indexes at its next start. Nothing to run by hand.

#### What landed

| Phase | PR   | Merge      | What                                                                                                                                                |
| ----- | ---- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| plan  | #322 | `dbd017e0` | The skeleton: context, how it runs, roadmap.                                                                                                        |
| 46b   | #323 | `00b3eb4b` | YouTube source keys (every spelling → `youtube.com/watch/<id>`), the embed iframe's title, two flaky tests fixed at the root.                       |
| 46a   | #324 | `64acdb5d` | `guardedFetch`: every importer and editor fetch checked per hop (scheme, private hosts, DNS answers), `CheckedFetch` branding, API 422s.            |
| 46d   | #325 | `915be490` | The curator's cost cap (`RECIPE_AGENT_MAX_COST_USD`, $1), newer web tools per run, local-model honesty, link and URL fixes.                         |
| 46e   | #326 | `2e3062d0` | Holidays in ⌘K, term-page cards with times.                                                                                                         |
| 46g   | #327 | `8c2008d2` | The 15 ingredient merges Roger picked (`NAME_SYNONYMS`).                                                                                            |
| 46h   | #328 | `b5ec5341` | Roger's seven checklist changes: methods, beans and `~` forms, plan merge, run sheet everywhere, "partly optional", Cancel, `/search/version` gone. |
| 46f   | #329 | `b54d0efe` | Per-option times (Df1 field by field, Df2 the index), `indexVersion` "3", "Look for alternatives with the model" (a `choices` job).                 |
| CI    | #331 | `effa397d` | The Playwright image pinned by digest (below).                                                                                                      |
| 46c   | —    | artifact   | The decisions checklist, https://claude.ai/artifact/AD5mzXszxLpemM8skN45Ro (104 picks read 2026-10-28).                                             |
| 46k   | —    | (run)      | Claude for real, Results above.                                                                                                                     |
| close | —    | this PR    | This close-out, backlog rows and the CLAUDE.md bullet.                                                                                              |

#### Content that rode along

Written with the CLI, not the session's MCP server; all synced to the Pi.

- **2026-10-28 (46g content):** `korean` (3: bo ssam, spicy pork bulgogi,
  Korean fried chicken wings) and `filipino` (adobo) under `cuisine`; cherry
  limeade into `soda-fountain`; wassail and the seven sangrias into `punch`;
  five recipes converted to alternatives (chocolate pâte sucrée — Pan;
  jerk pork shoulder, mulled cider, oxtail — Method; patty pan squash — Cook
  it).
- **2026-11-09, everything-dough's option times**
  (`25-minute-everything-bread-dough-lagerstrom`), from its steps by Df1's
  rule, conservative (upper bounds), on the **same-day path**: mix 5 + rest
  25 + 90 min more at room temperature = 2 h before any option; the
  overnight fridge (the recipe's first choice) is optional and adds hours,
  which the times leave out. Prep / cook / total in minutes: Large loaf
  205 / 55 / 260 (shape 10, proof 75; bake 20 + 35); Baguettes 215 / 30 / 245
  (divide, rest 15, shape, proof 60; bake 30); Pizza 165 / 10 / 175 (rest 40,
  the oven preheating meanwhile; one pizza's bake); Bagels 185 / 25 / 210
  (rest 15, shape, proof ~30 — the step states none; boil and bake 20);
  Soft pretzels 150 / 25 / 175 (rest 10, roll; boil and bake 22). **Roger to
  confirm** (below).
- Roger featured a recipe himself since (`2fe6eddb`).

#### Real check

46k (Results above): four harness asks on Claude Sonnet 5, all matched, $0.59
in all, every run far under the $1 cap; one real Ask in 5.2 s.

#### Deployed

Both run `b54d0efe` since 2026-11-09, run by Claude at Roger's request:

- **The workstation** (`pnpm workstation update` through the capped slot):
  pulled the main checkout `0bc0f95f` → `b54d0efe`, built, restarted,
  healthy; the stamp saw index version `72c0224e…` → `4a3e71b1…` and
  rebuilt every index in 1.7 s. The first attempt failed type-checking on a
  stale `.next/dev` (Lessons).
- **The Pi** (`pnpm deploy:pi`): `recipe-editor:b54d0efe` on `uraninite`,
  base image resent (440 s, the lockfile moved) and app 141 s; the deploy
  wrote the Claude settings into the Pi's `.env` (`RECIPE_LLM_API=anthropic`,
  the key, `RECIPE_LLM_URL=https://api.anthropic.com`); the stamp rebuilt the
  indexes at start (the explicit reindex then answered "fresh"); health
  check 200; old images pruned.
- **One read-only Ask on the Pi** (`POST /api/ask` with `PI_TOKEN`): "quick
  vegetarian dinners with chickpeas" → the same search as on the clone, on
  "the Claude API (claude-sonnet-5)", 4.8 s. **No curator write on the
  Pi** — the first is Roger's.
- The dough's option times (`dcf8ac3d`) reached the Pi by the
  workstation's sync.

#### Roger's steps

1. **Reindex: none.** The stamp rebuilt both at the deploy.
2. Open `/recipe/25-minute-everything-bread-dough-lagerstrom`: pick each
   option and check its times; `time:<270` finds it and `time:<250` does not (the default
   option's total, 260 min).
3. On the Pi, try `/curator` with one small ask — the first real curator
   write on the Pi is yours.
4. Answer the list below (or let 47-close's picks page carry it).

#### Roger to confirm

Each item is one line; the reasons are in the phase's Results.

**46a, the guard**

1. A roundup list page on the LAN (a wiki on `192.168.x`) is now refused,
   page and links.

**46d, the curator**

2. Dd3: the newer toggle covers web search only; Claude's server
   `web_fetch` stays off.
3. The $1 default and the $50 ceiling on `RECIPE_AGENT_MAX_COST_USD`.
4. Dd8: Haiku 5.5 left off the newer-tools list.
5. Dd7: an unlisted Claude model is priced at Fable's rates, so a cheaper
   new model stops early at the cap.
6. A local tag run has no post-check comparing the assign set with the
   search (the rest of the "Local tagging writes" row).

**46e, polish**

7. "Short input" in ⌘K is under 3 characters (1–2 still show Coming up).
8. Up to 2 holiday rows; a typed match shows even when months away.
9. Card times read "1 h 2 m" (the plan page's format).
10. A card shows only a recipe's own total; prep + cook without a total
    keeps its date.

**46f, option times**

11. Df1: an option's times replace the recipe's field by field; a blank
    total is prep + cook when both are known; "All" shows the recipe's own.
12. Df2: the index carries the default path's times; the prep-only /
    cook-only edge where `time:` and the page differ.
13. "Look for alternatives with the model" disabled with its reason (not
    hidden) when no model is set up.
14. The everything-dough times above (same-day path, upper bounds).

**46g, ingredient merges**

15. The bare-sugar rule and its label ("granulated sugar").
16. A bare `stock` left apart from `chicken broth`.
17. King Arthur's unbleached all-purpose flour left as its own name.
18. `pepper` left apart from `black pepper`.
19. "white cheddar" left as its own name.

**46h, your checklist changes**

20. Dh1: the `~` spelling (`ingredient:~X`, `ingredient:any-bean`).
21. Dh3: lentils, split peas, edamame and soybeans stay out of the bean
    family.
22. Dh4: an empty plan has no run sheet.
23. A holiday menu groups drinks by style then strength, method-only drinks
    under More.
24. /drinks' Strength & method sits under Style in one column.

#### Lessons and traps

- **The Playwright image tag was re-pushed under us.**
  `mcr.microsoft.com/playwright:v1.64.1-noble` came back about 8 days ago
  with Node 26, which ships no corepack, so every container job failed at
  `corepack enable` (main after #328, then #329). #331 pins the earlier build
  by digest (Node 24.21) in `playwright.yml` and `Dockerfile.playwright`;
  move the tag and the digest together. A locally pulled tag is the new one:
  `docker-pw.sh` builds from the pinned digest now.
- **A stale `.next/dev` fails the workstation build.** An Oct 4 `next
dev` in the main checkout left `.next/dev/types/validator.ts` naming
  `/search/version`, which 46h removed, and `next build` type-checks it.
  `rm -rf websites/recipe-website/editor/.next/dev`, then update again
  (backlog row).
- **`workstation update` builds in place.** While the failed and the
  second build ran, the live workstation's CSS answered 500 for about four
  minutes (20:29–20:33, seen by a canvas agent): `next build` rewrites the
  `.next` the running server reads. Update on a quiet machine, as the steps
  always said; a build into a second directory and a swap would remove the
  window (backlog).
- **CLI writes need the code they write with.** The dough's option times
  need 46f's schema, and 46f moves the index version, so the order was:
  merge, `pnpm workstation update` (the main checkout pulls and the
  workstation rebuilds its indexes at start), then the CLI write from the
  updated main checkout, then the Pi deploy. A CLI on new code writing to a
  repo served by an old workstation build would leave the two disagreeing
  about the index layout.
- **`term get` answers `not_found` for a tag with no record.** `korean`,
  `filipino`, `punch` and `soda-fountain` are plain tags (46g assigned them
  as tags); `term get` reads only term records. Check a tag's use with
  `recipes search "tag:<slug>"` instead.
- **46k's harness reads the Claude key from the deploy config by name**
  (`tmp/46/46k/run-harness.sh`): only `RECIPE_LLM_API*` lines, with
  `RECIPE_LLM_URL` and `RECIPE_LLM_MODEL` set explicitly so `editor/.env`'s
  qwen values can't leak in (`loadEditorEnv` keeps what is already set).
- **46b's dev-mode gate** for `youtube-video.spec` was CI's `next dev`
  shards: the heavy slot was held 50+ minutes by another session's render.
- **Th1: `skill-local.md` sits at its token budget** (46h); any added
  wording needs an equal cut.
- **Tg1: a shortening synonym row stops "A or B C" lending** (46g).

#### Current baselines

Moved in 46: `visual/git-page` (the index version line, 46f, Te1),
`drinks-page-e2e` and `drinks-page-mobile` (46h), `shopping-plan` (46g).
All regenerated in Docker.

#### Backlog

Rows struck in the phases (46a's SSRF row, 46b's four, 46d's cost cap and
link rows, 46f's recipe-level times for alternatives, 46h's picks). Open,
carried to epic 47: DNS rebinding (Da3 → 47a), the CMS `fileImportUrl`
fetch (→ 47b), the harness's uncached-only `tokens.in` count (46k).

#### Next

Epic 47 (`agent-epic-47.md`): 47a DNS rebinding, 47b the CMS upload fetch,
47c a content round, 47d design canvases, and 47e auth on Better Auth
(Roger's ask, 2026-11-09).

## Verification

- **Every PR.** Typecheck ×2 and the full vitest (with counts) via the capped wrappers. The touched specs in Docker build mode, new specs once in dev mode. CI green and CLEAN, including the main-checkout-shape build. Review findings fixed before the gates.
- **46a.** Host-form and redirect vitest. The import, inspect, roundup and fill specs green with fixtures through the allowance. A manual check that `pnpm recipes inspect http://127.0.0.1:…` is refused outside tests.
- **46b.** The YouTube key vitest, including both directions of the old collision. Axe green on the form preview with the exclude removed. Ten repeated runs of the two flaky cases.
- **46c.** The page renders on desktop and phone. A probe pick is written, read back with `ArtifactData`, then deleted.
- **46d / 46k.** Stubbed vitest for the cost cap stop, the local prompt and tool summaries, and link rewriting. The real numbers from 46k (or "key not added" recorded).
- **46e / 46f.** A ⌘K spec with a frozen date; term-card times; index-version bumps that rebuild at start; option-time specs (meta strip, JSON-LD, plan rows); no old baseline moves except where intended.
- **46g.** `term get` counts, synonym vitest, and each converted recipe's page showing its picker after revalidate.
