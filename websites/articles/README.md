# Articles

A small site of articles by subject, and an editor for it that also keeps the
cases behind them, published or not.

| Part      | What it is                                                                                                                                       |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `common/` | What both apps draw: the frame, the front page, an article. An article is a page of `@discontent/pages-collection` with a subject and a summary. |
| `editor/` | The editor: articles, cases, settings, and **Build**. It shows nothing at all to someone who isn't signed in.                                    |
| `export/` | The public site, as files. It reads the articles and is told the site's name; it doesn't know that the rest exists.                              |

## Look at it

```bash
cd websites/articles/editor
pnpm example /tmp/lakeside     # a made-up site, with somebody to sign in as
AUTH_SECRET=$(openssl rand -base64 33) \
CONTENT_DIRECTORY=/tmp/lakeside/content \
SETTINGS_DIRECTORY=/tmp/lakeside/private pnpm dev
```

Then <http://localhost:3007>, as `ada@example.com`, "correct horse battery".

## Use it

Two folders, both outside this repository, named in `editor/.env.local`:

```bash
AUTH_SECRET=…                          # openssl rand -base64 33, once
CONTENT_DIRECTORY=/home/you/articles          # the articles
SETTINGS_DIRECTORY=/home/you/articles-private # the private folder
```

Who may sign in is a file in the private folder:
`CONTENT_DIRECTORY=/home/you/articles-private pnpm --filter portfolio-website-editor create-user`.
Then `pnpm build` and `pnpm start`.

**An article** starts as a draft. One with no subject is a page about the site
(About, Corrections), linked at the foot of every page. The editor says when an
article's headings are out of order or a picture has no description.

**Build** makes the site in `export/out`, on this computer. Nothing sends it
anywhere yet.

## Cases

A case is a story and what it rests on: its subject, the kinds of evidence there
are, a status, what would back it up, where someone looked already, its sources
with their archived copies, notes, and the article that uses it. The overview
counts them by subject, kind and status. Press a count to see those; the other
counts then say how many of each are among them. The kinds and the statuses are
the site's own, under **Settings**.

**Import a list** reads a spreadsheet saved as CSV (or tab-separated), or JSON.
`title` is the one column there must be; the page names the rest. It shows what
it would add, what is there already and each row it can't read, before anything
is saved. It never changes a case that is there.

## What keeps the private part private

- **The cases aren't content.** They are in the private folder, a JSON file each
  in `cases/`, beside the settings and who may sign in. No list, index, search,
  export, history or backup of the articles reads that folder.
- **The folder can't be in the wrong place.** The editor refuses to read or save
  a case while the private folder is inside the articles' folder, inside
  `export/`, or inside any git repository that would take it in
  (`editor/controller/privateFolder.ts`). In this repository it is ignored.
- **The build isn't told.** It runs without the private folder's name and
  without the editor's secret. Drafts are in no list it reads.
- **Proven on the real thing.** `test/articlesExport.test.ts` puts marked text
  in every field of a case, a draft and the settings, presses Build, and
  searches every file it made, their names, and the build's log.

Two things are left to whoever keeps the folders:

- **Drafts are in the articles' folder.** If that is a git repository, its
  history has every draft ever saved, published or not. Push it only to a
  private one. The public site needs only `export/out`.
- **The private folder has no history or backup of its own accord.** `git init`
  in it, and every change to a case is a commit there; `users/` and `sessions/`
  never are. Copy it to a disk you trust, and give it no address to push to.

## Left out

Pictures of an article's own, a search, a feed and a sitemap on the public site
(each is one more place to keep a draft out of), themes, a history page,
deploying, and tools for the command line or for Claude.

## Tests

`test/articlesSite.test.ts` and `test/articlesExport.test.ts` at the root, and
`pnpm --filter articles-website-editor e2e-start` in a browser: every page
against WCAG 2.2 AA in light and dark, at a phone's width, a desktop's and 320
pixels, and by keyboard. In CI its pictures are the run's `articles-pictures`.
