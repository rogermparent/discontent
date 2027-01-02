import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import { readBookShelf } from "recipe-editor/controller/books/store";
import { auth, redirectToLogin } from "@/auth";
import { ShelfView } from "@/books/ShelfView";

export const dynamic = "force-dynamic";

export const metadata = { title: "Your cookbooks" };

/**
 * `/books`: the paper cookbooks on the shelf. Search them all for a dish and
 * see which book has it and on what page, or add a book. Signed in only: an
 * index is for the person who owns the book.
 */
export default async function BooksPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  const { q } = await searchParams;
  const query = typeof q === "string" ? q.trim() : "";
  const session = await auth();
  if (!session?.user?.email) {
    return redirectToLogin(
      query ? `/books?q=${encodeURIComponent(query)}` : "/books",
    );
  }
  const { books, unreadable } = await readBookShelf({
    contentDirectory: getContentDirectory(),
  });
  return <ShelfView books={books} unreadable={unreadable} query={query} />;
}
