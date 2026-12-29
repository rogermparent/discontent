"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@discontent/component-library/components/ui/button";
import { Input } from "@discontent/component-library/components/ui/input";
import { Label } from "@discontent/component-library/components/ui/label";
import {
  addBookAction,
  renameBookAction,
} from "recipe-editor/controller/actions/books";
import {
  BOOK_TITLE_MAX,
  type CookBook,
} from "recipe-website-common/util/bookIndex";
import { useBookWrite } from "./useBookWrite";
import { WriteNote } from "./WriteNote";

/** A book's title and author: a new book's, or `book`'s to change. */
export function BookDetailsForm({
  book,
}: {
  book?: Pick<CookBook, "id" | "title" | "author">;
}) {
  const id = useId();
  const router = useRouter();
  const [title, setTitle] = useState(book?.title ?? "");
  const [author, setAuthor] = useState(book?.author ?? "");
  const { busy, error, said, run } = useBookWrite();
  return (
    <form
      aria-label={book ? "Title and author" : "Add a cookbook"}
      className="flex max-w-xl flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        void run(() =>
          book
            ? renameBookAction(book.id, { title, author })
            : addBookAction({ title, author }),
        ).then((answer) => {
          if (answer?.id) router.push(`/books/${answer.id}`);
        });
      }}
    >
      <div className="flex flex-col gap-1">
        <Label htmlFor={`${id}-title`}>Title</Label>
        <Input
          id={`${id}-title`}
          required
          autoComplete="off"
          maxLength={BOOK_TITLE_MAX}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor={`${id}-author`}>Author (optional)</Label>
        <Input
          id={`${id}-author`}
          autoComplete="off"
          maxLength={BOOK_TITLE_MAX}
          value={author}
          onChange={(event) => setAuthor(event.target.value)}
        />
      </div>
      <div className="flex flex-row flex-wrap items-center gap-3">
        <Button type="submit" size="sm" disabled={busy}>
          {busy ? "Saving…" : book ? "Save" : "Add book"}
        </Button>
        <WriteNote error={error} said={said} />
      </div>
    </form>
  );
}
