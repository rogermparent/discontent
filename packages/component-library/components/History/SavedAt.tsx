"use client";

import { useSyncExternalStore } from "react";

const never = () => () => {};

/** When a version was saved: UTC from the server, then the reader's zone. */
export function SavedAt({ at }: { at: number }) {
  const local = useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
  const date = new Date(at);
  return (
    <time dateTime={date.toISOString()}>
      {local
        ? date.toLocaleString(undefined, {
            dateStyle: "medium",
            timeStyle: "short",
          })
        : `${date.toLocaleString("en-US", {
            dateStyle: "medium",
            timeStyle: "short",
            timeZone: "UTC",
          })} UTC`}
    </time>
  );
}
