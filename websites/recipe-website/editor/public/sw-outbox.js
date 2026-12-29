/*
 * The editor's service worker: the changes made while the editor is out of
 * reach (`docs/away-changes.md`). A classic script loaded by `sw.js` through
 * `importScripts`, and by `test/awayOutbox.test.ts` in a sandbox.
 *
 * The page keeps each change in IndexedDB (`recipe-outbox`,
 * `src/outbox/store.ts`) and sends them itself. Two things only a worker can
 * do are here:
 *
 * - **A link shared into the app** opens `/share`, which is the editor's to
 *   answer. When it can't, the share is written down before any page is drawn
 *   (`keepShare`), and `sw.js` opens `/outbox`, which lists what waits.
 * - **Background Sync** (Chrome, Edge): the page registers `recipe-outbox`,
 *   and the browser fires `sync` once online, page or no page. `send` is
 *   `src/outbox/send.ts`'s in plain JavaScript; the tests hold the two to the
 *   same answers. A sync that fails is tried again by the browser, later and
 *   a few times; after that, the app sends when it is next opened.
 *
 * One sender at a time: both hold the `recipe-outbox` Web Lock. Every change
 * has an id the editor knows it by, so one sent twice is made once.
 */
(function (scope) {
  const DB = "recipe-outbox";
  const VERSION = 1;
  const CHANNEL = "recipe-outbox";
  const TAG = "recipe-outbox";
  const LOCK = "recipe-outbox";
  const URL_OUTBOX = "/api/outbox";
  const CALL_TIMEOUT_MS = 30 * 1000;
  const MAX_CHANGES = 50;
  const PART_MAX = 4000;
  const SENT_LIMIT = 20;
  const SENT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
  const DIGITS = "0123456789abcdefghjkmnpqrstvwxyz";

  /** A lowercase ULID (`packages/cms/util/ulid.ts`). */
  function mintId(now) {
    let prefix = "";
    for (let rest = now, i = 0; i < 10; i++, rest = Math.floor(rest / 32)) {
      prefix = DIGITS[rest % 32] + prefix;
    }
    const random = scope.crypto.getRandomValues(new Uint8Array(16));
    return prefix + Array.from(random, (byte) => DIGITS[byte & 31]).join("");
  }

  function promised(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  function open(factory) {
    return new Promise((resolve, reject) => {
      const request = factory.open(DB, VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        for (const name of ["waiting", "sent"]) {
          if (!db.objectStoreNames.contains(name)) {
            db.createObjectStore(name, { keyPath: "id" });
          }
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  /** Read both stores and write what `change` asks, in one transaction. */
  async function update(factory, change) {
    const db = await open(factory);
    try {
      const tx = db.transaction(["waiting", "sent"], "readwrite");
      const done = new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || new Error("aborted"));
      });
      const waiting = tx.objectStore("waiting");
      const sent = tx.objectStore("sent");
      const [before, told] = await Promise.all([
        promised(waiting.getAll()),
        promised(sent.getAll()),
      ]);
      const result = change({ waiting: before, sent: told });
      for (const kept of result.keep || []) waiting.put(kept);
      for (const id of result.drop || []) waiting.delete(id);
      for (const one of result.tell || []) sent.put(one);
      for (const id of result.forget || []) sent.delete(id);
      await done;
      return result.value;
    } finally {
      db.close();
    }
  }

  function announce() {
    try {
      const channel = new BroadcastChannel(CHANNEL);
      channel.postMessage({ type: "changed", from: "worker" });
      channel.close();
    } catch {
      /* No channel: the page reads again when it is shown. */
    }
  }

  /** Ask for a sync, where the browser has them. */
  async function requestSync() {
    try {
      await scope.registration.sync.register(TAG);
    } catch {
      /* None: the app sends when it is opened. */
    }
  }

  /**
   * Write down a share (`/share`'s query); the id it waits under, or null when
   * it held nothing. The same thing shared twice waits once.
   */
  async function keepShare(params, options) {
    const { factory, now = Date.now } = options || {};
    const change = { kind: "share" };
    for (const part of ["title", "text", "url"]) {
      const value = (params.get(part) || "").trim().slice(0, PART_MAX);
      if (value) change[part] = value;
    }
    if (Object.keys(change).length === 1) return null;
    const same = (other) =>
      other.kind === "share" &&
      ["title", "text", "url"].every((part) => other[part] === change[part]);
    const at = now();
    const id = await update(factory || scope.indexedDB, ({ waiting }) => {
      const had = waiting.find((each) => same(each.change));
      if (had) return { value: had.id };
      const kept = { id: mintId(at), at: at, change: change };
      return { keep: [kept], value: kept.id };
    });
    announce();
    await requestSync();
    return id;
  }

  /** What the store does with the editor's answer (`send.ts`'s `settle`). */
  function settle(state, asked, results, now) {
    const answers = new Map(results.map((result) => [result.id, result]));
    const keep = [];
    const drop = [];
    const tell = [];
    for (const kept of state.waiting) {
      const answer = asked.has(kept.id) ? answers.get(kept.id) : undefined;
      if (!answer) continue;
      if (answer.state === "done") {
        drop.push(kept.id);
        const one = { id: kept.id, at: now, said: answer.said };
        if (kept.owner) one.owner = kept.owner;
        if (answer.href) one.href = answer.href;
        tell.push(one);
      } else if (answer.state === "refused") {
        const stuck = Object.assign({}, kept, { why: answer.why });
        if (answer.open) stuck.open = answer.open;
        keep.push(stuck);
      }
    }
    const told = state.sent
      .filter((one) => !tell.some((fresh) => fresh.id === one.id))
      .sort((a, b) => b.at - a.at);
    const forget = told
      .filter(
        (one, i) =>
          i >= SENT_LIMIT - tell.length || now - one.at > SENT_MAX_AGE_MS,
      )
      .map((one) => one.id);
    return { keep, drop, tell, forget };
  }

  /** What may go: made by one account, and not waiting for the person. */
  function sendable(waiting) {
    const ready = waiting
      .filter((kept) => !kept.why)
      .sort((a, b) => (a.id < b.id ? -1 : 1));
    const owned = ready.find((kept) => kept.owner);
    return ready
      .filter((kept) => !kept.owner || kept.owner === owned.owner)
      .slice(0, MAX_CHANGES);
  }

  /**
   * Send what waits. Resolves "ok", "signin" or "owner" (only a page can do
   * something about those); throws when the editor could not take it now, so
   * the browser tries again.
   */
  async function sendAll(options) {
    const { factory, fetch: fetcher, now = Date.now } = options;
    for (;;) {
      const batch = await update(factory, ({ waiting }) => ({
        value: sendable(waiting),
      }));
      if (batch.length === 0) return "ok";
      const owner = (batch.find((kept) => kept.owner) || {}).owner;
      const headers = { "content-type": "application/json" };
      if (owner) headers["x-shopping-owner"] = owner;
      const response = await fetcher(URL_OUTBOX, {
        method: "POST",
        headers: headers,
        credentials: "same-origin",
        body: JSON.stringify({
          changes: batch.map(({ id, change }) => ({ id, change })),
        }),
        signal:
          typeof AbortSignal !== "undefined" && AbortSignal.timeout
            ? AbortSignal.timeout(CALL_TIMEOUT_MS)
            : undefined,
      });
      const body = await response.json().catch(() => null);
      if (response.status === 401 || response.status === 403) return "signin";
      if (response.status === 409) return "owner";
      const results = response.ok && body && body.results;
      if (!Array.isArray(results)) throw new Error("The editor said no");
      const asked = new Set(batch.map((kept) => kept.id));
      await update(factory, (state) => settle(state, asked, results, now()));
      const settled = results.filter((result) => result.state !== "later");
      if (settled.length < batch.length) throw new Error("Not all of it went");
    }
  }

  function send(options) {
    const run = () => sendAll(options).finally(announce);
    const locks = options.locks;
    return locks ? locks.request(LOCK, run) : run();
  }

  if (typeof scope.addEventListener === "function") {
    scope.addEventListener("sync", (event) => {
      if (event.tag !== TAG) return;
      event.waitUntil(
        send({
          factory: scope.indexedDB,
          fetch: (url, init) => scope.fetch(url, init),
          locks: scope.navigator && scope.navigator.locks,
        }),
      );
    });
  }

  scope.swOutbox = { TAG, keepShare, send, settle };
})(self);
