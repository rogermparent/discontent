/**
 * The cookbook shelf: one committed JSON file per paper cookbook,
 * `<content>/books/<ulid>.json` = `{title, author?, lines}`, where a line is
 * a dish and its page as the book's own index prints them.
 *
 * **Not a content type**, like the cooked log beside it
 * (`curation/cooked.ts`): no config, no index, no rebuild, and nothing the
 * static export can reach (`test/exportInventoryGuard.test.ts`). A book's
 * index is for the person who owns the book, so only signed-in pages read
 * it. `books/` is one of `UNINDEXED_DIRECTORIES`: a synced book costs no
 * reindex.
 *
 * **Lines only.** No photo and no text of a page is kept here, and
 * `parseIndexText` keeps nothing of a page that is not an index.
 *
 * Every write is one write-lock scope and one commit, on the file as it is
 * then: two photos read at once both land, and `git_revert` can undo either.
 */
import { readdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { writeFileAtomic } from "@discontent/cms/fs/atomicWrite";
import {
  assertNoMergeInProgress,
  commitContentChanges,
} from "@discontent/cms/git/commit";
import { withWriteLock } from "@discontent/cms/git/writeLock";
import { ulid } from "@discontent/cms/util/ulid";
import {
  BOOK_LINES_MAX,
  BOOK_LINE_MAX,
  BOOK_PAGES_MAX,
  BOOK_TITLE_MAX,
  bookLineKey,
  isPageList,
  mergeBookLines,
  sortBookLines,
  tidyPages,
  type BookLine,
  type CookBook,
} from "recipe-website-common/util/bookIndex";
import { fold } from "recipe-website-common/util/fold";
import type { CurationContext } from "../curation/context";
import { NotFoundError, ValidationError } from "../curation/errors";
import { parseInput } from "../curation/schema";

/** Relative to the content directory. */
export const BOOKS_DIRECTORY = "books";

const BOOK_ID = /^[0-9a-hjkmnp-tv-z]{26}$/;
const BOOK_FILE = /^([0-9a-hjkmnp-tv-z]{26})\.json$/;

const oneLine = (max: number, what: string) =>
  z
    .string()
    .transform((text) => text.replace(/\s+/g, " ").trim())
    .refine(
      (text) => text.length <= max,
      `${what} is at most ${max} characters`,
    );

const BookDetailsSchema = z.strictObject({
  title: oneLine(BOOK_TITLE_MAX, "A title").refine(
    (title) => title.length > 0,
    "Give the book its title",
  ),
  author: oneLine(BOOK_TITLE_MAX, "An author").optional(),
});

const BookLineSchema = z
  .strictObject({
    text: oneLine(BOOK_LINE_MAX, "A dish").refine(
      (text) => /\p{L}/u.test(text),
      "Say what the dish is",
    ),
    under: oneLine(BOOK_LINE_MAX, "A heading").optional(),
    pages: z
      .string()
      .max(BOOK_PAGES_MAX)
      .transform(tidyPages)
      .refine(isPageList, "A page is a number, like 214 or 98, 101"),
  })
  .transform(({ text, under, pages }): BookLine => ({
    text,
    ...(under ? { under } : {}),
    pages,
  }));

/** What a file holds, read strictly: anything else is no book. */
const StoredBookSchema = z.object({
  title: z.string().min(1),
  author: z.string().optional(),
  lines: z.array(
    z.object({
      text: z.string().min(1),
      under: z.string().optional(),
      pages: z.string().min(1),
      check: z.literal(true).optional(),
    }),
  ),
});

type Reads = Pick<CurationContext, "contentDirectory">;

function bookFile(id: string): string {
  return path.join(BOOKS_DIRECTORY, `${id}.json`);
}

/** One line of the index to a line of the file: a fix is a one-line diff. */
function serialize({ title, author, lines }: Omit<CookBook, "id">): string {
  const rows = lines.map(({ text, under, pages, check }) =>
    JSON.stringify({
      text,
      ...(under ? { under } : {}),
      pages,
      ...(check ? { check } : {}),
    }),
  );
  return [
    "{",
    `  "title": ${JSON.stringify(title)},`,
    ...(author ? [`  "author": ${JSON.stringify(author)},`] : []),
    rows.length > 0
      ? `  "lines": [\n    ${rows.join(",\n    ")}\n  ]`
      : `  "lines": []`,
    "}\n",
  ].join("\n");
}

function isMissing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === "ENOENT";
}

/** One book; `undefined` when gone, `null` when its file can't be read as one. */
async function readFileAsBook(
  { contentDirectory }: Reads,
  id: string,
): Promise<CookBook | null | undefined> {
  try {
    const parsed = StoredBookSchema.safeParse(
      JSON.parse(
        await readFile(
          /*turbopackIgnore: true*/ path.join(contentDirectory, bookFile(id)),
          "utf8",
        ),
      ),
    );
    return parsed.success ? { id, ...parsed.data } : null;
  } catch (error) {
    if (isMissing(error)) return undefined;
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

/** The shelf. */
export interface Shelf {
  /** By title. */
  books: CookBook[];
  /** Files that are no book just now (a merge's conflict marks), to be said. */
  unreadable: number;
}

/** Every book, by title. Empty before the first one. */
export async function readBookShelf(ctx: Reads): Promise<Shelf> {
  let names: string[];
  try {
    names = await readdir(
      /*turbopackIgnore: true*/ path.join(
        ctx.contentDirectory,
        BOOKS_DIRECTORY,
      ),
    );
  } catch (error) {
    if (isMissing(error)) return { books: [], unreadable: 0 };
    throw error;
  }
  const read = await Promise.all(
    names
      .flatMap((name) => BOOK_FILE.exec(name)?.[1] ?? [])
      .map((id) => readFileAsBook(ctx, id)),
  );
  const collator = new Intl.Collator("en", { sensitivity: "base" });
  return {
    books: read
      .filter((book): book is CookBook => !!book)
      .sort((a, b) => collator.compare(a.title, b.title)),
    unreadable: read.filter((book) => book === null).length,
  };
}

/** One book, or undefined. */
export async function readBook(
  ctx: Reads,
  id: string,
): Promise<CookBook | undefined> {
  return BOOK_ID.test(id)
    ? ((await readFileAsBook(ctx, id)) ?? undefined)
    : undefined;
}

/**
 * Write a book's file (`null` deletes it) and commit it. A commit that fails
 * puts the file back as it was, so nothing is left uncommitted.
 */
async function commitBook(
  ctx: CurationContext,
  id: string,
  before: string | null,
  after: string | null,
  message: string,
): Promise<void> {
  const relative = bookFile(id);
  const file = path.join(ctx.contentDirectory, relative);
  const put = (bytes: string | null) =>
    bytes === null ? rm(file, { force: true }) : writeFileAtomic(file, bytes);
  await put(after);
  try {
    await commitContentChanges(
      message,
      ctx.author,
      [relative],
      ctx.contentDirectory,
    );
  } catch (error) {
    await put(before);
    throw error;
  }
}

function sameBook(
  a: Pick<CookBook, "title" | "author">,
  b: Pick<CookBook, "title" | "author">,
): boolean {
  const name = ({ title, author = "" }: Pick<CookBook, "title" | "author">) =>
    `${fold(title)}|${fold(author)}`;
  return name(a) === name(b);
}

async function assertNotOnShelf(
  ctx: Reads,
  details: Pick<CookBook, "title" | "author">,
  but?: string,
): Promise<void> {
  const { books } = await readBookShelf(ctx);
  if (books.some((book) => book.id !== but && sameBook(book, details))) {
    throw new ValidationError(`"${details.title}" is already on your shelf.`);
  }
}

/** Put a book on the shelf, with no lines yet. */
export async function addBook(
  ctx: CurationContext,
  raw: unknown,
): Promise<CookBook> {
  const { title, author } = parseInput(BookDetailsSchema, raw);
  return withWriteLock(ctx.contentDirectory, "books: add", async () => {
    await assertNoMergeInProgress(ctx.contentDirectory);
    const book: CookBook = {
      id: ulid().toLowerCase(),
      title,
      ...(author ? { author } : {}),
      lines: [],
    };
    await assertNotOnShelf(ctx, book);
    await commitBook(
      ctx,
      book.id,
      null,
      serialize(book),
      `Add cookbook: ${title}`,
    );
    return book;
  });
}

/**
 * Change one book as it is now, under the lock. `change` answers the book
 * it should be, and the commit's subject; no commit when nothing moved.
 */
async function changeBook<T>(
  ctx: CurationContext,
  id: string,
  change: (book: CookBook) => Promise<{
    next: CookBook | null;
    message: string;
    answer: T;
  }>,
): Promise<T> {
  return withWriteLock(ctx.contentDirectory, "books: change", async () => {
    await assertNoMergeInProgress(ctx.contentDirectory);
    const book = await readBook(ctx, id);
    if (!book) throw new NotFoundError("That book is gone from the shelf.");
    const { next, message, answer } = await change(book);
    const before = serialize(book);
    const after = next && serialize(next);
    if (before !== after) await commitBook(ctx, id, before, after, message);
    return answer;
  });
}

/** Change a book's title or author. */
export async function renameBook(
  ctx: CurationContext,
  id: string,
  raw: unknown,
): Promise<void> {
  const { title, author } = parseInput(BookDetailsSchema, raw);
  await changeBook(ctx, id, async (book) => {
    const next: CookBook = {
      id,
      title,
      ...(author ? { author } : {}),
      lines: book.lines,
    };
    await assertNotOnShelf(ctx, next, id);
    return { next, message: `Rename cookbook: ${title}`, answer: undefined };
  });
}

/** Take a book off the shelf; git keeps it. */
export async function removeBook(
  ctx: CurationContext,
  id: string,
): Promise<void> {
  await changeBook(ctx, id, async ({ title }) => ({
    next: null,
    message: `Remove cookbook: ${title}`,
    answer: undefined,
  }));
}

function countLines(count: number): string {
  return `${count} index line${count === 1 ? "" : "s"}`;
}

/** Add what a page read as; lines the book has already are left alone. */
export async function addBookLines(
  ctx: CurationContext,
  id: string,
  lines: readonly BookLine[],
): Promise<{ added: number; total: number }> {
  return changeBook(ctx, id, async (book) => {
    const merged = mergeBookLines(book.lines, lines);
    if (merged.lines.length > BOOK_LINES_MAX) {
      throw new ValidationError(
        `A book holds at most ${BOOK_LINES_MAX.toLocaleString("en-US")} lines.`,
      );
    }
    return {
      /* Nothing new is no change, whatever order the file is in. */
      next: merged.added > 0 ? { ...book, lines: merged.lines } : book,
      message: `Add ${countLines(merged.added)}: ${book.title}`,
      answer: { added: merged.added, total: merged.lines.length },
    };
  });
}

/** Add one line by hand. */
export async function addBookLine(
  ctx: CurationContext,
  id: string,
  raw: unknown,
): Promise<{ added: number; total: number }> {
  return addBookLines(ctx, id, [parseInput(BookLineSchema, raw)]);
}

/**
 * Replace one line (`null` takes it out), named by what it says
 * (`bookLineKey`), so a page left open while a photo was read still changes
 * the line a person saw. A line looked at is no longer marked `check`.
 */
export async function changeBookLine(
  ctx: CurationContext,
  id: string,
  key: string,
  raw: unknown,
): Promise<void> {
  const line = raw === null ? null : parseInput(BookLineSchema, raw);
  await changeBook(ctx, id, async (book) => {
    const rest = book.lines.filter((each) => bookLineKey(each) !== key);
    if (rest.length === book.lines.length) {
      throw new NotFoundError("That line has changed since. Reload the page.");
    }
    const others = line
      ? rest.filter((each) => bookLineKey(each) !== bookLineKey(line))
      : rest;
    return {
      next: {
        ...book,
        lines: line ? sortBookLines([...others, line]) : others,
      },
      message: `${line ? "Fix" : "Remove"} an index line: ${book.title}`,
      answer: undefined,
    };
  });
}
