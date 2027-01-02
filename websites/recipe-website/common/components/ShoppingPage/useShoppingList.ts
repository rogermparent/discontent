"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ulid } from "@discontent/cms/util/ulid";
import { parseHeld, parsePending } from "../../util/shoppingTickQueue";
import {
  OutboxSync,
  type OutboxSyncSnapshot,
  type SyncStatus,
} from "../../util/shoppingOutboxSync";
import { outboxCount, overlay, overlayShelf } from "../../util/shoppingOutbox";
import { inventoryKey } from "../../util/inventoryText";
import {
  SHOPPING_CHANNEL,
  announceShoppingChange,
  fromElsewhere,
  requestShoppingSync,
  bindShoppingSession,
  pageJournal,
  shoppingStore,
} from "../../util/shoppingOfflineDb";
import {
  isActionError,
  type ShoppingActionError,
  type ShoppingActionResult,
  type ShoppingAddAnswer,
} from "../../util/shoppingActionResult";
import type { ShoppingMerge } from "../../util/shoppingMerges";
import type { GramsBankEntry } from "../../util/gramsBank";
import type { ShoppingLayer, ShoppingRule } from "../../util/shoppingLayers";
import type { ShoppingItem, ShoppingSettings } from "../../util/shoppingTypes";
import type {
  RefreshMissing,
  RefreshRemoval,
  RefreshUpdate,
} from "../../util/shoppingRefresh";
import { MAIN_SHOPPING_LIST, listStorageKey } from "../../util/shoppingLists";
import { ShoppingLive, type LiveRead } from "../../util/shoppingLive";
import { ELSEWHERE_MS, saidElsewhere } from "../../util/shoppingElsewhere";

export type { SyncStatus };

export {
  isActionError,
  type ShoppingActionError,
  type ShoppingActionResult,
  type ShoppingAddAnswer,
};

export interface ShoppingListState {
  items: ShoppingItem[];
  settings: ShoppingSettings;
  inventory: string[];
  /** 42g: plan slug → name, for "What's on it" (the server reads them). */
  plans?: Record<string, string>;
  /** 49a: the stored merge decisions (the page finds the proposals). */
  merges?: ShoppingMerge[];
  /** 50a: this list's layers and the leave-off rules (the page composes). */
  layers?: ShoppingLayer[];
  rules?: ShoppingRule[];
  /** 50d: which list this is (the main list without one). */
  list?: {
    id: string;
    name: string;
    main?: true;
    plan?: string;
    archived?: true;
  };
  /**
   * 64d: when the server read this state (its clock, ms) — a page kept for
   * offline use is older than what this device heard since.
   */
  at?: number;
  /**
   * What the editor's change stream calls the list as read here
   * (`docs/shopping-live.md`): hearing any other is a reason to read again.
   */
  version?: string;
  /**
   * 51f: the person's gram bank entries (`conversions/grams.json`), which
   * the totals' densities come from over the built-in seed. Read once with
   * the page; no list action changes it.
   */
  grams?: GramsBankEntry[];
}

/** 52d: what "Refresh from the recipes" answers. */
export interface ShoppingRefreshAnswer {
  items: ShoppingItem[];
  changed: boolean;
  updated: RefreshUpdate[];
  removed: RefreshRemoval[];
  missing: RefreshMissing[];
  removedLayers?: string[];
  /** "3 lines updated, 1 gone". */
  summary: string;
}

/** 50a: what a layer write answers. */
export interface ShoppingLayerAnswer {
  layers: ShoppingLayer[];
  changed: boolean;
}

/** 50a: what a leave-off rule write answers. */
export interface ShoppingRuleAnswer {
  rules: ShoppingRule[];
  changed: boolean;
}

/** 49a: what a merge write answers. */
export interface ShoppingMergeAnswer {
  merges: ShoppingMerge[];
  changed: boolean;
}

/**
 * The editor's server actions (`controller/actions/shopping.ts`), passed in
 * as props as `MakePage`'s are, so nothing here imports the editor.
 */
export interface ShoppingPageActions {
  load(): Promise<ShoppingActionResult<ShoppingListState>>;
  add(input: unknown): Promise<ShoppingActionResult<ShoppingAddAnswer>>;
  update(patch: unknown): Promise<
    ShoppingActionResult<{
      items: ShoppingItem[];
      changed: boolean;
      removed?: string[];
      unmatched?: string[];
      unknown?: string[];
      /** 50a: layers deleted with their last items. */
      removedLayers?: string[];
    }>
  >;
  saveSettings(
    patch: unknown,
  ): Promise<ShoppingActionResult<{ settings: ShoppingSettings }>>;
  /**
   * 49a: Merge or Keep apart a proposal (`{id, status, name?, amount?}`).
   * Without it the page shows no proposals.
   */
  decideMerge?(
    input: unknown,
  ): Promise<ShoppingActionResult<ShoppingMergeAnswer>>;
  /** 49a: Split a merged row: delete its decision. */
  splitMerge?(id: string): Promise<ShoppingActionResult<ShoppingMergeAnswer>>;
  /**
   * 50a: this list's changes — add one, turn one off (undo) or on, remove
   * one. Without them the page shows no Changes panel.
   */
  addLayer?(input: unknown): Promise<ShoppingActionResult<ShoppingLayerAnswer>>;
  setLayer?(
    id: string,
    on: boolean,
  ): Promise<ShoppingActionResult<ShoppingLayerAnswer>>;
  removeLayer?(id: string): Promise<ShoppingActionResult<ShoppingLayerAnswer>>;
  /** 50a: leave a name off every list, or Restore it. */
  leaveOff?(input: unknown): Promise<ShoppingActionResult<ShoppingRuleAnswer>>;
  /**
   * 50c: Changes' Rules tier — switch a rule (`{kind, id, on}`), remove one
   * (`{kind: "rule", id} | {kind: "aisle", key}`), and "Always do this" on
   * one of this list's changes. Without them the tier lists, read only.
   */
  setRule?(input: unknown): Promise<ShoppingActionResult<ShoppingRulesAnswer>>;
  removeRule?(
    input: unknown,
  ): Promise<ShoppingActionResult<ShoppingRulesAnswer>>;
  promoteLayer?(id: string): Promise<ShoppingActionResult<ShoppingRulesAnswer>>;
  /**
   * 52d: "Refresh from the recipes" — each recipe line read again from its
   * recipe, one commit. `dryRun` writes nothing: the page asks it once,
   * after it has hydrated, for the quiet "some lines changed" hint (Dd6).
   * Without it the page offers no refresh.
   */
  refresh?(
    dryRun?: boolean,
  ): Promise<ShoppingActionResult<ShoppingRefreshAnswer>>;
}

/** 50c: what a rules-tier write answers: everything a rule can touch. */
export interface ShoppingRulesAnswer {
  rules: ShoppingRule[];
  merges: ShoppingMerge[];
  settings: ShoppingSettings;
  layers: ShoppingLayer[];
  changed: boolean;
}

/* Before 64d: ticks waiting in `sessionStorage`, and held ones (38d). */
const STORAGE_KEY = "shopping-pending-ticks";
const HELD_STORAGE_KEY = "shopping-held-ticks";

/**
 * 64d (D4): the ticks a page before 64d left — waiting to be sent, or held
 * for "Done shopping" (50d: each list under its own keys) — taken into the
 * outbox once, so an update loses none. Malformed or expired ones read as
 * nothing (`parsePending`, `parseHeld`).
 */
function takeLegacyTicks(list: string): {
  pending: Map<string, boolean>;
  held: Map<string, boolean>;
  /** When each held tick was made: the week's limit goes on from there. */
  heldTimes: Map<string, number>;
} {
  const take = (area: () => Storage, key: string) => {
    try {
      const raw = area().getItem(listStorageKey(key, list));
      if (raw !== null) area().removeItem(listStorageKey(key, list));
      return raw;
    } catch {
      return null;
    }
  };
  const now = Date.now();
  const held = parseHeld(
    take(() => window.localStorage, HELD_STORAGE_KEY),
    now,
  );
  return {
    pending: parsePending(
      take(() => window.sessionStorage, STORAGE_KEY),
      now,
    ),
    held: held.ticks,
    heldTimes: held.times,
  };
}

/** Lowercase, as the server's ids are (D2). */
function newItemId(): string {
  return ulid().toLowerCase();
}

/** A patch the outbox can carry (D1): need, unneed or remove by id only. */
function outboxPatch(
  patch: unknown,
): { need?: string[]; unneed?: string[]; remove?: string[] } | undefined {
  if (typeof patch !== "object" || patch === null) return undefined;
  const entries = Object.entries(patch as Record<string, unknown>);
  if (entries.length === 0) return undefined;
  for (const [key, value] of entries) {
    if (!["need", "unneed", "remove"].includes(key)) return undefined;
    if (!Array.isArray(value) || !value.every((id) => typeof id === "string")) {
      return undefined;
    }
  }
  return patch as { need?: string[]; unneed?: string[]; remove?: string[] };
}

/** Typed lines alone (D1's free-text add), the only add the outbox carries. */
function typedLines(input: unknown): string[] | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const keys = Object.keys(input);
  const items = (input as { items?: unknown }).items;
  if (keys.length !== 1 || !Array.isArray(items)) return undefined;
  if (!items.every((line) => typeof line === "string")) return undefined;
  return items as string[];
}

/** Where the editor says that a list has changed. */
function shoppingEventsUrl(list: string): string {
  return list === MAIN_SHOPPING_LIST
    ? "/api/shopping/events"
    : `/api/shopping/events?list=${encodeURIComponent(list)}`;
}

const NONE: string[] = [];

/** The expired changes' ids of one kind (a stable empty list when none). */
function expiredIds(
  expired: readonly { id: string; what: "tick" | "need" }[] | undefined,
  what: "tick" | "need",
): string[] {
  const ids = (expired ?? []).filter((c) => c.what === what).map((c) => c.id);
  return ids.length > 0 ? ids : NONE;
}
const NO_PLANS: Record<string, string> = {};
const NO_MERGES: ShoppingMerge[] = [];
const NO_LAYERS: ShoppingLayer[] = [];
const NO_RULES: ShoppingRule[] = [];

/**
 * 42g, Done shopping in the store: how long the ticked lines stay hidden,
 * with Undo, before their removal is sent (42-Dg4).
 */
export const CLEAR_UNDO_MS = 8000;

/** How many write answers have been applied (see `useShoppingList`). */
class WriteCounter {
  private count = 0;
  bump(): void {
    this.count += 1;
  }
  get value(): number {
    return this.count;
  }
}

/**
 * 64d: the server's clock as last heard — an answer's time, run on by this
 * device's since — never backwards (a `Date` header has whole seconds).
 */
class ServerClock {
  private server: number | undefined;
  private client = 0;
  anchor(at: number): void {
    const before = this.now();
    this.server = before === undefined ? at : Math.max(at, before);
    this.client = Date.now();
  }
  now(): number | undefined {
    return this.server === undefined
      ? undefined
      : this.server + Math.max(0, Date.now() - this.client);
  }
}

export const UNREACHABLE =
  "Couldn't reach the editor — check the connection and try again.";

/** 64d (D1): what an online-only action says when the editor is away. */
export const NEEDS_EDITOR =
  "You're offline — this needs the editor. Ticks, adds and removals still work, and sync when it's back.";

/** A server action that failed with the editor there (an error answer). */
export const ACTION_FAILED =
  "The editor couldn't do that just now — try again in a moment.";

/**
 * The list's state on the page: the server's items with this device's
 * outbox over them (64d). Ticks, needs, removals and typed lines go through
 * `OutboxSync` — kept in this device's store, sent when the editor answers,
 * never lost (D9, D1–D4); every other change is a server action, applied
 * when it answers, and is offered only while the editor can be reached
 * (D1). A read started before a later write's answer is ignored when it
 * lands, so a slow reload cannot undo a tick on screen.
 *
 * The main list (D6) is also kept on the device as the server last
 * answered it, stamped with the server's time: a page that is an older
 * kept copy (served offline by the worker, 64b) shows the device's newer
 * state instead.
 *
 * While the page is in view it also listens for changes made on other
 * devices (`ShoppingLive`, `docs/shopping-live.md`) and reads the list when
 * one is heard, so two people can shop from one list. Reading when the page
 * is shown again, or back online, stays for when nothing can be heard.
 */
export function useShoppingList({
  initial,
  actions,
  owner,
  reachable,
}: {
  initial: ShoppingListState;
  actions: ShoppingPageActions;
  /**
   * 64d: whose outbox this is (a hash of the signed-in user's id). An
   * outbox another account left on the device is dropped, never sent as
   * this one.
   */
  owner?: string;
  /** Is the editor there? (the editor's shared probe, 69c). */
  reachable?: () => Promise<boolean>;
}) {
  const [state, setState] = useState<ShoppingListState>(initial);
  /* 50d: the list never changes under a mounted page (the page keys it). */
  const [listId] = useState(() => initial.list?.id ?? MAIN_SHOPPING_LIST);
  const [store] = useState(() => shoppingStore());
  const [sync, setSync] = useState<OutboxSyncSnapshot>({
    entries: new Map(),
    pending: new Map(),
    status: "idle",
    notes: [],
    reachable: true,
  });
  const [actionError, setActionError] = useState<string | undefined>();
  const [working, setWorking] = useState(false);
  /* 52d: lines the dry run found changed in their recipes; a refresh's answer. */
  const [stale, setStale] = useState(0);
  const [refreshed, setRefreshed] = useState<
    ShoppingRefreshAnswer | undefined
  >();
  /* 52d: the lines a refresh would drop, waiting on the person's yes. */
  const [refreshDrops, setRefreshDrops] = useState<
    RefreshRemoval[] | undefined
  >();
  /*
   * Bumped by every applied write answer; a read started before one is
   * stale. A counter object, not a ref: the sync's `onItems`, made once
   * below, bumps it, and the compiler's ref rule refuses a ref handed to a
   * function at render (eslint-plugin-react-hooks 7, seen in 42g).
   */
  const [writes] = useState(() => new WriteCounter());
  /* What other devices change, heard while the page is in view. */
  const [elsewhere] = useState(
    () => new ShoppingLive({ url: shoppingEventsUrl(listId) }),
  );
  /* How many pages have the list in view, this one counted. */
  const [screens, setScreens] = useState(1);
  /* What another screen has just done, for half a minute. */
  const [justNow, setJustNow] = useState<string | undefined>();
  const justNowTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  useEffect(() => () => clearTimeout(justNowTimer.current), []);
  /* 64d: the server's clock, from its last answer: when the kept list is from. */
  const [clock] = useState(() => new ServerClock());
  /*
   * 42g: lines Done shopping is clearing — hidden now, removed when the Undo
   * window closes (or at once when the page is hidden or left).
   */
  const [clearing, setClearing] = useState<
    { ids: string[]; sent: boolean } | undefined
  >();
  /* Of what was put on the shelf here, what the editor had already. */
  const [had] = useState(() => new Set<string>());
  /* The ids still inside their Undo window (none once sent). */
  const clearingRef = useRef<string[] | undefined>(undefined);
  /* What to do once that clear has landed (forget the done aisles). */
  const clearedRef = useRef<(() => void) | undefined>(undefined);
  const clearTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  /* The lines as shown, for a change's label (a "couldn't apply" note). */
  const shownRef = useRef<ShoppingItem[]>(initial.items);

  const [outbox] = useState(
    () =>
      new OutboxSync({
        list: listId,
        store,
        /* Sends only while the store is this account's (69d review). */
        owner,
        reachable,
        fetch: (input, init) => fetch(input, init),
        hold: initial.settings.features.holdTicks,
        onItems: (items, at, removedLayers) => {
          writes.bump();
          if (at !== undefined) clock.anchor(at);
          setState((current) => {
            const gone = new Set(removedLayers ?? []);
            return {
              ...current,
              items,
              ...(gone.size > 0 && current.layers
                ? {
                    layers: current.layers.filter(
                      (layer) => !gone.has(layer.id),
                    ),
                  }
                : {}),
            };
          });
          elsewhere.answered();
        },
        onShelf: (inventory, before) => {
          writes.bump();
          for (const item of before) had.add(inventoryKey(item));
          setState((current) => ({ ...current, inventory }));
          elsewhere.answered();
        },
        onChange: (snapshot) => {
          setSync(snapshot);
          elsewhere.setSending(snapshot.status === "saving");
        },
        backgroundSync: () => void requestShoppingSync(),
        announce: announceShoppingChange,
        /* 69x: each change in `localStorage` before IndexedDB has it. */
        journal: pageJournal(),
      }),
  );
  const label = useCallback((id: string) => {
    const lower = id.toLowerCase();
    return (
      shownRef.current.find((item) => item.id.toLowerCase() === lower)?.text ??
      id
    );
  }, []);

  /* The `holdTicks` switch, as the settings now say (38d). */
  const hold = state.settings.features.holdTicks;
  useEffect(() => {
    outbox.setHold(hold);
  }, [outbox, hold]);
  const reload = useCallback(
    async (news = false): Promise<LiveRead> => {
      const started = writes.value;
      try {
        const result = await actions.load();
        if (isActionError(result)) return "failed";
        if (writes.value !== started) return "dropped";
        if (result.at !== undefined) clock.anchor(result.at);
        if (news) {
          const said = saidElsewhere(
            shownRef.current,
            overlay(result.items, outbox.snapshot().entries, listId).filter(
              (item) => !clearingRef.current?.includes(item.id),
            ),
          );
          if (said) {
            setJustNow(said);
            clearTimeout(justNowTimer.current);
            justNowTimer.current = setTimeout(
              () => setJustNow(undefined),
              ELSEWHERE_MS,
            );
          }
        }
        setState(result);
        elsewhere.holds(result.version);
        return "applied";
      } catch {
        /* Offline, or an error answer: keep showing what we have; the probe
         * says which. */
        void outbox.probe();
        return "failed";
      }
    },
    [actions, writes, clock, outbox, elsewhere, listId],
  );
  const reloadRef = useRef(reload);
  useEffect(() => {
    reloadRef.current = reload;
    elsewhere.bind({
      read: reload,
      /* The line opened: the editor is back before the next look for it. */
      onOpen: () => {
        if (!outbox.snapshot().reachable) void outbox.probe();
      },
      onHere: (pages) => setScreens(pages ?? 1),
    });
  }, [reload, elsewhere, outbox]);

  /*
   * 64d (D6): the main list as the server last answered it, kept on this
   * device — written whenever the state the server answered changes, once
   * the server's clock is known (an answer since this page loaded, or a
   * page that is fresh). A page that is an older copy writes nothing until
   * the editor has answered.
   */
  useEffect(() => {
    if (listId !== MAIN_SHOPPING_LIST) return;
    const at = clock.now();
    if (at === undefined) return;
    void store
      .writeSnapshot({ list: listId, at, state })
      .catch(() => undefined);
  }, [state, listId, clock, store]);

  /*
   * Mounted: whose outbox this is (another account's is dropped), the
   * ticks a page before 64d left, the kept list if it is newer than this
   * page, then the outbox read and sent. Then: is the editor there?
   */
  useEffect(() => {
    let live = true;
    elsewhere.holds(initial.version);
    void (async () => {
      /* Another account's outbox goes; this one's is kept (and sent). */
      if (owner) await bindShoppingSession(store, owner);
      if (!live) return;
      const legacy = takeLegacyTicks(listId);
      const times = Object.fromEntries(legacy.heldTimes);
      for (const [held, ticks] of [
        [false, legacy.pending],
        [true, legacy.held],
      ] as const) {
        for (const checked of [true, false]) {
          const ids = [...ticks]
            .filter(([, value]) => value === checked)
            .map(([id]) => id);
          if (ids.length === 0) continue;
          /* Held ones stay held while holding; else they go now (as before). */
          outbox.change(
            {
              kind: checked ? "check" : "uncheck",
              ids,
              held,
              ...(held ? { times } : {}),
            },
            label,
          );
        }
      }
      if (listId === MAIN_SHOPPING_LIST && initial.at !== undefined) {
        try {
          const kept = await store.readSnapshot<ShoppingListState>(listId);
          if (!live) return;
          if (kept && kept.at > initial.at) {
            /* This page is an older copy: the device heard more since. */
            setState({ ...kept.state, list: initial.list ?? kept.state.list });
            elsewhere.holds(kept.state.version);
          } else {
            clock.anchor(initial.at);
            await store.writeSnapshot({
              list: listId,
              at: initial.at,
              state: initial,
            });
          }
        } catch {
          /* No kept list: the page as it came. */
        }
      }
      if (!live) return;
      await outbox.attach();
      /* With this device's changes over the list, and the kept one settled:
       * now what others do. The editor's page alone has them. */
      if (live && owner && document.visibilityState !== "hidden") {
        elsewhere.open();
      }
      await outbox.probe();
    })();
    return () => {
      live = false;
      elsewhere.close();
    };
    /* Once per mounted list: `initial` and `owner` are the page's first. */
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [outbox, store, listId, clock, label, elsewhere]);

  /*
   * 52d (Dd6): once mounted, a dry run of Refresh — one read of each recipe
   * on the list, off the page's render — for the quiet hint. A failure, or
   * a write landing first, shows none.
   */
  useEffect(() => {
    if (!actions.refresh) return;
    let live = true;
    const started = writes.value;
    actions.refresh(true).then(
      (result) => {
        if (!live || isActionError(result) || writes.value !== started) return;
        setStale(result.updated.length + result.removed.length);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [actions, writes]);

  /*
   * Hidden (phone locked, tab switched): send what waits now. Visible
   * again: read the list fresh, and send what waits. Online again: the
   * same. Another tab or the worker changed the outbox: read it again.
   * Only in view and online does the page listen for other devices.
   * Unmounted (a client-side navigation away): send what waits now.
   */
  useEffect(() => {
    /* A clear still in its Undo window when the page goes away goes now. */
    const sendClearNow = () => {
      const ids = clearingRef.current;
      if (!ids) return;
      clearingRef.current = undefined;
      clearTimeout(clearTimer.current);
      const cleared = clearedRef.current;
      clearedRef.current = undefined;
      setClearing(undefined);
      outbox.change({ kind: "remove", ids }, label);
      /* Sent for good: the trip is over here too (42-Dg2). */
      cleared?.();
    };
    const listen = () => {
      if (owner && document.visibilityState !== "hidden") elsewhere.open();
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        elsewhere.close();
        sendClearNow();
        outbox.flushNow();
      } else {
        listen();
        void reloadRef.current();
        void outbox.refresh().then(() => outbox.probe());
      }
    };
    const onPageHide = () => {
      elsewhere.close();
      sendClearNow();
      outbox.flushNow();
    };
    /* Back from the browser's own page cache, where nothing is mounted anew. */
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) listen();
    };
    const onOnline = () => {
      listen();
      void outbox.probe().then((up) => {
        if (up) {
          void outbox.flush();
          void reloadRef.current();
        }
      });
    };
    const onOffline = () => {
      elsewhere.close();
      outbox.markUnreachable();
    };
    let channel: BroadcastChannel | undefined;
    try {
      channel = new BroadcastChannel(SHOPPING_CHANNEL);
      /*
       * Another tab or the worker sent changes: the list, and only then the
       * outbox. The other way round a tick the worker had just sent for this
       * page left the outbox before the list came back with it, and showed
       * undone in between.
       */
      channel.onmessage = (event) => {
        if (!fromElsewhere(event.data)) return;
        void reloadRef.current().then(() => outbox.refresh());
      };
    } catch {
      /* No BroadcastChannel: read again when shown. */
    }
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      channel?.close();
      sendClearNow();
      outbox.detach();
    };
  }, [outbox, label, elsewhere, owner]);

  /** Run a server action that answers with the list's items or settings. */
  const run = useCallback(
    async <T>(
      call: () => Promise<ShoppingActionResult<T>>,
      apply: (result: T) => void,
    ): Promise<T | undefined> => {
      setWorking(true);
      try {
        const result = await call();
        if (isActionError(result)) {
          setActionError(
            result.code === "busy"
              ? "Another change is being saved — try again in a moment."
              : result.error,
          );
          return undefined;
        }
        setActionError(undefined);
        writes.bump();
        apply(result);
        elsewhere.answered();
        return result;
      } catch {
        /*
         * A throw is the editor away (D1) — or a live editor's error answer
         * (a 500): only the probe can tell, and only the first is offline.
         */
        const up = await outbox.probe();
        setActionError(up ? ACTION_FAILED : NEEDS_EDITOR);
        return undefined;
      } finally {
        setWorking(false);
      }
    },
    [writes, outbox, elsewhere],
  );

  const items = useMemo(() => {
    const shown = overlay(state.items, sync.entries, listId);
    if (!clearing) return shown;
    const hidden = new Set(clearing.ids);
    return shown.filter((item) => !hidden.has(item.id));
  }, [state.items, sync.entries, listId, clearing]);
  useEffect(() => {
    shownRef.current = items;
  }, [items]);
  const inventory = useMemo(
    () => overlayShelf(state.inventory, sync.entries),
    [state.inventory, sync.entries],
  );

  /* 50a: a removal that took a layer's last items took the layer too. */
  const setItems = (result: {
    items: ShoppingItem[];
    removedLayers?: string[];
  }) =>
    setState((current) => {
      const gone = new Set(result.removedLayers ?? []);
      return {
        ...current,
        items: result.items,
        ...(gone.size > 0 && current.layers
          ? {
              layers: current.layers.filter((layer) => !gone.has(layer.id)),
            }
          : {}),
      };
    });
  const unavailable = () =>
    Promise.resolve({ error: "Not available here", code: "usage" });
  /*
   * 52d: the refresh itself — ticks waiting to be sent go first, so the
   * files it rewrites carry them; ticks for dropped lines go.
   */
  const refreshNow = async () => {
    await outbox.flush();
    const result = await run(
      () => (actions.refresh ? actions.refresh() : unavailable()),
      setItems,
    );
    if (result) {
      outbox.forget(result.removed.map((entry) => entry.id));
      setRefreshed(result);
      setStale(0);
    }
  };
  const setLayers = (answer: ShoppingLayerAnswer) =>
    setState((current) => ({ ...current, layers: answer.layers }));
  const setRules = (answer: ShoppingRulesAnswer) =>
    setState((current) => ({
      ...current,
      rules: answer.rules,
      merges: answer.merges,
      settings: answer.settings,
      layers: answer.layers,
    }));

  /**
   * Remove exactly these ids, one change (64d: through the outbox, so it
   * works offline — removal wins over their other changes).
   */
  const removeIds = async (ids: string[]) => {
    outbox.change({ kind: "remove", ids }, label);
    const gone = new Set(ids);
    return {
      items: shownRef.current.filter((item) => !gone.has(item.id)),
      changed: true,
      removed: ids,
    };
  };
  /** D1: need, unneed and remove go through the outbox; the rest online. */
  const update = async (patch: unknown) => {
    const queued = outboxPatch(patch);
    if (!queued) return run(() => actions.update(patch), setItems);
    if (queued.remove?.length) return removeIds(queued.remove);
    if (queued.need?.length) {
      outbox.change({ kind: "need", ids: queued.need }, label);
    }
    if (queued.unneed?.length) {
      outbox.change({ kind: "unneed", ids: queued.unneed }, label);
    }
    return { items: shownRef.current, changed: true };
  };
  /** Typed lines go through the outbox with ids made here (D2); the rest online. */
  const add = async (input: unknown) => {
    const lines = typedLines(input);
    if (!lines) return run(() => actions.add(input), setItems);
    const added: ShoppingItem[] = [];
    for (const raw of lines) {
      /* As the server reads a line: no control characters, 300 at most. */
      const text = raw
        .replace(/[\u0000-\u001f\u007f]+/g, " ")
        .trim()
        .slice(0, 300)
        .trim();
      if (!text) continue;
      const id = newItemId();
      outbox.change({ kind: "add", id, text }, label);
      added.push({ id, text, manual: true });
    }
    setActionError(undefined);
    return {
      added,
      items: [...shownRef.current, ...added],
      changed: added.length > 0,
    };
  };
  const offline = !sync.reachable;
  const openClearWindow = () => {
    const ids = clearingRef.current;
    /* Sent already: the page was hidden meanwhile. */
    if (!ids) return;
    clearTimeout(clearTimer.current);
    clearTimer.current = setTimeout(() => {
      if (clearingRef.current !== ids) return;
      clearingRef.current = undefined;
      const cleared = clearedRef.current;
      clearedRef.current = undefined;
      void removeIds(ids);
      setClearing(undefined);
      cleared?.();
    }, CLEAR_UNDO_MS);
  };

  return {
    items,
    settings: state.settings,
    /** What's on hand, with what this device just put there. */
    inventory,
    plans: state.plans ?? NO_PLANS,
    /** 50d: the list this page is. */
    list: state.list,
    /** 50c: the list's id (`main` for the main list) — what card state is keyed by. */
    listId,
    /** 49a: the stored merge decisions. */
    merges: state.merges ?? NO_MERGES,
    /** 49a: this page can answer proposals (the editor passed the actions). */
    canMerge: Boolean(actions.decideMerge && actions.splitMerge),
    /** 50a: this list's layers and the leave-off rules. */
    layers: state.layers ?? NO_LAYERS,
    rules: state.rules ?? NO_RULES,
    /** 50a: this page can change its layers (the editor passed the actions). */
    canLayer: Boolean(
      actions.addLayer &&
      actions.setLayer &&
      actions.removeLayer &&
      actions.leaveOff,
    ),
    pendingCount: sync.pending.size,
    status: sync.status,
    error: actionError ?? sync.error,
    working,
    /**
     * 64d (D1): the editor can't be reached — ticks, needs, removals and
     * typed lines still work (the outbox); every other change is off.
     */
    offline,
    /** D1: a control for an online-only change is off (busy, or offline). */
    onlineOnly: working || offline,
    /** 64d: changes on this device not yet confirmed, every list's. */
    waiting: outboxCount(sync.entries),
    /** 64d: … this list's. */
    waitingHere: outboxCount(sync.entries, listId),
    /** 64d: the outbox lives in memory only (no IndexedDB here). */
    kept: store.persistent,
    /** 64d (D3): changes the editor couldn't apply, until dismissed. */
    notes: sync.notes,
    dismissNotes: () => outbox.dismissNotes(),
    /** Item id → the tick not yet saved (held, or waiting to be sent). */
    pending: sync.pending,
    /** Ticks wait for "Done shopping" (the `holdTicks` switch, 38d). */
    holding: hold,
    /** 39-D3: ids whose ticks were dropped as over a week old. */
    expiredTicks: expiredIds(sync.expired, "tick"),
    /** Ids whose "need" was dropped as over a week old. */
    expiredNeeds: expiredIds(sync.expired, "need"),
    dismissExpired: () => outbox.dismissExpired(),
    tick: (ids: readonly string[], checked: boolean) =>
      outbox.tick(ids, checked, label),
    flush: () => outbox.flush(),
    /**
     * "Done shopping": every held tick, saved as one change. "waiting": the
     * editor is away, and they go when it is back.
     */
    done: async (): Promise<"saved" | "waiting" | false> => {
      outbox.dismissError();
      const { ok, released } = await outbox.done();
      return ok ? "saved" : released ? "waiting" : false;
    },
    reload: () => reload(),
    /** How many screens have this list in view, this one counted. */
    screens,
    /** What another screen has just done, in words, for half a minute. */
    justNow,
    dismissError: () => {
      setActionError(undefined);
      outbox.dismissError();
    },
    add,
    update,
    /**
     * Clear exactly the ids the person saw ticked (pending ticks included) —
     * not "whatever the server has ticked", which could take an item just
     * unticked here, or one ticked on another device unseen.
     */
    clearChecked: removeIds,
    /**
     * 42g, Done shopping in the store (42-Dg4): hide these ticked lines at
     * once and remove them after `CLEAR_UNDO_MS` unless `undoClear` comes
     * first. Once the window closes the removal goes into the outbox (64d)
     * and can no longer be undone. Done shopping is disabled meanwhile, so
     * there is one clear at a time. With `wait` the window opens only at
     * `openClearWindow`: a question over the page first (the shelf's).
     */
    clearing: clearing?.ids,
    /** The clear's Undo window has closed: it is being written. */
    clearSent: clearing?.sent ?? false,
    startClear: (
      ids: string[],
      onCleared?: () => void,
      { wait = false }: { wait?: boolean } = {},
    ) => {
      clearTimeout(clearTimer.current);
      clearingRef.current = ids;
      clearedRef.current = onCleared;
      const entry = { ids, sent: false };
      setClearing(entry);
      if (!wait) openClearWindow();
    },
    openClearWindow,
    undoClear: () => {
      if (!clearingRef.current) return;
      clearTimeout(clearTimer.current);
      clearingRef.current = undefined;
      clearedRef.current = undefined;
      setClearing(undefined);
    },
    /**
     * What was bought, onto the shelf (what's on hand), one change for all
     * of it, through the outbox like a tick: it works offline.
     */
    shelve: (names: string[]) => {
      for (const name of names) had.delete(inventoryKey(name));
      outbox.change({ kind: "stock", items: names }, label);
    },
    /** … and off it again; what the editor had before stays. */
    unshelve: (names: string[]) =>
      outbox.change(
        {
          kind: "unstock",
          items: names.filter((name) => !had.has(inventoryKey(name))),
        },
        label,
      ),
    /**
     * 39c: undo a sub-recipe's expansion — every line whose `for` names it,
     * one change. Ticks waiting for those lines go with them.
     */
    removeSubRecipe: async (slug: string, ids: string[]) => {
      const result = await run(
        () => actions.update({ removeSource: { for: slug } }),
        setItems,
      );
      if (result) outbox.forget([...ids, ...(result.removed ?? [])]);
      return result;
    },
    /**
     * 42g: take a plan's, a recipe's or the typed lines off — one change,
     * `removeSource` or ids as `removalPatch` chose.
     */
    removeOrigin: async (patch: unknown, ids: string[]) => {
      const result = await run(() => actions.update(patch), setItems);
      if (result) outbox.forget([...ids, ...(result.removed ?? [])]);
      return result;
    },
    saveSettings: (patch: unknown) =>
      run(
        () => actions.saveSettings(patch),
        (result) =>
          setState((current) => ({ ...current, settings: result.settings })),
      ),
    /**
     * 49a: Merge (with an edited name or amount) or Keep apart, one change.
     * A refusal (another device changed the list, say) reads the list
     * again, so a proposal that is gone leaves the page too.
     */
    decideMerge: async (
      input: (
        { id: string; keys?: undefined } | { keys: string[]; id?: undefined }
      ) & {
        status: "merged" | "apart";
        name?: string;
        amount?: string;
        /** 49b: the person's note, stored with the decision. */
        note?: string;
        /** 49b: the merged decision a model's accepted answer replaces. */
        replaces?: string;
      },
    ) => {
      const result = await run(
        () =>
          actions.decideMerge
            ? actions.decideMerge(input)
            : Promise.resolve({ error: "Not available here", code: "usage" }),
        (answer) =>
          setState((current) => ({ ...current, merges: answer.merges })),
      );
      if (!result) void reload();
      return result;
    },
    /** 50a: add a change to this list, one commit. */
    addLayer: (input: unknown) =>
      run(
        () => (actions.addLayer ? actions.addLayer(input) : unavailable()),
        setLayers,
      ),
    /** 50a: turn a change off (undo) or on, one commit. */
    setLayer: (id: string, on: boolean) =>
      run(
        () => (actions.setLayer ? actions.setLayer(id, on) : unavailable()),
        setLayers,
      ),
    /** 50a: remove a change, one commit. */
    removeLayer: (id: string) =>
      run(
        () => (actions.removeLayer ? actions.removeLayer(id) : unavailable()),
        setLayers,
      ),
    /** 50a: leave a name off every list, or Restore it, one commit. */
    leaveOff: (
      input: ({ name: string } | { key: string }) & {
        leaveOff: boolean;
        reason?: string;
      },
    ) =>
      run(
        () => (actions.leaveOff ? actions.leaveOff(input) : unavailable()),
        (answer) =>
          setState((current) => ({ ...current, rules: answer.rules })),
      ),
    /** 50c: the Rules tier can write (the editor passed the actions). */
    canRule: Boolean(
      actions.setRule && actions.removeRule && actions.promoteLayer,
    ),
    /** 50c: switch a rule for every list off or on, one commit. */
    setRule: (input: { kind: "rule" | "merge"; id: string; on: boolean }) =>
      run(
        () => (actions.setRule ? actions.setRule(input) : unavailable()),
        setRules,
      ),
    /** 50c: remove a rule for every list (or an aisle by name), one commit. */
    removeRule: (
      input: { kind: "rule"; id: string } | { kind: "aisle"; key: string },
    ) =>
      run(
        () => (actions.removeRule ? actions.removeRule(input) : unavailable()),
        setRules,
      ),
    /** 50c: "Always do this": a change of this list made rules, one commit. */
    promoteLayer: (id: string) =>
      run(
        () => (actions.promoteLayer ? actions.promoteLayer(id) : unavailable()),
        setRules,
      ),
    /** 52d: the page can refresh from the recipes (the editor passed it). */
    canRefresh: Boolean(actions.refresh),
    /** 52d: lines that read differently in their recipes (the page's dry run). */
    stale,
    /** 52d: the last refresh's answer, for its notice. */
    refreshed,
    /** 52d: the lines a refresh would drop, while it asks to go ahead. */
    refreshDrops,
    /**
     * 52d: "Refresh from the recipes". A dry run first: when it would drop
     * lines, nothing is written until the person says yes
     * (`confirmRefresh`); otherwise it refreshes at once.
     */
    refresh: async () => {
      if (!actions.refresh) {
        setActionError("Not available here");
        return;
      }
      setRefreshed(undefined);
      setWorking(true);
      let dry: ShoppingActionResult<ShoppingRefreshAnswer>;
      try {
        dry = await actions.refresh(true);
      } catch {
        setActionError(UNREACHABLE);
        return;
      } finally {
        setWorking(false);
      }
      if (isActionError(dry)) {
        setActionError(dry.error);
        return;
      }
      setActionError(undefined);
      if (dry.removed.length > 0) {
        setRefreshDrops(dry.removed);
        return;
      }
      await refreshNow();
    },
    /** 52d: "Refresh and remove them": the drops the person saw, agreed. */
    confirmRefresh: async () => {
      setRefreshDrops(undefined);
      await refreshNow();
    },
    /** 52d: "Cancel": no refresh, nothing written. */
    cancelRefresh: () => setRefreshDrops(undefined),
    /** 49a: Split a merged row back into its names, one change. */
    splitMerge: (id: string) =>
      run(
        () =>
          actions.splitMerge
            ? actions.splitMerge(id)
            : Promise.resolve({ error: "Not available here", code: "usage" }),
        (result) =>
          setState((current) => ({ ...current, merges: result.merges })),
      ),
  };
}

export type ShoppingList = ReturnType<typeof useShoppingList>;
