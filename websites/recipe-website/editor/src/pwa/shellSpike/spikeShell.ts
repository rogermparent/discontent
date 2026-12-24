/**
 * 70a spike: the shell as one object per document, wired to the browser.
 *
 * Only `/test-shell` (TEST_MODE) loads it. It installs once per document
 * (React remounts the page on every navigation; the shell must not), and
 * exposes a snapshot the page renders as JSON for the spec to read.
 *
 * Flags come from the first URL's query and stay for the document
 * (`sessionStorage`), since in-app links don't carry them:
 * - `app=1` treats a browser tab as the app window (Playwright's pages are
 *   browser tabs); `app=0` forces a tab.
 * - `window=explicit` is 70b's "Open in new window": never hands off.
 * - `launch=1` is a launch from the icon: resume the saved session.
 * - `scroll=browser` leaves scroll to the browser and Next (the baseline).
 */

import { navigationApi } from "recipe-website-common/shell/navigationApi";
import {
  installLinkCapture,
  isAppWindow,
  type OpenIntent,
} from "recipe-website-common/shell/capture";
import {
  claimInstance,
  type InstanceRole,
} from "recipe-website-common/shell/instance";
import {
  applyEntryChange,
  emptyStack,
  patchCurrent,
  type ShellEntry,
  type TabStack,
} from "./stack";
import {
  readSession,
  saveWhenHidden,
  writeSession,
  type SessionRecord,
  type SessionTab,
} from "./session";

export const SPIKE_NAME = "recipe-shell-spike";
export const SESSION_KEY = `${SPIKE_NAME}:session`;
const FLAGS_KEY = `${SPIKE_NAME}:flags`;
const DAY = 24 * 60 * 60_000;

type Flags = {
  app: boolean | null;
  explicit: boolean;
  launch: boolean;
  scroll: "shell" | "browser";
};

type Navigate = (url: string, how: { replace: boolean }) => void;

export type SpikeTab = SessionTab & { url: string; background: boolean };

/** Where each kind of per-entry mark survived, for item (c). */
type EntryMarks = {
  /** Our id inside `history.state`, written beside Next's `__NA`. */
  historyState: string | null;
  /** Our id in the Navigation API's own entry state. */
  navigationState: string | null;
};

export type SpikeSnapshot = {
  role: InstanceRole | "none";
  app: boolean;
  flags: Flags;
  key: string | null;
  url: string;
  next: { na: boolean; tree: boolean };
  marks: EntryMarks;
  stack: TabStack;
  entries: string[];
  tabs: SpikeTab[];
  active: string;
  opened: OpenIntent[];
  handoffs: string[];
  changes: string[];
  resumedFrom: string | null;
  saves: string[];
};

type Shell = {
  snapshot: SpikeSnapshot;
  version: number;
  navigate: Navigate;
  /** The entry the page should restore on mount, if any. */
  restore: ShellEntry | null;
};

let shell: Shell | null = null;
/* Module-level: the page subscribes before the shell is installed. */
const listeners = new Set<() => void>();

function readFlags(): Flags {
  const params = new URLSearchParams(location.search);
  const stored = sessionStorage.getItem(FLAGS_KEY);
  if (stored && !params.has("spike")) return JSON.parse(stored) as Flags;
  const app = params.get("app");
  const flags: Flags = {
    app: app === "1" ? true : app === "0" ? false : null,
    explicit: params.get("window") === "explicit",
    launch: params.get("launch") === "1",
    scroll: params.get("scroll") === "browser" ? "browser" : "shell",
  };
  sessionStorage.setItem(FLAGS_KEY, JSON.stringify(flags));
  return flags;
}

function currentKey(): string | null {
  return navigationApi()?.currentEntry?.key ?? null;
}

function marks(): EntryMarks {
  const state = window.history.state as { __shell?: string } | null;
  const nav = navigationApi()?.currentEntry?.getState() as
    { shell?: string } | undefined;
  return {
    historyState: state?.__shell ?? null,
    navigationState: nav?.shell ?? null,
  };
}

function emit(s: Shell) {
  const nextState = window.history.state as {
    __NA?: boolean;
    __PRIVATE_NEXTJS_INTERNALS_TREE?: unknown;
  } | null;
  s.snapshot = {
    ...s.snapshot,
    key: currentKey(),
    url: location.pathname + location.search,
    next: {
      na: nextState?.__NA === true,
      tree: !!nextState?.__PRIVATE_NEXTJS_INTERNALS_TREE,
    },
    marks: marks(),
    entries:
      navigationApi()
        ?.entries()
        .map((entry: NavigationHistoryEntry) => entry.key) ?? [],
  };
  s.version += 1;
  for (const listener of listeners) listener();
}

/** Tags the current entry both ways, once Next's own write has finished. */
function tagEntry(s: Shell) {
  const key = currentKey();
  if (!key) return;
  setTimeout(() => {
    if (currentKey() !== key) return;
    const state = (window.history.state ?? {}) as Record<string, unknown>;
    if (!state.__shell) {
      /* Spread: keeps Next's `__NA` and tree (its patched replaceState
       * passes a state with `__NA` through untouched). */
      window.history.replaceState({ ...state, __shell: `h-${key}` }, "");
    }
    const nav = navigationApi()?.currentEntry?.getState() as
      { shell?: string } | undefined;
    if (!nav?.shell) {
      navigationApi()?.updateCurrentEntry({ state: { shell: `n-${key}` } });
    }
    emit(s);
  }, 0);
}

function sessionRecord(s: Shell, why: string): SessionRecord {
  const tabs: SessionTab[] = s.snapshot.tabs.map((tab) =>
    tab.id === s.snapshot.active
      ? { id: tab.id, stack: s.snapshot.stack }
      : {
          id: tab.id,
          stack: emptyStack("", tab.url),
        },
  );
  return {
    v: 1,
    savedAt: Date.now(),
    why,
    active: s.snapshot.active,
    tabs,
  };
}

function update(s: Shell, change: (snapshot: SpikeSnapshot) => SpikeSnapshot) {
  s.snapshot = change(s.snapshot);
  emit(s);
}

/** The page's own state, saved on its current entry (the note field). */
export function savePageState(state: Record<string, unknown>) {
  if (!shell) return;
  update(shell, (snap) => ({
    ...snap,
    stack: patchCurrent(snap.stack, { state }),
  }));
}

/**
 * What the page should put back when it mounts on a traversed (or resumed)
 * entry: only for the page at that entry's URL, so a page that is about to
 * be replaced does not take it.
 */
export function takeRestore(): ShellEntry | null {
  const entry = shell?.restore;
  if (!shell || !entry) return null;
  if (entry.url !== location.pathname + location.search) return null;
  shell.restore = null;
  return entry;
}

/** The current entry as the shell has it: a page's saved state lives here. */
export function currentEntry(): ShellEntry | null {
  const stack = shell?.snapshot.stack;
  return stack?.entries[stack.index] ?? null;
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getSnapshot(): SpikeSnapshot | null {
  return shell?.snapshot ?? null;
}

export function switchTab(id: string) {
  if (!shell) return;
  const s = shell;
  const tab = s.snapshot.tabs.find((t) => t.id === id);
  if (!tab || id === s.snapshot.active) return;
  update(s, (snap) => ({ ...snap, active: id }));
  s.navigate(tab.url, { replace: false });
}

export function setNavigate(navigate: Navigate) {
  if (shell) shell.navigate = navigate;
}

/** Installs the spike once per document; later calls only swap `navigate`. */
export function ensureShell(navigate: Navigate): void {
  if (shell) {
    shell.navigate = navigate;
    return;
  }
  const flags = readFlags();
  const key = currentKey() ?? "no-navigation-api";
  const url = location.pathname + location.search;
  const app = flags.app ?? isAppWindow(window);
  const s: Shell = {
    navigate,
    version: 0,
    restore: null,
    snapshot: {
      role: "none",
      app,
      flags,
      key,
      url,
      next: { na: false, tree: false },
      marks: { historyState: null, navigationState: null },
      stack: emptyStack(key, url),
      entries: [],
      tabs: [{ id: "t0", url, background: false, stack: emptyStack(key, url) }],
      active: "t0",
      opened: [],
      handoffs: [],
      changes: [],
      resumedFrom: null,
      saves: [],
    },
  };
  shell = s;

  if (flags.scroll === "shell") window.history.scrollRestoration = "manual";

  const addTab = (tabUrl: string, background: boolean) => {
    const id = `t${s.snapshot.tabs.length}-${Date.now().toString(36)}`;
    const path = new URL(tabUrl, location.href);
    const local = path.pathname + path.search;
    update(s, (snap) => ({
      ...snap,
      tabs: [
        ...snap.tabs,
        { id, url: local, background, stack: emptyStack("", local) },
      ],
    }));
    if (!background) switchTab(id);
  };

  /* (a) Link capture: the app window only. */
  installLinkCapture(window, {
    origin: location.origin,
    scope: "/",
    skipPrefixes: ["/api/", "/uploads/"],
    enabled: () => s.snapshot.app,
    onOpen: (intent) => {
      update(s, (snap) => ({ ...snap, opened: [...snap.opened, intent] }));
      addTab(intent.url, intent.background);
    },
  });

  /* (b) One window: hand a second one's page to the first. */
  if (app && "locks" in navigator) {
    claimInstance({
      name: SPIKE_NAME,
      explicit: flags.explicit,
      onRole: (role) => update(s, (snap) => ({ ...snap, role })),
      onHandoff: ({ url: handoff }) => {
        update(s, (snap) => ({
          ...snap,
          handoffs: [...snap.handoffs, handoff],
        }));
        addTab(handoff, false);
      },
      close: () => window.close(),
    });
  }

  /* (c) The tab's own stack, following Next's history writes. */
  /*
   * The scroll as the reader left it: the last `scroll` event's, not
   * `window.scrollY` at the navigate event. Next may already have swapped
   * the page's DOM when it calls pushState, and a shorter page clamps
   * `scrollY` synchronously; the clamp's own scroll event comes later.
   */
  let lastScroll = window.scrollY;
  window.addEventListener(
    "scroll",
    () => {
      lastScroll = window.scrollY;
    },
    { passive: true },
  );
  const nav = navigationApi();
  if (nav) {
    nav.addEventListener("navigate", (event) => {
      /*
       * The entry being left: keep its scroll. Not on a replace: Next
       * calls replaceState after every traverse (its restore), when the
       * window still has the old page's scroll.
       */
      if (event.navigationType === "replace") return;
      update(s, (snap) => ({
        ...snap,
        stack: patchCurrent(snap.stack, { scrollY: lastScroll }),
      }));
    });
    nav.addEventListener("currententrychange", (event) => {
      const entry = nav.currentEntry;
      if (!entry?.url) return;
      const type = event.navigationType ?? "reload";
      const entryUrl = new URL(entry.url);
      const change = {
        type,
        key: entry.key,
        url: entryUrl.pathname + entryUrl.search,
      } as const;
      const stack = applyEntryChange(s.snapshot.stack, change);
      if (type === "traverse" && flags.scroll === "shell") {
        s.restore = stack.entries[stack.index] ?? null;
      }
      update(s, (snap) => ({
        ...snap,
        stack,
        tabs: snap.tabs.map((tab) =>
          tab.id === snap.active ? { ...tab, url: change.url } : tab,
        ),
        changes: [...snap.changes, `${type} ${change.url}`],
      }));
      if (type === "push") tagEntry(s);
    });
    tagEntry(s);
  }

  /* (d) The session record: saved when hidden or going, read on launch. */
  saveWhenHidden(window, (why) => {
    update(s, (snap) => ({
      ...snap,
      stack: patchCurrent(snap.stack, { scrollY: window.scrollY }),
      saves: [...snap.saves, why],
    }));
    writeSession(localStorage, SESSION_KEY, sessionRecord(s, why));
  });

  if (flags.launch) {
    const record = readSession(localStorage, SESSION_KEY, Date.now(), DAY);
    const tab = record?.tabs.find((t) => t.id === record.active);
    const at = tab?.stack.entries[tab.stack.index];
    if (record && tab && at) {
      s.restore = at;
      update(s, (snap) => ({
        ...snap,
        resumedFrom: `${record.why} ${at.url}`,
        tabs: record.tabs.map((t) => ({
          ...t,
          url: t.stack.entries[t.stack.index]?.url ?? "/",
          background: t.id !== record.active,
        })),
        active: record.active,
        stack: patchCurrent(snap.stack, {
          scrollY: at.scrollY,
          state: at.state,
        }),
      }));
      navigate(at.url, { replace: true });
    }
  }

  emit(s);
}
