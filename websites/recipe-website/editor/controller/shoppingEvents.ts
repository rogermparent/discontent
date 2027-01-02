/**
 * The shopping list's change stream (`docs/shopping-live.md`), which the
 * shopping API's `events` route answers: server-sent events that
 * say which version of a list the editor has and how many pages have it in
 * view, and nothing of what is on it.
 */
import type { CurationContext } from "./curation/context";
import { SHOPPING_HERE_EVENT } from "recipe-website-common/util/shoppingLive";
import { watchShopping } from "./curation/shopping";
import { versionStream } from "./versionStream";

export { STREAM_MAX_MS } from "./versionStream";

export const shoppingEventStream = (
  ctx: CurationContext,
  signal: AbortSignal,
): Promise<Response> =>
  versionStream(signal, (hear, say) =>
    watchShopping(ctx, hear, (pages) =>
      say(SHOPPING_HERE_EVENT, String(pages)),
    ),
  );
