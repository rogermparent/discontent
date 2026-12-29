import { currentContentVersion } from "recipe-editor/controller/contentVersion";

/**
 * The content version (67r): a short stamp that moves whenever any index is
 * written — a recipe created, saved, renamed or deleted, a group or term
 * written, a reindex (so a pull, sync, revert or restore too).
 *
 * The browser keeps its `/search/*` documents for as long as the tab lives
 * (`staleTime: Infinity`; `/search/all` alone is ~476 KB), so it asks this
 * instead — when the tab comes back into view, on focus and on a client
 * route change, throttled — and fetches the documents again only when the
 * stamp moved (`ContentFreshness`). Public like its siblings: it says nothing
 * but "something changed".
 *
 * Never cached: an old answer is the bug this exists to fix.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json(
    { version: await currentContentVersion() },
    { headers: { "cache-control": "no-store" } },
  );
}
