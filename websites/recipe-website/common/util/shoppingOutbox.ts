/**
 * 64d: the shopping list's outbox — every change the page can make offline,
 * kept on the device until the server confirms it (D1–D4). One queue: ticks,
 * held ticks (38d), "buy even if on hand", a store, a removal and a typed
 * line all wait here, and nothing else does.
 *
 * - **Kept until confirmed.** A change is written to the store (IndexedDB in
 *   the browser, `shoppingOfflineDb.ts`) as it is made, and leaves it only
 *   when an answer from the server settles it — offline, a closed app or a
 *   request that died with the page loses nothing.
 * - **One op per item and field.** A second tick of an item replaces the
 *   first; a removal drops whatever else was queued for the item, a queued
 *   add included (the removal is still sent, in case that add is in flight).
 * - **Sent as what was done, when.** Each op carries its device time (`at`);
 *   a request carries the device's clock as it is sent (`sentAt`), so the
 *   server reads the times on its own clock (`deviceTimeOnServer`). Adds go
 *   first, as `POST {items: [{id, text, at}]}` with an id minted here (D2),
 *   then `PATCH {ops}`.
 * - **The newer change wins.** The server skips an op older than the item's
 *   last change and names it in `skipped`; an op for an item removed
 *   elsewhere comes back `unknown`; an add of an item removed since comes
 *   back `removedSince`. Each is a "couldn't apply" note (`notes`), never a
 *   retry. A removal beats everything.
 * - **Held ticks** (38d, D4): while holding, ticks are not sent until
 *   `done()` ("Done shopping"); other changes still go. A held tick older
 *   than a week is dropped and named (`expired`, 39-D3).
 * - **Failures.** No connection: kept, retried with backoff, and sent at once
 *   when the page sees `online`. Signed out (401/403): kept, `signed-out`.
 *   Busy or a 5xx: retried. A request the server refuses as malformed (other
 *   4xx) can never apply: its ops are dropped and named in a note.
 *
 * Pure apart from the injected `fetch`, store and timers.
 */
import { ulid } from "@discontent/cms/util/ulid";
import {
  FLUSH_DELAY_MS,
  HELD_TICKS_MAX_AGE_MS,
  retryDelay,
} from "./shoppingTickQueue";
import type { ShoppingItem } from "./shoppingTypes";

export type OutboxKind =
  "check" | "uncheck" | "need" | "unneed" | "store" | "remove" | "add";

/** The part of an item an op sets: one op per item and field is kept. */
type Field = "tick" | "need" | "store" | "remove" | "add";

const FIELD: Record<OutboxKind, Field> = {
  check: "tick",
  uncheck: "tick",
  need: "need",
  unneed: "need",
  store: "store",
  remove: "remove",
  add: "add",
};

export interface OutboxOp {
  /** `<list>|<field>|<item id>`: the store's key. */
  key: string;
  list: string;
  kind: OutboxKind;
  /** The item's id; for an add, the id minted for it here (D2). */
  id: string;
  /** When it was made, on this device's clock (ms). */
  at: number;
  /** Unique per change: settling deletes an op only if it is still this one. */
  seq: number;
  /** An add's line. */
  text?: string;
  /** A store op's store; `null` takes the item off any store. */
  store?: string | null;
}

/** What the page asks for: an op without its bookkeeping. */
export type OutboxChange =
  | { kind: "check" | "uncheck" | "need" | "unneed" | "remove"; id: string }
  | { kind: "store"; id: string; store: string | null }
  | { kind: "add"; id: string; text: string };

export function opKey(list: string, kind: OutboxKind, id: string): string {
  return `${list}|${FIELD[kind]}|${id}`;
}

/** A new item's id, as the server mints them: a lowercase ULID (D2). */
export function newItemId(now: number = Date.now()): string {
  return ulid(now).toLowerCase();
}

/**
 * `next` queued over `ops` (keyed by `key`): what to put and which keys to
 * drop. A removal drops the item's other ops, its queued add included; an op
 * for an item whose removal is queued is not kept.
 */
export function queueOps(
  ops: ReadonlyMap<string, OutboxOp>,
  next: readonly OutboxOp[],
): { put: OutboxOp[]; drop: string[] } {
  const work = new Map(ops);
  const put = new Map<string, OutboxOp>();
  const drop = new Set<string>();
  for (const op of next) {
    if (op.kind === "remove") {
      for (const field of ["tick", "need", "store", "add"] as const) {
        const key = `${op.list}|${field}|${op.id}`;
        if (work.has(key) || put.has(key)) {
          work.delete(key);
          put.delete(key);
          drop.add(key);
        }
      }
    } else if (op.kind !== "add" && work.has(opKey(op.list, "remove", op.id))) {
      continue;
    }
    work.set(op.key, op);
    put.set(op.key, op);
    drop.delete(op.key);
  }
  return { put: [...put.values()], drop: [...drop] };
}

/**
 * The list as this device shows it: the server's items with the queued ops
 * over them — ticks, flags and stores set, removed items gone, typed lines
 * added at the end in the order they were made.
 */
export function applyOps(
  items: readonly ShoppingItem[],
  ops: Iterable<OutboxOp>,
): ShoppingItem[] {
  const all = [...ops];
  if (all.length === 0) return [...items];
  const byId = new Map<string, OutboxOp[]>();
  for (const op of all) {
    const list = byId.get(op.id) ?? [];
    list.push(op);
    byId.set(op.id, list);
  }
  const patch = (item: ShoppingItem): ShoppingItem | undefined => {
    const mine = byId.get(item.id);
    if (!mine) return item;
    let next: ShoppingItem = item;
    for (const op of mine) {
      if (op.kind === "remove") return undefined;
      if (op.kind === "add") continue;
      next = { ...next };
      if (op.kind === "check") next.checked = true;
      else if (op.kind === "uncheck") delete next.checked;
      else if (op.kind === "need") next.need = true;
      else if (op.kind === "unneed") delete next.need;
      else if (op.kind === "store") {
        if (op.store) next.store = op.store;
        else delete next.store;
      }
    }
    return next;
  };
  const present = new Set(items.map((item) => item.id));
  const out = items.flatMap((item) => {
    const next = patch(item);
    return next ? [next] : [];
  });
  const adds = all
    .filter((op) => op.kind === "add" && !present.has(op.id))
    .sort((a, b) => a.seq - b.seq);
  for (const add of adds) {
    const item = patch({ id: add.id, text: add.text ?? "", manual: true });
    if (item) out.push(item);
  }
  return out;
}

/** Item id → the tick still to be saved (the page's `pending`). */
export function pendingTicks(ops: Iterable<OutboxOp>): Map<string, boolean> {
  const out = new Map<string, boolean>();
  for (const op of ops) {
    if (op.kind === "check") out.set(op.id, true);
    else if (op.kind === "uncheck") out.set(op.id, false);
  }
  return out;
}

/**
 * 64d: a patch the outbox can carry offline (D1) — ids removed, flagged,
 * unflagged or moved to a store — as its changes; `undefined` for any
 * other (names, a source, several kinds at once), which stays a server
 * action.
 */
export function outboxChangesFor(patch: unknown): OutboxChange[] | undefined {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
    return undefined;
  }
  const entries = Object.entries(patch as Record<string, unknown>);
  if (entries.length !== 1) return undefined;
  const [[key, value]] = entries;
  const ids = (list: unknown) =>
    Array.isArray(list) && list.every((id) => typeof id === "string")
      ? (list as string[])
      : undefined;
  if (key === "remove" || key === "need" || key === "unneed") {
    const list = ids(value);
    return list?.map((id) => ({ kind: key, id }));
  }
  if (key === "set" && value && typeof value === "object") {
    const set = value as { ids?: unknown; store?: unknown };
    const list = ids(set.ids);
    if (!list || !(typeof set.store === "string" || set.store === null)) {
      return undefined;
    }
    const store = set.store as string | null;
    return list.map((id) => ({ kind: "store" as const, id, store }));
  }
  return undefined;
}

/** 64d: lines typed by hand — the only add the outbox carries (D1). */
export function typedLines(input: unknown): string[] | undefined {
  if (!input || typeof input !== "object") return undefined;
  const keys = Object.keys(input as object);
  const items = (input as { items?: unknown }).items;
  if (keys.length !== 1 || !Array.isArray(items)) return undefined;
  return items.every((line) => typeof line === "string")
    ? (items as string[])
    : undefined;
}

/** Why a change made on this device was not applied. */
export type CouldntApplyReason = "newer" | "gone" | "removed" | "refused";

export interface CouldntApply {
  id: string;
  /** The line as this device showed it. */
  label: string;
  reason: CouldntApplyReason;
}

const REASON_TEXT: Record<CouldntApplyReason, string> = {
  newer: "changed later on another device",
  gone: "no longer on the list",
  removed: "removed from the list since",
  refused: "refused by the editor",
};

/** "Couldn't apply 2 changes made on this device: milk (…); flour (…)." */
export function couldntApplyText(notes: readonly CouldntApply[]): string {
  if (notes.length === 0) return "";
  const parts = notes.map(
    (note) => `${note.label} (${REASON_TEXT[note.reason]})`,
  );
  return `Couldn't apply ${notes.length === 1 ? "a change" : `${notes.length} changes`} made on this device: ${parts.join("; ")}.`;
}

/** Where the outbox keeps its ops: IndexedDB in the browser, memory in tests. */
export interface OutboxStore {
  load(list: string): Promise<OutboxOp[]>;
  /** One write: `put` stored, `drop` keys deleted. */
  write(put: readonly OutboxOp[], drop: readonly string[]): Promise<void>;
  /** Delete each sent op whose stored copy is still that op (same `seq`). */
  settle(sent: readonly OutboxOp[]): Promise<void>;
}

/** An in-memory store: the tests', and the fallback where IndexedDB fails. */
export class MemoryOutboxStore implements OutboxStore {
  readonly ops = new Map<string, OutboxOp>();
  async load(list: string): Promise<OutboxOp[]> {
    return [...this.ops.values()].filter((op) => op.list === list);
  }
  async write(put: readonly OutboxOp[], drop: readonly string[]) {
    for (const key of drop) this.ops.delete(key);
    for (const op of put) this.ops.set(op.key, op);
  }
  async settle(sent: readonly OutboxOp[]) {
    for (const op of sent) {
      if (this.ops.get(op.key)?.seq === op.seq) this.ops.delete(op.key);
    }
  }
}

export type OutboxStatus =
  | "idle"
  | "pending"
  | "held"
  | "saving"
  | "retrying"
  | "offline"
  | "signed-out"
  | "error";

export interface OutboxSnapshot {
  /** Every op on this device for this list, oldest first. */
  ops: OutboxOp[];
  /** Item id → the tick not yet saved (held, or waiting to be sent). */
  pending: Map<string, boolean>;
  status: OutboxStatus;
  error?: string;
  /** 39-D3: ids whose held ticks were dropped as over a week old. */
  expired?: string[];
  /** What the server would not apply, newest last, until dismissed. */
  notes: CouldntApply[];
  /** The ops loaded from the store: until then the list shows the page's. */
  loaded: boolean;
}

/** What a write answers, as far as the outbox reads it. */
export interface OutboxAnswer {
  items: ShoppingItem[];
  removedLayers?: string[];
}

export interface OutboxOptions {
  list: string;
  /** `/api/shopping` (with `?list=` for a saved list): POST adds, PATCH ops. */
  url: string;
  fetch: typeof fetch;
  store: OutboxStore;
  hold?: boolean;
  now?: () => number;
  /** Whether the browser thinks it is online (`navigator.onLine`). */
  online?: () => boolean;
  /** The server's items after a write. */
  onItems(answer: OutboxAnswer): void;
  onChange(snapshot: OutboxSnapshot): void;
  /** The line an id is shown as, for a note (the page's last items). */
  labelOf?(id: string): string | undefined;
  /** Another tab changed the store: `listen` calls back; `post` tells them. */
  channel?: { post(): void; listen(callback: () => void): () => void };
  /**
   * Ops made before 64d's store, as ticks (the old `localStorage` keys):
   * read once at `attach`, queued, then cleared.
   */
  legacy?: () => { ticks: Map<string, boolean>; times: Map<string, number> };
  clearLegacy?: () => void;
}

interface WriteBody {
  items?: ShoppingItem[];
  removedLayers?: string[];
  skipped?: string[];
  unknown?: string[];
  removedSince?: string[];
  error?: { message?: string; code?: string };
}

type Sent = { ok: true } | { ok: false };

export class ShoppingOutbox {
  private ops = new Map<string, OutboxOp>();
  private status: OutboxStatus = "idle";
  private error: string | undefined;
  private expired: string[] = [];
  private notes: CouldntApply[] = [];
  private loaded = false;
  private ready: Promise<void> = Promise.resolve();
  private writing: Promise<void> = Promise.resolve();
  private inFlight: Promise<boolean> | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private attempts = 0;
  private attached = false;
  private hold: boolean;
  /** `done()` is sending: held ticks go too. */
  private releasing = false;
  private seq = 0;
  private unlisten: (() => void) | undefined;

  constructor(private readonly options: OutboxOptions) {
    this.hold = Boolean(options.hold);
  }

  snapshot(): OutboxSnapshot {
    const ops = [...this.ops.values()].sort((a, b) => a.seq - b.seq);
    return {
      ops,
      pending: pendingTicks(ops),
      status: this.status,
      ...(this.error ? { error: this.error } : {}),
      ...(this.expired.length > 0 ? { expired: this.expired } : {}),
      notes: this.notes,
      loaded: this.loaded,
    };
  }

  /** The store's writes so far have landed (before a new worker takes over). */
  persisted(): Promise<void> {
    return this.writing;
  }

  /** Every unsent op, held ticks included. */
  get size(): number {
    return this.ops.size;
  }

  /** The page mounted: read the store (and the old tick keys), then send. */
  attach(): Promise<void> {
    this.attached = true;
    this.unlisten?.();
    this.unlisten = this.options.channel?.listen(() => void this.reload());
    this.ready = this.load();
    return this.ready;
  }

  private async load(): Promise<void> {
    let stored: OutboxOp[] = [];
    try {
      stored = await this.options.store.load(this.options.list);
    } catch {
      /* No store (a private window): this tab's memory is all there is. */
    }
    for (const op of stored) {
      this.seq = Math.max(this.seq, op.seq);
      /* What this page did before the read landed is newer. */
      if (!this.ops.has(op.key)) this.ops.set(op.key, op);
    }
    const legacy = this.options.legacy?.();
    if (legacy && legacy.ticks.size > 0) {
      const ops = [...legacy.ticks].map(([id, checked]) =>
        this.op(
          { kind: checked ? "check" : "uncheck", id },
          legacy.times.get(id) ?? this.now(),
        ),
      );
      this.apply(queueOps(this.ops, ops));
    }
    this.options.clearLegacy?.();
    if (this.hold) this.dropExpired();
    this.loaded = true;
    this.status = this.restingStatus();
    this.emit();
    if (this.sendable().length > 0) this.schedule(FLUSH_DELAY_MS);
  }

  /** Another tab wrote: read the store again. */
  private async reload(): Promise<void> {
    let stored: OutboxOp[];
    try {
      stored = await this.options.store.load(this.options.list);
    } catch {
      return;
    }
    this.ops = new Map(stored.map((op) => [op.key, op]));
    for (const op of stored) this.seq = Math.max(this.seq, op.seq);
    if (this.status !== "saving") this.status = this.restingStatus();
    this.emit();
  }

  /** The page is going away: send now (keepalive); holding, keep them. */
  detach(): void {
    this.clearTimer();
    this.flushNow();
    this.attached = false;
    this.unlisten?.();
    this.unlisten = undefined;
  }

  tick(ids: readonly string[], checked: boolean): void {
    this.queue(ids.map((id) => ({ kind: checked ? "check" : "uncheck", id })));
  }

  /** Queue changes; non-tick changes are sent at once, ticks after a pause. */
  queue(changes: readonly OutboxChange[]): void {
    if (changes.length === 0) return;
    const now = this.now();
    this.apply(
      queueOps(
        this.ops,
        changes.map((change) => this.op(change, now)),
      ),
    );
    this.status = this.restingStatus();
    this.emit();
    if (this.sendable().length === 0) return;
    const ticksOnly = changes.every((change) => FIELD[change.kind] === "tick");
    if (this.attempts === 0) this.schedule(ticksOnly ? FLUSH_DELAY_MS : 0);
  }

  /** Items the list no longer has (removed by a server action): drop theirs. */
  forget(ids: readonly string[]): void {
    const gone = new Set(ids);
    const drop = [...this.ops.values()]
      .filter((op) => gone.has(op.id))
      .map((op) => op.key);
    if (drop.length === 0) return;
    this.apply({ put: [], drop });
    this.status = this.restingStatus();
    this.emit();
  }

  setHold(hold: boolean): void {
    if (hold === this.hold) return;
    this.hold = hold;
    this.clearTimer();
    this.attempts = 0;
    if (this.status !== "saving") this.status = this.restingStatus();
    this.emit();
    if (!hold && this.sendable().length > 0) this.schedule(FLUSH_DELAY_MS);
  }

  /**
   * "Done shopping" (38d): send everything, held ticks included. `ok` is
   * false when something is still on the device (the error says why).
   */
  async done(): Promise<{ ok: boolean; sent: number }> {
    await this.ready;
    await this.reload();
    if (this.hold) this.dropExpired();
    const count = this.ops.size;
    this.releasing = true;
    try {
      await this.flush();
    } finally {
      this.releasing = false;
    }
    const ok = this.ops.size === 0;
    if (!ok && this.hold && this.status !== "signed-out") {
      this.error = `${(this.error ?? "Couldn't reach the editor").replace(/[.\s]+$/, "")}. Your ticks are kept on this device — press Done shopping to try again.`;
      this.status = "error";
      this.emit();
    }
    return { ok, sent: ok ? count : 0 };
  }

  /** Send until nothing sendable is left, or a send fails. */
  async flush(): Promise<void> {
    this.clearTimer();
    await this.ready;
    while (this.sendable().length > 0) {
      const ok = this.inFlight ? await this.inFlight : await this.send(false);
      if (!ok) return;
    }
  }

  /** Send now with `keepalive` (the page hidden or leaving). */
  flushNow(): void {
    if (!this.loaded || this.sendable().length === 0) return;
    void this.send(true);
  }

  dismissExpired(): void {
    if (this.expired.length === 0) return;
    this.expired = [];
    this.emit();
  }

  dismissNotes(): void {
    if (this.notes.length === 0) return;
    this.notes = [];
    this.emit();
  }

  dismissError(): void {
    if (!this.error) return;
    this.error = undefined;
    if (this.status === "error") this.status = this.restingStatus();
    this.emit();
  }

  // --- sending ----------------------------------------------------------------

  private sendable(): OutboxOp[] {
    const holding = this.hold && !this.releasing;
    return [...this.ops.values()]
      .filter((op) => !(holding && FIELD[op.kind] === "tick"))
      .sort((a, b) => a.seq - b.seq);
  }

  private send(keepalive: boolean): Promise<boolean> {
    const batch = this.sendable();
    if (!keepalive) {
      this.status = "saving";
      this.emit();
    }
    const promise = this.request(batch, keepalive);
    if (!keepalive) {
      this.inFlight = promise;
      void promise.finally(() => {
        if (this.inFlight === promise) this.inFlight = null;
      });
    }
    return promise;
  }

  private async request(
    batch: OutboxOp[],
    keepalive: boolean,
  ): Promise<boolean> {
    const adds = batch.filter((op) => op.kind === "add");
    const changes = batch.filter((op) => op.kind !== "add");
    if (adds.length > 0) {
      const sent = await this.post(
        "POST",
        {
          items: adds.map((op) => ({ id: op.id, text: op.text, at: op.at })),
        },
        adds,
        keepalive,
      );
      if (!sent.ok) return false;
    }
    if (changes.length > 0) {
      const sent = await this.post(
        "PATCH",
        {
          ops: changes.map((op) => ({
            kind: op.kind,
            id: op.id,
            at: op.at,
            ...(op.kind === "store" ? { store: op.store ?? null } : {}),
          })),
        },
        changes,
        keepalive,
      );
      if (!sent.ok) return false;
    }
    this.attempts = 0;
    this.error = undefined;
    /* Answered: whatever failure was showing is over. */
    this.status = "idle";
    this.status = this.restingStatus();
    this.emit();
    if (this.sendable().length > 0 && this.attached) {
      this.schedule(FLUSH_DELAY_MS);
    }
    return true;
  }

  private async post(
    method: "POST" | "PATCH",
    body: Record<string, unknown>,
    sent: OutboxOp[],
    keepalive: boolean,
  ): Promise<Sent> {
    let response: Response;
    let answer: WriteBody | null;
    try {
      response = await this.options.fetch(this.options.url, {
        method,
        headers: { "content-type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ ...body, sentAt: this.now() }),
        keepalive,
      });
      answer = (await response.json().catch(() => null)) as WriteBody | null;
    } catch {
      /* No connection: kept, and tried again. */
      if (!keepalive) this.retry();
      return { ok: false };
    }
    if (response.ok && answer?.items) {
      const removals = new Set(
        sent.filter((op) => op.kind === "remove").map((op) => op.id),
      );
      const label = (id: string) =>
        sent.find((op) => op.id === id && op.text)?.text ??
        this.options.labelOf?.(id) ??
        "a line";
      const notes: CouldntApply[] = [
        ...(answer.skipped ?? []).map((id) => ({
          id,
          label: label(id),
          reason: "newer" as const,
        })),
        ...(answer.unknown ?? [])
          .filter((id) => !removals.has(id))
          .map((id) => ({ id, label: label(id), reason: "gone" as const })),
        ...(answer.removedSince ?? []).map((id) => ({
          id,
          label: label(id),
          reason: "removed" as const,
        })),
      ];
      this.settle(sent);
      this.addNotes(notes);
      this.options.onItems({
        items: answer.items,
        ...(answer.removedLayers
          ? { removedLayers: answer.removedLayers }
          : {}),
      });
      return { ok: true };
    }
    if (keepalive) return { ok: false };
    const status = response.status;
    const message =
      answer?.error?.message ??
      `Could not save (${status} ${response.statusText})`;
    if (status === 401 || status === 403) {
      this.attempts = 0;
      this.error = "Signed out — sign in to save the changes on this device.";
      this.status = "signed-out";
      this.emit();
      return { ok: false };
    }
    if (status >= 500 || status === 409 || status === 429) {
      this.retry();
      return { ok: false };
    }
    /* Refused as malformed: it can never apply. Say so; don't retry it. */
    this.settle(sent);
    this.addNotes(
      sent.map((op) => ({
        id: op.id,
        label: op.text ?? this.options.labelOf?.(op.id) ?? "a line",
        reason: "refused" as const,
      })),
    );
    this.error = message;
    this.status = "error";
    this.emit();
    return { ok: false };
  }

  private addNotes(notes: CouldntApply[]): void {
    if (notes.length === 0) return;
    const seen = new Set(notes.map((note) => `${note.id}|${note.reason}`));
    this.notes = [
      ...this.notes.filter((note) => !seen.has(`${note.id}|${note.reason}`)),
      ...notes,
    ];
  }

  /** Sent and answered: each op leaves, unless a newer one replaced it. */
  private settle(sent: readonly OutboxOp[]): void {
    for (const op of sent) {
      if (this.ops.get(op.key)?.seq === op.seq) this.ops.delete(op.key);
    }
    this.persist(() => this.options.store.settle(sent));
  }

  private retry(): void {
    if (this.hold && this.releasing) {
      /* "Done shopping" is a press, not a background job: `done` says so. */
      this.error = "Couldn't reach the editor";
      this.status = "error";
      this.emit();
      return;
    }
    const online = this.options.online?.() ?? true;
    this.status = online ? "retrying" : "offline";
    this.emit();
    if (!this.attached) return;
    this.schedule(retryDelay(this.attempts));
    this.attempts += 1;
  }

  // --- bookkeeping ------------------------------------------------------------

  private op(change: OutboxChange, at: number): OutboxOp {
    this.seq = Math.max(this.seq + 1, at * 1000);
    return {
      ...change,
      key: opKey(this.options.list, change.kind, change.id),
      list: this.options.list,
      at,
      seq: this.seq,
    };
  }

  private apply({ put, drop }: { put: OutboxOp[]; drop: string[] }): void {
    for (const key of drop) this.ops.delete(key);
    for (const op of put) this.ops.set(op.key, op);
    if (put.length === 0 && drop.length === 0) return;
    this.persist(() => this.options.store.write(put, drop));
  }

  /** Store writes run one after another; a failed one leaves memory only. */
  private persist(write: () => Promise<void>): void {
    this.writing = this.writing
      .then(write)
      .catch(() => undefined)
      .then(() => this.options.channel?.post());
  }

  /** Holding: drop ticks over a week old, and say so (39-D3). */
  private dropExpired(): void {
    const limit = this.now() - HELD_TICKS_MAX_AGE_MS;
    const old = [...this.ops.values()].filter(
      (op) => FIELD[op.kind] === "tick" && op.at < limit,
    );
    if (old.length === 0) return;
    this.expired = [...new Set([...this.expired, ...old.map((op) => op.id)])];
    this.apply({ put: [], drop: old.map((op) => op.key) });
  }

  private restingStatus(): OutboxStatus {
    if (this.status === "signed-out" && this.ops.size > 0) return "signed-out";
    if (this.status === "offline" && this.sendable().length > 0) {
      return "offline";
    }
    if (this.status === "retrying" && this.sendable().length > 0) {
      return "retrying";
    }
    if (this.sendable().length > 0) return "pending";
    if (this.ops.size > 0) return "held";
    return "idle";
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
    this.options.onChange(this.snapshot());
  }
}
