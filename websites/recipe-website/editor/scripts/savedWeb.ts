/**
 * The web as the curator cases last saw it (`agent-measure.ts --web`).
 *
 * The cases used to search the live web on every check: 239 searches in an
 * hour, after which Brave and Google answered "too many requests" to them and
 * to the editor on the same machine, and the online cases scored 0 for it
 * (2026-12-30). Here a search's rows, a recipe page and a video's details are
 * saved once, on purpose (`--web save`), and every check after reads those
 * (`--web saved`): the same web for main and for a change, and none of it asked.
 *
 * **Never the editor's.** This file replaces `fetch` in the measuring script's
 * own process (`globalThis.fetch`), below the real search and page code, which
 * is what the cases measure. Nothing under `controller/`, `src/`, `cli/` or
 * `mcp/` loads it (`test/savedWeb.test.ts` scans for that).
 *
 * **What is saved**, one file each, under `webDirectory()`:
 *
 * - `searches/` — SearXNG's rows for a query and its results page. Rows, not
 *   which engine gave them: a query asked again on other engines keeps the
 *   answer that has rows.
 * - `pages/` — a page's status, type, redirect and text (gzipped beside it).
 *   A refusal (402, 403) is an answer too: the curator has to cope with it.
 * - `videos/` — the fields the editor reads of yt-dlp's answer
 *   (`savedYtdlp.mjs`, which stands in for the program).
 *
 * They are other sites' words, so the folder is never inside a repository.
 * Pictures are not saved; a `HEAD` for one is answered 405, which the importer
 * takes as "could not check".
 *
 * **A search in other words.** The model words an ask a little differently
 * between tries. With no saved search in exactly those words, one with the same
 * words in another order answers, else one that is a single word off
 * (`closeSearch`); the run's line says so. Anything further is **missing**: the
 * search or the read fails with a message that says it was not saved, and the
 * try, unless it passes all the same, is not scored. It is never asked live and
 * never answered with "nothing found".
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { gunzip, gzip } from "node:zlib";
import {
  writeFileAtomic,
  writeJsonAtomic,
} from "@discontent/cms/fs/atomicWrite";
import { fold } from "recipe-website-common/util/fold";
import { paceKey } from "recipe-website-common/util/roundupPage";
import {
  fallbackEngines,
  searchEndpoint,
} from "../controller/agent/tools/webSearch";

/** `live`: the web, as before. `saved`: only what is saved. `save`: what is saved, and the web for the rest. */
export const WEB_MODES = ["live", "saved", "save"] as const;
export type WebMode = (typeof WEB_MODES)[number];

export function isWebMode(value: string): value is WebMode {
  return (WEB_MODES as readonly string[]).includes(value);
}

/** `--web-dir`, else `RECIPE_CURATOR_WEB_DIR`, else a folder in the home directory. */
export function webDirectory(
  given: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): string {
  return path.resolve(
    given ||
      env.RECIPE_CURATOR_WEB_DIR ||
      path.join(homedir(), ".local/share/recipe-curator-web"),
  );
}

/**
 * The least time between two live searches while saving. The check that got
 * refused asked one every 15 s, on average, for an hour.
 */
export const SAVE_SEARCH_GAP_MS = 60_000;
/** This many searches in a row that no engine answered end the saving. */
export const SAVE_REFUSED_MAX = 3;
/**
 * How old a second best search is before it is asked again. A saving that
 * stopped goes on with what it has not asked yet, not with the same searches
 * of an engine that refused them hours ago.
 */
export const SAVE_AGAIN_AFTER_MS = 24 * 60 * 60_000;
/** A live search's own clock: the wait before it is not the caller's. */
const SEARCH_TIMEOUT_MS = 15_000;
/** Rows kept of one search; the curator reads at most 8. */
const ROWS_KEPT = 20;
const PAGE_MAX_BYTES = 8 * 1024 * 1024;

/** A site that says no, whatever page is asked. */
const REFUSED_STATUS = new Set([401, 402, 403, 429, 451]);
/** Said for now, not for good: asked again by the next `--web save`. */
const passing = (status: number) =>
  status === 403 || status === 408 || status === 429 || status >= 500;
const TEXT_TYPE = /^(text\/|application\/([a-z0-9.+-]+\+)?(json|xml)\b)/i;
const RATE_LIMITED = /too many requests/i;

interface SavedBase {
  /** When it was read from the web. */
  at: string;
  /** Not the best answer there is: `--web save` asks again. */
  again?: true;
}

export interface SavedSearch extends SavedBase {
  query: string;
  page: number;
  results: { title: string; url: string; content?: string }[];
  suggestions: string[];
}

export interface SavedPage extends SavedBase {
  url: string;
  /** Asked with a browser's headers: the importer's second try after a 403. */
  browser: boolean;
  status?: number;
  contentType?: string;
  location?: string;
  /** The gzipped text's file, beside this one. */
  body?: string;
  /** It never answered: what `fetch` said. */
  error?: string;
}

/** What one run took from the web, as its line says it. */
export interface WebUse {
  mode: WebMode;
  /** Answered from what is saved. */
  saved: { searches: number; pages: number; videos: number };
  /** Asked of the web itself, and saved. */
  live: { searches: number; pages: number; videos: number };
  /** Searches answered by a saved one in slightly other words. */
  close: { asked: string; answeredBy: string }[];
  /** Pages not saved, on a site every saved page of which refused. */
  refusing: string[];
  /** Wanted and not saved. */
  missing: string[];
}

const nothing = () => ({ searches: 0, pages: 0, videos: 0 });
const emptyUse = (mode: WebMode): WebUse => ({
  mode,
  saved: nothing(),
  live: nothing(),
  close: [],
  refusing: [],
  missing: [],
});

const nameOf = (key: string) =>
  createHash("sha256").update(key).digest("hex").slice(0, 32);

/** A query's words as typed, case, accents and spacing aside: order counts. */
const typed = (query: string) => fold(query).replace(/\s+/g, " ").trim();
const searchKey = (query: string, page: number) => `${typed(query)}#${page}`;

/** Words that say nothing of what is looked for. */
const FILLER = new Set(
  "a an and any for i in me my of or some the to with recipe recipes".split(
    " ",
  ),
);

/** `quick shrimp dinners site:x.com` → its site, and its words in the singular. */
function searchWords(query: string): { site: string; words: Set<string> } {
  const site = /(?:^|\s)site:(\S+)/i.exec(query)?.[1].toLowerCase() ?? "";
  const words = fold(query.replace(/(?:^|\s)site:\S+/gi, " "))
    .split(/[^a-z0-9]+/)
    .filter((word) => word && !FILLER.has(word))
    .map((word) =>
      /[^s]s$/.test(word) && word.length > 3 ? word.slice(0, -1) : word,
    );
  return { site, words: new Set(words) };
}

/**
 * The saved search that stands in for `query`: the same site and results page,
 * and the same words, else all of them but one (one added, or one left out)
 * with two or more shared. One with no rows never does.
 */
export function closeSearch(
  query: string,
  page: number,
  searches: Iterable<SavedSearch>,
): SavedSearch | undefined {
  const asked = searchWords(query);
  let best: { off: number; entry: SavedSearch } | undefined;
  for (const entry of searches) {
    if (entry.page !== page || entry.results.length === 0) continue;
    const own = searchWords(entry.query);
    if (own.site !== asked.site) continue;
    const shared = [...asked.words].filter((word) =>
      own.words.has(word),
    ).length;
    const off = asked.words.size + own.words.size - 2 * shared;
    if (shared === 0 || off > 1 || (off === 1 && shared < 2)) continue;
    if (
      !best ||
      off < best.off ||
      (off === best.off && entry.query < best.entry.query)
    ) {
      best = { off, entry };
    }
  }
  return best?.entry;
}

/** Whether `next` may replace `kept`: never a worse answer over a better one. */
function better(
  next: { again?: true; empty: boolean },
  kept: { again?: true; empty: boolean } | undefined,
): boolean {
  if (!kept) return true;
  if (next.empty !== kept.empty) return !next.empty;
  return !next.again || !!kept.again;
}

const pageEmpty = (page: SavedPage) =>
  page.status === undefined || page.status >= 400;

export interface SavedWebOptions {
  mode: Exclude<WebMode, "live">;
  directory: string;
  /** SearXNG's address: the searches. */
  searchUrl: string;
  /** Origins let through beside this machine's own: the model's. */
  passOrigins?: readonly string[];
  /** `--web-fresh`: ask again for what was saved before this run. */
  fresh?: boolean;
  /** The real `fetch`. */
  fetch: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

/** What is saved, and the `fetch` that answers from it. */
export class SavedWeb {
  private readonly searches = new Map<string, SavedSearch>();
  private readonly pages = new Map<string, SavedPage>();
  private readonly search: URL;
  private readonly pass: Set<string>;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private use: WebUse;
  private lastSearch: number | undefined;
  private line: Promise<unknown> = Promise.resolve();
  /** The last searches no engine answered, one after another. */
  private readonly unanswered = new Set<string>();
  /** Engines that said "too many requests": not asked again by this run. */
  private readonly refusing = new Set<string>();
  /** Asked live by this run and done with, whatever came of it. */
  private readonly settled = new Set<string>();
  /** Searches this run was turned away from: a later answer is second best. */
  private readonly turnedAway = new Set<string>();
  /** No engine is left that answers: nothing more is searched live. */
  refusedBy: string | undefined;

  constructor(private readonly options: SavedWebOptions) {
    this.search = searchEndpoint(options.searchUrl);
    this.pass = new Set(options.passOrigins ?? []);
    this.now = options.now ?? Date.now;
    this.sleep =
      options.sleep ?? ((ms) => new Promise((done) => setTimeout(done, ms)));
    this.use = emptyUse(options.mode);
  }

  /** Read what is saved. A folder that is not there holds nothing. */
  async load(): Promise<void> {
    for (const entry of await this.read<SavedSearch>("searches")) {
      this.searches.set(searchKey(entry.query, entry.page), entry);
    }
    for (const entry of await this.read<SavedPage>("pages")) {
      this.pages.set(this.pageKey(entry.url, entry.browser), entry);
    }
  }

  private async read<T>(kind: string): Promise<T[]> {
    const directory = path.join(this.options.directory, kind);
    const names = await readdir(directory).catch((error) => {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    });
    return Promise.all(
      names
        .filter((name) => name.endsWith(".json"))
        .sort()
        .map(
          async (name) =>
            JSON.parse(await readFile(path.join(directory, name), "utf8")) as T,
        ),
    );
  }

  /**
   * How much is saved, how old it is, and an `id` that changes with it: two
   * scores are of the same web only when it is the same.
   */
  async about(): Promise<{
    id: string;
    searches: number;
    pages: number;
    videos: number;
    toAskAgain: number;
    from?: string;
    to?: string;
  }> {
    /* Read each time: yt-dlp's stand-in saves them, a process of its own. */
    const videos = await this.read<SavedBase & { url: string }>("videos");
    const all = [
      ...videos.map((entry) => ({ key: `video ${entry.url}`, entry })),
      ...[...this.searches].map(([key, entry]) => ({ key, entry })),
      ...[...this.pages].map(([key, entry]) => ({ key, entry })),
    ];
    const times = all.map(({ entry }) => entry.at).sort();
    return {
      id: nameOf(
        all
          .map(({ key, entry }) => `${key} ${entry.at}`)
          .sort()
          .join("\n"),
      ).slice(0, 12),
      searches: this.searches.size,
      pages: this.pages.size,
      videos: videos.length,
      toAskAgain: all.filter(({ entry }) => entry.again).length,
      ...(times.length > 0 ? { from: times[0], to: times.at(-1) } : {}),
    };
  }

  /** What was used since the last call. */
  takeUse(): WebUse {
    const use = this.use;
    this.use = emptyUse(this.options.mode);
    return use;
  }

  /** The stand-in for `globalThis.fetch`. */
  readonly fetch: typeof fetch = async (input, init) => {
    const href =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    const url = new URL(href);
    if (
      url.origin === this.search.origin &&
      url.pathname === this.search.pathname
    ) {
      return this.searched(url);
    }
    if (this.passes(url)) return this.options.fetch(input, init);
    const method = (init?.method ?? "GET").toUpperCase();
    /* A picture's check: no case scores one, so no site is asked for it. */
    if (method === "HEAD") return answer(href, 405);
    if (method !== "GET") {
      throw new TypeError(
        `${method} ${href}: the curator cases only read the web`,
      );
    }
    return this.page(url, init);
  };

  /** The model, the fixture page, Claude: not the web the cases read. */
  private passes(url: URL): boolean {
    return (
      this.pass.has(url.origin) ||
      ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)
    );
  }

  /** Whether this run may ask the web for something saved (or not) like this. */
  private asks(key: string, entry: SavedBase | undefined): boolean {
    if (this.options.mode !== "save" || this.settled.has(key)) return false;
    return !entry || entry.again === true || this.options.fresh === true;
  }

  /** As `asks`, but a second best search waits a day (`SAVE_AGAIN_AFTER_MS`). */
  private asksSearch(key: string): boolean {
    const entry = this.searches.get(key);
    if (!this.asks(key, entry)) return false;
    return (
      !entry ||
      this.options.fresh === true ||
      this.now() - Date.parse(entry.at) >= SAVE_AGAIN_AFTER_MS
    );
  }

  /**
   * A search's address without the engines that refused this run, or undefined
   * when none is left. SearXNG names an engine as refusing for minutes after it
   * asked it once, so one refusal is not a reason to stop: the others go on.
   */
  private withoutRefusing(url: URL): URL | undefined {
    if (this.refusing.size === 0) return url;
    const named = url.searchParams.get("engines")?.split(",");
    const left = (named ?? fallbackEngines()).filter(
      (engine) => !this.refusing.has(engine.trim()),
    );
    if (left.length === 0) return undefined;
    const narrowed = new URL(url);
    narrowed.searchParams.set("engines", left.join(","));
    return narrowed;
  }

  /* ---------------------------------------------------------------- */
  /* Searches                                                          */
  /* ---------------------------------------------------------------- */

  private async searched(url: URL): Promise<Response> {
    const query = url.searchParams.get("q") ?? "";
    const page = Number(url.searchParams.get("pageno") ?? "1");
    const key = searchKey(query, page);
    /* One at a time while saving: the pause is between every two. */
    if (this.asksSearch(key) && !this.refusedBy) {
      const turn = this.line.then(() => this.searchLive(url, query, page));
      this.line = turn.catch(() => {});
      const failed = await turn;
      if (failed) return failed;
    }
    let entry = this.searches.get(key);
    if (!entry && this.options.mode === "saved") {
      entry = closeSearch(query, page, this.searches.values());
      if (entry) this.use.close.push({ asked: query, answeredBy: entry.query });
    }
    if (!entry) {
      const what = `the search “${query}”${page > 1 ? `, results page ${page}` : ""}`;
      this.use.missing.push(what);
      throw new TypeError(`not saved for the curator cases: ${what}`);
    }
    this.use.saved.searches += 1;
    return Response.json({
      results: entry.results,
      suggestions: entry.suggestions,
      /* Which engines were down that day is not this run's news. */
      unresponsive_engines: [],
    });
  }

  /** Ask SearXNG and save its rows; its answer when it is no answer to save. */
  private async searchLive(
    url: URL,
    query: string,
    page: number,
  ): Promise<Response | undefined> {
    const key = searchKey(query, page);
    /* Asked meanwhile, or turned away meanwhile. */
    if (!this.asksSearch(key) || this.refusedBy) {
      return undefined;
    }
    const asked = this.withoutRefusing(url);
    if (!asked) {
      this.refusedBy = [...this.refusing].join(" and ");
      return undefined;
    }
    const wait =
      this.lastSearch === undefined
        ? 0
        : this.lastSearch + SAVE_SEARCH_GAP_MS - this.now();
    if (wait > 0) await this.sleep(wait);
    /* The caller's own clock ran through the wait: not its signal, then. */
    const response = await this.options
      .fetch(asked, {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
      })
      .finally(() => {
        this.lastSearch = this.now();
      });
    this.use.live.searches += 1;
    if (!response.ok) return response;
    const body = (await response.json()) as {
      results?: { title?: unknown; url?: unknown; content?: unknown }[];
      suggestions?: unknown[];
      unresponsive_engines?: unknown[];
    };
    const results = (body.results ?? [])
      .flatMap((row) =>
        typeof row.url === "string"
          ? [
              {
                title: typeof row.title === "string" ? row.title : "",
                url: row.url,
                ...(typeof row.content === "string"
                  ? { content: row.content.slice(0, 500) }
                  : {}),
              },
            ]
          : [],
      )
      .slice(0, ROWS_KEPT);
    const down = body.unresponsive_engines ?? [];
    for (const engine of down) {
      const [name, reason] = Array.isArray(engine) ? engine : [engine, ""];
      if (RATE_LIMITED.test(String(reason))) this.refusing.add(String(name));
    }
    if (this.refusing.size > 0) this.turnedAway.add(key);
    if (results.length > 0 || down.length === 0) {
      this.unanswered.clear();
    } else if (this.refusing.size > 0) {
      this.unanswered.add(key);
      if (this.unanswered.size >= SAVE_REFUSED_MAX) {
        this.refusedBy = [...this.refusing].join(" and ");
      }
    }
    const kept = this.searches.get(key);
    /* Nothing found because an engine would not look is no answer to save.
     * SearXNG's own goes back, so the curator asks its other engines, as it
     * does live; what they say is saved as this search's, as second best. */
    if (
      results.length === 0 &&
      down.length > 0 &&
      this.turnedAway.has(key) &&
      !kept
    ) {
      return Response.json(body);
    }
    this.settled.add(key);
    const entry: SavedSearch = {
      query,
      page,
      at: new Date(this.now()).toISOString(),
      ...(this.turnedAway.has(key) ? { again: true as const } : {}),
      results,
      suggestions: (body.suggestions ?? []).filter(
        (item): item is string => typeof item === "string",
      ),
    };
    if (
      better(
        { ...entry, empty: results.length === 0 },
        kept && { ...kept, empty: kept.results.length === 0 },
      )
    ) {
      this.searches.set(key, entry);
      await this.write("searches", key, entry);
    }
    return undefined;
  }

  /* ---------------------------------------------------------------- */
  /* Pages                                                             */
  /* ---------------------------------------------------------------- */

  private pageKey(href: string, browser: boolean): string {
    const url = new URL(href);
    url.hash = "";
    return `${browser ? "browser " : ""}${url.href}`;
  }

  private async page(
    url: URL,
    init: RequestInit | undefined,
  ): Promise<Response> {
    const browser = new Headers(init?.headers).has("user-agent");
    const key = this.pageKey(url.href, browser);
    if (this.asks(key, this.pages.get(key))) {
      const passed = await this.pageLive(url, init, browser);
      if (passed) return passed;
    }
    const entry =
      this.pages.get(key) ?? this.pages.get(this.pageKey(url.href, !browser));
    if (!entry) return this.unsavedPage(url);
    this.use.saved.pages += 1;
    if (entry.status === undefined) {
      throw new TypeError(entry.error ?? "fetch failed");
    }
    const body = entry.body
      ? await promisify(gunzip)(
          await readFile(
            path.join(this.options.directory, "pages", entry.body),
          ),
        )
      : undefined;
    return answer(url.href, entry.status, {
      ...(body ? { body } : {}),
      headers: {
        ...(entry.contentType ? { "content-type": entry.contentType } : {}),
        ...(entry.location ? { location: entry.location } : {}),
      },
    });
  }

  /**
   * A page that is not saved: refused, as the rest of its site's are, when
   * every saved page of the site was (a site refusing twice is not asked a
   * third time while saving, so its other pages never are); else missing.
   */
  private unsavedPage(url: URL): Response {
    const site = paceKey(url.href);
    const own = [...this.pages.values()].filter(
      (page) => paceKey(page.url) === site && page.status !== undefined,
    );
    const refusal = own.find((page) => REFUSED_STATUS.has(page.status!));
    if (refusal && own.every((page) => page.status! >= 300)) {
      this.use.refusing.push(url.href);
      return answer(url.href, refusal.status!);
    }
    this.use.missing.push(`the page ${url.href}`);
    throw new TypeError(
      `not saved for the curator cases: the page ${url.href}`,
    );
  }

  /** Read a page and save it; the response itself when it is none to save. */
  private async pageLive(
    url: URL,
    init: RequestInit | undefined,
    browser: boolean,
  ): Promise<Response | undefined> {
    const key = this.pageKey(url.href, browser);
    const at = () => new Date(this.now()).toISOString();
    this.use.live.pages += 1;
    let entry: SavedPage;
    let text: Uint8Array | undefined;
    try {
      const response = await this.options.fetch(url.href, init);
      const contentType = response.headers.get("content-type") ?? undefined;
      const location = response.headers.get("location") ?? undefined;
      if (response.ok && contentType && !TEXT_TYPE.test(contentType)) {
        return response;
      }
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.length > PAGE_MAX_BYTES) {
        return answer(url.href, response.status, {
          body: bytes,
          headers: contentType ? { "content-type": contentType } : {},
        });
      }
      /* A refusal's own page says nothing the curator reads. */
      if (response.ok && bytes.length > 0) text = bytes;
      entry = {
        url: url.href,
        browser,
        at: at(),
        ...(passing(response.status) ? { again: true as const } : {}),
        status: response.status,
        ...(contentType ? { contentType } : {}),
        ...(location ? { location } : {}),
        ...(text ? { body: `${nameOf(key)}.gz` } : {}),
      };
    } catch (error) {
      /* The run was stopped: the site said nothing. */
      if ((error as Error)?.name === "AbortError") throw error;
      entry = {
        url: url.href,
        browser,
        at: at(),
        again: true,
        error: error instanceof Error ? error.message : String(error),
      };
    }
    this.settled.add(key);
    const kept = this.pages.get(key);
    if (
      better(
        { ...entry, empty: pageEmpty(entry) },
        kept && { ...kept, empty: pageEmpty(kept) },
      )
    ) {
      if (text && entry.body) {
        await mkdir(path.join(this.options.directory, "pages"), {
          recursive: true,
        });
        await writeFileAtomic(
          path.join(this.options.directory, "pages", entry.body),
          await promisify(gzip)(text),
        );
      }
      this.pages.set(key, entry);
      await this.write("pages", key, entry);
    }
    return undefined;
  }

  private async write(kind: string, key: string, entry: unknown) {
    const directory = path.join(this.options.directory, kind);
    await mkdir(directory, { recursive: true });
    await writeJsonAtomic(path.join(directory, `${nameOf(key)}.json`), entry, {
      spaces: 2,
    });
  }
}

/** A response as `fetch` gives it, its address included (`finalUrl`). */
function answer(
  href: string,
  status: number,
  {
    body,
    headers = {},
  }: { body?: Uint8Array; headers?: Record<string, string> } = {},
): Response {
  const response = new Response((body as BodyInit | undefined) ?? null, {
    status,
    headers,
  });
  Object.defineProperty(response, "url", { value: href });
  return response;
}

/**
 * Why a try is not scored, if it is not: it failed, and something it asked the
 * web for was not saved. One that passed did without it, and one that wrote to
 * the recipes or crashed failed whatever the web said.
 */
export function notScored(line: {
  matched?: boolean;
  stopReason?: unknown;
  commits?: unknown;
  web?: WebUse;
}): string | undefined {
  const missing = line.web?.missing ?? [];
  if (
    line.web?.mode !== "saved" ||
    missing.length === 0 ||
    line.matched === true ||
    line.stopReason === "crashed" ||
    Number(line.commits ?? 0) > 0
  ) {
    return undefined;
  }
  return `not saved: ${missing.slice(0, 3).join("; ")}${missing.length > 3 ? `; and ${missing.length - 3} more` : ""}`;
}

/** The cases with a try that was not scored, and those a close search answered. */
export function webReport(
  lines: readonly { ask: string; skipped?: unknown; web?: WebUse }[],
): {
  notScored: { case: string; tries: number; of: number; missing: string[] }[];
  close: { case: string; asked: string; answeredBy: string }[];
} {
  const asks = [...new Set(lines.map((line) => line.ask))];
  return {
    notScored: asks.flatMap((ask) => {
      const own = lines.filter((line) => line.ask === ask);
      const left = own.filter((line) => line.web && line.skipped !== undefined);
      return left.length === 0
        ? []
        : [
            {
              case: ask,
              tries: left.length,
              of: own.length,
              missing: [...new Set(left.flatMap((line) => line.web!.missing))],
            },
          ];
    }),
    close: asks.flatMap((ask) => {
      const seen = new Map<string, string>();
      for (const line of lines) {
        if (line.ask !== ask) continue;
        for (const { asked, answeredBy } of line.web?.close ?? []) {
          seen.set(asked, answeredBy);
        }
      }
      return [...seen].map(([asked, answeredBy]) => ({
        case: ask,
        asked,
        answeredBy,
      }));
    }),
  };
}
