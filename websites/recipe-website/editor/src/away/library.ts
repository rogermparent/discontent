"use client";

import {
  parseLibrary,
  type Library,
  type LibrarySource,
} from "recipe-website-common/library/library";
import { ask } from "../pwa/offlineSession";

/*
 * 72a: the library as the worker keeps it (`public/sw-away.js`), and its
 * answer about the public site's. Only the worker is asked: a page never
 * calls the public site itself.
 */

export interface KeptLibrary {
  library: Library;
  source: LibrarySource;
  asOf: number;
}

/** The kept library, or undefined when this device has none. */
export async function readKeptLibrary(): Promise<KeptLibrary | undefined> {
  try {
    const response = await fetch("/__library__");
    if (!response.ok) return undefined;
    const library = parseLibrary(await response.json());
    if (!library) return undefined;
    const asOf = Number(response.headers.get("x-library-as-of"));
    return {
      library,
      source:
        response.headers.get("x-library-source") === "site" ? "site" : "editor",
      asOf: asOf || library.asOf,
    };
  } catch {
    return undefined;
  }
}

/** Longer than the worker's own limits: it answers "failed" by itself. */
const ASK_SITE_MS = 5 * 60_000;

/** Has the public site a newer library? "newer": it is kept, read it again. */
export async function askPublicSite(): Promise<
  "newer" | "same" | "failed" | "none"
> {
  const worker = navigator.serviceWorker?.controller;
  if (!worker) return "none";
  const answer = await ask<{ state: "newer" | "same" | "failed" | "none" }>(
    worker,
    { type: "ask-site" },
    ASK_SITE_MS,
  );
  return answer?.state ?? "failed";
}

/** The recipes whose kept page is newer than the library. */
export async function newerPages(): Promise<string[]> {
  const worker = navigator.serviceWorker?.controller;
  if (!worker) return [];
  const answer = await ask<{ slugs: string[] }>(
    worker,
    { type: "newer-pages" },
    5_000,
  );
  return answer?.slugs ?? [];
}
