# @discontent/cms

The core CMS engine providing generic, reusable primitives for managing file-backed content. All functionality is driven by a `ContentTypeConfig` that consumers define to describe their specific content type.

## ContentTypeConfig

`ContentTypeConfig<TData, TIndexValue, TKey>` is the central abstraction. It describes how a content type is stored, indexed, and referenced:

```ts
interface ContentTypeConfig<TData, TIndexValue, TKey extends Key> {
  contentType: string; // identifier, e.g. "recipes"
  dataDirectory: string; // subdirectory for data files
  indexDirectory: string; // where the content index is, LMDB by default
  dataFilename: string; // filename for each content item, e.g. "recipe.json"
  buildIndexValue(data: TData): TIndexValue;
  buildIndexKey(slug: string, data: TData): TKey;
  createDefaultSlug?(data: TData): string;
  uploadsDirectory?: string;
  referencedBy?: ReferenceSpec[]; // other types that reference this one by slug
  references?: ReferenceDeclaration[]; // types this one borrows index-value fields from
  paginationIndexes?: PaginationIndexConfig[]; // pre-baked paginated queries over this type
  aggregates?: AggregateConfig[]; // values folded from this type's whole index
  taxonomies?: TaxonomyConfig[]; // index-value fields that are vocabularies (see below)
  schema?: ContentSchema; // how stored records have changed shape (see below)
}
```

`references` and `referencedBy` are the two halves of one edge and must both be declared: the borrowing side names the fields it reads, and the referenced side names the types to rewrite when it is written. Both take the other's config as a **thunk**, because declaring the edge from both sides makes the two modules import each other.

## Taxonomies

A `string[]` field on the index value can be declared a **vocabulary** instead of left as bare strings:

```ts
interface TaxonomyConfig<TIndexValue, TKey extends Key, TItem> {
  name: string; // singular stem: names both derived aggregates
  field: string; // the index-value field holding the raw terms
  version: string; // the site's half of the stored spec version
  slugOf?(term: string): string; // default: termSlug, the frozen slugKey
  project?(entry: AggregateEntry<TIndexValue, TKey>): TItem; // a by-term row; default { id }
  terms?(): AnyContentTypeConfig; // the vocabulary's term-record type
}

// packages/cms/demo/lib/noteTaxonomy.ts, in full:
export const noteTagTaxonomy: TaxonomyConfig<NoteIndexValue, NoteIndexKey> = {
  name: "tag",
  field: "tags",
  version: "1",
};
```

From that the engine derives **two ordinary aggregates**, appended after whatever the type declares in `aggregates`:

| Derived | Name                    | Value                                                             |
| ------- | ----------------------- | ----------------------------------------------------------------- |
| terms   | `${name}s` → `tags`     | `Array<{ slug, label, count }>`, sorted by slug, first label wins |
| by-term | `by-${name}` → `by-tag` | `Record<slug, { label, items }>`, items newest-first              |

So a taxonomy is a declaration, not a fourth derived kind: `aggregatesOf(config)` is the single derivation, and the fold pass, the cache tags and the ignore list all read it. Term identity is `slugOf(normalizeTerm(label))` — carriers go on storing free-text strings, so nothing on disk changes and two labels that slugify alike merge.

Reads are `readTaxonomyTerms` / `readTaxonomyByTerm` (`taxonomies/read`, Node-safe) and `createCachedTaxonomyReads` (`taxonomies/next/cachedReads`, returning `{ terms, byTerm }`).

### Term records

`createTermContentType({ taxonomy, directory })` returns an ordinary `ContentTypeConfig` giving a vocabulary optional **records** — `term.json` per slug, holding `{ label, date, description?, image?, parent?, aliases? }` plus anything the site adds. Its one novelty is a self-referencing reference edge: `parent` is a scalar slug, so renaming a parent rewrites its children and each child's index value borrows `parentLabel`. A `tree` aggregate folds `Record<slug, { label, parent?, children, image?, aliases? }>` from the term index alone (version 2 since `aliases`, epic 32's 32i; what an alias means is the site's).

Records are additive: a term with carriers but no record is still a term, and a record with no carriers still has a page.

## Slugs: stored identities; the generator only proposes

A slug is an identity, written once and read back: an item's directory name,
its URL, every reference to it. Nothing re-derives a stored slug.

- **`util/proposeSlug`**: `proposeSlug(text)` asks the npm
  `@sindresorhus/slugify` for a slug for something **new**, or for an explicit
  rename. Its output may change with an upgrade. A string that is already a
  slug is returned as it is. `keepOrProposeSlug(requested, current)` is how
  every update picks its slug: a blank one, or the stored one sent back,
  keeps `current` verbatim.
- **`util/slugCandidates`**: `slugCandidates(name)` returns the proposal plus
  the frozen key, for lookups that guess a stored slug from a name (import
  dedupe, a linked import's fallback, a typed dish). It is its own module so a
  client form that only proposes never bundles the frozen table.
- **`util/slugKey`**: `slugKey(text)` is a **lookup key** derived on every
  read: a tag's page and index key, a term's identity (`termSlug`), and keys
  that content stores (alternative picks, fill-ins). It is slugify 3.0.1
  with transliterate 2.3.1, vendored (MIT, with the notices) and
  **deliberately frozen**. Never "upgrade" or "fix" it: a different output
  moves tag pages, orphans terms and breaks stored picks, and would need a
  content migration plus an `indexVersion` bump. `test/slugKey.test.ts` pins
  it against more than 500 cases recorded from the npm 3.0.1.

So a slugify upgrade changes only what new items are proposed as
(`test/slugStability.test.ts`'s `PROPOSED_BY_V4`). `test/slugIdentity.test.ts`
swaps in a deliberately different generator and shows that existing recipes,
groups, tags, terms, links and re-imports all still resolve.

### Former slugs

A content type that sets `formerSlugs: true` remembers the slugs its items
were renamed away from, so an old URL can still find them
(`content/formerSlugs.ts`):

- **The engine owns `formerSlugs` in the data file.** `updateContent` keeps
  the stored list whatever the caller sent, and a rename appends the slug it
  leaves and drops the slug it lands on (`nextFormerSlugs`: deduped, so a
  rename back takes it off). `createContent` stores none.
- **A derived aggregate, `former-slugs`** (`Record<former, current>`), is
  appended by `aggregatesOf`, so every write keeps it, `rebuildIndex`
  re-derives it and its version feeds the index version. It folds the
  index value: `buildIndexValue` must carry `formerSlugs`. A live slug
  always wins over a former one. `formerSlugOwner` (`content/formerSlugOwner.ts`)
  reads it, folding the content index when it was never stored.
- **The reuse guard.** A create or rename onto another item's former slug
  throws `FormerSlugConflictError` (a `SlugConflictError`, with `owner`)
  unless the write passes `reuseFormerSlug`; then the slug is taken off the
  owner's list in the same write and commit. The generic actions answer it
  with `slugConflict` plus `formerSlugOf`, and their overwrite actions (or a
  `reuseFormerSlug=1` form field) confirm it.
- **A fold.** `foldContent` (`content/foldContent.ts`) makes two items one:
  what a rename does to everything that named the folded item, onto the slug
  of the one kept, whose former slugs then include the folded one's.

## Drafts

A content type that sets `drafts: true` can keep an item as a draft
(`content/drafts.ts`): one whose record says `draft: true`. It is saved,
versioned and restored like any other, and it is published by saving it without
that, or by `publishContent` (`content/publishContent.ts`; the generic actions
have `publish`), which changes nothing else, its date included.

- **No list has it.** It is filed in the content index under its own key with
  `null, true` before it, where no list looks, so every list, page, tag, count
  and aggregate leaves it out without knowing of drafts, on every adapter.
  `readContentIndex({ drafts: true })` reads the drafts and nothing else, for a
  list its editor sees.
- **It lends nothing.** To an item that refers to it, a draft reads as missing,
  so its name shows nowhere through another type's list. Publishing it fills
  those in, and taking it back empties them.
- **A page that reads one item by its slug has to ask.** The engine can't tell
  who is reading, so a public route reads through `publishedOnly`, which answers
  for a draft as for a missing file (`ENOENT`), and a route that serves uploads
  asks `isDraftUpload`.
- **Code that writes index rows itself** uses `indexKeyOf(config, slug, data)`,
  not `config.buildIndexKey`.

A draft is still a file in the content repository, so whoever can read that
repository can read it, and so can an editor running code from before this,
which lists it as published. Update every editor of a site before saving its
first draft. Turning `drafts` on makes the site's lists again once, at its next
start.

## Records that change shape

A type can say which version its records are at, and how to bring an older one
up to it:

```ts
schema: {
  version: 2,
  upgrade: {
    // from 1 to 2: `time` is `cookTime`
    2: ({ time, ...rest }) => ({ ...rest, cookTime: time }),
  },
},
```

- A record says its version in `schemaVersion`. One that says nothing is
  version 1, and a type at version 1 writes nothing, so adding a `schema`
  changes no file.
- An older record is upgraded wherever the engine reads it: pages, forms, the
  API, lists, references, a rename that rewrites it. It is stored in the new
  shape when someone next saves it. An old commit that is restored or merged
  works the same way.
- The version is part of the index version, so an instance that checks it
  (`computeIndexVersion`) makes its lists again at its next start. A site that
  doesn't check has to rebuild them.
- A record that newer code wrote still shows, but older code won't save over
  it, rename it, replace it or delete it (`NewerRecordError`): another machine
  may be a version ahead, or this one was rolled back.
- `upgradeContent({ config, dryRun })` stores every older record in the new
  shape in one commit. It is never needed.

To change a shape: raise `version` by one, add the step, change the type and
its form. Keep the older steps for as long as any file or old commit may need
them. A step reads nothing but the record and always gives the same answer.
Update every machine that saves to the content before any of them saves in the
new shape; one running an engine from before `schema` doesn't know to refuse.
Code that reads a data file itself, past the engine, gets the file as stored.

## Saves over a newer version

A form saves its whole item, so one left open while the item changed
elsewhere would write the old values back. The check that stops it:

- `contentVersion(data)` (`content/contentVersion.ts`) names what a stored
  item says: a hash of its JSON, whatever the key order. The edit page hands
  it to the form, which posts it back as `BASE_VERSION_FIELD`.
- `updateContent({ expectVersion })` compares it with the stored item inside
  the write's lock, before anything is written, and throws
  `ContentChangedError` (with the stored item) or `ContentGoneError`. A form
  opened before a rename is matched through the item's former slugs.
- The generic form actions answer those as `state.changed` (`slug`, `version`,
  `record`) or `state.gone`, with `state.formData` to fill the form again. A
  form that posts no version is saved unchecked, as before.
- A caller that patches an item (reads it, changes a part, writes it back)
  reads it inside `withWriteLock`, so nothing lands between the two.

The recipe site's forms then compare three versions, the one opened, the one
typed and the one stored: `common/util/threeWayMerge.ts` takes what one side
changed, joins what both changed where it can and asks about the rest, and
`ChangedSinceOpened` shows it. The merge only fills the form; the person still
presses Save, now over the newer version. Pages, terms and homepage features do
it through one hook, `useVersionedForm`, given how the form reads
(`termMerge.ts`, `featureMerge.ts`, `drafts/pageFields.ts`). A write path of
its own, as the term form's, answers with `staleState` (`content/staleState.ts`).

## All or nothing

`createContent`, `updateContent` and `deleteContent` land whole or leave
nothing, in a git repository or a database. A save is several steps (uploads, a folder
renamed, the record, its rows in the lists, the records that name it, the
commit), and each notes how to undo it first (`git/journal.ts`).

- **A step that fails**, the commit included, puts back what the others did.
  The error is the step's own, and `CommitFailedError` says nothing was saved.
- **A process that is killed** is cleaned up after by the next write, whichever
  process makes it, before it starts. A file someone edited by hand in between
  is kept in the git directory (`discontent-undo-<id>.edited`), and the log says
  so.
- **Once the commit lands**, the save stands.
- **If something else committed meanwhile**, nothing is put back: the files may
  be that commit's by then. That is what `CommitConflictError` leaves on disk.

A site that makes one change of several writes can have the same for all of them:

```ts
await withWriteLock(contentDirectory, "rename a tag", () =>
  allOrNothing(contentDirectory, async () => {
    // engine writes with `commit: false`, and `writeJsonAtomic` for its own files
    await commitContentChanges(message, author, paths, contentDirectory);
  }),
);
```

Files that belong to no content type (a menu, a shared list) get the same from
`saveFiles`, which takes the lock, refuses mid-merge, and commits what it
touched:

```ts
await saveFiles({ author, message: "Update menu: header" }, async (files) => {
  const menu = await readJson(file); // read here, under the lock
  await files.writeJson(file, change(menu), { spaces: 2 });
});
```

It covers what goes through the engine and `fs/atomicWrite.ts`. A plain
`writeFile` isn't noted, and neither is anything outside a repository, where
there is no lock to write under. A power cut can still lose the last moment's
notes along with the files they describe: nothing here waits for the disk.

`test/wholeSaves.test.ts` stops a create, a rename and a delete at a sample of
the changes they make to the disk (`WHOLE_SAVES_EVERY=1`: at every one), and
`test/saveFiles.test.ts` does the same to files in no list.

## After a pull

`catchUpIndexes({ types, version })` brings every list up to HEAD by reading
only the records that changed since the lists were last right, and the ones that
borrow a field from them. It is for what moves the files without the engine: a
pull, a revert, a restore, a push from elsewhere. Each record it reads moves its
type's stamp (`readContentStamps`), also when its row reads as before; a changed
file that is no record moves the stamp of its folder's type, or of every type.
It can't see lists that are wrong under a stamp that says they are right, so
what a person presses to repair them should be a full rebuild.

```ts
const result = await catchUpIndexes({ types, version });
if (!result.caughtUp) {
  // result.reason says why only a full rebuild will do
  for (const config of types) {
    await rebuildIndex({ config, cascadeDependents: false });
  }
  await noteFullRebuild({ types, version });
}
```

Git says what changed between the commit the lists' stamp names and HEAD. What
the lists picked up beside that commit is noted next to the stamp
(`git/indexedSince.ts`): saves made while the stamp was behind, and records that
were changed and not committed when the lists were made. It answers
`caughtUp: false` when there is no stamp, when other code built the lists, when
one type was rebuilt on its own, when git no longer has a commit it needs, or
when more than half of a type changed.

`test/catchUp.test.ts` holds it to a full rebuild, row for row. The full rebuild
stays: `version` is `computeIndexVersion(types)`, and lists built by other code
are always made again whole.

## Sub-modules

### `content/`

Core CRUD operations and indexing.

| Export                       | Description                                                                                                                                                         |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createContent(options)`     | Creates a new content item on the filesystem and writes its index entry. Throws `SlugConflictError` if the slug is already taken.                                   |
| `updateContent(options)`     | Updates an existing content item. Handles slug renames, index key changes, and optional upload processing. `expectVersion` refuses to write over any other version. |
| `deleteContent(options)`     | Deletes a content item from the filesystem and removes its index entry.                                                                                             |
| `saveFiles(options, change)` | Saves files that are in no list: under the write lock, all or nothing, in one commit of what `change` touched.                                                      |
| `readContentFile(options)`   | Reads and returns the data file for a single content item by slug.                                                                                                  |
| `readContentIndex(options)`  | Reads paginated entries from the content index. Returns `{ entries, total, more }`. Supports `limit`, `offset`, and `reverse`; `drafts: true` reads the drafts.     |
| `rebuildIndex(options)`      | Scans all data files and rebuilds the content index from scratch.                                                                                                   |

All mutation functions accept an optional `author` and `commitMessage` to record a git commit after the change.

### `store/`

Where the lists live. The engine reads and writes every index (a type's own,
its pagination indexes, its aggregates) through an `IndexStore`: ordered keys
in named spaces, written in batches that land whole or not at all.

| Export                         | Description                                                                                                                               |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `indexesOf(contentDirectory?)` | The `IndexStore` of a content directory. LMDB unless `setIndexStore` said otherwise.                                                      |
| `setIndexStore(open)`          | Keep this process's lists in another store, before anything reads. No argument goes back to LMDB.                                         |
| `updateSpace(store, space, …)` | Read, work out a change, and write it only if nothing else wrote meanwhile; start over if something did.                                  |
| `lmdbIndex(directory)`         | The default: one LMDB environment per space, at the paths `getIndexDirectory`, `getPaginationDirectory` and `getAggregateDirectory` name. |
| `sqliteIndex({ file })`        | Every list in one SQLite file (below).                                                                                                    |
| `memoryIndex()`                | Lists in memory, for a test, a one-off script or a host with no disk of its own. Empty until a `rebuildIndex`.                            |

An adapter can't filter or join; the engine plans every list. What each one
promises is in `store/types.ts`, and `test/indexStores.test.ts` holds each to
it. `test/indexesElsewhere.test.ts` runs the recipe site's types with their
lists in memory, in SQLite and in LMDB and expects the same of each.

A batch may name the state it was made over (`expect`, from `stamp`), and is
refused over another. That is what replaced reading inside a write
transaction: LMDB can't hold one open across an `await`, and a database across
a network shouldn't. In LMDB the state is read from the reader's own snapshot,
never `getStats().lastTxnId`, which moves a moment earlier than what a reader
sees.

Opening an LMDB environment can put its shared count of writes back past one
another process has just committed, and the next write would replace it.
`openCachedEnvironment` and every batch check for that and mend it
(`lmdb/writeCounter.ts`). Never open and close an environment's `lock.mdb` from
a process that has it open: closing any handle drops LMDB's own locks.

#### SQLite

A site that doesn't want git can keep everything in SQLite, which ships with
Node (`node:sqlite`; Node 22.13 or later, which still calls it experimental):

```ts
// instrumentation.ts of a Next app, or the first line of a script
import { keepInSqlite } from "@discontent/cms/store/sqlite";
keepInSqlite();
```

The content types, pages and calls stay as they are. What changes is where a
save goes:

- **`content.sqlite`** in the content directory has the records, and every
  version each has had, with the message and author a commit would carry
  (`recordsIn(dir).versions("notes/data", slug)`). This is the file to back up:
  copy the content directory while the site isn't running, or use SQLite's own
  `VACUUM INTO`.
- **`lists.sqlite`** has the lists. It can be deleted while nothing runs;
  `freshenIndexes` or `rebuildIndex` makes it again.
- **`.discontent/`** has the write lock and the undo notes, which work as they
  do in a repository: one writer at a time, all of a save or none of it.
- **Uploads, menus and settings stay files** in the content directory.
- **There is no git**, so nothing that needs it: history screens, sync between
  machines, restoring an old version. Keep both files on this machine's own
  disk, not a network drive.

`setIndexStore(listsIn)` alone keeps only the lists there, and records in git.

| Export                                 | Description                                                                                                           |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `keepInSqlite()`                       | Records and lists in SQLite, for every content directory. Called once, before anything reads or writes.               |
| `setRecordStore(open)`                 | Keep records in another database: `open(dir)` answers its `RecordStore`, or `undefined` for files, which is the rule. |
| `copyContent({ from, to, types })`     | Copy every record of `types` in one save, then read each back and compare. Refuses where there are records already.   |
| `fileRecords(contentDirectory, types)` | A directory's records as files, to copy from or to.                                                                   |

To move a site, and to move back, run this once and then `rebuildIndex` for
each type:

```ts
await copyContent({
  from: fileRecords(contentDirectory, types),
  to: recordsIn(contentDirectory),
  types,
});
```

It only reads the old records, so going back at once is only taking
`keepInSqlite()` out again. Their history stays where they came from.

An adapter for another database is the four calls of `RecordStore`
(`store/types.ts`), none of which holds a transaction open: a save's changes
wait in the engine and arrive together. `test/recordStores.test.ts` holds an
adapter to what it promises, `test/sqliteSite.test.ts` runs the recipe site's
types on it and stops saves at every step, and the demo's whole browser suite
runs on SQLite in CI (`pnpm e2e-sqlite`).

`getContentDatabase`, `getPaginationDatabase` and `getAggregateDatabase` still
open the LMDB environments themselves, for tests and measuring scripts. Engine
and site code goes through `indexesOf`.

### `fs/`

Filesystem helpers.

| Export                        | Description                                                                                                                            |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `getContentDirectory()`       | Returns the content directory path. Respects `CONTENT_DIRECTORY` env var; falls back to `test-content` in `TEST_MODE`, then `content`. |
| `contentDirectory`            | Pre-resolved content directory path (evaluated at import time).                                                                        |
| `collectFiles(dir, filename)` | Recursively collects all files with a given name under a directory.                                                                    |

### `git/`

Git integration.

| Export                                                      | Description                                                                                         |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `commitChanges(contentDirectory, message, author?, paths?)` | Stages the given paths and creates a git commit. No-ops if the content directory is not a git repo. |
| `directoryIsGitRepo(dir)`                                   | Returns `true` if the directory contains a `.git` folder.                                           |
| `withWriteLock(contentDirectory, op, fn)`                   | Runs `fn` as the repository's only writer, across processes.                                        |
| `allOrNothing(contentDirectory, fn)`                        | Under the lock: if `fn` throws, puts back what it wrote (above).                                    |

### `forms/`

Form data parsing.

| Export                            | Description                                                                                                                                                  |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `parseFormData(schema, formData)` | Validates a `FormData` object against a Zod schema, using lodash `set` for nested field assignment. Returns the parsed data or throws on validation failure. |

### `hooks/`

React hooks.

| Export                 | Description                                                                     |
| ---------------------- | ------------------------------------------------------------------------------- |
| `useCurrentTimezone()` | Returns the browser's current IANA timezone string using `Intl.DateTimeFormat`. |

## Comparing records

`@discontent/cms/compare` sets any number of records of one kind side by side.
A kind brings its records as a `Sheet` (`compare/sheet.ts`): the fields it
chose, one cell a record in each, already brought to one size, each cell with
the ids of the lines it was read from.

- `compareSheet` says what is usual in each field and who differs from it, how
  and by how much; `setsApart` a record's differences, the most telling first;
  `oddOneOut`, `mostUsual`, `nearlyTheSame` what their names say. Arithmetic
  only, so it runs in the browser.
- `compare/explain.ts` has the prompts and schemas for a model to say what the
  differences mean, and the check of what it says: a sentence with no line of
  its record, a number nobody wrote or worked out, or a "twice" or "only one"
  the code didn't find is dropped. It calls no model itself.

Recipes are the first kind
([`docs/compare-set.md`](../../websites/recipe-website/docs/compare-set.md)).

## Key Types

- **`ReferenceSpec`** — Describes a content type that references another by slug. Used by `updateContent` to automatically update references when a slug changes.
- **`UploadSpec`** — Per-field upload specification: a `File`, a `fileImportUrl`, a `clearFile` flag, or an existing filename.
- **`UploadFetch`** — How a `fileImportUrl` is downloaded: `fetch`'s shape, passed as `uploadFetch` to `createContent` / `updateContent` (or on an `EditorContentConfig`). The engine never fetches a URL itself: without one, a `fileImportUrl` is refused with `UploadImportError`, as is a fetcher's refusal or an answer that is not a success. Pass an SSRF-guarded fetch (`@discontent/url-guard`'s `guardedFetch`).
- **`FileUploadData`** — Resolved upload data passed to custom `processUploads` callbacks.

## Part of [Discontent](https://github.com/rogermparent/discontent)
