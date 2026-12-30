/**
 * 64d: the `/shopping` page's sync — the outbox (`shoppingOutbox.ts`) kept
 * in this device's store (`shoppingOfflineDb.ts`) and sent to
 * `/api/shopping`, outside React so it can be tested with a fake `fetch`,
 * a store in memory and fake timers. It replaces 35's `TickSync`; the rule
 * is still **never lose a change**:
 *
 * - Every change is applied on the page at once and written to the store
 *   before it is sent (one transaction per change, in the order made). It
 *   leaves the store only when the server's answer confirms it, or says it
 *   can't apply (D3: a note).
 * - Ticks go after `FLUSH_DELAY_MS` of quiet, as one PATCH; other changes
 *   (an add, a removal, "need") go at once. A list's adds go first, as one
 *   POST with the ids this device minted (D2), then its changes, one PATCH.
 * - **Replayed** when the page loads, when the device comes back online,
 *   when the page is shown again, after a failure with backoff — and by the
 *   service worker's Background Sync where the browser has it, page or no
 *   page.
 * - A dropped connection is **offline** (the editor unreachable — on a
 *   phone's mobile data `navigator.onLine` still says online): the changes
 *   wait and the page's online-only actions are off (D1). A 5xx, `busy` or
 *   409 is retried with backoff. A 401 or 403 is **sign in**: the changes are
 *   kept, nothing is retried until a page signs in again. Any other 4xx
 *   drops that list's batch with a note, so one bad change can't hold the
 *   outbox forever.
 * - **Held ticks** (38d, D4): the same outbox, the entries marked held; only
 *   `done()` ("Done shopping") sends them — that list's alone — and a failed
 *   `done()` keeps them held and says so.
 * - **A week** (39-D3): a tick, untick or need not sent within a week is
 *   dropped and named, held or not (`expireStale`).
 * - **Whose** (69d review): the outbox is one account's. A page made for
 *   another account than the store's owner sends nothing; the store is
 *   bound to the signed-in account on every load (`bindShoppingSession`).
 * - **One sender at a time**: every send, the page's, another tab's or the
 *   worker's, holds the `recipe-shopping-outbox` lock and reads the outbox
 *   afresh inside it.
 * - Every call gives up after `CALL_TIMEOUT_MS` (unreachable); while the
 *   editor is unreachable and the page shown, it is asked again every
 *   `REPROBE_MS`.
 * - **Journalled first** (69x, from PR #42): a change is written to the
 *   `journal` (`localStorage`) synchronously, before anything awaits, and
 *   taken out once IndexedDB has it, so a page swiped away a moment after
 *   a tick keeps it; `attach()` replays what a page that went away left
 *   (`replayJournal`), its owner's alone. Each goes into the outbox at most
 *   once (`ShoppingOfflineStore.applyJournal`).
 */
import { FLUSH_DELAY_MS, retryDelay } from "./shoppingTickQueue";
import { inventoryKey } from "./inventoryText";
import type { ShoppingItem } from "./shoppingTypes";
import {
  applyChange,
  CALL_TIMEOUT_MS,
  expireStale,
  markSent,
  sendableNow,
  SHOPPING_OWNER_HEADER,
  outboxKey,
  outcomeOf,
  patchBody,
  pendingTicks,
  refuse,
  release,
  requestsFor,
  settle,
  splitAdds,
  hasSendable,
  settleShelf,
  shelfBody,
  shelfRequests,
  type ExpiredChange,
  type OutboxChange,
  type OutboxEntry,
  type OutboxNote,
  type OutboxRequest,
  type SendOutcome,
  type ShelfRequest,
  type WithHeld,
} from "./shoppingOutbox";
import {
  journalChange,
  journalName,
  replayJournal,
  withOutboxLock,
  writeJournalled,
  type JournalStorage,
  type ShoppingOfflineStore,
} from "./shoppingOfflineDb";

/** While the editor is unreachable and the page shown, ask again this often. */
export const REPROBE_MS = 45_000;

/** A signal that gives up after `CALL_TIMEOUT_MS`, where the browser has one. */
export function callTimeout(): AbortSignal | undefined {
  return typeof AbortSignal !== "undefined" &&
    typeof AbortSignal.timeout === "function"
    ? AbortSignal.timeout(CALL_TIMEOUT_MS)
    : undefined;
}

function pageShown(): boolean {
  return (
    typeof document === "undefined" || document.visibilityState !== "hidden"
  );
}

/**
 * `/api/shopping`, with `?list=` for a saved list (50d). Here, not in the
 * pure outbox: only the sender names the shopping API's URL (67t's seam).
 */
export function shoppingApiUrl(list: string): string {
  return list === "main"
    ? "/api/shopping"
    : `/api/shopping?list=${encodeURIComponent(list)}`;
}

/** Where what was bought goes: what's on hand (`docs/shopping-shelf.md`). */
export const SHELF_API_URL = "/api/inventory";

/**
 * `held`: ticks waiting for "Done shopping" (38d). `offline`: the editor
 * can't be reached. `signin`: it answered "signed out" — the changes wait
 * for a sign-in.
 */
export type SyncStatus =
  | "idle"
  | "pending"
  | "held"
  | "saving"
  | "retrying"
  | "offline"
  | "signin"
  | "error";

export interface OutboxSyncSnapshot {
  /** Every list's entries (the page overlays its own). */
  entries: ReadonlyMap<string, OutboxEntry>;
  /** Item id → the tick not yet saved, on the page's list. */
  pending: ReadonlyMap<string, boolean>;
  status: SyncStatus;
  error?: string;
  /** 39-D3: this list's ticks and needs dropped as over a week old. */
  expired?: ExpiredChange[];
  /** D3: changes the editor couldn't apply, until dismissed. */
  notes: OutboxNote[];
  /** False once a request found the editor unreachable, until one reaches it. */
  reachable: boolean;
}

export interface OutboxSyncOptions {
  /** The page's list (`main`, or a saved list's id). */
  list: string;
  store: ShoppingOfflineStore;
  fetch: typeof fetch;
  hold?: boolean;
  now?: () => number;
  /**
   * The server's items for the page's list after a write it answered, with
   * the server's clock then (its `Date`, ms; undefined when absent).
   */
  onItems(
    items: ShoppingItem[],
    at: number | undefined,
    removedLayers?: string[],
  ): void;
  /**
   * What's on hand after the shelf's changes went, and of those things the
   * ones the editor had already.
   */
  onShelf?(items: string[], had: string[]): void;
  onChange(snapshot: OutboxSyncSnapshot): void;
  /** Ask the worker to send the outbox later (Background Sync). */
  backgroundSync?(): void;
  /** Tell the other tabs the outbox changed. */
  announce?(): void;
  /** Where to ask "is the editor there?" (`probe`). */
  probeUrl?: string;
  /**
   * The editor's own probe (69c's `editorReachable`: the body read, a 5 s
   * timeout), used instead of the GET to `probeUrl` where it is given.
   */
  reachable?: () => Promise<boolean>;
  /**
   * Whose page this is (`sessionKeyOf`): nothing is sent unless the store's
   * owner is the same. Unset (tests), no check.
   */
  owner?: string;
  /** While unreachable, ask again this often (`REPROBE_MS`). */
  reprobeMs?: number;
  /**
   * 69x: where each change is journalled before the store has it — the
   * page's `localStorage` (`pageJournal`). Unset, no journal.
   */
  journal?: JournalStorage;
}

interface ServerAnswer {
  items?: ShoppingItem[];
  unknown?: string[];
  gone?: string[];
  removedLayers?: string[];
  error?: { message?: string; code?: string };
}

/** `PATCH /api/inventory`'s: the whole list, and what this write added. */
interface ShelfAnswer {
  items?: string[];
  added?: string[];
  error?: { message?: string; code?: string };
}

type Outcome = SendOutcome;

const UNREACHABLE = "Couldn't reach the editor";

export class OutboxSync {
  /** The store's outbox as last read or written. */
  private persisted = new Map<string, OutboxEntry>();
  /** Changes made and not yet in the store, in order. */
  private queued: ((
    entries: Map<string, OutboxEntry>,
  ) => Map<string, OutboxEntry>)[] = [];
  /** The store's writes, one at a time. */
  private chain: Promise<void> = Promise.resolve();
  private inFlight: Promise<boolean> | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private reprobeTimer: ReturnType<typeof setTimeout> | undefined;
  private attempts = 0;
  private attached = false;
  /** Its page has gone (`detach`): there is nobody to tell. */
  private gone = false;
  private hold: boolean;
  private sending = false;
  private retrying = false;
  private reachable = true;
  /**
   * How often the page was told it is offline: an answer to a request sent
   * before the last time says nothing about now (`answered`).
   */
  private cutOffs = 0;
  private signin = false;
  private error: string | undefined;
  private expired: ExpiredChange[] = [];
  private notes: OutboxNote[] = [];

  constructor(private readonly options: OutboxSyncOptions) {
    this.hold = Boolean(options.hold);
  }

  /** The outbox as the page shows it: the store's, with the changes queued. */
  entries(): Map<string, OutboxEntry> {
    return this.queued.reduce(
      (entries, change) => change(entries),
      new Map(this.persisted),
    );
  }

  snapshot(): OutboxSyncSnapshot {
    const entries = this.entries();
    return {
      entries,
      pending: pendingTicks(entries, this.options.list),
      status: this.status(entries),
      error: this.error,
      ...(this.expired.length > 0 ? { expired: this.expired } : {}),
      notes: this.notes,
      reachable: this.reachable,
    };
  }

  private status(entries: Map<string, OutboxEntry>): SyncStatus {
    if (this.signin) return "signin";
    if (this.sending) return "saving";
    if (!this.reachable) return "offline";
    if (this.retrying) return "retrying";
    if (this.error) return "error";
    if (hasSendable(entries)) return "pending";
    const list = this.options.list;
    for (const entry of entries.values()) {
      if (entry.list === list && entry.held) return "held";
    }
    return "idle";
  }

  /**
   * The page mounted: read the store — ticks and needs over a week old
   * dropped (39-D3) — and send what waits, unless it is held.
   */
  async attach(): Promise<void> {
    this.attached = true;
    this.gone = false;
    await this.replayJournal();
    await this.reread();
    await this.expire();
    this.emit();
    if (hasSendable(this.entries())) this.schedule(0);
  }

  /**
   * 69x: what a page that went away journalled and never wrote, into the
   * store — this page's owner's alone; another account's is dropped — under
   * the senders' lock, so no send reads the outbox halfway.
   */
  private async replayJournal(): Promise<void> {
    const journal = this.options.journal;
    if (!journal) return;
    await this.chain;
    try {
      await withOutboxLock(() =>
        replayJournal(this.options.store, this.options.owner ?? null, journal),
      );
    } catch {
      /* The store failed: the journal stays for the next load. */
    }
  }

  /** Ticks and needs over a week old dropped, and named if this list's. */
  private async expire(): Promise<void> {
    const now = this.now();
    const list = this.options.list;
    /* This list's alone: another list's are named by its own page. */
    const { expired } = expireStale(this.entries(), now, undefined, list);
    if (expired.length === 0) return;
    const mine = expired;
    const seen = new Set(this.expired.map((c) => `${c.id}\n${c.what}`));
    this.expired = [
      ...this.expired,
      ...mine.filter((c) => !seen.has(`${c.id}\n${c.what}`)),
    ];
    await this.mutate(
      (entries) => expireStale(entries, now, undefined, list).entries,
    );
  }

  /** The page is going away: what waits is in the store; send it now. */
  detach(): void {
    this.clearTimer();
    this.clearReprobe();
    this.flushNow();
    this.attached = false;
    this.gone = true;
  }

  /**
   * Another tab or the worker changed the store (its BroadcastChannel word):
   * read it again, so this page shows what they did.
   */
  async refresh(): Promise<void> {
    await this.reread();
    this.emit();
  }

  private async reread(): Promise<void> {
    await this.chain;
    try {
      const [entries, notes] = await Promise.all([
        this.options.store.readOutbox(),
        this.options.store.readNotes(),
      ]);
      this.persisted = entries;
      this.notes = notes;
    } catch {
      /* The store failed: what this page has in memory stands. */
    }
  }

  /** The `holdTicks` switch changed (38d). */
  setHold(hold: boolean): void {
    if (hold === this.hold) return;
    this.hold = hold;
    const list = this.options.list;
    const now = this.now();
    if (hold) {
      /* What waits to be sent joins the held ticks. */
      void this.mutate((entries) => {
        const next = new Map(entries);
        for (const [key, entry] of next) {
          if (entry.list !== list || entry.checked === undefined) continue;
          if (entry.held) continue;
          next.set(key, { ...entry, held: true, tickAt: entry.tickAt ?? now });
        }
        return next;
      });
      this.error = undefined;
      this.emit();
      return;
    }
    /* Off: what was held is sent, the usual way. */
    void this.mutate((entries) => release(entries, list));
    this.emit();
    this.schedule(FLUSH_DELAY_MS);
  }

  /** Make a change: on the page now, in the store next, sent soon. */
  change(change: OutboxChange, label: (id: string) => string): void {
    const now = this.now();
    const held =
      (change.kind === "check" || change.kind === "uncheck") && this.hold;
    const made: OutboxChange =
      change.kind === "check" || change.kind === "uncheck"
        ? { ...change, held }
        : change;
    const name = this.journal(made, label, now);
    void this.mutate(
      (entries) => applyChange(entries, this.options.list, made, label, now),
      name,
    );
    this.emit();
    if (held) return;
    const ticks = change.kind === "check" || change.kind === "uncheck";
    if (!this.retrying || this.attempts === 0) {
      this.schedule(ticks ? FLUSH_DELAY_MS : 0);
    }
  }

  /**
   * 69x: `change` into the journal at once, synchronously — before any
   * await — with the labels its items have now. Its name, or undefined
   * with no journal.
   */
  private journal(
    change: OutboxChange,
    label: (id: string) => string,
    at: number,
  ): string | undefined {
    const { journal, owner } = this.options;
    /* No owner, no journal: an entry no one's would never be replayed. */
    if (!journal || !owner) return undefined;
    const ids =
      change.kind === "add" ? [change.id] : "ids" in change ? change.ids : [];
    const n = journalName();
    const written = journalChange(journal, {
      n,
      owner,
      list: this.options.list,
      change,
      labels: Object.fromEntries(ids.map((id) => [id, label(id)])),
      at,
    });
    /* Full (L5) or refused: the store alone, as before the journal. */
    return written ? n : undefined;
  }

  tick(
    ids: readonly string[],
    checked: boolean,
    label: (id: string) => string,
  ) {
    this.change({ kind: checked ? "check" : "uncheck", ids }, label);
  }

  /**
   * "Done shopping" (38d): every held tick of this list — not another
   * list's — sent now, with what else waits. `ok` is false when it failed —
   * the ticks stay held (offline: they are released, keeping their times, to
   * go when the editor is back) and the snapshot says why.
   */
  async done(): Promise<{ ok: boolean; sent: number; released?: true }> {
    await this.refresh();
    await this.expire();
    this.emit();
    const list = this.options.list;
    const count = pendingTicks(this.entries(), list).size;
    const ok = await this.flush({ withHeld: list });
    const letGo = !ok && !this.reachable && this.attached;
    if (letGo) {
      /* Done while offline: they go the moment the editor is back. */
      await this.mutate((entries) => release(entries, list));
      this.options.backgroundSync?.();
      this.emit();
    }
    const left = pendingTicks(this.entries(), list).size;
    return {
      ok: ok && left === 0,
      sent: ok ? count - left : 0,
      ...(letGo ? { released: true as const } : {}),
    };
  }

  /** Items gone from the list another way (a refresh, a recipe removed). */
  forget(ids: readonly string[]): void {
    const list = this.options.list;
    const keys = new Set(ids.map((id) => outboxKey(list, id)));
    if (![...this.entries().keys()].some((key) => keys.has(key))) return;
    void this.mutate((entries) => {
      const next = new Map(entries);
      for (const key of keys) next.delete(key);
      return next;
    });
    this.emit();
  }

  /** The page dismissed the "older than a week" notice (39-D3). */
  dismissExpired(): void {
    if (this.expired.length === 0) return;
    this.expired = [];
    this.emit();
  }

  /** The page dismissed the "couldn't apply" note (D3). */
  dismissNotes(): void {
    this.notes = [];
    void this.options.store.clearNotes().catch(() => undefined);
    this.emit();
  }

  /** The person dismissed the error banner: the status reads it no more. */
  dismissError(): void {
    this.error = undefined;
    this.emit();
  }

  /**
   * Is the editor there? One small GET; a reply of any kind is yes. Back from
   * unreachable, what waits is sent. True is the editor there now: an answer
   * that was on its way when the browser went offline is not.
   */
  async probe(): Promise<boolean> {
    const sentAt = this.cutOffs;
    if (this.options.reachable) {
      const up = await this.options.reachable().catch(() => false);
      if (!up) {
        this.setReachable(false);
        this.scheduleReprobe();
        return false;
      }
      return this.answered(sentAt);
    }
    try {
      const response = await this.options.fetch(
        this.options.probeUrl ?? "/api/version",
        {
          cache: "no-store",
          credentials: "same-origin",
          signal: callTimeout(),
        },
      );
      /*
       * Read to the end: a body never read keeps the request open in
       * Chrome (no `loadingFinished`), and a page that never goes quiet.
       */
      await response.text();
    } catch {
      this.setReachable(false);
      this.scheduleReprobe();
      return false;
    }
    return this.answered(sentAt);
  }

  /**
   * The editor answered a request sent when `cutOffs` was `sentAt`: back
   * from unreachable, what waits is sent. If the browser has gone offline
   * since, the answer is from before that, and the page stays offline until
   * the next look (`scheduleReprobe`). Without this a page opened just as
   * the phone left the network said nothing until its next change
   * (`shopping-offline.spec`, 22 retries in 147 CI runs).
   */
  private answered(sentAt: number): boolean {
    if (sentAt !== this.cutOffs) return this.reachable;
    const was = this.reachable;
    this.setReachable(true);
    if (!was && hasSendable(this.entries())) this.schedule(0);
    return true;
  }

  /** The browser says it is offline (or a server action could not go). */
  markUnreachable(): void {
    this.cutOffs += 1;
    this.setReachable(false);
  }

  private setReachable(reachable: boolean): void {
    if (this.reachable === reachable) return;
    this.reachable = reachable;
    if (reachable) {
      this.attempts = 0;
      this.clearReprobe();
    } else {
      this.scheduleReprobe();
    }
    this.emit();
  }

  /** Unreachable and shown: ask again in a while (the page asks when shown). */
  private scheduleReprobe(): void {
    if (!this.attached || this.reprobeTimer !== undefined) return;
    this.reprobeTimer = setTimeout(() => {
      this.reprobeTimer = undefined;
      if (this.reachable || !this.attached) return;
      if (pageShown()) void this.probe();
    }, this.options.reprobeMs ?? REPROBE_MS);
  }

  private clearReprobe(): void {
    if (this.reprobeTimer !== undefined) clearTimeout(this.reprobeTimer);
    this.reprobeTimer = undefined;
  }

  /**
   * Send until nothing sendable waits: wait for a request in flight, then
   * send what was made meanwhile. Stops at a failure (a retry is scheduled,
   * or the status says why). True when it all went.
   */
  async flush({
    withHeld = false,
    keepalive = false,
  }: { withHeld?: WithHeld; keepalive?: boolean } = {}): Promise<boolean> {
    this.clearTimer();
    for (let round = 0; round < 20; round++) {
      if (this.inFlight) {
        await this.inFlight;
        continue;
      }
      await this.chain;
      if (!hasSendable(this.entries(), undefined, withHeld)) return true;
      const flight = this.sendAll(withHeld, keepalive);
      this.inFlight = flight;
      const ok = await flight.finally(() => {
        if (this.inFlight === flight) this.inFlight = null;
      });
      if (!ok) return false;
    }
    return !hasSendable(this.entries(), undefined, withHeld);
  }

  /**
   * The page is hidden or leaving: send at once with `keepalive`, and ask
   * the worker to send whatever this misses. Holding, the held ticks stay.
   */
  flushNow(): void {
    if (!hasSendable(this.entries())) return;
    this.options.backgroundSync?.();
    void this.flush({ keepalive: true });
  }

  private async sendAll(withHeld: WithHeld, keepalive: boolean) {
    const sentAt = this.cutOffs;
    this.sending = true;
    this.emit();
    let failure: Outcome | undefined;
    let message: string | undefined;
    try {
      const send = async () => {
        /* Another account's outbox, or this page another account's: no. */
        if (!(await this.ownerMatches())) {
          return { failure: "signin" as Outcome, message: undefined };
        }
        /* Afresh, inside the lock: another sender may have settled some. */
        await this.reread();
        await this.expire();
        /* Another list's week-old changes wait for its page to name them. */
        const requests = requestsFor(sendableNow(this.entries(), this.now()), {
          withHeld,
        });
        /* The page's list first: what the person is looking at. */
        requests.sort(
          (a, b) =>
            Number(b.list === this.options.list) -
            Number(a.list === this.options.list),
        );
        for (const request of requests) {
          const result = await this.sendOne(request, keepalive);
          if (result.outcome === "ok") continue;
          if (result.outcome === "refused") continue;
          return { failure: result.outcome, message: result.message };
        }
        for (const request of shelfRequests(this.entries())) {
          const result = await this.sendShelf(request, keepalive);
          if (result.outcome === "ok" || result.outcome === "refused") continue;
          return { failure: result.outcome, message: result.message };
        }
        return { failure: undefined, message: undefined };
      };
      /*
       * A page going away (`keepalive`) can't wait for the lock: if another
       * sender holds it, that one sends, and Background Sync is already
       * asked for (69d review).
       */
      ({ failure, message } = (await withOutboxLock(send, {
        ifAvailable: keepalive,
      })) ?? { failure: undefined, message: undefined });
    } finally {
      this.sending = false;
    }
    if (!failure) {
      this.attempts = 0;
      this.retrying = false;
      this.error = undefined;
      this.signin = false;
      if (sentAt === this.cutOffs) this.setReachable(true);
      this.emit();
      this.options.announce?.();
      return true;
    }
    this.fail(failure, message, withHeld);
    return false;
  }

  /** The store's owner is this page's (no owner given: no check). */
  private async ownerMatches(): Promise<boolean> {
    const owner = this.options.owner;
    if (owner === undefined) return true;
    /* In memory (no IndexedDB, or it failed): only this page wrote it. */
    if (!this.options.store.persistent) return true;
    try {
      return (await this.options.store.readOwner()) === owner;
    } catch {
      return false;
    }
  }

  private async sendOne(
    request: OutboxRequest,
    keepalive: boolean,
  ): Promise<{ outcome: Outcome; message?: string }> {
    const url = shoppingApiUrl(request.list);
    if (request.adds.length > 0) {
      await this.mutate((entries) => markSent(entries, request));
    }
    const gone: string[] = [];
    let last: { body: ServerAnswer; at: number | undefined } | undefined;
    const call = async (method: "POST" | "PATCH", payload: unknown) => {
      const answer = await this.call<ServerAnswer>(
        url,
        method,
        payload,
        keepalive,
      );
      if (answer.outcome === "ok") last = answer;
      return answer;
    };

    let sending = request;
    if (request.adds.length > 0) {
      const added = await call("POST", { items: request.adds });
      if (added.outcome === "ok") {
        gone.push(...(added.body.gone ?? []));
      } else if (added.outcome === "refused") {
        /* The adds alone are refused (named); the other changes still go. */
        const { adds, rest } = splitAdds(request);
        await this.refused(adds, added);
        sending = rest;
      } else {
        return added;
      }
    }
    let unknown: string[] = [];
    const patch = patchBody(sending);
    if (patch) {
      const patched = await call("PATCH", patch);
      if (patched.outcome !== "ok") return this.refused(sending, patched);
      unknown = patched.body.unknown ?? [];
    }
    const now = this.now();
    let notes: OutboxNote[] = [];
    await this.mutate((entries) => {
      const settled = settle(entries, sending, { unknown, gone }, now);
      notes = settled.notes;
      return settled.entries;
    });
    if (notes.length > 0) await this.addNotes(notes);
    const answer = last as
      { body: ServerAnswer; at: number | undefined } | undefined;
    if (answer && request.list === this.options.list && answer.body.items) {
      this.options.onItems(
        answer.body.items,
        answer.at,
        answer.body.removedLayers,
      );
    }
    return { outcome: "ok" };
  }

  /** One call to the editor, its answer sorted (`outcomeOf`). */
  private async call<Body extends { error?: { message?: string } }>(
    url: string,
    method: "POST" | "PATCH",
    payload: unknown,
    keepalive: boolean,
  ): Promise<
    | { outcome: "ok"; body: Body; at: number | undefined }
    | { outcome: Exclude<Outcome, "ok">; message?: string }
  > {
    let response: Response;
    let body: Body | null;
    try {
      response = await this.options.fetch(url, {
        method,
        headers: {
          "content-type": "application/json",
          /* Whose outbox: the editor refuses another account's (409). */
          ...(this.options.owner
            ? { [SHOPPING_OWNER_HEADER]: this.options.owner }
            : {}),
        },
        credentials: "same-origin",
        body: JSON.stringify(payload),
        keepalive,
        signal: callTimeout(),
      });
      body = (await response.json().catch(() => null)) as Body | null;
    } catch {
      return { outcome: "offline" };
    }
    const outcome = outcomeOf(response.status, body);
    if (outcome === "ok" && body) {
      const date = Date.parse(response.headers.get("date") ?? "");
      return { outcome, body, at: Number.isFinite(date) ? date : undefined };
    }
    const said = body?.error?.message;
    if (outcome === "ok" || outcome === "retry") {
      return {
        outcome: "retry",
        message:
          said ??
          (response.ok
            ? "The editor's answer wasn't the list"
            : `Could not save (${response.status} ${response.statusText})`),
      };
    }
    if (outcome === "signin") return { outcome, message: said };
    /* Another account's session (409 `owner`): kept, not sent, as signed
     * out — the owner's next sign-in sends it. */
    if (outcome === "owner") return { outcome: "signin", message: said };
    return {
      outcome: "refused",
      message: said ?? `Refused (${response.status})`,
    };
  }

  /** What was bought, onto the shelf: one PATCH, one commit. */
  private async sendShelf(
    request: ShelfRequest,
    keepalive: boolean,
  ): Promise<{ outcome: Outcome; message?: string }> {
    await this.mutate((entries) => markSent(entries, request));
    const answer = await this.call<ShelfAnswer>(
      SHELF_API_URL,
      "PATCH",
      shelfBody(request),
      keepalive,
    );
    if (answer.outcome !== "ok") return this.refused(request, answer);
    const added = answer.body.added ?? request.add;
    await this.mutate((entries) => settleShelf(entries, request, added));
    const fresh = new Set(added.map(inventoryKey));
    this.options.onShelf?.(
      answer.body.items ?? [],
      request.add.filter((item) => !fresh.has(inventoryKey(item))),
    );
    return { outcome: "ok" };
  }

  /** A failed call: a refusal drops the batch with notes; the rest wait. */
  private async refused(
    request: OutboxRequest | ShelfRequest,
    result: { outcome: Outcome; message?: string },
  ): Promise<{ outcome: Outcome; message?: string }> {
    if (result.outcome !== "refused") return result;
    const now = this.now();
    let notes: OutboxNote[] = [];
    await this.mutate((entries) => {
      const dropped = refuse(
        entries,
        request,
        result.message ?? "refused",
        now,
      );
      notes = dropped.notes;
      return dropped.entries;
    });
    await this.addNotes(notes);
    return result;
  }

  private async addNotes(notes: OutboxNote[]): Promise<void> {
    try {
      this.notes = await this.options.store.addNotes(notes);
    } catch {
      this.notes = [...this.notes, ...notes];
    }
    this.emit();
  }

  private fail(
    outcome: Outcome,
    message: string | undefined,
    withHeld: WithHeld,
  ): void {
    this.retrying = false;
    if (outcome === "signin") {
      this.signin = true;
      this.attempts = 0;
      this.error = undefined;
      this.emit();
      return;
    }
    if (outcome === "offline") {
      this.setReachable(false);
      this.options.backgroundSync?.();
    } else if (withHeld && this.hold && this.heldWaiting()) {
      /*
       * "Done shopping" is a press, not a background job: a refusal says
       * so and keeps the ticks held. (Offline, `done()` lets them go when
       * the editor is back instead.)
       */
      this.error = `${(message ?? UNREACHABLE).replace(/[.\s]+$/, "")}. Your ticks are kept on this device — press Done shopping to try again.`;
      this.attempts = 0;
      this.emit();
      return;
    }
    if (!this.attached) {
      this.emit();
      return;
    }
    this.retrying = true;
    this.schedule(retryDelay(this.attempts));
    this.attempts += 1;
    this.emit();
  }

  /** Held ticks of this list still waiting. */
  private heldWaiting(): boolean {
    for (const entry of this.entries().values()) {
      if (entry.list === this.options.list && entry.held) return true;
    }
    return false;
  }

  /**
   * Change the outbox: applied to what the page shows at once, then written
   * to the store — read, change, write, in one transaction, so another tab's
   * or the worker's entries are kept — one change at a time, in order.
   */
  private mutate(
    change: (entries: Map<string, OutboxEntry>) => Map<string, OutboxEntry>,
    journalled?: string,
  ): Promise<void> {
    this.queued.push(change);
    const run = this.chain.then(async () => {
      try {
        const journal = this.options.journal;
        /*
         * 69x: a journalled change goes in as its journal entry — once,
         * unless another tab's replay already applied it — and leaves the
         * journal when IndexedDB has it.
         */
        this.persisted =
          journalled !== undefined && journal
            ? await writeJournalled(this.options.store, journal, journalled)
            : await this.options.store.updateOutbox(change);
      } catch {
        /* The store failed: keep it in memory, as the page shows it. */
        this.persisted = change(new Map(this.persisted));
      }
      this.queued.shift();
    });
    this.chain = run.catch(() => undefined);
    return this.chain;
  }

  private schedule(delay: number): void {
    this.clearTimer();
    if (!this.attached) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.flush();
    }, delay);
  }

  private clearTimer(): void {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
  }

  private now(): number {
    return (this.options.now ?? Date.now)();
  }

  private emit(): void {
    /* A look for the editor, or a send, can answer after the page has gone. */
    if (this.gone) return;
    this.options.onChange(this.snapshot());
  }
}
