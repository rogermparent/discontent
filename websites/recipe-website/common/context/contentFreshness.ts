import type { QueryClient } from "@tanstack/react-query";
import { getQueryClient } from "./QueryClientContext";

/*
 * 67r: the browser's copy of the content follows the content.
 *
 * `SearchContext` keeps `/search/all` (~476 KB), `/search/groups`,
 * `/search/terms` and `/search/ingredients` for the tab's whole life
 * (`staleTime: Infinity`), in a QueryClient that client navigation never
 * drops — so a tab that had loaded search, ⌘K or Make never saw a recipe
 * added after it (a curator import, the form, a Pi sync) until a full
 * reload, and the installed app may not reload for days. Refetching on a
 * short timer would move half a megabyte a minute for nothing; instead the
 * editor serves a tiny stamp (`GET /search/version`) that moves on every
 * index write, and the documents are fetched again only when it moved.
 */

/**
 * Every query that holds content: the four `/search/*` documents and the
 * term descriptions `/search`'s term card reads. The in-memory search index
 * (`search-index-build`) is keyed on the corpus queries' `dataUpdatedAt`,
 * so it rebuilds by itself once they land.
 */
export const CONTENT_QUERY_KEYS: readonly (readonly string[])[] = [
  ["recipes"],
  ["groups"],
  ["terms"],
  ["recipe-ingredients"],
  ["term-descriptions"],
];

/** At most one unforced check per this long (focus, route changes). */
export const CONTENT_CHECK_THROTTLE_MS = 30_000;

/**
 * Mark every content query stale and refetch the ones on screen in the
 * background. TanStack keeps each query's data while it refetches, so the
 * results stay put (no empty flash) and change in place when the new
 * documents land; one nothing shows refetches when it is next used.
 */
export function invalidateContentQueries(client: QueryClient): void {
  for (const queryKey of CONTENT_QUERY_KEYS) {
    void client.invalidateQueries({ queryKey: [...queryKey] });
  }
}

export interface ContentFreshnessDeps {
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  /** Fetch the content again (`invalidateContentQueries`). */
  invalidate: () => void;
  now: () => number;
  throttleMs?: number;
}

/**
 * The stamp, as this tab last read it, and when to read it again — the
 * logic of `ContentFreshnessSync`, kept free of React so its throttle and
 * its no-op cases are testable on their own.
 */
export class ContentFreshness {
  readonly #deps: ContentFreshnessDeps;
  #url: string | undefined;
  /** The stamp the documents on screen are at least as new as. */
  #stamp: string | undefined;
  #lastCheck = Number.NEGATIVE_INFINITY;
  /** The endpoint answered 404 or not as one: stop asking. */
  #gone = false;
  /** A form was submitted: the next route change checks, throttle or not. */
  #wrote = false;
  /** Reads run one after another, so a forced one sees what came before. */
  #queue: Promise<void> = Promise.resolve();

  constructor(deps: ContentFreshnessDeps) {
    this.#deps = deps;
  }

  /**
   * Where the stamp lives. `undefined` — the static export, whose corpus is
   * baked in and updated by its service worker — makes every check a no-op.
   */
  configure(url: string | undefined): void {
    if (url === this.#url) return;
    this.#url = url;
    this.#stamp = undefined;
    this.#gone = false;
    this.#lastCheck = Number.NEGATIVE_INFINITY;
  }

  /** There is an endpoint to ask, and it has not said it isn't one. */
  get enabled(): boolean {
    return this.#url !== undefined && !this.#gone;
  }

  /**
   * Read the stamp and fetch the content again when it moved since the last
   * read. Unforced reads (focus, a route change) are throttled; the first
   * read only records the stamp.
   */
  check({ force = false }: { force?: boolean } = {}): Promise<void> {
    if (!this.enabled) return Promise.resolve();
    const now = this.#deps.now();
    const throttle = this.#deps.throttleMs ?? CONTENT_CHECK_THROTTLE_MS;
    if (!force && now - this.#lastCheck < throttle) return Promise.resolve();
    this.#lastCheck = now;
    return this.#enqueue(false);
  }

  /**
   * This tab just wrote (a curator Import or Save, an import job it watched
   * end): read the stamp now and fetch the content again if it moved. With
   * no endpoint, or no stamp to compare with, it fetches again regardless —
   * a write is the one time a spare fetch is the safe side.
   */
  refresh(): Promise<void> {
    if (!this.enabled) {
      this.#deps.invalidate();
      return Promise.resolve();
    }
    this.#lastCheck = this.#deps.now();
    return this.#enqueue(true);
  }

  /** A form was submitted: whatever it wrote lands before the redirect. */
  markWritten(): void {
    this.#wrote = true;
  }

  /** A client route change: a throttled check, unless a form was sent. */
  routeChanged(): Promise<void> {
    const force = this.#wrote;
    this.#wrote = false;
    return this.check({ force });
  }

  #enqueue(fromWrite: boolean): Promise<void> {
    const run = this.#queue.then(() => this.#read(fromWrite));
    this.#queue = run.catch(() => {});
    return run;
  }

  async #read(fromWrite: boolean): Promise<void> {
    const url = this.#url;
    if (url === undefined || this.#gone) {
      if (fromWrite) this.#deps.invalidate();
      return;
    }
    let version: string | undefined;
    try {
      const response = await this.#deps.fetch(url, { cache: "no-store" });
      if (response.status === 404) {
        this.#gone = true;
      } else if (response.ok) {
        const body = (await response.json().catch(() => undefined)) as
          { version?: unknown } | undefined;
        if (typeof body?.version === "string") version = body.version;
        else this.#gone = true;
      }
    } catch {
      /* Offline, or the editor restarting: ask again next time. */
    }
    if (version === undefined) {
      if (fromWrite) this.#deps.invalidate();
      return;
    }
    const before = this.#stamp;
    this.#stamp = version;
    if (before === undefined ? fromWrite : before !== version) {
      this.#deps.invalidate();
    }
  }
}

/** This tab's one instance, on the app's one QueryClient. */
export const contentFreshness = new ContentFreshness({
  fetch: (url, init) => fetch(url, init),
  invalidate: () => invalidateContentQueries(getQueryClient()),
  now: () => Date.now(),
});

/**
 * This tab wrote content (67r): fetch the search documents again if the
 * write moved them, at once, so ⌘K, `/search` and Make find what was just
 * written without waiting for focus or a route change. The one call every
 * same-tab write path makes, never `invalidateQueries` of its own.
 */
export function refreshContent(): Promise<void> {
  return contentFreshness.refresh();
}
