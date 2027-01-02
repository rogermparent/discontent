import type { ReactNode } from "react";
import Link from "next/link";
import {
  PageMain,
  PageSection,
} from "recipe-website-common/components/PageLayout";
import type { CookBook } from "recipe-website-common/util/bookIndex";
import { BookLines } from "./BookLines";

/**
 * A book's page: its name and its index, with the ways to add to it above and
 * to change it below. With the editor out of reach it has neither.
 */
export function BookView({
  book,
  adding,
  changing,
}: {
  book: CookBook;
  adding?: ReactNode;
  changing?: ReactNode;
}) {
  const count = book.lines.length;
  return (
    <PageMain>
      <PageSection maxWidth="4xl" className="flex flex-col gap-8">
        <div className="flex flex-col gap-1">
          <Link
            href="/books"
            className="text-sm text-muted-foreground underline"
          >
            Your cookbooks
          </Link>
          <h1 className="font-display text-3xl font-semibold tracking-[-0.025em] break-words">
            {book.title}
          </h1>
          <p className="text-muted-foreground">
            {[
              book.author,
              count === 0
                ? "no index yet"
                : `${count.toLocaleString("en-US")} index line${count === 1 ? "" : "s"}`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        {adding}
        {count > 0 && (
          <section
            aria-labelledby="lines-heading"
            className="flex flex-col gap-2"
          >
            <h2
              id="lines-heading"
              className="font-display text-xl font-semibold"
            >
              Index
            </h2>
            <BookLines book={book} />
          </section>
        )}
        {changing}
      </PageSection>
    </PageMain>
  );
}
