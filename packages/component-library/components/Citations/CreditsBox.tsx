"use client";

import { useEffect, useRef } from "react";
import type { Credit } from "./sources";

/**
 * Who to credit, by the names they use, in a box that is closed until the
 * reader opens it: some names aren't fit to be shown to a room.
 *
 * While it is closed the names are `display: none`, beyond what `<details>`
 * does by itself. A browser opens a closed `<details>` when its Find, or a link
 * to a phrase, matches words inside it; words that aren't displayed don't
 * match. They don't print either, and `data-nosnippet` keeps them out of what
 * Google shows of the page.
 *
 * It works without JavaScript. The script only closes it as the reader leaves,
 * since Back can bring a page back as it was.
 */
export function CreditsBox({ credits }: { credits: Credit[] }) {
  const box = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const element = box.current;
    const close = () => {
      if (element) element.open = false;
    };
    window.addEventListener("pagehide", close);
    return () => {
      window.removeEventListener("pagehide", close);
      close();
    };
  }, []);

  return (
    <details
      ref={box}
      data-nosnippet=""
      className="group/credits mt-10 rounded-md border border-border"
    >
      <summary className="min-h-11 cursor-pointer rounded-md px-3 py-2.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
        <span className="font-semibold">Credits</span>{" "}
        <span className="text-sm text-muted-foreground">
          Opens a list of names, some of which may offend.
        </span>
      </summary>
      <ul className="hidden space-y-2 px-3 pb-3 text-sm group-open/credits:block">
        {credits.map(({ name, did }, index) => (
          <li key={index} className="wrap-anywhere">
            <span className="font-medium">{name}</span>
            {did && <span className="text-muted-foreground">: {did}</span>}
          </li>
        ))}
      </ul>
    </details>
  );
}
