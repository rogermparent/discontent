# A light first visit: search loads when it is used

Every page used to download the whole search (the engine, the query language,
⌘K and its rows) and read `/search/all`, `/search/groups` and `/search/terms`,
whether or not anyone searched. Now a page brings none of it until someone
does.

## Where things are

- `SearchForm/searchCorpus.ts` — the search documents as queries
  (`recipesCorpusQuery`, …) and the hooks over them (`useAllRecipes`,
  `useAllTerms`, …). Light. A page that lists or judges recipes uses these;
  each is fetched when a component first asks.
- `SearchForm/searchSession.ts` — this tab's search words. Light. What only
  sets or reads the words (a tag chip, Ask) uses this.
- `SearchForm/SearchContext.tsx` — the search itself. Heavy. `useSearch()`
  works only inside a `SearchProvider`, and **the root layout has none**: the
  search page, the recipe picker and ⌘K's dialog each wrap themselves. The
  documents and the built index are the tab's, so going from one to another
  reads and builds nothing twice.
- `CommandPalette/index.tsx` — ⌘K's opener, on every page: the shortcut, the
  Ask and action registries. `PaletteDialog.tsx` is the palette, fetched by
  `loadPalette.ts` on the first opening (or when a pointer or the focus
  reaches the header's search field). `PaletteOpening.tsx` takes the keys
  until it is there and hands them over; if it can't be fetched it says so
  and links `/search`.

`test/lightFirstVisit.test.ts` walks the static imports from the root layout
and the pages people land on, and fails when one reaches the search.

## Offline

A service worker keeps the script files a kept page's HTML names, and no page
names the palette's. So both apps' `/offline`, which each worker keeps as it
installs, draws `PaletteFiles`: nothing to see, but its HTML lists those files.
Keep that line, and keep `loadPalette.ts` to its one `import()` of the dialog:
a second one gets a first file of its own, which `/offline` then doesn't name.
`pwa.spec.ts` (the export's) opens ⌘K offline and catches it.

The editor's worker compares its kept search documents with the ones pages
read. No page reads them by loading any more, so the page reads them a few
seconds in, before it sends "keep-search", signed in and under a worker only.

Saved recipes are still followed through renames on every page, so a browser
with something saved reads `/search/all`; one with nothing saved doesn't.

## Measured

The public site built from the `search-corpus` fixture, the script files a
page's HTML loads, gzipped:

| Page     | Before | After  |
| -------- | ------ | ------ |
| Home     | 384 KB | 327 KB |
| A recipe | 444 KB | 393 KB |
| Recipes  | 375 KB | 325 KB |
| Shopping | 409 KB | 352 KB |
| Search   | 402 KB | 387 KB |

And no search documents, except where a page draws from them (`/search`,
`/make`, `/suggest`, a shelf with something on it).
Opening ⌘K the first time fetches about 67 KB of script and the documents.
