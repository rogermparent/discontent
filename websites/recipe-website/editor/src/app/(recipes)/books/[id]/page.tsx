import Link from "next/link";
import { notFound } from "next/navigation";
import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import { indexReaders } from "recipe-editor/controller/books/reader";
import { bookReadings } from "recipe-editor/controller/books/readings";
import { readBook } from "recipe-editor/controller/books/store";
import {
  PageMain,
  PageSection,
} from "recipe-website-common/components/PageLayout";
import { auth, redirectToLogin } from "@/auth";
import { BookDetailsForm } from "@/books/BookDetailsForm";
import { AddLine, BookLines } from "@/books/BookLines";
import { IndexPhotos } from "@/books/IndexPhotos";
import { PasteIndex } from "@/books/PasteIndex";
import { RemoveBook } from "@/books/RemoveBook";
import { OfflineGate } from "@/pwa/OfflineGate";

export const dynamic = "force-dynamic";

export const metadata = { title: "Cookbook" };

const FOLD =
  "min-h-6 cursor-pointer font-medium underline-offset-4 hover:underline";

/** `/books/<id>`: one paper cookbook, its index and the ways to add to it. */
export default async function BookPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user?.email) {
    return redirectToLogin(`/books/${encodeURIComponent(id)}`);
  }
  const ctx = { contentDirectory: getContentDirectory() };
  const book = await readBook(ctx, id);
  if (!book) notFound();
  const readings = await bookReadings(ctx, id);
  const readers = indexReaders();
  const reads = readers.local || !!readers.claude;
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
        <section
          aria-labelledby="add-pages-heading"
          className="flex flex-col gap-4"
        >
          <h2
            id="add-pages-heading"
            className="font-display text-xl font-semibold"
          >
            Add its index
          </h2>
          <OfflineGate reason="Offline: adding to a book needs the editor.">
            <div className="flex flex-col gap-4">
              {(reads || readings.length > 0) && (
                <IndexPhotos book={id} readers={readers} readings={readings} />
              )}
              {/* With nothing here that reads a photo, pasting is the way. */}
              <details open={!reads}>
                <summary className={FOLD}>
                  {reads ? "Paste the index instead" : "Paste the index"}
                </summary>
                <div className="mt-2">
                  <PasteIndex book={id} />
                </div>
              </details>
              <details>
                <summary className={FOLD}>Add one line by hand</summary>
                <div className="mt-2">
                  <AddLine book={id} />
                </div>
              </details>
            </div>
          </OfflineGate>
        </section>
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
        <section
          aria-labelledby="book-heading"
          className="flex flex-col gap-4 border-t border-border pt-6"
        >
          <h2 id="book-heading" className="font-display text-xl font-semibold">
            The book
          </h2>
          <OfflineGate reason="Offline: changing a book needs the editor.">
            <div className="flex flex-col gap-6">
              <BookDetailsForm book={book} />
              <RemoveBook id={id} title={book.title} />
            </div>
          </OfflineGate>
        </section>
      </PageSection>
    </PageMain>
  );
}
