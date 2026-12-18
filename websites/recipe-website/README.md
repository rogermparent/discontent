# Recipe Website

A recipe book application built on Discontent. The editor has password sign-in (Better Auth, `packages/auth`) and the export generates a fully static site suitable for deployment on any static host (Netlify is supported out of the box).

## Sub-packages

| Package                             | Description                                                                                                                                                                                                                                                                                              |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `recipe-website-common` (`common/`) | Shared controllers, components, and utilities used by both the editor and export. Includes the recipe `ContentTypeConfig`, ingredient parsing with fractional quantities (`fraction.js` / `format-quantity`), FlexSearch-based full-text search, and menu navigation via `@discontent/menus-collection`. |
| `recipe-editor` (`editor/`)         | The Next.js CMS editor app. Handles recipe creation and editing, image and video uploads, user authentication, and triggers static rebuilds.                                                                                                                                                             |
| `recipe-website` (`export/`)        | The Next.js static export app. Consumes the same content directory as the editor and generates an optimized static site with responsive images via `@discontent/next-static-image`. Deployable to Netlify with `pnpm deploy`.                                                                            |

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

CI runs the e2e and mobile projects in four shards
(`.github/workflows/playwright.yml`). The shards are dealt by measured time,
not by test count: `editor/scripts/playwright-shards.mjs` takes each spec
file's time from `editor/playwright/timings.json` and deals the files, largest
first, each to the shard with the least so far. Each shard job prints its
list and runs it with `--test-list`. A spec that isn't in the timings yet is
weighed at the median, so a new spec needs no step of its own.

Refresh the timings when the shards' times in the Actions page drift apart
(a few minutes between the longest and the mean), or after adding or
splitting big specs:

```sh
cd editor/
node scripts/playwright-timings.mjs            # median of the last 6 green main runs
node scripts/playwright-timings.mjs --runs 10  # or more of them
node scripts/playwright-shards.mjs --plan 4    # each shard's estimate
```

It only reads from GitHub (`gh run download`), writes
`playwright/timings.json`, and prints the old and new deal's estimates.
Commit the file.

The timings file also has a `warmup`, which a refresh keeps as it is. CI's
shards run `next dev`, so each shard compiles a page the first time one of
its specs opens it, and no spec's own time shows that cost. The exception is
`accessibility.spec`: it opens nearly every page first thing, so its time
already holds its shard's compile. So every shard starts at `warmup.ms`, and
the accessibility spec weighs that much less. It is the mean gap over #59's
two runs. A shard's time moves ±2–3 min from run to run on its own, so judge
over several runs: if the accessibility spec's shard keeps finishing well
before or after the others, move `warmup.ms` by the gap. It goes away once
the shards run a production build.

CI retries a failed test twice (`retries` in `playwright.config.ts`). The
merge job lists every test that passed only on a retry, and every test that
never passed, in the run's summary page under "Recipe Playwright: retried
tests". It also uploads them as `flaky.json` in the `playwright-results`
artifact, next to the merged `results.json`.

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
