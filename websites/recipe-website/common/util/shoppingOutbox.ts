/**
 * 64d: the shopping list's outbox — every change this device made to a list
 * that the editor has not confirmed yet, as pure functions over plain
 * records (the store keeps them in IndexedDB, `shoppingOfflineDb.ts`; the
 * sync, `shoppingOutboxSync.ts`, sends them; the service worker's Background
 * Sync, `public/sw-shopping.js`, does the same in plain JavaScript).
 *
 * **One entry per item** (D3): what the device wants the item to end as —
 * ticked or not, needed or not, removed, or added with the id the device
 * minted (D2) — not a log of taps. A tick then an untick before a send is
 * one untick; a removal takes every other change of its item with it
 * (removal wins), and an add never sent that is removed again is nothing.
 * Each change bumps the entry's `rev`, so an answer settles only what it
 * sent: a tap made while the request was on its way stays to be sent.
 *
 * **Held ticks** (38d, D4): a tick made while the list holds ticks is the
 * same entry with `held`, sent only by "Done shopping" (or when holding is
 * turned off).
 *
 * **A week's limit** (39-D3, 69d review): a tick, an untick or a "need" not
 * sent within a week of being made is dropped and named — a list a week on
 * is another trip. Each carries its own time (`tickAt`, `needAt`), which
 * letting held ticks go (`release`) keeps. Adds and removals wait for as
 * long as it takes.
 *
 * **Conflicts** (D3): each change is sent as the absolute state it is; the
 * last to reach the server wins. A change for an item the server no longer
 * has (removed on another device) is dropped and becomes a note ("couldn't
 * apply"), as does an add whose item was removed since it first landed.
 * Ticking by name (`names`) is never queued: it reads the list as it is.
 */
import type { ShoppingItem } from "./shoppingTypes";

export interface OutboxEntry {
  /** `list` and `id`, as one key (`outboxKey`). */
  key: string;
  /** The list the item is on: `main`, or a saved list's id (50d). */
  list: string;
  /** The item's id; for an add, the ULID this device minted (D2). */
  id: string;
  /** The line as the person saw it, for a "couldn't apply" note. */
  label: string;
  /** A line this device added (its text), not yet confirmed. */
  add?: string;
  /** Ticked (true) or unticked (false). */
  checked?: boolean;
  /** The tick waits for "Done shopping" (38d, D4). */
  held?: boolean;
  /** When the tick (or untick) was made, for the week's limit (39-D3). */
  tickAt?: number;
  /** Needed (true) or not (false), 42g's "plan at home". */
  need?: boolean;
  /** When the need was set, for the week's limit. */
  needAt?: number;
  /** Removed: wins over every other change of the item. */
  remove?: true;
  /** The add has gone out at least once, so the server may have it. */
  sent?: true;
  /** When the entry last changed (this device's clock). */
  at: number;
  /** Bumped by every change. */
  rev: number;
}

export type OutboxEntries = ReadonlyMap<string, OutboxEntry>;

/** One change the page queues. */
export type OutboxChange =
  | {
      kind: "check" | "uncheck";
      ids: readonly string[];
      /** Holding ticks (38d): sent only by "Done shopping". */
      held?: boolean;
      /** When each tick was made, if before now (ticks a page before 64d held). */
      times?: Readonly<Record<string, number>>;
    }
  | { kind: "need" | "unneed" | "remove"; ids: readonly string[] }
  | { kind: "add"; id: string; text: string };

/** A change the server could not take (D3's "couldn't apply"). */
export interface OutboxNote {
  /** When it was dropped (this device's clock). */
  at: number;
  list: string;
  label: string;
  /** What the change was. */
  change: "tick" | "untick" | "need" | "unneed" | "add" | "change";
  /** Why: removed on another device, or the server refused it. */
  reason: "removed" | "refused";
  /** The server's words, when it refused. */
  message?: string;
}

/** What one list's send is: the adds first, then one PATCH. */
export interface OutboxRequest {
  list: string;
  adds: { id: string; text: string }[];
  patch: {
    check: string[];
    uncheck: string[];
    need: string[];
    unneed: string[];
    remove: string[];
  };
  /**
   * Key → the rev sent, whether its tick went (a held one does not) and
   * whether its need went (a week-old one does not, `sendableNow`).
   */
  sent: Map<string, { rev: number; tick: boolean; need: boolean }>;
}

/** What the server answered a request. */
export interface OutboxAnswer {
  /** The PATCH's ids not on the list (removed elsewhere). */
  unknown?: readonly string[];
  /** The POST's ids removed since they first landed (D3). */
  gone?: readonly string[];
}

/**
 * The most entries one request carries: the shopping API's POST takes 200
 * lines at a time, so a long offline add goes as several.
 */
export const MAX_PER_REQUEST = 200;

/**
 * How long a tick, an untick or a need is worth sending (39-D3: a week; held
 * or not since the 69d review).
 */
export const CHANGE_MAX_AGE_MS = 7 * 24 * 60 * 60_000;
/** 39-D3's name for it. */
export const HELD_MAX_AGE_MS = CHANGE_MAX_AGE_MS;

export function outboxKey(list: string, id: string): string {
  return `${list}\n${id.toLowerCase()}`;
}

/** Nothing left for the server to hear. */
function empty(entry: OutboxEntry): boolean {
  return (
    entry.add === undefined &&
    entry.checked === undefined &&
    entry.need === undefined &&
    !entry.remove
  );
}

/**
 * The outbox with `change` made on `list`. `label` names an item as the page
 * shows it (its line), for the note should the change not apply.
 */
export function applyChange(
  entries: OutboxEntries,
  list: string,
  change: OutboxChange,
  label: (id: string) => string,
  now: number,
): Map<string, OutboxEntry> {
  const next = new Map(entries);
  const touch = (id: string, edit: (entry: OutboxEntry) => void) => {
    const key = outboxKey(list, id);
    const before = next.get(key);
    const entry: OutboxEntry = before
      ? { ...before }
      : { key, list, id: id.toLowerCase(), label: label(id), at: now, rev: 0 };
    edit(entry);
    entry.at = now;
    entry.rev = (before?.rev ?? 0) + 1;
    /* An add that never went out, removed again: nothing to send at all. */
    if (entry.remove && entry.add !== undefined && !entry.sent) {
      next.delete(key);
      return;
    }
    if (empty(entry)) next.delete(key);
    else next.set(key, entry);
  };
  switch (change.kind) {
    case "add":
      touch(change.id, (entry) => {
        entry.add = change.text;
        entry.label = change.text;
      });
      break;
    case "check":
    case "uncheck": {
      const checked = change.kind === "check";
      for (const id of change.ids) {
        touch(id, (entry) => {
          if (entry.remove) return;
          /* A tick keeps its time until it changes (39-D3: aged per tick). */
          const same = entry.checked === checked;
          entry.checked = checked;
          entry.tickAt = same
            ? (entry.tickAt ?? now)
            : Math.min(change.times?.[id] ?? now, now);
          if (change.held) entry.held = true;
          else delete entry.held;
        });
      }
      break;
    }
    case "need":
    case "unneed":
      for (const id of change.ids) {
        touch(id, (entry) => {
          if (entry.remove) return;
          const need = change.kind === "need";
          entry.needAt = entry.need === need ? (entry.needAt ?? now) : now;
          entry.need = need;
        });
      }
      break;
    case "remove":
      for (const id of change.ids) {
        touch(id, (entry) => {
          entry.remove = true;
          delete entry.checked;
          delete entry.held;
          delete entry.tickAt;
          delete entry.need;
          delete entry.needAt;
        });
      }
      break;
  }
  return next;
}

/** `list`'s entries, in the order they were first made. */
export function entriesFor(
  entries: OutboxEntries,
  list: string,
): OutboxEntry[] {
  return [...entries.values()].filter((entry) => entry.list === list);
}

/**
 * The items as the page shows them: the server's, with this device's
 * changes over them — removals gone, ticks and needs applied, and lines
 * added here that the server has not confirmed yet at the end.
 */
export function overlay(
  items: readonly ShoppingItem[],
  entries: OutboxEntries,
  list: string,
): ShoppingItem[] {
  const mine = new Map(
    entriesFor(entries, list).map((entry) => [entry.id, entry]),
  );
  if (mine.size === 0) return [...items];
  const out: ShoppingItem[] = [];
  const seen = new Set<string>();
  const shaped = (item: ShoppingItem, entry: OutboxEntry | undefined) => {
    if (!entry) return item;
    const next: ShoppingItem = { ...item };
    if (entry.checked === true) next.checked = true;
    else if (entry.checked === false) delete next.checked;
    if (entry.need === true) next.need = true;
    else if (entry.need === false) delete next.need;
    return next;
  };
  for (const item of items) {
    const id = item.id.toLowerCase();
    seen.add(id);
    const entry = mine.get(id);
    if (entry?.remove) continue;
    out.push(shaped(item, entry));
  }
  for (const entry of mine.values()) {
    if (entry.add === undefined || entry.remove || seen.has(entry.id)) {
      continue;
    }
    out.push(
      shaped({ id: entry.id, text: entry.add, manual: true }, { ...entry }),
    );
  }
  return out;
}

/**
 * Item id → the tick not yet saved, for `list` — what the page counts as
 * "not saved yet" and what "Done shopping" sends (38d).
 */
export function pendingTicks(
  entries: OutboxEntries,
  list: string,
): Map<string, boolean> {
  const out = new Map<string, boolean>();
  for (const entry of entriesFor(entries, list)) {
    if (entry.checked !== undefined) out.set(entry.id, entry.checked);
  }
  return out;
}

/**
 * Which held ticks go: none (`false`), every list's (`true`: signing out),
 * or one list's (its id: that list's "Done shopping").
 */
export type WithHeld = boolean | string;

function heldGoes(entry: OutboxEntry, withHeld: WithHeld): boolean {
  return withHeld === true || withHeld === entry.list;
}

/** Anything for `list` to send now (held ticks wait, unless `withHeld`). */
export function hasSendable(
  entries: OutboxEntries,
  list?: string,
  withHeld: WithHeld = false,
): boolean {
  for (const entry of entries.values()) {
    if (list !== undefined && entry.list !== list) continue;
    if (sendableParts(entry, withHeld)) return true;
  }
  return false;
}

/** What of `entry` goes out now, or null when nothing does. */
function sendableParts(
  entry: OutboxEntry,
  withHeld: WithHeld,
): { tick: boolean } | null {
  const tick =
    entry.checked !== undefined &&
    (!entry.held || heldGoes(entry, withHeld)) &&
    !entry.remove;
  if (tick || entry.add !== undefined || entry.need !== undefined) {
    return { tick };
  }
  return entry.remove ? { tick: false } : null;
}

/**
 * Each list's request: its adds (POST, first — a later change of the same
 * item needs it there) and its changes (one PATCH). Held ticks stay unless
 * `withHeld` ("Done shopping"). A removed item sends only its removal (and
 * its add, when the add may have landed: the removal needs the id there to
 * mean anything, and the server answers it either way).
 */
export function requestsFor(
  entries: OutboxEntries,
  { withHeld = false, list }: { withHeld?: WithHeld; list?: string } = {},
): OutboxRequest[] {
  const out: OutboxRequest[] = [];
  const byList = new Map<string, OutboxRequest>();
  for (const entry of entries.values()) {
    if (list !== undefined && entry.list !== list) continue;
    const parts = sendableParts(entry, withHeld);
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
    request.sent.set(entry.key, {
      rev: entry.rev,
      tick: parts.tick,
      need: entry.need !== undefined && !entry.remove,
    });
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

/**
 * The header every outbox call carries (69d review): whose outbox this is
 * (`sessionKeyOf`). The editor refuses it, 409 `owner`, from another
 * account's session; without it (the CLI, MCP, the API) nothing is checked.
 */
export const SHOPPING_OWNER_HEADER = "x-shopping-owner";

/**
 * What a sender may send now: each entry without its tick or need over a
 * week old — those wait for their list's page to drop and name them
 * (`expireStale`) — so an add or a fresh change beside one still goes.
 */
export function sendableNow(
  entries: OutboxEntries,
  now: number,
  maxAgeMs = CHANGE_MAX_AGE_MS,
): Map<string, OutboxEntry> {
  const old = (at: number | undefined, fallback: number) =>
    now - Math.min(at ?? fallback, now) > maxAgeMs;
  const next = new Map<string, OutboxEntry>();
  for (const [key, entry] of entries) {
    const tick = entry.checked !== undefined && old(entry.tickAt, entry.at);
    const need = entry.need !== undefined && old(entry.needAt, entry.at);
    if (!tick && !need) {
      next.set(key, entry);
      continue;
    }
    const kept: OutboxEntry = { ...entry };
    if (tick) {
      delete kept.checked;
      delete kept.held;
      delete kept.tickAt;
    }
    if (need) {
      delete kept.need;
      delete kept.needAt;
    }
    if (!empty(kept)) next.set(key, kept);
  }
  return next;
}

/** How one call came back. */
export type SendOutcome =
  "ok" | "offline" | "retry" | "signin" | "owner" | "refused";

/**
 * An answer, sorted (69d review): a 200 with the list is done; 401/403 is
 * signed out; a 5xx, 408, 409, 425 or 429 — or a 200 that isn't the list
 * (a proxy's page, a body cut short) — is tried again; any other 4xx is
 * refused. A fetch that throws (or times out) is `offline`, the caller's.
 */
export function outcomeOf(status: number, body: unknown): SendOutcome {
  const items = (body as { items?: unknown } | null)?.items;
  if (status >= 200 && status < 300) {
    return Array.isArray(items) ? "ok" : "retry";
  }
  if (status === 401 || status === 403) return "signin";
  if (
    status === 409 &&
    (body as { error?: { code?: unknown } } | null)?.error?.code === "owner"
  ) {
    return "owner";
  }
  if (status >= 500 || [408, 409, 425, 429].includes(status)) return "retry";
  return "refused";
}

/** How long one call to the editor may take before it counts as unreachable. */
export const CALL_TIMEOUT_MS = 5_000;

/** The PATCH body without its empty parts; null when it changes nothing. */
export function patchBody(
  request: OutboxRequest,
): Partial<OutboxRequest["patch"]> | null {
  const body: Partial<OutboxRequest["patch"]> = {};
  let any = false;
  for (const [name, ids] of Object.entries(request.patch) as [
    keyof OutboxRequest["patch"],
    string[],
  ][]) {
    if (ids.length === 0) continue;
    body[name] = ids;
    any = true;
  }
  return any ? body : null;
}

/**
 * `request` split for a refused POST (69d review): `adds`, the entries with
 * an add — refused, each named — and `rest`, the others' changes, still
 * sent as a PATCH.
 */
export function splitAdds(request: OutboxRequest): {
  adds: OutboxRequest;
  rest: OutboxRequest;
} {
  const added = new Set(request.adds.map((add) => add.id.toLowerCase()));
  const emptyPatch = (): OutboxRequest["patch"] => ({
    check: [],
    uncheck: [],
    need: [],
    unneed: [],
    remove: [],
  });
  const adds: OutboxRequest = {
    list: request.list,
    adds: request.adds,
    patch: emptyPatch(),
    sent: new Map(),
  };
  const rest: OutboxRequest = {
    list: request.list,
    adds: [],
    patch: emptyPatch(),
    sent: new Map(),
  };
  for (const [key, sent] of request.sent) {
    const id = key.slice(key.indexOf("\n") + 1);
    (added.has(id) ? adds : rest).sent.set(key, sent);
  }
  for (const name of Object.keys(
    request.patch,
  ) as (keyof OutboxRequest["patch"])[]) {
    rest.patch[name] = request.patch[name].filter(
      (id) => !added.has(id.toLowerCase()),
    );
  }
  return { adds, rest };
}

/** The entries' adds marked as gone out (before a send). */
export function markSent(
  entries: OutboxEntries,
  request: OutboxRequest,
): Map<string, OutboxEntry> {
  const next = new Map(entries);
  for (const key of request.sent.keys()) {
    const entry = next.get(key);
    if (entry && entry.add !== undefined && !entry.sent) {
      next.set(key, { ...entry, sent: true });
    }
  }
  return next;
}

function changeOf(entry: OutboxEntry): OutboxNote["change"] {
  if (entry.add !== undefined) return "add";
  if (entry.checked !== undefined) return entry.checked ? "tick" : "untick";
  if (entry.need !== undefined) return entry.need ? "need" : "unneed";
  return "change";
}

/**
 * After `request` was answered: what it sent leaves the outbox — unless the
 * entry changed since (its rev moved on), when only its confirmed add goes
 * and the rest waits for the next send. An item the server no longer has is
 * dropped whatever its rev (D3), and named in a note unless removing it was
 * the change.
 */
export function settle(
  entries: OutboxEntries,
  request: OutboxRequest,
  answer: OutboxAnswer,
  now: number,
): { entries: Map<string, OutboxEntry>; notes: OutboxNote[] } {
  const next = new Map(entries);
  const notes: OutboxNote[] = [];
  const unknown = new Set((answer.unknown ?? []).map((id) => id.toLowerCase()));
  const gone = new Set((answer.gone ?? []).map((id) => id.toLowerCase()));
  for (const [key, sent] of request.sent) {
    const entry = next.get(key);
    if (!entry) continue;
    if (gone.has(entry.id) || unknown.has(entry.id)) {
      next.delete(key);
      /* Removing it was the change: it is gone, as asked. */
      if (entry.remove) continue;
      notes.push({
        at: now,
        list: entry.list,
        label: entry.label,
        change: changeOf(entry),
        reason: "removed",
      });
      continue;
    }
    if (entry.rev !== sent.rev) {
      /* Changed on the way: the add is there now, the rest goes again. */
      if (entry.add !== undefined) {
        const kept: OutboxEntry = { ...entry };
        delete kept.add;
        delete kept.sent;
        if (empty(kept)) next.delete(key);
        else next.set(key, kept);
      }
      continue;
    }
    const kept: OutboxEntry = { ...entry };
    delete kept.add;
    delete kept.sent;
    delete kept.remove;
    if (sent.need || entry.remove) {
      delete kept.need;
      delete kept.needAt;
    }
    if (sent.tick) {
      delete kept.checked;
      delete kept.held;
      delete kept.tickAt;
    }
    if (empty(kept)) next.delete(key);
    else next.set(key, kept);
  }
  return { entries: next, notes };
}

/**
 * The server refused a list's request outright (a 4xx that is not "signed
 * out": the list was deleted or archived, a malformed change): its entries
 * are dropped and named, so one bad change can't hold the outbox forever.
 */
export function refuse(
  entries: OutboxEntries,
  request: OutboxRequest,
  message: string,
  now: number,
): { entries: Map<string, OutboxEntry>; notes: OutboxNote[] } {
  const next = new Map(entries);
  const notes: OutboxNote[] = [];
  for (const key of request.sent.keys()) {
    const entry = next.get(key);
    if (!entry) continue;
    next.delete(key);
    notes.push({
      at: now,
      list: entry.list,
      label: entry.label,
      change: changeOf(entry),
      reason: "refused",
      message,
    });
  }
  return { entries: next, notes };
}

/**
 * Held ticks — all lists', or `list`'s — made sendable ("Done shopping").
 * Each keeps its time: the week's limit still holds (69d review).
 */
export function release(
  entries: OutboxEntries,
  list?: string,
): Map<string, OutboxEntry> {
  const next = new Map(entries);
  for (const [key, entry] of next) {
    if (!entry.held || (list !== undefined && entry.list !== list)) continue;
    const kept: OutboxEntry = { ...entry };
    delete kept.held;
    next.set(key, kept);
  }
  return next;
}

/** A change dropped for its age: which item, and what of it. */
export interface ExpiredChange {
  list: string;
  id: string;
  what: "tick" | "need";
}

/**
 * Ticks, unticks and needs over `maxAgeMs` old dropped (39-D3, for every
 * tick and need since the 69d review); `expired` names them. Only that
 * change goes: an entry's add or other change stays.
 */
export function expireStale(
  entries: OutboxEntries,
  now: number,
  maxAgeMs = CHANGE_MAX_AGE_MS,
  /** Only this list's (each list's page names its own; 69d review). */
  list?: string,
): { entries: Map<string, OutboxEntry>; expired: ExpiredChange[] } {
  const next = new Map(entries);
  const expired: ExpiredChange[] = [];
  const old = (at: number | undefined, fallback: number) =>
    now - Math.min(at ?? fallback, now) > maxAgeMs;
  for (const [key, entry] of next) {
    if (list !== undefined && entry.list !== list) continue;
    const tick = entry.checked !== undefined && old(entry.tickAt, entry.at);
    const need = entry.need !== undefined && old(entry.needAt, entry.at);
    if (!tick && !need) continue;
    const kept: OutboxEntry = { ...entry };
    if (tick) {
      expired.push({ list: entry.list, id: entry.id, what: "tick" });
      delete kept.checked;
      delete kept.held;
      delete kept.tickAt;
    }
    if (need) {
      expired.push({ list: entry.list, id: entry.id, what: "need" });
      delete kept.need;
      delete kept.needAt;
    }
    if (empty(kept)) next.delete(key);
    else next.set(key, kept);
  }
  return { entries: next, expired };
}

/** How many items wait to be sent (held ticks included). */
export function outboxCount(entries: OutboxEntries, list?: string): number {
  let n = 0;
  for (const entry of entries.values()) {
    if (list === undefined || entry.list === list) n += 1;
  }
  return n;
}

/** "✓ eggs", "+ paper towels": a note's change as one short phrase. */
export function noteText(note: OutboxNote): string {
  const verb = {
    tick: "tick",
    untick: "untick",
    need: "need",
    unneed: "not need",
    add: "add",
    change: "change",
  }[note.change];
  const why =
    note.reason === "removed"
      ? "removed on another device"
      : (note.message ?? "refused by the editor");
  return `${verb} “${note.label}” (${why})`;
}

/** A note's identity, so the same note from the page and the worker shows once. */
export function noteKey(note: OutboxNote): string {
  return `${note.list}\n${note.label}\n${note.change}\n${note.reason}`;
}

/** Notes, newest last, the same note once, at most `max`. */
export function mergeNotes(
  before: readonly OutboxNote[],
  added: readonly OutboxNote[],
  max = 50,
): OutboxNote[] {
  const byKey = new Map<string, OutboxNote>();
  for (const note of [...before, ...added]) {
    byKey.delete(noteKey(note));
    byKey.set(noteKey(note), note);
  }
  return [...byKey.values()].slice(-max);
}
