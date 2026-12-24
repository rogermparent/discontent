/**
 * The app's shell in one window (70b), framework-free: link capture (D3),
 * one window (D4), launches (Da1), explicit windows (D4a) and the pages the
 * window has open. `AppShell.tsx` mounts it in the root layout, above every
 * route, and gives it the router.
 *
 * It runs only in the installed app's own window. In a browser tab it does
 * nothing at all: no lock, no channel, no listener that acts.
 *
 * One page is live (D1), so opening a page in front leaves the one you were
 * on. A page that may hold unsaved work is not left on another's account:
 * the new page waits in the list and a notice says so (until 70d keeps
 * drafts).
 *
 * It resumes (70c, D2): the main window's pages, each with its scroll and
 * what it kept, are saved as they change and come back from the icon. What
 * a page or the shell keeps never goes into `history.state` or the
 * Navigation API's state, which Next's own writes wipe.
 */

import { installLinkCapture, isAppWindow } from "./capture";
import { claimInstance, newId } from "./instance";
import { isOwnLaunch, onLaunches } from "./launch";
import { navigationApi } from "./navigationApi";
import {
  activePage,
  addPage,
  closePage,
  livePlace,
  moved,
  patchPlace,
  readKept,
  readPages,
  retitle,
  samePath,
  startPages,
  withPlaces,
  type Kept,
  type OpenPage,
  type Pages,
} from "./pages";
import { holdScroll } from "./scroll";
import {
  clearSession,
  readSession,
  sessionKey,
  RESUMING,
  saveWhenHidden,
  writeSession,
  type SessionRecord,
} from "./session";

export type ShellNotice = {
  /** `behind`: opened behind, as asked. `held`: kept behind for this page. */
  kind: "behind" | "held";
  page: OpenPage;
};

export type ShellSnapshot = {
  pages: readonly OpenPage[];
  active: string;
  notice: ShellNotice | null;
};

type Navigate = (url: string, how?: { replace: boolean }) => void;

/** What a page, or the window, keeps by name (`PageKeeper` in common). */
type Keeper = {
  read(name: string): unknown;
  write(name: string, value: unknown, forMs?: number): void;
};
export type ShellKeeper = { page: Keeper; window: Keeper };

export type ShellConfig = {
  /** Names the lock, the channel, the record and the windows. */
  name: string;
  /** The manifest's `start_url`: a launch there resumes (D2). */
  startUrl: string;
  /** Paths that are not pages. */
  skipPrefixes: string[];
  /** Where an address really leads (the share target's redirect). */
  resolve: (url: URL) => string;
  /** Whether leaving this page could lose work. */
  holdsWork: () => boolean;
  /** The app's router. */
  navigate: Navigate;
  /** This document was served without asking who is signed in (offline). */
  sessionUnknown?: () => boolean;
};

/** This window's record, in its own `sessionStorage`. */
type Stored = {
  pages: Pages;
  /** Whose pages these are: a hash, null for a guest. */
  session: string | null;
  /** The window's name when saved: a copied record is not this window's. */
  window: string;
  lastLaunch: string | null;
  /** The page a switch was on its way to: the router may load it whole. */
  going: string | null;
  /** The start page a resume is leaving; it goes on arrival. */
  leaving: string | null;
  /** This window's id: which saved session is its own. */
  id: string;
  wide: Kept;
};

export type Shell = {
  subscribe(listener: () => void): () => void;
  /** Null outside the app window. */
  getSnapshot(): ShellSnapshot | null;
  /** Null until what was saved is back, and outside the app window. */
  getKeeper(): ShellKeeper | null;
  /** Changes when the page shown must start over from its own place. */
  getTurn(): number;
  setNavigate(navigate: Navigate): void;
  /** Who is signed in; another person's pages are dropped (D8). */
  setSession(session: string | null): void;
  /**
   * The router is showing a page, before the page itself knows: where the
   * browser has no Navigation API to say so.
   */
  addressed(): void;
  /** The router has shown a page. */
  located(): void;
  /** The router has finished a switch, wherever it led. */
  arrived(): void;
  go(id: string): void;
  close(id: string): void;
  dismiss(): void;
  /** Another window, on purpose: it keeps its own pages (D4a). */
  openWindow(url?: string): void;
  forget(): void;
};

/** The same document as the router sees it: only the hash may differ. */
const samePage = (a: string, b: string) => a.split("#")[0] === b.split("#")[0];

const NOTICE_MS = 6_000;
/** Typing and scrolling are saved at most this often. */
const SAVE_MS = 300;

/** One per document: React may remount its component, the shell stays. */
export function createShell(
  win: Window & typeof globalThis,
  config: ShellConfig,
): Shell {
  const recordKey = `${config.name}:pages`;
  const windowPrefix = `${config.name}-window:`;
  const listeners = new Set<() => void>();
  let snapshot: ShellSnapshot | null = null;
  let state: Pages | null = null;
  let notice: ShellNotice | null = null;
  let session: string | null = null;
  let lastLaunch: string | null = null;
  let going: string | null = null;
  let navigate = config.navigate;
  let stop: (() => void) | null = null;
  let noticeTimer: ReturnType<typeof setTimeout> | undefined;

  // 70c: the saved session
  let windowId = newId();
  let wide: Kept = {};
  let leaving: string | null = null;
  let keeper: ShellKeeper | null = null;
  let turn = 0;
  /** What is mounted at the live place; null: another page's leftovers. */
  let mount: object | null = {};
  /** Someone else's saved session, whose sign-in ran out: left alone. */
  let theirsKept = false;
  /** This window holds the lock: the saved session is its to write. */
  let primary = false;
  /** Signed out: nothing is saved until the page is someone's again. */
  let forgotten = false;
  let saveTimer: ReturnType<typeof setTimeout> | undefined;

  // 70c: the scroll
  /**
   * As the reader left it: the last `scroll` event's position. `scrollY`
   * itself may already be the next page's, clamped to its height: Next swaps
   * the page before it writes the history entry.
   */
  let scrolledTo = 0;
  /** The address moved and the page is yet to follow: no scroll is its. */
  let settling = false;
  /** …and it goes back to where it was, rather than where the router puts it. */
  let returning = false;
  let release: (() => void) | null = null;

  const here = () =>
    win.location.pathname + win.location.search + win.location.hash;
  const entryKey = () => navigationApi()?.currentEntry?.key ?? null;
  const entryKeys = () =>
    navigationApi()
      ?.entries()
      .map((entry) => entry.key) ?? null;

  const commit = (next: Pages) => {
    state = next;
    snapshot = {
      pages: next.pages.filter((page) => page.id !== leaving),
      active: next.active,
      notice,
    };
    save();
    for (const listener of listeners) listener();
  };
  const save = () => {
    clearTimeout(saveTimer);
    saveTimer = undefined;
    if (!state || forgotten) return;
    try {
      win.sessionStorage.setItem(
        recordKey,
        JSON.stringify({
          pages: state,
          session,
          window: win.name,
          lastLaunch,
          going,
          leaving,
          id: windowId,
          wide,
        } satisfies Stored),
      );
      /* On the way to the page to resume, the record still says it best. */
      if (primary && keeper && !leaving && !theirsKept) {
        writeSession(win.localStorage, config.name, {
          v: 1,
          owner: session,
          by: windowId,
          savedAt: Date.now(),
          active: state.active,
          pages: withPlaces(state),
          wide,
        });
      }
    } catch {
      /* No storage: the list lasts as long as the document. */
    }
  };
  const saveSoon = () => {
    saveTimer ??= setTimeout(() => {
      keepScroll();
      save();
    }, SAVE_MS);
  };
  /** The live page's scroll, unless it is still on its way there. */
  const keepScroll = () => {
    if (!state || settling || release || livePlace(state).y === scrolledTo) {
      return;
    }
    state = patchPlace(state, { y: scrolledTo });
  };
  /** The page about to be on screen goes back to where it was. */
  const restoreScroll = () => {
    release?.();
    release = null;
    settling = true;
    returning = true;
  };
  /** The page is on screen: put it where it was, or note where it is. */
  const settleScroll = () => {
    if (!state || !settling) return;
    settling = false;
    release?.();
    release = null;
    if (!returning) {
      scrolledTo = win.scrollY;
      return;
    }
    returning = false;
    const { y } = livePlace(state);
    if (y === 0 && win.location.hash) {
      try {
        const id = decodeURIComponent(win.location.hash.slice(1));
        win.document.getElementById(id)?.scrollIntoView();
      } catch {
        /* Not an id: the top. */
      }
      scrolledTo = win.scrollY;
      return;
    }
    scrolledTo = y;
    release = holdScroll(win, y, (at) => {
      release = null;
      scrolledTo = at;
    });
  };
  const load = (): Stored | null => {
    try {
      const raw = win.sessionStorage.getItem(recordKey);
      const stored = raw ? (JSON.parse(raw) as Partial<Stored>) : null;
      const pages = readPages(stored?.pages);
      /* `window.open` copies the opener's sessionStorage. */
      if (!stored || !pages || stored.window !== win.name) return null;
      return {
        pages,
        session: stored.session ?? null,
        window: win.name,
        lastLaunch: stored.lastLaunch ?? null,
        going: stored.going ?? null,
        leaving: stored.leaving ?? null,
        id: stored.id ?? newId(),
        wide: readKept(stored.wide, Date.now()),
      };
    } catch {
      return null;
    }
  };

  const tell = (next: ShellNotice | null) => {
    clearTimeout(noticeTimer);
    notice = next;
    if (next?.kind === "behind") {
      noticeTimer = setTimeout(() => {
        notice = null;
        if (state) commit(state);
      }, NOTICE_MS);
    }
  };

  /** An in-app address as this window keeps it, or null. */
  const local = (address: string): string | null => {
    let url: URL;
    try {
      url = new URL(address, win.location.href);
    } catch {
      return null;
    }
    if (url.origin !== win.location.origin) return null;
    return config.resolve(url);
  };

  const go = (id: string) => {
    const page = state?.pages.find((p) => p.id === id);
    if (!state || !page || id === state.active) return;
    tell(null);
    if (page.url === here()) {
      /* The same address: the router has nothing to do, but what is on
       * screen is the other page's. */
      going = null;
      state = moved(
        state,
        { type: "replace", key: entryKey(), url: page.url },
        id,
        entryKeys(),
      );
      startOver();
      restoreScroll();
      commit(settleStart(state, "replace"));
      settleScroll();
      return;
    }
    going = id;
    commit(state);
    navigate(page.url, { replace: false });
  };

  const open = (address: string, title: string, behind: boolean) => {
    const url = local(address);
    if (!state || !url || url === here()) return;
    const added = addPage(state, { id: newId(), url, title });
    if (added.page.id === state.active) return;
    if (behind || config.holdsWork()) {
      tell({ kind: behind ? "behind" : "held", page: added.page });
      commit(added.state);
      return;
    }
    state = added.state;
    go(added.page.id);
  };

  /** The page shown mounts anew, from the place it has now. */
  const startOver = () => {
    mount = {};
    turn += 1;
    if (keeper) keeper = { ...keeper, page: makePageKeeper() };
  };

  /** The start page a resume came through goes, once a page is here. */
  const settleStart = (next: Pages, type: string): Pages => {
    const id = leaving;
    if (!id || (next.active === id && type !== "push")) return next;
    leaving = null;
    win.document.documentElement.removeAttribute(RESUMING);
    /* A link followed meanwhile made it a page like any other. */
    return closePage(next, id);
  };

  /** The address moved: whose page is it? */
  const track = (
    type: "push" | "replace" | "traverse" | "reload",
    key: string | null,
  ) => {
    if (!state) return;
    const url = here();
    const target = state.pages.find((page) => page.id === going);
    /* Next replaces the entry on a refresh too: that is not the switch. */
    const arrived = type === "push" || target?.url === url;
    const before = activePage(state)?.url ?? url;
    const next = moved(
      state,
      { type, key, url },
      arrived ? going : null,
      entryKeys(),
    );
    if (arrived || type === "traverse") going = null;
    const switched = next.active !== state.active;
    if (switched) tell(null);
    /* The router keeps one page mounted across its addresses: another open
     * page there must not find this one's state in it. */
    const again = switched && samePath(before, url);
    /* What is mounted may no longer write: this place is the other's. */
    if (again) mount = null;
    /* The router's own `replaceState`s leave the page where it is. */
    if (switched || type === "push" || type === "traverse") {
      release?.();
      release = null;
      settling = true;
      returning = switched || type === "traverse";
    }
    commit(settleStart(next, type));
    /* Within one address no page mounts, so none will say it is here. */
    if (samePage(before, url)) {
      if (again) {
        startOver();
        commit(state);
      }
      settleScroll();
    }
  };

  const readTitle = () => {
    if (!state || going) return;
    const next = retitle(state, win.document.title);
    if (next !== state) commit(next);
  };

  const saved = () => readSession(win.localStorage, config.name, Date.now());

  const goBackTo = (to: OpenPage) => {
    const page =
      state?.pages.find((p) => p.id === to.id) ??
      state?.pages.find((p) => p.url === to.url);
    if (!state || !page) return;
    going = page.id;
    commit(state);
    navigate(page.url, { replace: true });
  };

  /**
   * The saved session, in this window. From the icon it is where you were
   * (D2). Opened on an address of its own (a shortcut, a share), or already
   * in use, the window keeps its page in front of the others.
   */
  const resume = (record: SessionRecord, icon: boolean) => {
    const live = state && activePage(state);
    if (!state || !live) return;
    for (const [name, saved] of Object.entries(record.wide)) {
      /* The later one; what has no date (the timers) its reader merges. */
      const until = wide[name]?.until;
      if (!until || (saved.until ?? 0) > until) wide[name] = saved;
    }
    if (keeper) keeper = { ...keeper, window: makeWindowKeeper() };
    /* A window's pages may have been this one's before: no id twice. */
    const taken = new Set(state.pages.map((page) => page.id));
    const saved = record.pages.map((page) =>
      taken.has(page.id) ? { ...page, id: newId() } : page,
    );
    const same = saved.find((page) => page.url === live.url);
    const last =
      saved[record.pages.findIndex((page) => page.id === record.active)];
    const others = state.pages.filter(
      (page) => page !== live && !saved.some((one) => one.url === page.url),
    );
    if (icon && last && last.url !== live.url) {
      leaving = live.id;
      state = { ...state, pages: [...saved, ...others, live] };
      goBackTo(last);
      return;
    }
    /* A page the window has just opened on again is where it was left. */
    const place = keeper || !same?.place ? livePlace(state) : same.place;
    state = patchPlace(
      {
        ...state,
        pages: [
          ...saved.map((page) =>
            page === same ? { ...live, title: live.title || page.title } : page,
          ),
          ...others,
          ...(same ? [] : [live]),
        ],
      },
      place,
    );
  };

  const over = (
    read: () => Kept | undefined,
    write: (kept: Kept) => void,
  ): Keeper => ({
    read(name) {
      const entry = read()?.[name];
      if (!entry || (entry.until !== null && entry.until <= Date.now())) {
        return undefined;
      }
      return entry.value;
    },
    write(name, value, forMs) {
      const { [name]: _was, ...rest } = read() ?? {};
      write(
        value === undefined
          ? rest
          : {
              ...rest,
              [name]: {
                value,
                until: forMs === undefined ? null : Date.now() + forMs,
              },
            },
      );
      saveSoon();
    },
  });
  const makePageKeeper = () => {
    const mine = mount;
    return over(
      () => (state && mine === mount ? livePlace(state).kept : undefined),
      (kept) => {
        if (state && mine === mount) state = patchPlace(state, { kept });
      },
    );
  };
  const makeWindowKeeper = () =>
    over(
      () => wide,
      (kept) => {
        wide = kept;
      },
    );

  /** Another person here, or none: the page on screen, and nothing kept. */
  const onlyThisPage = () => {
    const page = state && activePage(state);
    wide = {};
    if (!state || !page) return;
    tell(null);
    commit({ ...state, pages: [page], places: {}, owners: {} });
  };

  /** Signed out: this window's part of what is forgotten. */
  const forgetHere = () => {
    /* First: dropping the pages would save what is left of them. */
    forgotten = true;
    onlyThisPage();
    clearTimeout(saveTimer);
    saveTimer = undefined;
    try {
      win.sessionStorage.removeItem(recordKey);
    } catch {
      /* Nothing kept. */
    }
  };

  /** `opening`: the document has just loaded, as opposed to moved here. */
  const start = (opening: boolean) => {
    const stored = load();
    const url = here();
    const loadType = (
      win.performance.getEntriesByType("navigation")[0] as
        PerformanceNavigationTiming | undefined
    )?.type;
    const explicit = win.name.startsWith(windowPrefix);
    const fresh = !stored;
    lastLaunch = stored?.lastLaunch ?? null;
    /* Without the Navigation API a step back can't be told from a link:
     * the browser keeps those scrolls, as it always has. */
    if (navigationApi()) win.history.scrollRestoration = "manual";
    scrolledTo = win.scrollY;
    settling = true;
    returning = true;
    const outside = loadType === "navigate" && win.document.referrer === "";
    /** The icon, in a window that was somewhere else (Android). */
    let back: OpenPage | undefined;
    if (stored && stored.session === session) {
      windowId = stored.id;
      wide = stored.wide;
      leaving = stored.leaving;
      let pages = stored.pages;
      let beside: string | null = loadType === "navigate" ? stored.going : null;
      const last = activePage(pages);
      if (loadType === "reload" && leaving) {
        /* Reloaded on the way back to a page: still on the way. */
        back = pages.pages.find((page) => page.id === stored.going);
      }
      if (!beside && outside && last?.url !== url) {
        /* Android: a shortcut or a share loads in the window (D2). */
        const added = addPage(pages, { id: newId(), url, title: "" });
        pages = added.state;
        beside = added.page.id;
        if (url === config.startUrl) {
          back = last;
          if (added.added) leaving = added.page.id;
        }
      }
      const next = settleStart(
        moved(
          pages,
          {
            type:
              loadType === "back_forward"
                ? "traverse"
                : loadType === "navigate"
                  ? "push"
                  : "replace",
            key: entryKey(),
            url,
            loaded: true,
          },
          beside,
          entryKeys(),
        ),
        back ? "replace" : "push",
      );
      commit(next);
    } else {
      windowId = newId();
      wide = {};
      leaving = null;
      commit(startPages(newId(), url, win.document.title, entryKey()));
    }

    /** What was saved is in place: pages may read and keep. */
    const ready = () => {
      if (keeper || !state) return;
      mount = {};
      keeper = { page: makePageKeeper(), window: makeWindowKeeper() };
      if (back) goBackTo(back);
      if (!leaving) {
        win.document.documentElement.removeAttribute(RESUMING);
        /* A page just opened is the browser's to place, hash and all. */
        returning = livePlace(state).y > 0;
        settleScroll();
      }
      commit(state);
    };
    const becomePrimary = () => {
      if (primary || !state) return;
      primary = true;
      const record = saved();
      const theirs =
        record &&
        record.by !== windowId &&
        (record.owner === session || record.owner === null);
      theirsKept = session === null && !!record?.owner;
      const icon =
        opening && fresh && outside && url === config.startUrl && !keeper;
      if (theirs) resume(record, icon);
      if (keeper) commit(state);
      else ready();
    };

    const stops: (() => void)[] = [];
    const onScroll = () => {
      if (settling || release) return;
      scrolledTo = win.scrollY;
      saveSoon();
    };
    win.addEventListener("scroll", onScroll, { passive: true });
    stops.push(() => win.removeEventListener("scroll", onScroll));
    stops.push(
      saveWhenHidden(win, () => {
        /* A scroll's event comes a frame later, which this may not have. */
        if (!settling && !release && !going) scrolledTo = win.scrollY;
        keepScroll();
        save();
      }),
    );

    /* A plain link followed during a switch takes the switch's place.
     * Listening before the capture below, whose own switch must stand. */
    const onFollow = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.("a[href]");
      if (link && event.button === 0 && state) going = null;
    };
    win.addEventListener("click", onFollow, true);
    stops.push(() => win.removeEventListener("click", onFollow, true));

    stops.push(
      installLinkCapture(win, {
        origin: win.location.origin,
        scope: "/",
        skipPrefixes: config.skipPrefixes,
        enabled: () => state !== null,
        onOpen: (intent) =>
          open(intent.url, intent.text ?? "", intent.background),
      }),
    );
    /*
     * Only a window that has just opened hands its page on. One in use, or
     * a tab just moved into the app, may hold work.
     */
    const settled = !opening || !fresh || win.history.length > 1;
    if ("locks" in win.navigator && "BroadcastChannel" in win) {
      stops.push(
        claimInstance({
          name: config.name,
          explicit,
          settled,
          onRole: (role) => {
            if (role === "primary") becomePrimary();
            /* Else a second window that has just opened, about to close. */
            else if (role === "explicit" || settled) ready();
          },
          onAlone: ready,
          onHandoff: (page) => {
            /* The icon again: this window is already where you were. */
            if (page.launched && local(page.url) === config.startUrl) return;
            open(page.url, page.title, false);
          },
          close: () => win.close(),
        }),
      );
    } else becomePrimary();

    let first = true;
    onLaunches(win, (address) => {
      const target = local(address);
      if (!state || !target) return;
      const own = isOwnLaunch({
        first,
        sinceLoad: win.performance.now(),
        fresh,
        url: target,
        lastUrl: lastLaunch,
      });
      first = false;
      lastLaunch = target;
      save();
      if (own || target === config.startUrl) return;
      open(target, "", false);
    });

    const nav = navigationApi();
    const onEntry = (event: { navigationType: string | null }) =>
      track(
        (event.navigationType ?? "replace") as Parameters<typeof track>[0],
        entryKey(),
      );
    /* The entry being left keeps its scroll. Not on a replace: Next makes
     * one after every step back, with the old page's scroll still there. */
    const onLeave = (event: { navigationType: string }) => {
      if (event.navigationType !== "replace") keepScroll();
    };
    /* Another window or a tab signed out, and cleared what was saved. */
    const onStorage = (event: StorageEvent) => {
      if (event.storageArea !== win.localStorage || event.newValue !== null) {
        return;
      }
      if (event.key === null || event.key === sessionKey(config.name)) {
        forgetHere();
      }
    };
    win.addEventListener("storage", onStorage);
    stops.push(() => win.removeEventListener("storage", onStorage));
    nav?.addEventListener("navigate", onLeave);
    stops.push(() => nav?.removeEventListener("navigate", onLeave));
    nav?.addEventListener("currententrychange", onEntry);
    stops.push(() => nav?.removeEventListener("currententrychange", onEntry));

    /* Next writes the title after the page, sometimes well after. */
    const titles = new MutationObserver(readTitle);
    titles.observe(win.document.head, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    stops.push(() => titles.disconnect());

    stop = () => {
      for (const undo of stops) undo();
      clearTimeout(noticeTimer);
      clearTimeout(saveTimer);
      saveTimer = undefined;
      release?.();
      release = null;
      win.history.scrollRestoration = "auto";
      win.document.documentElement.removeAttribute(RESUMING);
      keeper = null;
      primary = false;
      leaving = null;
      state = null;
      snapshot = null;
      notice = null;
      going = null;
      stop = null;
      for (const listener of listeners) listener();
    };
  };

  /*
   * "Open in Chromium" moves a live page from the app into a browser tab,
   * and back. Fullscreen hides which one it is: nothing changes there.
   */
  const settle = (opening: boolean) => {
    if (win.matchMedia("(display-mode: fullscreen)").matches) return;
    const app = isAppWindow(win);
    if (app && !stop) start(opening);
    else if (!app && stop) stop();
  };
  let begun = false;

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    getKeeper: () => keeper,
    getTurn: () => turn,
    setNavigate(next) {
      navigate = next;
    },
    setSession(next) {
      if (!begun) {
        begun = true;
        const stored = load();
        session = config.sessionUnknown?.()
          ? (stored?.session ?? saved()?.owner ?? null)
          : next;
        /* A guest's pages stay theirs as they sign in. */
        if (stored && stored.session === null && next !== null) {
          win.sessionStorage.setItem(
            recordKey,
            JSON.stringify({ ...stored, session: next }),
          );
        }
        settle(true);
        for (const mode of ["browser", "fullscreen"]) {
          win
            .matchMedia(`(display-mode: ${mode})`)
            .addEventListener("change", () => settle(false));
        }
        return;
      }
      if (session === next) return;
      const other = session !== null;
      /* The sign-in ran out, rather than being ended: what was saved waits
       * for the same person. */
      const record = saved();
      theirsKept = next === null && !forgotten && !!record?.owner;
      const back = !other && primary && record?.owner === next ? record : null;
      forgotten = false;
      session = next;
      if (!state) return;
      if (other) onlyThisPage();
      else if (back && back.by !== windowId) {
        resume(back, false);
        commit(state);
      } else save();
    },
    addressed() {
      if (!state || navigationApi() || activePage(state)?.url === here()) {
        return;
      }
      keepScroll();
      track("push", null);
    },
    located() {
      if (!state) return;
      if (!mount) {
        startOver();
        commit(state);
      }
      /* Before what was saved is read, the place is not known yet. */
      if (keeper) settleScroll();
      readTitle();
    },
    arrived() {
      if (!state || !going) return;
      /* It led back to the address already here: no page of its own. */
      const id = going;
      if (leaving && here() !== config.startUrl) {
        /* The page to resume led elsewhere (a sign-in): that is it now. */
        const move = { type: "replace", key: entryKey(), url: here() } as const;
        const next = moved(state, move, id, entryKeys());
        going = null;
        commit(settleStart(next, "replace"));
      } else {
        going = null;
        leaving = null;
        win.document.documentElement.removeAttribute(RESUMING);
        commit(closePage(state, id));
      }
      settleScroll();
      readTitle();
    },
    go,
    close(id) {
      if (!state) return;
      if (notice?.page.id === id) tell(null);
      commit(closePage(state, id));
    },
    dismiss() {
      tell(null);
      if (state) commit(state);
    },
    openWindow(url = here()) {
      /*
       * A name of its own marks it (it lasts through reloads); `popup` asks
       * for a window where the app could be given a browser tab.
       */
      win.open(
        url,
        `${windowPrefix}${newId()}`,
        `popup,width=${win.outerWidth},height=${win.outerHeight}`,
      );
    },
    forget() {
      forgetHere();
      try {
        clearSession(win.localStorage, config.name);
      } catch {
        /* Nothing kept. */
      }
    },
  };
}
