/*
 * Kept copies brought up to date with the app closed (`docs/overnight.md`):
 * Periodic Background Sync, in an installed Chrome or Edge. The page registers
 * the tag (`src/pwa/overnight.ts`); the browser wakes the worker about once a
 * day, at a time of its own choosing, on a network the device knows. Loaded by
 * `sw.js`, which has the listener and hands `run` its own helpers.
 *
 * - Only what is kept here already, and only from the editor: nothing is kept
 *   that no page asked for, and nothing is sent. Changes made away wait for
 *   their own sync (`sw-outbox.js`, `sw-shopping.js`).
 * - Under a known owner session and with the editor answering. Otherwise it
 *   stops there, and says nothing.
 * - The most useful first, since the browser may stop it partway: every recipe
 *   in words and the search, the shopping lists and the home page, saved
 *   recipes (the stalest first), then plans taken along. Each is whole by
 *   itself, so one cut short leaves the older copies as they were.
 */
(function (scope) {
  const TAG = "kept-copies";
  /** When it last ran to the end, in `meta-v1`: a purge forgets it. */
  const DONE_KEY = "/__overnight__";
  /** The editor, or a Pi, may be asleep too. */
  const THERE_MS = 10 * 1000;
  /** A copy this new is left alone: the app was opened this evening. */
  const FRESH_MS = 60 * 60 * 1000;
  /** Saved recipes are asked about again once they are this old. */
  const SAVED_FRESH_MS = 6 * 60 * 60 * 1000;

  /** The documents every page reads as it loads, and whose stamp each has. */
  const DOCUMENTS = {
    "/search/all": "recipes",
    "/search/groups": "groups",
    "/search/terms": "tag-terms",
  };

  /** Kept, and the content moved since. */
  async function documentsMoved({ keptDocument, stampOf, fetchWithin }) {
    const { body: version } = await fetchWithin(
      "/search/version",
      { cache: "no-store" },
      null,
      async (answer) =>
        answer.status === 200 ? (await answer.json()).version : null,
    );
    if (typeof version !== "string") return [];
    const now = new Response(null, {
      headers: { "x-content-version": version },
    });
    const moved = [];
    for (const [path, type] of Object.entries(DOCUMENTS)) {
      const had = await keptDocument(path);
      if (!had || stampOf(had, type) !== stampOf(now, type)) moved.push(path);
    }
    return moved;
  }

  async function run(deps) {
    const {
      sessionUntil,
      isThere,
      connection,
      fetchDocument,
      keepSearch,
      keptPaths,
      keepPage,
      refreshSaved,
      refreshTaken,
      writeDone,
    } = deps;
    const until = await sessionUntil();
    if (typeof until !== "number" || until <= Date.now()) return;
    const network = connection();
    if (network && (network.type === "cellular" || network.saveData)) return;
    if (!(await isThere(THERE_MS))) return;

    /** A part that fails leaves its older copies, and the rest go on. */
    let whole = true;
    const part = async (work) => {
      try {
        await work();
      } catch {
        whole = false;
      }
    };
    await part(async () => {
      for (const path of await documentsMoved(deps)) await fetchDocument(path);
    });
    await part(async () => {
      whole = (await keepSearch()) && whole;
    });
    await part(async () => {
      for (const path of await keptPaths()) {
        if (/^\/(?:shopping)?(?:\?|$)/.test(path)) {
          await keepPage(path, FRESH_MS);
        }
      }
    });
    await part(async () => {
      whole = (await refreshSaved(SAVED_FRESH_MS)) && whole;
    });
    await part(refreshTaken);
    if (whole) await writeDone({ at: Date.now() });
  }

  scope.swRefresh = { TAG, DONE_KEY, run };
})(self);
