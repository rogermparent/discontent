# A core that fits every site

**Status: a design with a working proof. No app uses it yet.** The proof is
`packages/cms/store/` and its tests are `test/coreStores.test.ts`,
`coreRecipes.test.ts`, `coreSites.test.ts` and `coreMedia.test.ts`. It is not
in the published package.

The aim: one content core for the recipe site, the portfolio, the résumé
builder, the demo and sites nobody has made yet. It does the tedious work of a
content site. Databases plug in. Files in git with an LMDB index stay the
reference that everything else is measured against.

## What each site needs, and has today

| Site                   | Uses the engine for                                | Built for itself, though any site needs it                                                                                                                                                   |
| ---------------------- | -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Recipe editor and site | 5 types: lists, tags, references, renames, commits | history, sync, conflicts, restore (about 7,000 lines); records in no list (shopping, cooked, on hand, conversions); tokens, HTTP, CLI and MCP plumbing; tag writes; uploads and photo copies |
| Portfolio              | projects, pages; menus outside the engine          | copies of the recipe site's menu and page actions, upload and image routes, settings, export button                                                                                          |
| Résumé builder         | one plain type                                     | its own form errors; no history, no sign-in                                                                                                                                                  |
| Engine demo            | notes, bookmarks that borrow a note's title        | nothing                                                                                                                                                                                      |

Roughly 12,000 to 15,000 lines of general content work sit inside the recipe
editor. Menus are written with no lock and no commit. Records carry no shape
version, so each change of shape was a script written by hand. A pull makes
every list again from nothing.

**The core should own** ids, slugs, renames and redirects; references between
records; tags; lists, pages and counts; saves that do not lose another person's
change; history, undo and restore; sync and conflicts; uploads, sizes and large
files; draft and published; changes of shape; tokens and the tools derived from
a type; the input to a static build; copies and moves.

**A site keeps** its fields and forms, its pages and look, its own rules
(scaling, shopping, matching), how its search ranks, and anything that talks to
a model.

## Three designs

**A. Swap the index only.** Files in git are always the truth; an adapter
stores the lists. Small and safe, and it keeps every current promise. But a
site that has no disk or no git can never use the engine, and "a different
database" would only ever mean a different cache.

**B. A database behind a query layer.** Collections with `where`, `sort` and
joins, and a driver per database, as most hosted systems do. It gives ad-hoc
queries. It also makes files in git a second-class export, and it is what other
projects regret:

- Ghost [dropped Postgres](https://ghost.org/changelog/dropping-support-for-postgresql/):
  nobody on the team ran it, and code that worked elsewhere needed special cases.
- Strapi [dropped MongoDB](https://strapi.io/blog/mongo-db-support-in-strapi-past-present-and-future):
  two connectors slowed everything for under 0.4% of projects.
- Keystone [removed its adapters](https://github.com/keystonejs/keystone-5/discussions/386)
  to shrink what it had to support.
- Payload [carries on without transactions](https://payloadcms.com/docs/database/transactions)
  where a database has none, so the promise differs by adapter.

**C. Three small adapters (chosen).** One for records, one for lists, one for
media. None of them can filter or join: the core plans every list itself, as it
does now, and asks only for keys in order. The nearest system is
[TinaCMS](https://tina.io/docs/reference/self-hosted/database-adapter/overview),
whose files are the truth and whose adapter is a sorted key-value store. Its
gaps are the ones to avoid: an index that waits for a webhook or a build to
notice a commit, and a reindex that assumed one local folder.

C keeps A's safety for the reference pair, and lets a database hold the records
too. Its cost is that the core, not the database, does the work of a new kind
of list. That is already true of this engine.

## The contract

`packages/cms/store/types.ts` is the whole of it.

**Records** (`ContentStore`): `read`, `ids`, `transact`, `revision`,
`changesSince`, `history`, `readAt`.

1. A write is all or nothing, even if the process is killed half way.
2. Writes happen one at a time, across processes.
3. A write that changed something makes one revision; one that did not makes none.
4. `changesSince` names every record that differs, or says it cannot tell.
5. A record comes back exactly, field order included.

**Lists** (`IndexStore`): `get`, `range`, `count`, `batch`, `stamp`,
`exclusive`, over named spaces of ordered keys.

1. Keys come back in one order, the same on every adapter.
2. A batch lands whole or not at all.
3. A batch can say which state it was made over, and is refused over another.
4. Reading what nobody wrote says "missing" and creates nothing.
5. One process at a time brings the lists up to date.

**Media** (`MediaStore`): `put`, `remove`, `move`, `read`, `state`, `fetch`,
`release`. A file is `here`, `elsewhere` or `missing`.

An adapter that cannot do something says so in `capabilities`. It never does
less in silence. The shared tests are what "supported" means, and an adapter is
only offered while something here runs on it.

Why the list adapter has no transaction callback: LMDB cannot hold one open
across an `await`, and a remote database should not. So the core reads, works
out the change, and sends one batch that names the state it was made over.

## What a save does

Today: write the files, update the lists, commit. A process that stops between
the first and last step leaves the item in the lists and out of git (seen, by
killing one).

New:

1. `transact`: the records, their files and the commit, all or nothing. For
   files, each step is noted in the git directory before it is taken. The next
   writer takes back what a dead one left.
2. `catchUp`: ask what changed since the revision the lists name, and bring in
   exactly that.

A save, a pull, a restore, another program's save and a stop between the two
steps become one case. A pull reads only the records that moved.

## Several writers

- **On one machine:** the write lock, as now. A form still sends the version it
  was opened on, and a save over a newer one is refused with both versions.
- **On several machines, with git:** each has its own copy and its own lists.
  Sync merges, and the core settles a conflict record by record, field by field.
- **On several machines, with a network database:** one copy of the records.
  Each machine can keep its lists locally and catch up, or keep them there too.

## Types that change

A type may say its version and how to get there:

```ts
schema: { version: 2, upgrade: { 2: ({ time, ...rest }) => ({ ...rest, cookTime: time }) } }
```

A record that says nothing is version 1, so declaring this rewrites no file. A
record is upgraded as it is read, and stored in the new shape when someone next
saves it. The lists are made again by themselves. A machine on older code reads
a newer record and refuses to save over it. One commit that upgrades everything
stays possible, and is never required.

## Media

- **In git** (the default): beside the record, in the same commit, as today.
- **git-annex**: the same tree and the same commit. The repository's own rule
  decides which files git only names. The core learns to say "this video is on
  the desktop", to fetch it, and to free space only when git-annex has proven
  enough other copies.
- **Outside**: stored once by the hash of its bytes, written before the record
  that names it, so a record never points at nothing. A folder in the proof; a
  bucket has the same shape.

What git-annex costs, measured here with 10.20240129 on ext4: a 200 MB video
goes in in 1.2 s (6.1 s in plain git) and takes its size twice on disk; adding
1,500 small files at once takes 1.9 s instead of 0.2 s, because every file
passes its filter. A Git host without annex support holds the pointer and is
not a copy, and the tests hold the core to that.

So: git-annex stays optional and suits a site with video. It is not worth
turning on for photos alone.

## Moving a site between databases

`copyContent` reads one store, writes the other in one revision and reads every
record back to compare. The old store is only read, so going back is pointing
the site at it again. The current content moves. Its history stays readable
where it was. Out to SQLite and back gave the same files byte for byte.

## The public site

It stays static: no database runs in public. The build opens the records at one
revision, read-only, checks that the lists name the same revision, and fails if
they do not. That replaces the rule that a build must rebuild every list first.

## What was proven

All of it on a cloud computer with four cores, on made-up content.

- The recipe site's five types, untouched, through 45 saves (creates, renames
  that other records follow, an older date, deletes) give the same git tree and
  the same lists, tags and counts as the engine. So do the pages each save says
  to refresh. That holds on git with LMDB, git with SQLite, SQLite alone, SQLite
  with lists in memory, and Postgres.
- Each opens the LMDB files the other wrote. Moving over needs no reindex.
- The portfolio's, the résumé builder's and the demo's types run on it too, and
  so do records in no list, which follow a recipe's rename in the same commit.
- Killed half way, a write leaves nothing. Four processes adding to one record
  32 times lose none.
- Postgres 16 passes the same tests, which is what says the contract holds over
  a network. It is a test helper, not an adapter to use: nothing here runs it.

| Median, made-up recipes | Remake every list | Bring in 3 changed | One save |
| ----------------------- | ----------------- | ------------------ | -------- |
| 800, git and LMDB       | 0.23 s            | 0.11 s             | 0.36 s   |
| 5,000, git and LMDB     | 1.07 s            | 0.26 s             | 0.73 s   |
| 800, SQLite             | 0.12 s            | 0.05 s             | 0.04 s   |
| 5,000, SQLite           | 0.68 s            | 0.19 s             | 0.17 s   |

One save on a nearly empty site took 0.24 s with the engine and 0.32 s with the
proof. Nearly all of either is git, which the engine starts 12 times a save.

**Not tried:** a bucket (S3 or R2) as an annex copy or a media store; the real
content; the Raspberry Pi; a phone; `git status` on annexed files (this
machine's git skips their filter); a network drive; forms, `alongside` and
`onRename`, which the small core leaves to the engine.

**Found on the way, true of the engine today:**

- An LMDB transaction whose callback throws keeps what it had already written.
  `childTransaction` does not. A list projection that throws is enough.
- LMDB hands the key `["a"]` back as `"a"`.
- Outside a git repository a write takes no lock.

## Moving the recipe site

Every step ships by itself, leaves the app working, and can be undone by going
back a version. No step rewrites a content file or needs a reindex by hand.

1. **Lists behind the adapter.** Same files on disk, same calls. The 400 unit
   test files and the browser tests are the check.
2. **Saves behind the adapter.** `createContent`, `updateContent` and
   `deleteContent` keep their shape and run on `transact`. Batches join the
   outer write.
3. **Catch up instead of remake**, after a pull, restore or sync. The full
   remake stays, as the fallback and as a check the editor can run.
4. **Records in no list**, one store at a time: menus, what's on hand,
   conversions, the cooked log, shopping. Same paths, same files.
5. **History and sync move out** into a package; the recipe site imports them.
6. **Tools derived from types**, beside the ones written by hand, command by
   command, with the same names.

SQLite is never part of the recipe site's path. It is there for other sites.

## The pull requests

Paths are under `packages/cms/` unless they say otherwise. `RE` is
`websites/recipe-website/editor`.

| #   | What                                      | Files                                                                                                                                          | After | Beside  |
| --- | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ------- |
| 1   | Lists behind an adapter                   | `store/{types,keys,lmdbIndex,memoryIndex,indexLock}`, `content/database`, `pagination/*`, `aggregates/*`, `lmdb/*`; its own key type           |       | 5       |
| 2   | Saves all or nothing, fewer git runs      | `store/gitContent`, `content/{create,update,delete}Content`, `git/commit`                                                                      | 1     | 5       |
| 3   | A pull brings in only what moved          | `store/core`, `content/rebuildIndex`; `RE/controller/{lockedRebuild,curation/reindex,curation/git,curation/sync,instance/start}`               | 2     | 4, 6, 8 |
| 4   | Records in no list; menus first           | `store/core`, `packages/menus-collection`; then one PR each for `RE/controller/curation/{inventory,conversions,cooked,shopping}`               | 2     | 3, 6, 8 |
| 5   | Types that change shape                   | `content/{types,readContentFile,migrate}`                                                                                                      |       | 1, 2    |
| 6   | SQLite as a supported adapter, and moving | `store/sqlite*`, `store/copyContent`; the demo runs on it in CI                                                                                | 2     | 3, 4, 8 |
| 7   | Draft and published for any type          | `content/types`, `store/core`, `pagination/*`, `taxonomies/*`                                                                                  | 3     | 8, 9    |
| 8   | Media: one upload route, several files    | `store/{treeMedia,folderMedia}`, `content/filesystem`, `packages/next-static-image`, the upload routes of both editors                         | 2     | 3, 4, 6 |
| 9   | History, restore and sync for every site  | new `packages/sync` from `RE/controller/{curation/git,curation/sync,curation/annex,instance/*,sync/*}` and the `/git` screen, two or three PRs | 3     | 7, 10   |
| 10  | CLI, HTTP and MCP derived from a type     | new `packages/seats`; tokens to `packages/auth`; `RE/{cli,mcp}` keep their names                                                               | 4     | 7, 9    |
| 11  | A build reads one revision; read-only use | `store/*`, both exports' actions                                                                                                               | 3     | 9, 10   |

**Clashes.** 1, 2, 5 and 6 touch only this package, which no open pull request
edits. 3 touches files that a "bring back an earlier version" build also needs,
so it goes after that. In 4, the cooked log waits for the open diary, look-back
and planner pull requests, and shopping waits for live ticking. 9 moves files
that 3 edits, so never at once.

**What others wait for.** Drafts need 7. Several pictures an item need 8. A
résumé that reads the portfolio's projects needs 11. A writing section is the
first new type and a good test of 1 to 3. History and tools for the portfolio
and the résumé builder are 9 and 10 with a second site, not copies.

**First:** 1 and 5 side by side, then 2.

## Risks

- **1 and 2 change the code under every save.** The same tests run before and
  after, and `coreRecipes.test.ts` compares the two step by step until the old
  path is gone.
- **Two orders at once.** While 2 is in and 3 is not, the old rule (remake
  after a pull) still holds. Nothing has to change together.
- **`node:sqlite` is still marked experimental in Node 22**, which the site
  runs on. Only 6 depends on it.
- **More packages.** 9 and 10 move code that is quiet now. Each move is its own
  pull request with no change in what it does.
