/*
 * The editor's service worker, 64d (69d): Background Sync for the shopping
 * list's outbox. A classic script loaded by `sw.js` through `importScripts`,
 * and by `test/editorServiceWorker.test.ts` in a sandbox.
 *
 * The page keeps every change it makes to a shopping list in IndexedDB
 * (`recipe-shopping`, `common/util/shoppingOfflineDb.ts`) until the editor
 * confirms it, and replays the outbox itself on load, when back online and
 * when shown again (`common/util/shoppingOutboxSync.ts`). Where the browser
 * has Background Sync (Chrome, Edge), the page also registers the tag
 * `shopping-outbox`, and the browser fires `sync` here once it is online —
 * page or no page — so a tick made in the store and a phone locked at once
 * still reach the editor.
 *
 * The replay is the page's, in plain JavaScript (`shoppingOutbox.ts`'s
 * `requestsFor`, `patchBody`, `markSent`, `settle` and `refuse`; the tests
 * hold the two to the same answers): each list's adds as one POST with the
 * ids the device minted (D2), then its changes as one PATCH; what was sent
 * leaves the outbox unless it changed meanwhile; a change for an item the
 * server no longer has is dropped with a note (D3). Held ticks (38d) are
 * never sent from here: only "Done shopping" sends them. Unreachable, a 5xx
 * or a 409: the sync fails, and the browser tries again later. Signed out
 * (401/403): it stops, and the outbox waits for a page that is signed in.
 *
 * The worker keeps no copy of the list and answers no request for it:
 * `/api/*` stays the network's alone (64b).
 */
(function (scope) {
  const DB = "recipe-shopping";
  const VERSION = 1;
  const CHANNEL = "recipe-shopping";
  const TAG = "shopping-outbox";
  const MAX_NOTES = 50;
  /* `POST /api/shopping` takes 200 lines at a time. */
  const MAX_PER_REQUEST = 200;

  function apiUrl(list) {
    return list === "main"
      ? "/api/shopping"
      : "/api/shopping?list=" + encodeURIComponent(list);
  }

  function isEmpty(entry) {
    return (
      entry.add === undefined &&
      entry.checked === undefined &&
      entry.need === undefined &&
      !entry.remove
    );
  }

  /** What of `entry` goes now: `{tick}`, or null. Held ticks wait. */
  function sendableParts(entry, withHeld) {
    const tick =
      entry.checked !== undefined && (withHeld || !entry.held) && !entry.remove;
    if (tick || entry.add !== undefined || entry.need !== undefined) {
      return { tick };
    }
    return entry.remove ? { tick: false } : null;
  }

  /** Each list's request (`shoppingOutbox.ts`'s `requestsFor`). */
  function requestsFor(entries, withHeld) {
    const out = [];
    const byList = new Map();
    for (const entry of entries.values()) {
      const parts = sendableParts(entry, Boolean(withHeld));
      if (!parts) continue;
      let request = byList.get(entry.list);
      if (!request || request.sent.size >= MAX_PER_REQUEST) {
        request = {
          list: entry.list,
          adds: [],
          patch: { check: [], uncheck: [], need: [], unneed: [], remove: [] },
          sent: new Map(),
        };
        byList.set(entry.list, request);
        out.push(request);
      }
      request.sent.set(entry.key, { rev: entry.rev, tick: parts.tick });
      if (entry.add !== undefined) {
        request.adds.push({ id: entry.id, text: entry.add });
      }
      if (entry.remove) {
        request.patch.remove.push(entry.id);
        continue;
      }
      if (parts.tick) {
        (entry.checked ? request.patch.check : request.patch.uncheck).push(
          entry.id,
        );
      }
      if (entry.need !== undefined) {
        (entry.need ? request.patch.need : request.patch.unneed).push(entry.id);
      }
    }
    return out;
  }

  function patchBody(request) {
    const body = {};
    let any = false;
    for (const name of Object.keys(request.patch)) {
      if (request.patch[name].length === 0) continue;
      body[name] = request.patch[name];
      any = true;
    }
    return any ? body : null;
  }

  function markSent(entries, request) {
    const next = new Map(entries);
    for (const key of request.sent.keys()) {
      const entry = next.get(key);
      if (entry && entry.add !== undefined && !entry.sent) {
        next.set(key, Object.assign({}, entry, { sent: true }));
      }
    }
    return next;
  }

  function changeOf(entry) {
    if (entry.add !== undefined) return "add";
    if (entry.checked !== undefined) return entry.checked ? "tick" : "untick";
    if (entry.need !== undefined) return entry.need ? "need" : "unneed";
    return "change";
  }

  function note(entry, reason, now, message) {
    const out = {
      at: now,
      list: entry.list,
      label: entry.label,
      change: changeOf(entry),
      reason: reason,
    };
    if (message !== undefined) out.message = message;
    return out;
  }

  /** After an answer (`shoppingOutbox.ts`'s `settle`). */
  function settle(entries, request, answer, now) {
    const next = new Map(entries);
    const notes = [];
    const lower = (ids) => new Set((ids || []).map((id) => id.toLowerCase()));
    const unknown = lower(answer.unknown);
    const gone = lower(answer.gone);
    for (const [key, sent] of request.sent) {
      const entry = next.get(key);
      if (!entry) continue;
      if (gone.has(entry.id) || unknown.has(entry.id)) {
        next.delete(key);
        if (!entry.remove) notes.push(note(entry, "removed", now));
        continue;
      }
      if (entry.rev !== sent.rev) {
        if (entry.add !== undefined) {
          const kept = Object.assign({}, entry);
          delete kept.add;
          delete kept.sent;
          if (isEmpty(kept)) next.delete(key);
          else next.set(key, kept);
        }
        continue;
      }
      const kept = Object.assign({}, entry);
      delete kept.add;
      delete kept.sent;
      delete kept.need;
      delete kept.remove;
      if (sent.tick) {
        delete kept.checked;
        delete kept.held;
        delete kept.heldAt;
      }
      if (isEmpty(kept)) next.delete(key);
      else next.set(key, kept);
    }
    return { entries: next, notes: notes };
  }

  /** A list's request refused outright: dropped, each named. */
  function refuse(entries, request, message, now) {
    const next = new Map(entries);
    const notes = [];
    for (const key of request.sent.keys()) {
      const entry = next.get(key);
      if (!entry) continue;
      next.delete(key);
      notes.push(note(entry, "refused", now, message));
    }
    return { entries: next, notes: notes };
  }

  function noteKey(n) {
    return [n.list, n.label, n.change, n.reason].join("\n");
  }

  function mergeNotes(before, added) {
    const byKey = new Map();
    for (const n of before.concat(added)) {
      byKey.delete(noteKey(n));
      byKey.set(noteKey(n), n);
    }
    return [...byKey.values()].slice(-MAX_NOTES);
  }

  function promised(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  function done(tx) {
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error("aborted"));
    });
  }

  /** The page's database (`shoppingOfflineDb.ts`), the same stores. */
  function idbStore(factory) {
    let db;
    const open = () => {
      db =
        db ||
        new Promise((resolve, reject) => {
          const request = factory.open(DB, VERSION);
          request.onupgradeneeded = () => {
            const made = request.result;
            if (!made.objectStoreNames.contains("outbox")) {
              made.createObjectStore("outbox", { keyPath: "key" });
            }
            if (!made.objectStoreNames.contains("lists")) {
              made.createObjectStore("lists", { keyPath: "list" });
            }
            if (!made.objectStoreNames.contains("meta")) {
              made.createObjectStore("meta");
            }
          };
          request.onsuccess = () => {
            const opened = request.result;
            opened.onversionchange = () => {
              opened.close();
              db = undefined;
            };
            resolve(opened);
          };
          request.onerror = () => reject(request.error);
        });
      return db;
    };
    return {
      async readOutbox() {
        const tx = (await open()).transaction("outbox", "readonly");
        const rows = await promised(tx.objectStore("outbox").getAll());
        return new Map(rows.map((row) => [row.key, row]));
      },
      async updateOutbox(change) {
        const tx = (await open()).transaction("outbox", "readwrite");
        const store = tx.objectStore("outbox");
        const result = await new Promise((resolve, reject) => {
          const read = store.getAll();
          read.onerror = () => reject(read.error);
          read.onsuccess = () => {
            const before = new Map(read.result.map((row) => [row.key, row]));
            let after;
            try {
              after = change(new Map(before));
            } catch (error) {
              tx.abort();
              reject(error);
              return;
            }
            for (const key of before.keys()) {
              if (!after.has(key)) store.delete(key);
            }
            for (const [key, entry] of after) {
              if (before.get(key) !== entry) store.put(entry);
            }
            resolve(after);
          };
        });
        await done(tx);
        return result;
      },
      async addNotes(added) {
        const tx = (await open()).transaction("meta", "readwrite");
        const store = tx.objectStore("meta");
        const before = (await promised(store.get("notes"))) || [];
        store.put(mergeNotes(before, added), "notes");
        await done(tx);
      },
    };
  }

  /**
   * Send the outbox (held ticks stay). Resolves "ok", or "signin" (signed
   * out: nothing to retry); rejects when the editor could not take it now,
   * so the browser tries the sync again later.
   */
  async function replay(options) {
    const store = options.store;
    const fetcher = options.fetch;
    const now = options.now || Date.now;
    const requests = requestsFor(await store.readOutbox(), false);
    let failed;
    for (const request of requests) {
      if (request.adds.length > 0) {
        await store.updateOutbox((entries) => markSent(entries, request));
      }
      const call = async (method, payload) => {
        let response;
        let body;
        try {
          response = await fetcher(apiUrl(request.list), {
            method: method,
            headers: { "content-type": "application/json" },
            credentials: "same-origin",
            body: JSON.stringify(payload),
          });
          body = await response.json().catch(() => null);
        } catch {
          return { outcome: "offline" };
        }
        if (response.ok && body && body.items) return { outcome: "ok", body };
        const said = body && body.error && body.error.message;
        if (response.status === 401 || response.status === 403) {
          return { outcome: "signin" };
        }
        if (response.status >= 500 || response.status === 409) {
          return { outcome: "retry" };
        }
        return {
          outcome: "refused",
          message: said || "Refused (" + response.status + ")",
        };
      };
      const answer = { unknown: [], gone: [] };
      let result = { outcome: "ok" };
      if (request.adds.length > 0) {
        result = await call("POST", { items: request.adds });
        if (result.outcome === "ok") answer.gone = result.body.gone || [];
      }
      const patch = patchBody(request);
      if (result.outcome === "ok" && patch) {
        result = await call("PATCH", patch);
        if (result.outcome === "ok") answer.unknown = result.body.unknown || [];
      }
      if (result.outcome === "ok") {
        let notes = [];
        await store.updateOutbox((entries) => {
          const settled = settle(entries, request, answer, now());
          notes = settled.notes;
          return settled.entries;
        });
        if (notes.length > 0) await store.addNotes(notes);
        continue;
      }
      if (result.outcome === "refused") {
        let notes = [];
        await store.updateOutbox((entries) => {
          const dropped = refuse(entries, request, result.message, now());
          notes = dropped.notes;
          return dropped.entries;
        });
        if (notes.length > 0) await store.addNotes(notes);
        continue;
      }
      failed = result.outcome;
      break;
    }
    if (options.announce) options.announce();
    if (failed === "signin") return "signin";
    if (failed) throw new Error("The editor could not take the outbox now");
    return "ok";
  }

  function announce() {
    try {
      const channel = new BroadcastChannel(CHANNEL);
      channel.postMessage({ type: "changed", from: "worker" });
      channel.close();
    } catch {
      /* No channel: the page reads the outbox again when shown. */
    }
  }

  if (typeof scope.addEventListener === "function") {
    scope.addEventListener("sync", (event) => {
      if (event.tag !== TAG) return;
      event.waitUntil(
        replay({
          store: idbStore(scope.indexedDB),
          fetch: (url, init) => scope.fetch(url, init),
          announce: announce,
        }),
      );
    });
  }

  scope.swShopping = {
    TAG,
    requestsFor,
    patchBody,
    markSent,
    settle,
    refuse,
    mergeNotes,
    idbStore,
    replay,
  };
})(self);
