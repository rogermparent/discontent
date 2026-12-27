# Recipe Website

A recipe book application built on Discontent. The editor has password sign-in (Better Auth, `packages/auth`) and the export generates a fully static site suitable for deployment on any static host (Cloudflare Pages is supported out of the box).

## Sub-packages

| Package                             | Description                                                                                                                                                                                                                                                                                              |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `recipe-website-common` (`common/`) | Shared controllers, components, and utilities used by both the editor and export. Includes the recipe `ContentTypeConfig`, ingredient parsing with fractional quantities (`fraction.js` / `format-quantity`), FlexSearch-based full-text search, and menu navigation via `@discontent/menus-collection`. |
| `recipe-editor` (`editor/`)         | The Next.js CMS editor app. Handles recipe creation and editing, image and video uploads, user authentication, and triggers static rebuilds.                                                                                                                                                             |
| `recipe-website` (`export/`)        | The Next.js static export app. Consumes the same content directory as the editor and generates an optimized static site with responsive images via `@discontent/next-static-image`. Published to Cloudflare Pages with `pnpm run deploy` ([docs/deploy-export.md](docs/deploy-export.md)).               |

## Getting Started

Install package dependencies from the root:

```bash
pnpm install
```

## Setting up the editor

First, `cd` into `editor`. This is generally the main app server which will call sibling applications as needed.

Create a first user with the `create-user` script:

```bash
pnpm run create-user
```

Once you can sign in, **Settings › People** makes a link that invites someone
else, or resets a forgotten password
([docs/account-links.md](docs/account-links.md)).

Generate a secret for signing session cookies, and put it in `editor/.env.local`
as `AUTH_SECRET=…` (both editors read `AUTH_SECRET`, or `BETTER_AUTH_SECRET`):

```bash
echo "AUTH_SECRET=$(openssl rand -base64 32)" >> editor/.env.local
```

Sign-in is the editor's `/login` page. It works on whatever host and port you
open the editor at (`localhost`, a LAN IP, a hostname): there is no base URL to
configure. Sessions live in the settings directory (`settings/auth`), never in
the content repo.

Run the development server to try things out quickly:

```bash
pnpm run dev
```

Alternatively, build and run the optimized production server:

```bash
pnpm run build
pnpm run start
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

## Test Suite

The editor's end-to-end suite is **Playwright** (`editor/playwright/tests/`).
It starts its own server on port **3019** (`PLAYWRIGHT_PORT` overrides it), so
it never collides with a `next dev` on 3000, and it resets scratch fixture
content per test — it never touches the real content repo.

```sh
cd editor/

pnpm e2e-dev            # against `next dev` (e2e + mobile projects)
pnpm e2e-dev:headed     # the same, in Playwright's UI mode
pnpm e2e-dev:update     # regenerate screenshot baselines
pnpm e2e-start          # build, then run against `next start` (closer to production)
pnpm e2e-shard          # blob reporter, for sharded CI runs (`e2e-merge` joins them)
pnpm e2e-codegen        # record a test against a running server on 3019
```

To run one spec, or pass Playwright flags, call it directly:

```sh
pnpm exec playwright test --project=e2e tests/recipe.spec
pnpm exec playwright test --project=e2e tests/visual.spec --update-snapshots -g "home"
```

Two caveats: a spec filter is a path regex, so write `tests/recipe.spec`
(a bare `recipe` matches every spec); and `pnpm e2e-dev -- …` hands
Playwright a literal `--`, after which flags such as `-g` and
`--update-snapshots` are read as file filters and silently do nothing.

### CI shards and flaky tests

CI runs the e2e and mobile projects in six shards on a push (a ship group, or
main), and in four on a pull request (`.github/workflows/playwright.yml`; see below). The shards are
cut by measured time, not by test count. `editor/scripts/playwright-shards.mjs`
takes each spec file's time from `editor/playwright/timings.json` and cuts
the files, in name order, into runs of about equal time. Each shard job prints its list and
runs it with `--test-list`. A spec that isn't in the timings yet is weighed
at the median, so a new spec needs no step of its own.

Each shard runs two Playwright workers (`PLAYWRIGHT_WORKERS=2`, 66t2), and
each worker has its own `next start` and its own state: worker k talks to
port 3019 + k and keeps its content, settings, jobs, remotes and clones in
`test-workers/<k>/` (worker 0 keeps the old `test-content`, …, so one worker
is the suite as before). `editor/playwright/support/workers.ts` explains the
design. More than one worker needs the prebuilt build
(`PLAYWRIGHT_BUILD=1 PLAYWRIGHT_PREBUILT=1`, after `pnpm build`); locally,
`PLAYWRIGHT_WORKERS=2` runs it the same way.

Six shards × two workers, measured against the other shapes on one main
(66t2, the longest path through the build, the slowest shard and the merge,
without queueing): four × one 13.6 min, four × two 10.8, six × one 10.2, six
× two 8.9 — and the fewest job-minutes (29 against 40 for four × one). A
runner holds about 5.3 GiB of its 16 at the peak. After the suite's time
changes a lot, refresh the timings (`node scripts/playwright-timings.mjs`)
from the green whole-suite runs.

A pull request's whole suite runs on four shards × two workers instead
(`PR_SHARDS` in `editor/scripts/playwright-affected.mjs`, 68t): fewer shards
pay the per-shard start-up (checkout, install, the build's download, two
servers: about 1.1–1.2 min each) fewer times. Measured on #75's own runs
against the last 16 green six × two runs of main and of PRs (path: the
build, the slowest shard and the merge, without queueing; job-minutes: those
jobs' sum; billed: each job rounded up to the minute, as GitHub counts):

| Whole suite | Runs | Path (median, range) | Job-minutes      | Billed |
| ----------- | ---- | -------------------- | ---------------- | ------ |
| six × two   | 16   | 8.9 (7.6–10.1)       | 32.4 (30.6–36.2) | 37     |
| four × two  | 3    | 9.6 (9.5–10.5)       | 29.6 (26.7–29.8) | 32     |
| three × two | 2    | 12.7 (12.5–12.9)     | 29.0 (27.9–30.2) | 31.5   |

Four × two costs about 9 % fewer job-minutes (14 % billed) for about 0.7 min
more of path. Three × two saved under a minute more and took its path past
12 min, so a pull request takes four. A push — a ship group, above all — runs
the whole suite on six, the shortest path. `full-e2e` gives a pull request the
whole suite on four; the label is read when the run starts, so add it and
then push or rerun the workflow.

#### The runners' line

GitHub runs 20 jobs at once for this account, and gives a free runner to the
job that has waited longest. On 25 December 2026, with some 30 pull requests
open, that line was the wait: a ship group's ten minutes of tests took 22,
37, 34 and 60 minutes, and a pull request's 35 at the median. Every stage of
a run (`changes`, the build, the shards, the merge) joined the end of the line
again. Five things keep it short, and none drops a test from what merges:

- **Main does not test a group's commit again.** The ship runner moves main to
  the very commit its group was tested on. `scripts/ci-tested-in-queue.sh`
  finds the group's green run on that commit and main's run ends there: about
  55 job-minutes a merge, which used to start just ahead of the next group. A
  commit that reached main another way is tested in full.
- **A push's shards build the editor themselves**, a minute each, and so join
  the line once instead of twice. A pull request's shards still share one
  build.
- **The merge job runs only when a shard failed**, for the one HTML report.
- **Pull requests' shards run in 12 lanes** (`PR_LANES`), so 12 at once over
  every open pull request, in order. The other eight runners are the group's
  and the short jobs'. A shard waiting for its lane shows as pending.
- **A package runs only the suites whose site uses it**: the filters in the
  workflow, checked against the `package.json`s by `test/ciWorkflow.test.ts`.

A replay of the 300 runs of that day's 00:50–06:10 UTC, over 20 runners with
each job's own median time, gives the groups 9, 24, 35, 28 and 58 minutes as
it was (measured: 10, 22, 37, 34 and 60) and 7, 12, 15, 10 and 19 with these,
and pull requests a median of 25 to 30 for 36. With fewer lanes the groups
gain little and pull requests wait longer (35 at ten lanes).

The shards run the editor's production build, made once by the "Recipe build
(main-checkout shape)" job in the shards' own image and handed to them as an
artifact (66t2). Each shard unpacks it and runs Playwright with
`PLAYWRIGHT_BUILD=1 PLAYWRIGHT_PREBUILT=1`, so the config only starts
`next start`. Before that each shard ran `next dev` and compiled every page
the first time it opened it, most of its 20-odd minutes. The test env
(`TEST_MODE`, the forced dates, the stand-in models) is the server's at
start, as under `next dev`: every page is dynamic, so the build holds
nothing rendered. Locally, `pnpm build` and then those two variables run
the same way.

The runs stay in name order, from when CI ran `next dev`: specs with
neighbouring names open the same pages (`shopping-*`, `curator-*`), and a
shard compiled each page once. Dealing the files out largest first cost
more compile in total and missed its estimates by up to 5 min a shard
(#59). One shard's time still moves from run to run on its own, because
some runners are slower.

Refresh the timings when the shards' times in the Actions page drift apart
(a few minutes between the longest and the mean), or after adding or
splitting big specs:

```sh
cd editor/
node scripts/playwright-timings.mjs            # median of the last 6 green whole-suite runs
node scripts/playwright-timings.mjs --runs 10  # or more of them
node scripts/playwright-shards.mjs --plan 4    # each shard's estimate
```

It only reads from GitHub (`gh run download`), writes
`playwright/timings.json`, and prints the old and new cut's estimates.
Commit the file.

#### Which specs a pull request runs

A push runs the whole suite. A pull request runs only the specs its
changes reach, on as few shards as their recorded time needs: about 10 min
of two-worker test time per shard on average (about 5 min of a shard's run;
a spec file is never split, so one shard can hold more), so a run of up to
10 min takes one shard, 10–20 min two, and so on, never more
shards than spec files or than a pull request's whole suite (68t; until then
one shard ran anything under 18 min). Today the curator's seam (about 8 min)
runs on one shard and the shopping and Make seams (11–13 min) on two.
`editor/scripts/playwright-affected.mjs` decides, path by path, and the
run's summary page says what it picked and why:

- the whole suite for anything shared: `common/` (less the two page
  directories below), `packages/`, the root layout, the suite's support
  code and config, the lockfile, a `package.json`, the workflows, and any
  recipe-site path no rule names;
- a changed spec, or a spec whose baselines moved, runs itself;
- a content fixture runs the specs that name it;
- the curator (`controller/agent`, `src/curator`, its page and API, `mcp/`,
  `cli/`) runs the specs that say "curator", MCP's and the CLI's;
- `/shopping`'s own code runs the specs that say "shopping": its route,
  its API (`api/shopping/`), the `shoppingAsk` and `shoppingTidy` actions,
  and the `ShoppingPage/` files no other editor page imports (all but
  `AddToShopping` and `useShoppingList`; `ShoppingRowView` is the export's
  `/shopping` too, which the `export` job covers);
- `/make`'s own code (its route and the `MakePage/` files only it imports)
  runs the specs that name `/make` or "What can I make?"; the `MakePage/`
  parts `/drinks` and `/holidays` render too (`KindMenu`, `MakeQuestion`,
  `MakeResults`, `MakeTicker`, `Toast`) add the specs that name those
  pages. The rest of both directories runs the whole suite;
- docs, the static export (the `export` job's), the editor's scripts, the
  unit tests and the shard timings run no recipe spec.

A seam is a guess, so the ship group's full run before the merge is the
backstop. To run the whole suite on a pull request, label it `full-e2e` and then push or rerun the whole workflow run (`gh run rerun <id>`,
not `--failed`: the labels are read when the run's first job starts). A new
seam goes in the script's `RULES`, with a case in
`test/playwrightAffected.test.ts`. A seam whose files include any under
`common/` must say who may import them (`importedFrom`), and one reached
by URL who may call it (`calledFrom`); the unit test checks both against
the site's import graph, so a new importer or caller from another page
fails it. `FULL` is checked before `RULES`, so a seam inside `common/`
also needs its directory carved out of `FULL`'s `common/` pattern, and
every file that carve-out lets through must fall to a guarded rule or to
none.

CI retries a failed test twice (`retries` in `playwright.config.ts`). Each
shard lists every test that passed only on a retry, and every test that
never passed, in the run's summary page under "Recipe Playwright, shard 1/4:
retried tests". When a shard failed, the merge job lists them together too, and
uploads them as `flaky.json` in the `playwright-results` artifact, next to the
merged `results.json`.

A spec scans for accessibility with `expectNoViolations`
(`editor/playwright/support/a11y.ts`), never its own `new AxeBuilder`. axe
reads colours as they are drawn, so a scan during a fade fails on a contrast
the page never rests at; the helper waits for the page to be still first.
`include`, `exclude`, `disable` and `only` narrow the scan.

The unit suite is Vitest, run from the repo root with `pnpm exec vitest run`.
The full gate list (typechecks, Vitest, Playwright) and the worktree setup
the e2e suite needs are under "Verification" and "Worktrees" in
[`CLAUDE.md`](../../CLAUDE.md).

## Docker

The root of the monorepo includes a basic Dockerfile for running the editor.

Build the image:

```bash
docker build -t discontent-recipe-website .
```

Run the image:

```bash
docker run --name recipe-editor -p 3000:3000 discontent-recipe-website:latest
```

The editor will be available at `localhost:3000` with the baked-in account `admin@example.com` / `password`.

This is a basic container setup and is not recommended for production deployment.
