/**
 * The nutrition labels a page published, as this process last read them
 * (59b, D2) — so a page label written right after the page was read is
 * checked against that reading instead of asking the site again.
 *
 * Every page the importer parses (`parsePage`: an import, its dry run,
 * `inspect`, a roundup's pages, the form's import) and every page a label
 * check reads leaves its Recipe nodes' labels here, by the exact address
 * it was fetched at (`memoKey`: host, path and query — so `?id=1` and
 * `?id=2` are two pages), for `PAGE_LABEL_MEMO_MS`. Then:
 *
 * - the form's Save of an imported recipe checks the label its hidden field
 *   carries against the import's own reading, with no second request (and
 *   no 15 s wait behind the import's own, 30-D5);
 * - `page_inspect` (or an import's dry run) then `recipe_create` with the
 *   draft's label, in the editor's curator, reads the page once.
 *
 * It holds what code read off the page, never what a client says it read:
 * the label stored is still only ever the page's own. One kind of page comes
 * from the browser: the "Save recipe" bookmark's (`form-clip`), a page the
 * editor may not be able to fetch. A site can send only its own pages that
 * way (`readClip`). Another process (the CLI
 * after the editor's inspect) has its own memo and reads the page again.
 * Kept on `globalThis`, as `markGpuUsed` is, so the editor's route handlers
 * and server actions share one.
 */
import type { PageNodeLabel } from "recipe-website-common/util/importRecipeData";

export {
  pageNodeLabels,
  type PageNodeLabel,
} from "recipe-website-common/util/importRecipeData";

/** How long a reading stands in for the page: half an hour. */
export const PAGE_LABEL_MEMO_MS = 30 * 60 * 1000;

/** At most this many pages are remembered; the oldest go first. */
export const PAGE_LABEL_MEMO_MAX = 200;

/**
 * A fetched address as the memo keys it (59b review): the host (lower
 * case, no `www.`), the path (no end `/`) and the query, its parameters in
 * order — the scheme and fragment aside. Not `sourceUrlKey`, which drops
 * the query: a site that serves recipes as `?id=1` and `?id=2` must never
 * have one's reading stand for the other's. `undefined` for no http(s) URL.
 */
export function memoKey(raw: string): string | undefined {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return undefined;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const port = url.port ? `:${url.port}` : "";
  const path = url.pathname.replace(/\/+$/, "");
  url.searchParams.sort();
  const query = url.searchParams.toString();
  return `${host}${port}${path}${query ? `?${query}` : ""}`;
}

/** A page's Recipe nodes' labels, read at `readAt`. */
export interface PageLabels {
  readAt: number;
  nodes: PageNodeLabel[];
}

interface MemoGlobal {
  __discontentPageLabels?: Map<string, PageLabels>;
}

function memo(): Map<string, PageLabels> {
  const global = globalThis as MemoGlobal;
  global.__discontentPageLabels ??= new Map();
  return global.__discontentPageLabels;
}

/** Remember a page's labels under each address it was reached by. */
export function rememberPageLabels(
  urls: readonly (string | undefined)[],
  labels: PageLabels,
): void {
  const map = memo();
  for (const url of urls) {
    const key = url ? memoKey(url) : undefined;
    if (!key) continue;
    map.delete(key);
    map.set(key, labels);
  }
  while (map.size > PAGE_LABEL_MEMO_MAX) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

/** The page's labels read in the last `PAGE_LABEL_MEMO_MS`, if any. */
export function recentPageLabels(
  url: string,
  now: number = Date.now(),
): PageLabels | undefined {
  const key = memoKey(url);
  if (!key) return undefined;
  const found = memo().get(key);
  if (!found) return undefined;
  if (now - found.readAt > PAGE_LABEL_MEMO_MS || found.readAt > now) {
    memo().delete(key);
    return undefined;
  }
  return found;
}

/** Forget every reading (tests, between cases). */
export function forgetPageLabels(): void {
  memo().clear();
}
