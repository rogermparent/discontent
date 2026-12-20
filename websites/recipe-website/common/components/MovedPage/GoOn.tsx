"use client";

import { useEffect } from "react";

/** `MovedPage`'s scripted hop: replace, so Back skips the old address. */
export function GoOn({ href }: { href: string }) {
  useEffect(() => {
    window.location.replace(href);
  }, [href]);
  return null;
}
