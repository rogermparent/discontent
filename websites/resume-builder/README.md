# Next Resume Builder

A minimal web app for building and managing tailored resumes, built on Discontent. The primary workflow is to create a base resume and then use the **copy** function to quickly produce variations targeted at individual job applications.

Resumes are displayed as styled pages that can be printed to PDF for use on job sites.

## Getting Started

Install package dependencies from the root:

```bash
pnpm install
```

Run the development server:

```bash
pnpm run dev
```

Open [http://localhost:3000](http://localhost:3000) to use the app. It has no sign-in, so `dev` and `start` listen on this machine only; to open it from another device, run `pnpm exec next start -H 0.0.0.0` on a network you trust.

## Resume Data Model

Each resume stores the following fields:

| Field        | Description                            |
| ------------ | -------------------------------------- |
| `job`        | Target job title                       |
| `company`    | Target company name                    |
| `name`       | Your name                              |
| `phone`      | Phone number                           |
| `email`      | Email address                          |
| `address`    | Mailing address                        |
| `github`     | GitHub name or profile address         |
| `linkedin`   | LinkedIn name or profile address       |
| `website`    | Website, with or without `https://`    |
| `skills`     | Array of skill strings                 |
| `education`  | Array of education entries             |
| `experience` | Array of work experience entries       |
| `projects`   | Array of project entries               |
| `date`       | Creation timestamp (used as index key) |

Resumes are indexed by `[date, slug]` in LMDB for fast listing.

## Copy Workflow

The copy function duplicates an existing resume as a starting point for a new variation. This is the intended workflow for quickly tailoring a resume to a specific job without starting from scratch.

## History and a backup

**History → Keep history** makes the content folder a git repository. Every
save is then listed with what it changed, and can be put back, a deleted resume
included. The same page sends a private copy to a place you name: a folder on
another disk or an empty private repository. Resumes hold your phone and
address, so an address that anyone can read is refused. See
[the engine's notes](../../packages/cms/docs/site-history.md).

## Matching a Job Ad

**Match a job ad** on a resume's page takes a pasted ad and says which of the things it names the resume says, in which words, and which it doesn't. When another of your resumes has a line for a missing one, the line is there to copy. It only points: it never adds a skill or writes a line, and years, degrees and licenses are listed for you to judge.

It matches words, by rules, in the browser (`src/components/Resume/JobMatch`): the ad and your resumes aren't sent anywhere, and no model reads them. Forms of a word count as one ("managed", "management"), as do the spellings in `knownTerms.ts` ("K8s", "Kubernetes"); add a line there when a pair is missing. Text under headings such as "Benefits" is left out, and named so you can have it read too. The ad stays in the tab (`sessionStorage`) until you clear it or close the tab.

## Saving a PDF

A resume's page says how many Letter pages it prints on and what the file will be called (your name and the job, never the company), and names any address that can't be a link. **Save as PDF** opens the browser's print window. A job, a project or a school is kept on one page. The page size and margins are in `src/app/globals.css`, and the count in `src/components/Resume/Checks/countPages.ts` uses the same numbers.

## Test Suite

Playwright e2e tests (`playwright/tests`, port 3010) run against the dev server (`e2e-dev`) or a production build (`e2e-start`, which runs `next build` and then `next start` itself). `:headed` variants open the Playwright UI. CI runs the production mode in the `Resume builder` job of `.github/workflows/playwright.yml`, whenever this site, `packages/**` or the lockfile change.

```bash
pnpm e2e-dev            # against next dev
pnpm e2e-start          # build, then against next start
pnpm e2e-start:headed   # the same, in the Playwright UI
```

## From the Command Line, and From Claude

`pnpm --silent resumes <command>`, from anywhere in this repo, works on the same files as the app: `list`, `show`, `create`, `copy`, `update`, `reindex` and `schema` (`--help` says how). Answers are JSON, and `create`, `copy` and `update` read JSON from a file or from `-`.

```bash
pnpm --silent resumes list
echo '{"company": "Globex", "job": "Welder"}' | pnpm --silent resumes copy acme-engineer -
```

The same six are MCP tools (`resume_list`, `resume_get`, …), served over standard input and output by `pnpm --silent --filter resume-builder mcp`; no port is opened. `.mcp.json` registers them as `resumes`. Claude Code asks before it starts that server and before it uses each tool, because `.claude/settings.json` turns neither on for you. What a tool returns goes to the model that asked.

- **Which folder:** `--content-dir` or `RESUME_CONTENT_DIRECTORY`, else the `CONTENT_DIRECTORY` in this app's own `.env.local` or `.env`, else `content/` here. `CONTENT_DIRECTORY` in the shell is not read, since the recipe site's tools use it.
- **Phone, email and address are never shown.** `show` names the ones that are filled in, a copy carries them over, and they can be set. The rest of the resume is shown as it is, so a number typed into a description is too.
- **There is no delete.** That is done in the app.
- **A change you made meanwhile is safe:** an update with the `version` that `show` gave is refused when the resume has changed since.
- **Undoing one takes git.** Each change is its own commit when the folder is a git repository. When it isn't, the old text is gone, so make a copy instead of an update.
- **While the app is open:** it reads the same files, so a new resume shows under All Resumes at once. The home page's short list may need **Settings › Reload Database**.

The fields are written down once, in `src/controller/curation/schema.ts`. A field added to `Resume` needs a line there, and is left out of what the tools show until it has one. Their tests are `test/resumeTools.test.ts` and `test/resumeCli.test.ts` at the repo root.
