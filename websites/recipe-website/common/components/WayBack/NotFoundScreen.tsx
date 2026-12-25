"use client";

import { useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { WayBack } from ".";
import { missingAt } from "./missing";

const never = () => () => {};

/**
 * An address with nothing at it (`not-found.tsx` in both apps). It names what
 * was looked for, and starts the search with the address's own words.
 *
 * `oneFile`: the public site has one `404.html` for every missing address, so
 * the file can't say which it was. It says "page" until the browser, which
 * knows, has taken over.
 */
export function NotFoundScreen({ oneFile = false }: { oneFile?: boolean }) {
  const pathname = usePathname();
  const known = useSyncExternalStore(
    never,
    () => true,
    () => !oneFile,
  );
  const { what, search } = missingAt(known ? pathname : null);
  return (
    <WayBack
      title={`We can’t find that ${what}`}
      search={search}
      testId="not-found-screen"
    >
      <p>
        It may have been deleted, or the link may have a mistake in it. Try a
        search for it.
      </p>
    </WayBack>
  );
}
