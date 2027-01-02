# Your cookbooks: searching the paper ones

`/books` (signed in only) is a shelf of paper cookbooks. Each holds its own
index, as dishes and page numbers, so a search says "**page 214** in _The
Made-up Kitchen_".

## What it does

- **Add a book** by title and author, then **add its index** on the book's
  page in one of three ways:
  - **Photos**, several at once. Each is its own job (`book-index`) and its own
    commit, so the page can be closed and one bad photo stops no other. The
    page lists how each went, with Try again.
  - **Pasted text**, for words the phone's camera app copied out of a photo, or
    an e-book's index. Code reads it; no model is asked.
  - **One line by hand.**
- **Fix** a line, or take it out. Lines that may be misread are marked
  "check" and listed first: one with a word the model could not read
  (`[?]`), or with no comma before its page in a book that prints one.
- **Search** every book from `/books?q=`. All the words must be in the line or
  the heading above it, in any order, one and many alike. The dish itself comes
  before a match its heading brings in.
- Under the results, "Photograph the page and import it" opens
  `/new-recipe?start=photo`, the photo import that was already there.

Ways in: "Your cookbooks" when typed in ⌘K, and a line in the new-recipe
form's Photo mode.

## Who reads a photo, and what it costs

Free is the default, always: the local vision model (`RECIPE_LLM_VISION_MODEL`)
reads a photo unless a person picks Claude for it. There is **no Auto here**, on
purpose. Auto may turn to Claude when the GPU is busy, and a shelf is a hundred
pages. Beside the transcription lane, or with the GPU full, the local read is
refused as any local call is, the photo says why, and Try again reads it later.
Claude's option states an estimated price a photo, and a photo the free reader
read badly has "Read with Claude (paid)" beside it.

An editor with only the Claude API (the mirror) has no free reader: nothing is
picked there until a person picks Claude.

## Reading an index page

`common/util/bookIndex.ts`, pure code over the text:

- An entry is words and a page list at the end of the line. A line with no page
  is a heading for what is indented under it.
- Where the text has lost its indents, a line in lower case goes under the
  capitalised one above it.
- Cross-references ("See also"), letter headings, the running head and the
  page's own number are dropped.
- An entry printed over two lines is joined only where the break shows. Where
  it can't be told from a heading, its start is kept in `under`, and a search
  still finds it.
- **A page that is not an index is refused whole**: more lines without a page
  than with one. Nothing of a recipe's page is kept.

## Where it is kept

`<content>/books/<ulid>.json`: `{ "title", "author", "lines": [{ "text",
"under", "pages", "check" }] }`, one line of the index to a line of the file.

- **Lines only.** No photo and no page's text is in the content repo. The photos,
  and the text of those that read as an index, are in this machine's job store
  (`photos/`), and go when their job is pruned.
- **Not a content type**, like the cooked log: no index, no `indexVersion`, no
  reindex. `books` is one of `UNINDEXED_DIRECTORIES`.
- **Never public.** The export has no reader, and `library.ts` does not name it;
  `test/exportInventoryGuard.test.ts` fails if one appears.
- Two machines adding to the same book at once can conflict in git. The shelf
  then says a book can't be read and points to Sync & upkeep.

**Away from the editor** the shelf and each book open and are searched as at home,
to read only ([private-pages-away.md](private-pages-away.md)).

## Code

- `common/util/bookIndex.ts`, `common/util/bookSearch.ts`: reading and search.
- `editor/controller/books/`: the store, the photo's job, who can read here.
- `editor/controller/actions/books.ts`, `editor/src/books/`: the page.

## Not done

- **"In your cookbooks" on `/search`.** `searchBooks` is ready for it. It waits
  for the open change to that page's bands.
- How well a real index photo reads is not measured. The local model gets a
  photo at 1024 px (`OLLAMA_PHOTO_LIMITS`), which is small for a three-column
  page: hence "one column to a photo".
- The import does not fill in "from page 214 of …" as the recipe's source.
- No CLI, HTTP or MCP seat reads the shelf.
