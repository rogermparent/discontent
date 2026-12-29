import {
  currentContentVersion,
  versionedResponse,
} from "recipe-editor/controller/contentVersion";
import { readLibrary } from "recipe-website-common/controller/data/readLibrary";

export const dynamic = "force-dynamic";

/**
 * Every recipe, plan and term as one document (72a), which the installed
 * app's worker keeps on the device (`public/sw-away.js`). As public as the
 * pages and the search documents, which hold the same.
 *
 * Kept per content version while this process lives, as `search/text` is: it
 * reads a thousand files, and the version is taken before they are read. The
 * one kept says when it was read, so an unchanged library asked for again is
 * as new as this request: its `asOf` moves on.
 */
let kept: { version: string; body: ReturnType<typeof readLibrary> } | undefined;

async function version(): Promise<string | undefined> {
  try {
    return await currentContentVersion();
  } catch (error) {
    console.error("[library] content version unavailable:", error);
    return undefined;
  }
}

export async function GET() {
  const asked = Date.now();
  const now = await version();
  if (now !== undefined && kept?.version === now) {
    return versionedResponse({ ...(await kept.body), asOf: asked }, now);
  }
  const body = readLibrary({ asOf: asked });
  if (now !== undefined) {
    const entry = { version: now, body };
    kept = entry;
    /* A failed read is not kept: the next request reads again. */
    body.catch(() => {
      if (kept === entry) kept = undefined;
    });
  }
  return versionedResponse(await body, now);
}
