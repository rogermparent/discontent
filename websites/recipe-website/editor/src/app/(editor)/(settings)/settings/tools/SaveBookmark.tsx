"use client";

import { useEffect, useRef, useState } from "react";
import { Bookmark } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { bookmarkAddress } from "@/clip/bookmark";

/**
 * The "Save recipe" bookmark, to drag to the bookmarks bar or copy. It opens
 * the editor at the address this page is on, so it is made in the browser.
 */
export function SaveBookmark() {
  const link = useRef<HTMLAnchorElement>(null);
  const [said, setSaid] = useState("");
  const [address, setAddress] = useState<string>();

  /* React refuses a `javascript:` address in JSX, so it is set by hand. */
  useEffect(() => {
    const made = bookmarkAddress(window.location.origin);
    link.current?.setAttribute("href", made);
  }, []);

  const copy = async () => {
    const made = bookmarkAddress(window.location.origin);
    try {
      await navigator.clipboard.writeText(made);
      setSaid("Copied. Paste it as the address of a new bookmark.");
    } catch {
      /* Plain http has no clipboard: shown, to copy by hand. */
      setAddress(made);
      setSaid("Copy the text below as the address of a new bookmark.");
    }
  };

  return (
    <div className="flex flex-col gap-3 text-sm" id="save-recipe-bookmark">
      <div className="flex flex-wrap items-center gap-3">
        <a
          ref={link}
          href="#save-recipe-bookmark"
          draggable
          onClick={(event) => {
            event.preventDefault();
            setSaid(
              "Drag it to your bookmarks bar, then press it on a recipe's page.",
            );
          }}
          className="inline-flex h-9 cursor-grab items-center gap-2 rounded-md border border-input bg-background px-3 font-medium shadow-xs hover:bg-accent"
        >
          <Bookmark aria-hidden className="size-4" />
          Save recipe
        </a>
        <Button type="button" variant="outline" onClick={copy}>
          Copy its address
        </Button>
      </div>
      <p role="status" className="text-muted-foreground empty:hidden">
        {said}
      </p>
      {address ? (
        <textarea
          readOnly
          aria-label="The bookmark's address"
          className="h-24 w-full rounded-md border border-input bg-background p-2 font-mono text-xs"
          value={address}
          onFocus={(event) => event.currentTarget.select()}
        />
      ) : null}
      <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
        <li>
          On a computer, drag <b>Save recipe</b> to your bookmarks bar. Anywhere
          else, copy its address into a new bookmark.
        </li>
        <li>Open a recipe you can read, signed in or not, and press it.</li>
        <li>
          The new-recipe form opens, filled in. Nothing is saved until you do.
        </li>
      </ol>
    </div>
  );
}
