"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { readListHash } from "../../util/listLink";
import type { ShoppingListSummary } from "../../util/shoppingLists";
import { PageHeading } from "../PageLayout";
import {
  AddLinesToList,
  type AddToList,
  type CreateList,
} from "./AddToShopping";

/**
 * A list someone sent as a link (the public site's, say), before it goes on a
 * list here: every line ticked to start with, and a pick of which list.
 */
export function ReceiveList({
  hash,
  add,
  lists,
  createList,
}: {
  /** The link's part after the `#`. */
  hash: string;
  add: AddToList;
  lists?: ShoppingListSummary[];
  createList?: CreateList;
}) {
  const list = useMemo(() => readListHash(hash), [hash]);
  const lines = useMemo(
    () => list.sections.flatMap((section) => section.lines),
    [list],
  );
  /* By place: a list may say "salt" twice. */
  const [left, setLeft] = useState<ReadonlySet<number>>(() => new Set());
  const picked = lines.filter((_, index) => !left.has(index));
  const starts = list.sections.map((_, index) =>
    list.sections
      .slice(0, index)
      .reduce((sum, section) => sum + section.lines.length, 0),
  );

  if (lines.length === 0) {
    return (
      <>
        <PageHeading as="h1">No list here</PageHeading>
        <p className="max-w-prose text-muted-foreground">
          The link held no lines. Send it again, or paste it in the box on your{" "}
          <Link href="/shopping" className="underline underline-offset-4">
            shopping list
          </Link>
          .
        </p>
      </>
    );
  }
  return (
    <div className="flex flex-col gap-5" data-testid="receive-list">
      <div>
        <PageHeading as="h1" className="mb-1">
          Add to your shopping list
        </PageHeading>
        <p className="m-0 text-muted-foreground">
          {lines.length} {lines.length === 1 ? "line" : "lines"} from “
          {list.title || "Shopping list"}”. Untick what you don’t need.
        </p>
      </div>
      {list.missing > 0 && (
        <p
          role="alert"
          className="m-0 rounded-md border border-destructive px-3 py-2 text-sm text-destructive"
        >
          The end of the link was cut off, so lines may be missing.
        </p>
      )}
      {list.sections.map((section, at) => (
        <fieldset key={at} className="m-0 border-0 p-0">
          <legend className="mb-1 w-full border-b border-border pb-1.5 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            {section.name || "To buy"}
          </legend>
          {section.lines.map((line, index) => {
            const place = starts[at] + index;
            return (
              <label
                key={place}
                className="flex min-h-11 cursor-pointer items-center gap-3 py-1"
              >
                <input
                  type="checkbox"
                  className="size-5 shrink-0 accent-primary"
                  checked={!left.has(place)}
                  onChange={(event) => {
                    const next = new Set(left);
                    if (event.target.checked) next.delete(place);
                    else next.add(place);
                    setLeft(next);
                  }}
                />
                <span className="min-w-0 break-words">{line}</span>
              </label>
            );
          })}
        </fieldset>
      ))}
      <AddLinesToList
        items={picked}
        label={`Add ${picked.length} to the shopping list`}
        name={list.title || "Shopping list"}
        add={add}
        {...(lists ? { lists } : {})}
        {...(createList ? { createList } : {})}
        /* What went on is unticked, so a second press doesn't add it twice. */
        onAdded={() => setLeft(new Set(lines.keys()))}
      />
    </div>
  );
}
