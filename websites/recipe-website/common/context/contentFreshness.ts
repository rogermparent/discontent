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
 * short timer would move half a megabyte a minute for nothing.
 *
 * Instead the editor stamps each content type (`recipes:…,groups:…,
 * tag-terms:…`): every `/search/*` document carries the stamps it was read
 * at (`x-content-version`, taken before the read), and `GET /search/version`
 * answers the stamps now. A document is fetched again only when a type it is
 * read from moved since — so a group write refetches the groups and terms,
 * never the recipe corpus (22f/31b's split, kept).
 */

/** The header each editor `/search/*` document carries its stamps in. */
export const CONTENT_VERSION_HEADER = "x-content-version";

/**
 * Every query that holds content, by its key, with the content types its
 * document is read from. `/search/groups` borrows its members' pictures and
 * `/search/terms` counts recipes and groups, hence their extra types. The
 * in-memory search index (`search-index-build`) is keyed on the corpus
 * queries' `dataUpdatedAt`, so it rebuilds by itself once they land.
 */
export const CONTENT_QUERIES: Readonly<Record<string, readonly string[]>> = {
  recipes: ["recipes"],
  "recipe-ingredients": ["recipes"],
  groups: ["recipes", "groups"],
  terms: ["recipes", "groups", "tag-terms"],
  "term-descriptions": ["tag-terms"],
};

export const CONTENT_QUERY_NAMES = Object.keys(CONTENT_QUERIES);

/** At most one unforced check per this long (focus, route changes). */
export const CONTENT_CHECK_THROTTLE_MS = 30_000;

/** `recipes:abc,groups:def` → `{recipes: "abc", groups: "def"}`; `{}` for none. */
export function parseContentStamps(
  value: string | null | undefined,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (value ?? "").split(",")) {
    const at = part.lastIndexOf(":");
    if (at <= 0 || at === part.length - 1) continue;
    out[part.slice(0, at).trim()] = part.slice(at + 1).trim();
  }
  return out;
}

/**
 * Mark the named content queries stale and refetch the ones on screen in
 * the background. TanStack keeps each query's data while it refetches, so
 * the results stay put (no empty flash) and change in place when the new
 * documents land; one nothing shows refetches when it is next used.
 */
export function invalidateContentQueries(
  client: QueryClient,
  names: readonly string[] = CONTENT_QUERY_NAMES,
): void {
  for (const name of names) {
    void client.invalidateQueries({ queryKey: [name] });
  }
}

export interface ContentFreshnessDeps {
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  /** Fetch these content queries again (`invalidateContentQueries`). */
  invalidate: (names: readonly string[]) => void;
  now: () => number;
  throttleMs?: number;
}

/**
 * The stamps each content document was read at, and when to ask for the
 * stamps now — the logic of `ContentFreshnessSync`, kept free of React so
 * its throttle and its no-op cases are testable on their own.
 */
export class ContentFreshness {
  readonly #deps: ContentFreshnessDeps;
  #url: string | undefined;
  /** Query name → the stamps its data was read at (its response header). */
  #seen = new Map<string, Record<string, string>>();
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
   * Where the stamps live. `undefined` — the static export, whose corpus is
   * baked in and updated by its service worker — makes every check a no-op.
   * The documents are as new as they come, so the first unforced check
   * waits out the throttle from here.
   */
  configure(url: string | undefined): void {
    if (url === this.#url) return;
    this.#url = url;
    this.#gone = false;
    this.#wrote = false;
    this.#lastCheck = this.#deps.now();
  }

  /** There is an endpoint to ask, and it has not said it isn't one. */
  get enabled(): boolean {
    return this.#url !== undefined && !this.#gone;
  }

  /**
   * A content document landed, read at `header` (its `x-content-version`).
   * Without one (the export, an old editor) nothing is known about it, and
   * no check refetches it.
   */
  observe(name: string, header: string | null | undefined): void {
    const stamps = parseContentStamps(header);
    if (Object.keys(stamps).length > 0) this.#seen.set(name, stamps);
    else this.#seen.delete(name);
  }

  /**
   * Ask for the stamps now and fetch again each document a type of which
   * moved since it was read. Unforced checks (focus, a route change) are
   * throttled; visibility and a write force one.
   */
  check({ force = false }: { force?: boolean } = {}): Promise<void> {
    if (!this.enabled) return Promise.resolve();
    const now = this.#deps.now();
    const throttle = this.#deps.throttleMs ?? CONTENT_CHECK_THROTTLE_MS;
    if (!force && now - this.#lastCheck < throttle) return Promise.resolve();
    this.#lastCheck = now;
    return this.#enqueue();
  }

  /**
   * This tab just wrote, or saw a job end: check now. With no endpoint
   * there is nothing to compare, so everything is fetched again — a write
   * is the one time a spare fetch is the safe side.
   */
  refresh(): Promise<void> {
    if (!this.enabled) {
      this.#deps.invalidate(CONTENT_QUERY_NAMES);
      return Promise.resolve();
    }
    this.#lastCheck = this.#deps.now();
    return this.#enqueue();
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

  /** The documents a type of which moved between their read and `now`. */
  #stale(now: Record<string, string>): string[] {
    const stale: string[] = [];
    for (const [name, seen] of this.#seen) {
      const types = CONTENT_QUERIES[name] ?? [];
      if (types.some((type) => seen[type] !== now[type])) stale.push(name);
    }
    return stale;
  }

  #enqueue(): Promise<void> {
    const run = this.#queue.then(() => this.#read());
    this.#queue = run.catch(() => {});
    return run;
  }

  async #read(): Promise<void> {
    const url = this.#url;
    if (url === undefined || this.#gone) return;
    let now: Record<string, string> | undefined;
    try {
      const response = await this.#deps.fetch(url, { cache: "no-store" });
      if (response.status === 404) {
        this.#gone = true;
      } else if (response.ok) {
        const body = (await response.json().catch(() => undefined)) as
          { version?: unknown } | undefined;
        const stamps =
          typeof body?.version === "string"
            ? parseContentStamps(body.version)
            : {};
        if (Object.keys(stamps).length > 0) now = stamps;
        else this.#gone = true;
      }
    } catch {
      /* Offline, or the editor restarting: ask again next time. */
    }
    if (!now) return;
    const stale = this.#stale(now);
    if (stale.length > 0) this.#deps.invalidate(stale);
  }
}

/** This tab's one instance, on the app's one QueryClient. */
export const contentFreshness = new ContentFreshness({
  fetch: (url, init) => fetch(url, init),
  invalidate: (names) => invalidateContentQueries(getQueryClient(), names),
  now: () => Date.now(),
});

/**
 * Fetch a content document and note the stamps it was read at — the one
 * fetcher every content query uses, so none can forget the header.
 */
export async function fetchContentDocument<T>(
  name: string,
  url: string,
): Promise<T> {
  const response = await fetch(url);
  contentFreshness.observe(name, response.headers.get(CONTENT_VERSION_HEADER));
  return (await response.json()) as T;
}

/**
 * This tab wrote content, or saw a job end (67r): check at once, so ⌘K,
 * `/search` and Make find what was just written without waiting for focus
 * or a route change, and fetch again only what it moved. The one call
 * every same-tab write path makes, never `invalidateQueries` of its own.
 */
export function refreshContent(): Promise<void> {
  return contentFreshness.refresh();
}
