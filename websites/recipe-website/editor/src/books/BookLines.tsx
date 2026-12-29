"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { Input } from "@discontent/component-library/components/ui/input";
import { Label } from "@discontent/component-library/components/ui/label";
import {
  addBookLineAction,
  changeBookLineAction,
  type BookLineFields,
} from "recipe-editor/controller/actions/books";
import {
  BOOK_LINE_MAX,
  BOOK_PAGES_MAX,
  bookLineKey,
  type BookLine,
  type CookBook,
} from "recipe-website-common/util/bookIndex";
import { pagesText, searchBooks } from "recipe-website-common/util/bookSearch";
import { useOffline } from "@/pwa/offlineState";
import { useBookWrite } from "./useBookWrite";
import { WriteNote } from "./WriteNote";

/** Lines drawn at once: a long index is searched, not scrolled. */
const SHOWN = 100;

const BLANK: BookLineFields = { text: "", under: "", pages: "" };

/** One line's three fields. */
function LineFields({
  fields,
  onChange,
}: {
  fields: BookLineFields;
  onChange: (fields: BookLineFields) => void;
}) {
  const id = useId();
  const field = (
    name: keyof BookLineFields,
    label: string,
    max: number,
    className: string,
  ) => (
    <div className={`flex flex-col gap-1 ${className}`}>
      <Label htmlFor={`${id}-${name}`}>{label}</Label>
      <Input
        id={`${id}-${name}`}
        autoComplete="off"
        required={name !== "under"}
        maxLength={max}
        value={fields[name]}
        onChange={(event) =>
          onChange({ ...fields, [name]: event.target.value })
        }
      />
    </div>
  );
  return (
    <div className="flex flex-row flex-wrap gap-3">
      {field("text", "Dish", BOOK_LINE_MAX, "min-w-0 flex-1 basis-52")}
      {field(
        "under",
        "Under (optional)",
        BOOK_LINE_MAX,
        "min-w-0 flex-1 basis-40",
      )}
      {field("pages", "Page", BOOK_PAGES_MAX, "w-28")}
    </div>
  );
}

function LineRow({ book, line }: { book: string; line: BookLine }) {
  const offline = useOffline();
  const [editing, setEditing] = useState(false);
  const [fields, setFields] = useState(BLANK);
  const { busy, error, run } = useBookWrite();
  const edit = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  useEffect(() => {
    if (wasEditing.current && !editing) edit.current?.focus();
    wasEditing.current = editing;
  }, [editing]);
  const key = bookLineKey(line);
  const save = (next: BookLineFields | null) =>
    void run(() => changeBookLineAction(book, key, next)).then((answer) => {
      if (answer) setEditing(false);
    });

  if (editing) {
    return (
      <li className="py-3">
        <form
          aria-label={`Fix ${line.text}`}
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            save(fields);
          }}
        >
          <LineFields fields={fields} onChange={setFields} />
          <div className="flex flex-row flex-wrap items-center gap-2">
            <Button type="submit" size="sm" disabled={busy}>
              {busy ? "Saving…" : "Save"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => setEditing(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              variant="destructive"
              className="ml-auto"
              disabled={busy}
              onClick={() => save(null)}
            >
              Remove
            </Button>
          </div>
          <WriteNote error={error} />
        </form>
      </li>
    );
  }
  return (
    <li
      className="flex flex-row items-baseline gap-3 py-1.5"
      data-testid="book-line"
    >
      <span className="min-w-0 flex-1 break-words">
        {line.text}
        {line.under && (
          <span className="text-sm text-muted-foreground">
            {" "}
            under {line.under}
          </span>
        )}
        {line.check && (
          <span className="ml-2 rounded border border-warning px-1.5 text-xs text-warning">
            check
          </span>
        )}
      </span>
      <span className="shrink-0 text-sm tabular-nums">
        {pagesText(line.pages)}
      </span>
      {!offline && (
        <Button
          ref={edit}
          type="button"
          size="sm"
          variant="ghost"
          aria-label={`Fix ${line.text}, ${pagesText(line.pages)}`}
          onClick={() => {
            setFields({
              text: line.text,
              under: line.under ?? "",
              pages: line.pages,
            });
            setEditing(true);
          }}
        >
          Fix
        </Button>
      )}
    </li>
  );
}

/** Add one line by hand: a page the photo cut off. */
export function AddLine({ book }: { book: string }) {
  const [fields, setFields] = useState(BLANK);
  const { busy, error, said, run } = useBookWrite();
  return (
    <form
      aria-label="Add a line"
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        void run(() => addBookLineAction(book, fields)).then((answer) => {
          if (answer) setFields(BLANK);
        });
      }}
    >
      <LineFields fields={fields} onChange={setFields} />
      <div className="flex flex-row flex-wrap items-center gap-3">
        <Button type="submit" size="sm" variant="outline" disabled={busy}>
          {busy ? "Adding…" : "Add the line"}
        </Button>
        <WriteNote error={error} said={said} />
      </div>
    </form>
  );
}

/** A book's lines, the doubtful ones first, with a filter over them all. */
export function BookLines({ book }: { book: CookBook }) {
  const id = useId();
  const [filter, setFilter] = useState("");
  const [all, setAll] = useState(false);
  const found = useMemo(
    () =>
      filter.trim()
        ? searchBooks([book], filter, book.lines.length).hits.map(
            ({ line }) => line,
          )
        : [...book.lines].sort((a, b) => Number(!!b.check) - Number(!!a.check)),
    [book, filter],
  );
  const shown = all ? found : found.slice(0, SHOWN);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex max-w-sm flex-col gap-1">
        <Label htmlFor={`${id}-filter`}>Find a line in this book</Label>
        <Input
          id={`${id}-filter`}
          type="search"
          autoComplete="off"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        />
      </div>
      <p role="status" className="text-sm text-muted-foreground">
        {filter.trim()
          ? `${found.length} of ${book.lines.length} lines`
          : undefined}
      </p>
      <ul className="divide-y divide-border">
        {shown.map((line) => (
          <LineRow key={bookLineKey(line)} book={book.id} line={line} />
        ))}
      </ul>
      {shown.length < found.length && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="self-start"
          onClick={() => setAll(true)}
        >
          Show all {found.length} lines
        </Button>
      )}
    </div>
  );
}
