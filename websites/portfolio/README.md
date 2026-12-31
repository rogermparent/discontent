# Portfolio

A portfolio built on Discontent. The editor is a CMS gated by password sign-in (Better Auth, `packages/auth`); the
export generates a fully static site from the same content directory.

The design thesis, in one line: **a portfolio's most characteristic artifact is
the list of what you made, so the homepage _is_ that list.** There is no hero band
above the index, no stat tiles and no gradient. Typing in the index filters rows
in place — no results page, no modal, no route change.

Because the same content should be able to serve a designer, a developer and a
job-seeker, the index has four **postures**:

| Posture     | Shape                                                            |
| ----------- | ---------------------------------------------------------------- |
| **Index**   | A catalog of works, newest first, on a year rail. The default.   |
| **Studio**  | Plates lead as a grid. Image-forward.                            |
| **Résumé**  | Statement, roles, and a compact works list. Credentials-forward. |
| **History** | You first, then the featured works in the order they happened.   |

Same components, same corpus, same search — a different order and weight. Pick
one under **Settings → Site details**; it is baked into the static build.

**History** is the exception to "no hero above the index", for a portfolio whose
projects explain each other. It opens with the title, the statement and the
**Introduction** (Markdown, in the same settings card), then runs the works
marked Featured oldest to newest, all the same size, and says once which tags
they share. The rest are listed below.

### A small editor inside a case study

A line of its own reading `<TryIt />` in a project's content puts a small working
editor there. A visitor changes a sample recipe and watches the file, its history
and the page follow, then swaps the recipe for a résumé or for the page they are
on. Everything happens in their browser (`common/components/TryIt/`): it calls
nothing and changes nothing on the site, and what they typed is gone when the tab
closes. The address and rename rules are the engine's own functions, not a copy.

A picture line whose file is a video is a clip:
`![What it shows](/uploads/project/<slug>/uploads/import.mp4)`, with `import.jpg`
beside it as its still, and `import-dark.mp4` and `import-dark.jpg` for the dark
theme if there are any. It plays once, silently, when it comes into view, and
waits for the reader who has asked for less motion or less data. Until the video
is there the page shows the still, and without a still it shows nothing, so a page
can be written before its clips are made
(`packages/projects-collection/components/View/Clip.tsx`).

Keep a clip to a megabyte or two: it is fetched whole before it plays. Cloudflare
Pages answers a request for part of a file with all of it, and Safari can refuse to
play a video served that way, so the player doesn't leave the asking to Safari.

### Sources in a page

A page (not a project) can cite where a claim comes from. **Cite**, in the
Content field's buttons, writes the mark and the source; the page numbers them
and lists the sources at the end. A **Credits** box, closed until a reader opens
it, says who helped. How to write both by hand:
[citations.md](../../packages/pages-collection/docs/citations.md).

## Sub-packages

| Package                                | Description                                                                                                                                                                                           |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `portfolio-website-common` (`common/`) | The shared armature both apps render: `AppLayout` (masthead, footer, theming), the index and its postures, the ⌘K palette, and the site config. Content types come from the `@discontent/*` packages. |
| `portfolio-website-editor` (`editor/`) | The Next.js CMS. Projects, pages and menus; settings and appearance; triggers the static rebuild.                                                                                                     |
| `portfolio-website-export` (`export/`) | The Next.js static export. Reads the same content directory and emits an optimized static site with responsive images via `@discontent/next-static-image`.                                            |

Content lives in three collections — `@discontent/projects-collection`,
`@discontent/pages-collection` and `@discontent/menus-collection` — with the files
as the source of truth and an LMDB index beside them as derived state.

> There used to be a fourth source: a `homepage.json` blob carrying its own
> parallel project list, about text and contact links. It is gone. The homepage
> reads the projects collection, `/about` is an ordinary page, and contact links
> are settings. The blob also carried the site's worst bug — a form-supplied icon
> filename passed to `readFile()` and then to `dangerouslySetInnerHTML`, which is
> an arbitrary file read and a stored-XSS sink in one expression.

## Getting started

Install from the repository root:

```bash
pnpm install
```

## The editor

`cd editor`. This is the app you run; it invokes the export app as needed.

```bash
pnpm run create-user      # create the first user
echo "AUTH_SECRET=$(openssl rand -base64 33)" > .env.local   # signs the sessions
pnpm run seed             # starter content (see below) — optional
pnpm run dev              # development server
```

### Drafts

Tick **Keep as a draft, which only you can see** on a project or a page, and it
is saved without being shown: a visitor gets "not found" at its address and at
its picture's, and no list, tag or search names it. Signed in, you find it
under **Drafts** at the top of its list, and its own page has a **Publish**
button. Tick it again to take a published one back; the public site follows at
the next build you publish.

### Starter content

```bash
pnpm run seed
```

Writes five demo projects and an `/about` page into `editor/content/`, then
rebuilds both LMDB indexes. The index rebuild is the part that matters: the
homepage **is** the index and reads LMDB, not the JSON files, so content written
without a rebuilt index renders an empty site — which looks exactly like a broken
homepage rather than like missing data.

Seeding also gives the masthead's `/about` link something to point at. It is
otherwise a fixed entry in `defaultHeaderItems`, so on unseeded content it leads
to a 404 until you author the page yourself.

Both seeders take a target directory if you want somewhere other than
`./content` — that is how the Playwright fixtures are made:

```bash
pnpm exec tsx ./scripts/seed-projects.ts ./test-content
pnpm exec tsx ./scripts/seed-pages.ts ./test-content
```

Or a production server:

```bash
pnpm run build
pnpm run start
```

Then open <http://localhost:3000>.

## Publishing

**Settings → Export → Build.** That action does four things a raw `next build`
does not:

1. **Rebuilds the content index first.** The homepage _is_ the index, so it reads
   LMDB rather than the JSON files — a stale index publishes a stale homepage, not
   merely a mis-sorted list.
2. **Symlinks `uploads/` and `transformed-images/`** into the export app's
   `public/`. Next stats everything under `public/`, so a _dangling_ symlink there
   fails the build with a bare `ENOENT ... stat '…/public/image'` — it names the
   link, never the target it could not reach, which makes the cause of the failure
   the one thing the message leaves out.

   Neither link is committed, and both are in `public/.gitignore`. That matters:
   a tracked symlink into the gitignored content directory is _dangling on
   clone_, so it took down the export build of every fresh checkout until the
   first successful Build recreated it.

3. **Bakes the owner's settings** — theme, posture, title, description, statement,
   contact links, site address — into the build's environment. The export app
   has no settings store; it reads `SITE_THEME`, `SITE_LAYOUT`, `SITE_CONTACT`,
   `ROOT_URL` and the `NEXT_PUBLIC_SITE_*` vars at build time.

4. **Leaves drafts out.** They are in no list the build reads, and its last step
   (`export/scripts/leave-out-drafts.mjs`) takes the pictures of a project with
   no page out of `out/uploads`.

**Settings → Export → Deploy** publishes the last finished build to Cloudflare
Pages, live. It needs setting up once: [docs/deploy.md](docs/deploy.md).

## From the command line, and from Claude

`pnpm --silent portfolio <tool> [input]`, from anywhere in this repo, works on the same files as the editor. The input is the tool's arguments as JSON, typed, in a file, or `-` for standard input. `--help` lists the tools and `help <tool>` shows one's fields.

```bash
pnpm --silent portfolio project_list
pnpm --silent portfolio project_set_image '{"slug": "alpha", "file": "./alpha.png"}'
```

The same fourteen are MCP tools, served over standard input and output by `pnpm --silent --filter portfolio-website-editor mcp`; no port is opened. `.mcp.json` registers them as `portfolio`. Claude Code asks before it starts that server and before it uses each tool, because `.claude/settings.json` turns neither on for you.

- **What they cover:** projects and their pictures, pages, the masthead's menu, and the site's title, description, statement, layout and contact links.
- **Drafts:** `"draft": true` keeps a project or a page as one, and `false` publishes it. The lists give the drafts apart, so a read-only token shows them too.
- **What they leave out:** deleting, building and publishing, which stay buttons in the editor. What a tool writes shows in the editor at once, and on the public site only after the next build you publish. A tag page the editor already drew doesn't list a new project until you press Build.
- **What the Markdown may hold:** pictures only from this site, and no HTML attributes, since either could fetch an address or cover the editor when the page is opened. HTML in a code block is fine.
- **Pictures:** the file is opened as a picture, so nothing else can be put on the site this way, and SVGs are refused. The copy that is stored leaves out where and with what camera it was taken.
- **Which folders:** `--content-dir` or `PORTFOLIO_CONTENT_DIRECTORY`, else the `CONTENT_DIRECTORY` in this editor's own `.env.local` or `.env`, else `editor/content`. The site's details live outside that folder: name a content folder by hand and `site_get` and `site_set` refuse until `PORTFOLIO_SETTINGS_DIRECTORY` names theirs. `CONTENT_DIRECTORY` in the shell is not read, since the recipe site's tools use it.

The fields are written down once, in `editor/controller/curation/schema.ts`. The tests are `test/portfolioTools.test.ts` at the repo root.

### From another machine

`POST /api/mcp` on the running editor serves the same tools to a client that sends an API token. Until you make one, nobody gets in. Being signed in to the editor doesn't count there, so no other site your browser has open can use it.

```bash
cd editor
pnpm token create -e you@example.com -n laptop   # --read-only for one that can't write
pnpm token list -e you@example.com
pnpm token revoke -e you@example.com --id 1a2b3c4d

claude mcp add --transport http portfolio https://your-editor.example/api/mcp \
  --header "Authorization: Bearer $PORTFOLIO_API_TOKEN"
```

A token acts as the user it was made for, and its changes carry their email in the git history. It is shown once; the user's file keeps only a hash. Send it over HTTPS, since plain HTTP shows it to the network. Pictures can't be set this way, because the tool takes a path on the editor's own machine. Tests: `test/portfolioMcpHttp.test.ts`.

## History and a backup

**Settings → History → Keep history** makes the content folder a git
repository. Every save of a project, page, menu or the site details is then
listed with what it changed, and can be put back, a deleted one included. The
same page sends a private copy to a place you name: a folder on another disk or
an empty private repository. See
[the engine's notes](../../packages/cms/docs/site-history.md).

## Theming

Portfolio rides the shared theming engine, where a theme is four knobs
(`accentHue`, `neutral`, `radius`, `fontPairing`) derived into OKLCH tokens. The
accent's lightness and chroma are fixed and only the hue moves, which is why
**every preset is WCAG AA by construction** — `accessibility.spec.ts` sweeps
presets × light/dark × postures to keep that honest. A failure there means someone
hand-authored a token instead of deriving it.

The default preset is `marginalia`: cool paper, deep madder, Fraunces over
Instrument Sans. The accent is an _annotation_ colour — the reader's mark in the
margin — which sets a usage rule the components follow: **accent appears only on
marks** (current row, search match, focus ring, wordmark square) and never as a
large fill.

## Test suite

The editor app has a Playwright end-to-end suite on **port 3029** — recipe uses
3019 and the cms demo 3011, and `reuseExistingServer` will silently adopt whatever
is already listening, so the ports must not collide. A `globalSetup` fingerprint
fails loudly if the wrong app answers.

```bash
cd editor

pnpm e2e-dev            # against the dev server
pnpm e2e-dev:headed     # with the Playwright UI
pnpm e2e-dev:mobile     # the @mobile-tagged tests only
pnpm e2e-start          # against a production build (run `pnpm build` first)
```

Test runs use `TEST_MODE=true`, not `CONTENT_DIRECTORY=test-content`. `TEST_MODE`
is what makes `getContentDirectory()`, `getSettingsDirectory()` and the
invalidate-cache gate all agree on where test state lives; setting the content
directory alone leaves the other two pointing at production paths.

### Visual baselines

**Generate them inside the container, never on a host** — host renders land a few
percent off, which is indistinguishable from a real regression:

```bash
scripts/run-portfolio-tests.sh                              # run the suite
scripts/run-portfolio-tests.sh visual.spec --update-snapshots
```

Note that `--update-snapshots` will not rewrite a diff that is _under_ the
`maxDiffPixelRatio` tolerance; delete the baseline file instead.
