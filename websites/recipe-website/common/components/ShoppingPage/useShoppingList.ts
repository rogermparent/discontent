"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  parseHeld,
  parsePending,
  STORED_TICKS_MAX_AGE_MS,
} from "../../util/shoppingTickQueue";
import {
  applyOps,
  newItemId,
  outboxChangesFor,
  typedLines,
  ShoppingOutbox,
  type OutboxChange,
  type OutboxSnapshot,
  type OutboxStatus,
} from "../../util/shoppingOutbox";
import {
  indexedDbOutboxStore,
  keptListIsNewer,
  outboxChannel,
  readListSnapshot,
  saveListSnapshot,
} from "../../util/shoppingOfflineDb";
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
import { registerUpdateGuard } from "../../util/appUpdateGuard";

export type SyncStatus = OutboxStatus;

/** A server action's failure, as the editor's shopping actions answer it. */
export interface ShoppingActionError {
  error: string;
  code: string;
}

export type ShoppingActionResult<T> = T | ShoppingActionError;

export function isActionError(value: unknown): value is ShoppingActionError {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { error?: unknown }).error === "string"
  );
}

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
   * 51f: the person's gram bank entries (`conversions/grams.json`), which
   * the totals' densities come from over the built-in seed. Read once with
   * the page; no list action changes it.
   */
  grams?: GramsBankEntry[];
  /**
   * 64d: when the server rendered the page (ms, the server's clock). A page
   * the service worker serves from its cache offline is no newer than the
   * newest page this device has seen, and the list the device kept since is
   * shown instead.
   */
  servedAt?: number;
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
  add(input: unknown): Promise<
    ShoppingActionResult<{
      added: ShoppingItem[];
      items: ShoppingItem[];
      changed: boolean;
      warnings?: string[];
    }>
  >;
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

/*
 * The keys ticks waited under before 64d's outbox (a list's own keys since
 * 50d, Dd3): read once when the page mounts, queued in the outbox, cleared.
 */
const STORAGE_KEY = "shopping-pending-ticks";
const HELD_STORAGE_KEY = "shopping-held-ticks";

function legacyTicks(list: string): {
  ticks: Map<string, boolean>;
  times: Map<string, number>;
} {
  const ticks = new Map<string, boolean>();
  const times = new Map<string, number>();
  try {
    const now = Date.now();
    const pendingRaw = localStorage.getItem(listStorageKey(STORAGE_KEY, list));
    for (const [id, checked] of parsePending(
      pendingRaw,
      now,
      /* Kept since the tick-loss fix: older than the 10 minutes, too. */
      Math.max(STORED_TICKS_MAX_AGE_MS, 7 * 24 * 60 * 60_000),
    )) {
      ticks.set(id, checked);
    }
    const held = parseHeld(
      localStorage.getItem(listStorageKey(HELD_STORAGE_KEY, list)),
      now,
    );
    for (const [id, checked] of held.ticks) {
      ticks.set(id, checked);
      const at = held.times.get(id);
      if (at !== undefined) times.set(id, at);
    }
  } catch {
    /* No localStorage: nothing was kept there. */
  }
  return { ticks, times };
}

function clearLegacyTicks(list: string): void {
  try {
    localStorage.removeItem(listStorageKey(STORAGE_KEY, list));
    localStorage.removeItem(listStorageKey(HELD_STORAGE_KEY, list));
  } catch {
    /* As above. */
  }
}

/** `navigator.onLine`, as React state. */
function subscribeOnline(callback: () => void): () => void {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

export const OFFLINE_ONLY_TEXT =
  "You're offline — this needs the editor. Ticks, typed lines, removals, stores and “buy even if on hand” still work, and sync when you're back.";

/* 50a: a removal that took a layer's last items took the layer too. */
function withItems(
  current: ShoppingListState,
  result: { items: ShoppingItem[]; removedLayers?: string[] },
): ShoppingListState {
  const gone = new Set(result.removedLayers ?? []);
  return {
    ...current,
    items: result.items,
    ...(gone.size > 0 && current.layers
      ? { layers: current.layers.filter((layer) => !gone.has(layer.id)) }
      : {}),
  };
}

const NONE: string[] = [];
const NO_PLANS: Record<string, string> = {};
const NO_MERGES: ShoppingMerge[] = [];
const NO_LAYERS: ShoppingLayer[] = [];
const NO_RULES: ShoppingRule[] = [];

/**
 * 42g, Done shopping in the store: how long the ticked lines stay hidden,
 * with Undo, before their removal is sent (42-Dg4).
 */
export const CLEAR_UNDO_MS = 8000;

/**
 * 64d: the newest `servedAt` of a page this device has shown — the server's
 * clock, so it compares with another page's and never with the device's.
 */
class ServedAt {
  constructor(private time: number) {}
  set(time: number): void {
    this.time = time;
  }
  get at(): number {
    return this.time;
  }
}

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

export const UNREACHABLE =
  "Couldn't reach the editor — check the connection and try again.";

/**
 * The list's state on the page: the server's items (or, offline, the list
 * this device kept, 64d) with the outbox's changes over them. Ticks, typed
 * lines, removals, "buy even if on hand" and stores go through the outbox
 * (`ShoppingOutbox`: kept on the device, batched, `keepalive` on the way
 * out, retried, never lost); every other change is a server action, applied
 * when it answers, and refused offline (D1). A read started before a later
 * write's answer is ignored when it lands, so a slow reload cannot undo a
 * tick on screen.
 */
export function useShoppingList({
  initial,
  actions,
  patchUrl,
}: {
  initial: ShoppingListState;
  actions: ShoppingPageActions;
  patchUrl: string;
}) {
  const [state, setState] = useState<ShoppingListState>(initial);
  /* 50d: the list never changes under a mounted page (the page keys it). */
  const [listId] = useState(() => initial.list?.id ?? MAIN_SHOPPING_LIST);
  const [sync, setSync] = useState<OutboxSnapshot>({
    ops: [],
    pending: new Map(),
    status: "idle",
    notes: [],
    loaded: false,
  });
  /* 64d: what the browser says about the connection. */
  const online = useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  );
  const [actionError, setActionError] = useState<string | undefined>();
  /* A tick refusal the person dismissed stays dismissed until a new one. */
  const [dismissedSync, setDismissedSync] = useState<string | undefined>();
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
   * stale. A counter object, not a ref: the outbox's `onItems`, made once
   * below, bumps it, and the compiler's ref rule refuses a ref handed to a
   * function at render (eslint-plugin-react-hooks 7, seen in 42g).
   */
  const [writes] = useState(() => new WriteCounter());
  /*
   * 42g: lines Done shopping is clearing — hidden now, removed when the Undo
   * window closes (or at once when the page is hidden or left).
   */
  const [clearing, setClearing] = useState<
    { ids: string[]; sent: boolean } | undefined
  >();
  /* The ids still inside their Undo window (none once sent). */
  const clearingRef = useRef<string[] | undefined>(undefined);
  /* What to do once that clear has landed (forget the done aisles). */
  const clearedRef = useRef<(() => void) | undefined>(undefined);
  const clearTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );

  /*
   * 64d: the line each id was last shown as, for a "couldn't apply" note
   * about an item the answer no longer has. A holder object, not a ref, for
   * the reason `WriteCounter` is one.
   */
  const [labels] = useState(() => ({ byId: new Map<string, string>() }));
  /* 64d: the newest page this device has shown (the server's clock). */
  const [served] = useState(() => new ServedAt(initial.servedAt ?? 0));
  const [ticks] = useState(
    () =>
      new ShoppingOutbox({
        list: listId,
        url: patchUrl,
        fetch: (input, init) => fetch(input, init),
        store: indexedDbOutboxStore,
        hold: initial.settings.features.holdTicks,
        online: () => navigator.onLine,
        labelOf: (id) => labels.byId.get(id),
        channel: outboxChannel(),
        legacy: () => legacyTicks(listId),
        clearLegacy: () => clearLegacyTicks(listId),
        onItems: (answer) => {
          writes.bump();
          setState((current) => withItems(current, answer));
        },
        onChange: setSync,
      }),
  );
  /*
   * 64d: the list this device kept, when the page is no newer than the
   * newest page the device has already shown — the service worker served it
   * from its cache, offline, and the kept list has every answer since. Both
   * times are the server's, so a phone's wrong clock cannot pick the wrong
   * one. From that check on, the list is kept as it changes.
   */
  const [kept, setKept] = useState(false);
  useEffect(() => {
    let live = true;
    const started = writes.value;
    void readListSnapshot<ShoppingListState>(listId).then((snapshot) => {
      if (!live) return;
      if (
        snapshot &&
        keptListIsNewer(initial.servedAt, snapshot) &&
        writes.value === started
      ) {
        setState(snapshot.state);
      }
      served.set(Math.max(served.at, snapshot?.pageServedAt ?? 0));
      setKept(true);
    });
    return () => {
      live = false;
    };
  }, [listId, writes, served, initial.servedAt]);
  useEffect(() => {
    for (const item of state.items) labels.byId.set(item.id, item.text);
    if (!kept) return;
    void saveListSnapshot({
      id: listId,
      savedAt: Date.now(),
      pageServedAt: served.at,
      state,
    });
  }, [state, kept, listId, labels, served]);

  /* The `holdTicks` switch, as the settings now say (38d). */
  const hold = state.settings.features.holdTicks;
  useEffect(() => {
    ticks.setHold(hold);
  }, [ticks, hold]);
  const reload = useCallback(async () => {
    const started = writes.value;
    try {
      const result = await actions.load();
      if (isActionError(result) || writes.value !== started) return;
      setState(result);
    } catch {
      /* Offline: keep showing what we have; the next visit reads again. */
    }
  }, [actions, writes]);
  const reloadRef = useRef(reload);
  useEffect(() => {
    reloadRef.current = reload;
  }, [reload]);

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
   * Mounted: read the outbox (64d) and send what it holds. Hidden (phone
   * locked, tab switched): send what is pending now. Visible again, or back
   * online: send, and read the list fresh. Unmounted (a client-side
   * navigation away): send what is pending now.
   */
  useEffect(() => {
    void ticks.attach();
    /*
     * A clear still in its Undo window when the page goes away is queued
     * now: the outbox keeps it on the device and sends it (keepalive).
     */
    const sendClearNow = () => {
      const ids = clearingRef.current;
      if (!ids) return;
      clearingRef.current = undefined;
      clearTimeout(clearTimer.current);
      const cleared = clearedRef.current;
      clearedRef.current = undefined;
      setClearing(undefined);
      ticks.queue(ids.map((id) => ({ kind: "remove" as const, id })));
      /* Sent for good: the trip is over here too (42-Dg2). */
      cleared?.();
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        sendClearNow();
        ticks.flushNow();
      } else {
        void ticks.flush();
        void reloadRef.current();
      }
    };
    const onPageHide = () => {
      sendClearNow();
      ticks.flushNow();
    };
    const onOnline = () => {
      void ticks.flush();
      void reloadRef.current();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("online", onOnline);
    /* 64b: a new version takes over only once the outbox is on the device. */
    const unguard = registerUpdateGuard(async () => {
      sendClearNow();
      await ticks.persisted();
    });
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("online", onOnline);
      unguard();
      sendClearNow();
      ticks.detach();
    };
  }, [ticks]);

  /** Run a server action that answers with the list's items or settings. */
  const run = useCallback(
    async <T>(
      call: () => Promise<ShoppingActionResult<T>>,
      apply: (result: T) => void,
    ): Promise<T | undefined> => {
      /* 64d (D1): only the outbox's changes work offline. */
      if (!navigator.onLine) {
        setActionError(OFFLINE_ONLY_TEXT);
        return undefined;
      }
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
        return result;
      } catch {
        setActionError(UNREACHABLE);
        return undefined;
      } finally {
        setWorking(false);
      }
    },
    [writes],
  );

  /* 64d: the server's items (or the kept ones) with the outbox over them. */
  const items = useMemo(() => {
    const shown = sync.loaded ? applyOps(state.items, sync.ops) : state.items;
    if (!clearing) return shown;
    const hidden = new Set(clearing.ids);
    return shown.filter((item) => !hidden.has(item.id));
  }, [state.items, sync.ops, sync.loaded, clearing]);

  const setItems = (result: {
    items: ShoppingItem[];
    removedLayers?: string[];
  }) => setState((current) => withItems(current, result));
  const unavailable = () =>
    Promise.resolve({ error: "Not available here", code: "usage" });
  /*
   * 52d: the refresh itself — ticks waiting to be sent go first, so the
   * files it rewrites carry them; ticks for dropped lines go.
   */
  const refreshNow = async () => {
    await ticks.flush();
    const result = await run(
      () => (actions.refresh ? actions.refresh() : unavailable()),
      setItems,
    );
    if (result) {
      ticks.forget(result.removed.map((entry) => entry.id));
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

  /*
   * 64d: a change the outbox carries (D1) — queued on the device and sent
   * from there; it shows at once. Answers as a write would, for callers
   * that wait on one.
   */
  const queued = (changes: OutboxChange[]) => {
    setActionError(undefined);
    ticks.queue(changes);
    const removed = changes
      .filter((change) => change.kind === "remove")
      .map((change) => change.id);
    return Promise.resolve({
      items: state.items,
      changed: true,
      removed,
      added: [] as ShoppingItem[],
    });
  };

  /** Remove exactly these ids, one change; ticks waiting for them go too. */
  const removeIds = (ids: string[]) =>
    queued(ids.map((id) => ({ kind: "remove" as const, id })));

  /** A patch: through the outbox when it can carry it, else the server. */
  const update = (patch: unknown) => {
    const changes = outboxChangesFor(patch);
    if (changes) return queued(changes);
    return run(() => actions.update(patch), setItems);
  };

  return {
    items,
    settings: state.settings,
    inventory: state.inventory,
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
    /** 64d: every change still on this device, held ticks included. */
    unsyncedCount: sync.ops.length,
    /** 64d: the browser is online (the outbox-only changes work either way). */
    online,
    /** 64d: what the server would not apply ("couldn't apply"), until dismissed. */
    notes: sync.notes,
    dismissNotes: () => ticks.dismissNotes(),
    status: sync.status,
    error:
      actionError ?? (sync.error !== dismissedSync ? sync.error : undefined),
    working,
    /** Item id → the tick not yet saved (held, or waiting to be sent). */
    pending: sync.pending,
    /** Ticks wait for "Done shopping" (the `holdTicks` switch, 38d). */
    holding: hold,
    /** 39-D3: ids whose held ticks were dropped as over a week old. */
    expiredTicks: sync.expired ?? NONE,
    dismissExpired: () => ticks.dismissExpired(),
    tick: (ids: readonly string[], checked: boolean) =>
      ticks.tick(ids, checked),
    flush: () => ticks.flush(),
    /** "Done shopping": every held tick, saved as one change. */
    done: async () => {
      setDismissedSync(undefined);
      return (await ticks.done()).ok;
    },
    reload,
    dismissError: () => {
      setActionError(undefined);
      setDismissedSync(sync.error);
      ticks.dismissError();
    },
    /**
     * Lines typed by hand go through the outbox (64d, D2: each with an id
     * minted here); a recipe or a plan is a server action (online only).
     */
    add: (input: unknown) => {
      const lines = typedLines(input);
      if (!lines) return run(() => actions.add(input), setItems);
      const now = Date.now();
      return queued(
        lines.map((text) => ({
          kind: "add" as const,
          id: newItemId(now),
          text,
        })),
      );
    },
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
     * first. Once the window closes the removal is `sent` and can no longer
     * be undone; the lines stay hidden until it lands (or come back, with
     * the error, if it fails). Done shopping is disabled meanwhile, so
     * there is one clear at a time.
     */
    clearing: clearing?.ids,
    /** The clear's Undo window has closed: it is being written. */
    clearSent: clearing?.sent ?? false,
    startClear: (ids: string[], onCleared?: () => void) => {
      clearTimeout(clearTimer.current);
      clearingRef.current = ids;
      clearedRef.current = onCleared;
      const entry = { ids, sent: false };
      setClearing(entry);
      clearTimer.current = setTimeout(() => {
        if (clearingRef.current !== ids) return;
        clearingRef.current = undefined;
        const cleared = clearedRef.current;
        clearedRef.current = undefined;
        const sent = { ids, sent: true };
        setClearing(sent);
        void removeIds(ids).then((result) => {
          setClearing((current) => (current === sent ? undefined : current));
          if (result) cleared?.();
        });
      }, CLEAR_UNDO_MS);
    },
    undoClear: () => {
      if (!clearingRef.current) return;
      clearTimeout(clearTimer.current);
      clearingRef.current = undefined;
      clearedRef.current = undefined;
      setClearing(undefined);
    },
    /**
     * 39c: undo a sub-recipe's expansion — every line whose `for` names it,
     * one change. Ticks waiting for those lines go with them.
     */
    removeSubRecipe: async (slug: string, ids: string[]) => {
      const result = await run(
        () => actions.update({ removeSource: { for: slug } }),
        setItems,
      );
      if (result) ticks.forget([...ids, ...(result.removed ?? [])]);
      return result;
    },
    /**
     * 42g: take a plan's, a recipe's or the typed lines off — one change,
     * `removeSource` or ids as `removalPatch` chose.
     */
    removeOrigin: async (patch: unknown, ids: string[]) => {
      if (outboxChangesFor(patch)) return update(patch);
      const result = await run(() => actions.update(patch), setItems);
      if (result) ticks.forget([...ids, ...(result.removed ?? [])]);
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
