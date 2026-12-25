"use client";

import { useEffect } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { WayBack } from ".";

/** What Next gives an `error.tsx` and a `global-error.tsx`. */
export interface CrashProps {
  /** Anything can be thrown in a browser, not only an `Error`. */
  error: unknown;
  /** Asks the server for the page again and draws it again. */
  retry: () => void;
}

/**
 * A page's code that the server no longer has: a newer build replaced it.
 * Asking for the page again gets the same missing file; a full load gets the
 * new build.
 */
export function needsReload(error: unknown): boolean {
  return error instanceof Error && error.name === "ChunkLoadError";
}

/** The number the server's log has beside this error, when it was the server's. */
export function digestOf(error: unknown): string | undefined {
  const digest =
    typeof error === "object" && error !== null && "digest" in error
      ? error.digest
      : undefined;
  return typeof digest === "string" && digest ? digest : undefined;
}

export function ErrorNumber({ error }: { error: unknown }) {
  const digest = digestOf(error);
  return digest ? (
    <p className="font-mono text-xs">Error number {digest}</p>
  ) : null;
}

/**
 * A page that crashed (`error.tsx` in both apps). It takes the page's place
 * only: the masthead, the menus and the bottom bar are still around it.
 */
export function ErrorScreen({ error, retry }: CrashProps) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <WayBack
      title="Something went wrong here"
      testId="error-screen"
      action={
        <Button
          className="h-11 sm:self-start"
          onClick={() =>
            needsReload(error) ? window.location.reload() : retry()
          }
        >
          Try again
        </Button>
      }
    >
      <p role="alert">
        This page didn’t load. The rest of the app still works.
      </p>
      <ErrorNumber error={error} />
    </WayBack>
  );
}
