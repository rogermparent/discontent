import type { FormEvent } from "react";
import Form from "next/form";
import Link from "next/link";
import { Button } from "@discontent/component-library/components/ui/button";
import { Input } from "@discontent/component-library/components/ui/input";
import {
  PageMain,
  PageSection,
} from "recipe-website-common/components/PageLayout";
import type { CookBook } from "recipe-website-common/util/bookIndex";
import {
  pagesText,
  searchBooks,
  type BookHit,
} from "recipe-website-common/util/bookSearch";
import { OfflineGate } from "@/pwa/OfflineGate";
import { BookDetailsForm } from "./BookDetailsForm";

/** Lines a search lists: the nearest ones, and how many more there are. */
const HITS = 50;

function Hit({ hit: { book, line } }: { hit: BookHit }) {
  return (
    <li
      className="flex flex-row flex-wrap items-baseline gap-x-3 py-2.5"
      data-testid="book-hit"
    >
      <span className="min-w-0 flex-1 basis-60 break-words">
        <b className="font-semibold">{line.text}</b>
        {line.under && (
          <span className="text-sm text-muted-foreground">
            {" "}
            under {line.under}
          </span>
        )}
      </span>
      <span className="text-sm">
        <b className="font-semibold">{pagesText(line.pages)}</b> in{" "}
        <Link href={`/books/${book.id}`} className="underline">
          {book.title}
        </Link>
      </span>
    </li>
  );
}

/**
 * `/books` as it is drawn, by its page and, with the editor out of reach, from
 * what the device keeps (`src/away/MinePages.tsx`).
 */
export function ShelfView({
  books,
  unreadable,
  query,
  onSearch,
}: {
  /** By title. */
  books: CookBook[];
  unreadable: number;
  query: string;
  /** Search here, with no page to load. */
  onSearch?: (query: string) => void;
}) {
  const anyLines = books.some(({ lines }) => lines.length > 0);
  const { hits, total } = searchBooks(books, query, HITS);
  return (
    <PageMain>
      <PageSection maxWidth="4xl" className="flex flex-col gap-8">
        <div className="flex flex-col gap-1">
          <h1 className="font-display text-3xl font-semibold tracking-[-0.025em]">
            Your cookbooks
          </h1>
          <p className="text-muted-foreground">
            Photograph the index of a paper cookbook once, and a search here
            says which book has the dish and on what page.
          </p>
        </div>
        {unreadable > 0 && (
          <p
            role="alert"
            className="rounded-md border border-warning bg-warning/10 p-3 text-sm"
          >
            {unreadable === 1 ? "One book" : `${unreadable} books`} can&apos;t
            be read just now, so {unreadable === 1 ? "it is" : "they are"}{" "}
            missing below. Look for a conflict in{" "}
            <Link href="/git" className="underline">
              Sync &amp; upkeep
            </Link>
            .
          </p>
        )}
        {anyLines && (
          <div>
            <Form
              action="/books"
              role="search"
              className="flex flex-row flex-wrap items-end gap-2"
              {...(onSearch
                ? {
                    onSubmit: (event: FormEvent<HTMLFormElement>) => {
                      event.preventDefault();
                      const q = new FormData(event.currentTarget).get("q");
                      onSearch(String(q ?? "").trim());
                    },
                  }
                : {})}
            >
              <div className="flex min-w-0 flex-1 basis-60 flex-col gap-1">
                <label htmlFor="book-search" className="text-sm font-medium">
                  Search your cookbooks
                </label>
                <Input
                  key={query}
                  id="book-search"
                  name="q"
                  type="search"
                  autoComplete="off"
                  enterKeyHint="search"
                  placeholder="braised short ribs"
                  defaultValue={query}
                />
              </div>
              <Button type="submit">Search</Button>
            </Form>
            {query && (
              <>
                <p role="status" className="mt-3 text-sm text-muted-foreground">
                  {total === 0
                    ? `None of your cookbooks lists “${query}”.`
                    : total > hits.length
                      ? `The nearest ${hits.length} of ${total} lines`
                      : `${total} line${total === 1 ? "" : "s"}`}
                </p>
                {hits.length > 0 && (
                  <>
                    <ul className="divide-y divide-border">
                      {hits.map((hit) => (
                        <Hit
                          key={`${hit.book.id}|${hit.line.under}|${hit.line.text}|${hit.line.pages}`}
                          hit={hit}
                        />
                      ))}
                    </ul>
                    <p className="mt-2 text-sm">
                      Want it here to cook from?{" "}
                      <Link
                        href="/new-recipe?start=photo"
                        className="underline"
                      >
                        Photograph the page and import it
                      </Link>
                      .
                    </p>
                  </>
                )}
              </>
            )}
          </div>
        )}
        {books.length > 0 && (
          <section
            aria-labelledby="shelf-heading"
            className="flex flex-col gap-2"
          >
            <h2
              id="shelf-heading"
              className="font-display text-xl font-semibold"
            >
              On the shelf
            </h2>
            <ul className="divide-y divide-border" data-testid="shelf">
              {books.map(({ id, title, author, lines }) => (
                <li
                  key={id}
                  className="flex flex-row flex-wrap items-baseline gap-x-3 py-2.5"
                >
                  <span className="min-w-0 flex-1 basis-60">
                    <Link
                      href={`/books/${id}`}
                      className="font-semibold underline"
                    >
                      {title}
                    </Link>
                    {author && (
                      <span className="text-sm text-muted-foreground">
                        {" "}
                        {author}
                      </span>
                    )}
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {lines.length === 0
                      ? "no index yet"
                      : `${lines.length.toLocaleString("en-US")} line${lines.length === 1 ? "" : "s"}`}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
        <section aria-labelledby="add-heading" className="flex flex-col gap-2">
          <h2 id="add-heading" className="font-display text-xl font-semibold">
            Add a cookbook
          </h2>
          <OfflineGate reason="Offline: adding a book needs the editor.">
            <BookDetailsForm />
          </OfflineGate>
        </section>
      </PageSection>
    </PageMain>
  );
}
