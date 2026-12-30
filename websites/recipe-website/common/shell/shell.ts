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
 * the new page waits in the list and a notice says so. When it is the
 * reader who goes elsewhere and the page holds typing, they are asked first
 * (70e; until 70d keeps drafts).
 *
 * The pages are the window's tabs (70e): each has its own back and forward,
 * can be closed and opened again, and the app's other windows' are listed.
 *
 * A link held down or right-clicked opens the app's own menu (70i), which
 * `LinkMenu.tsx` shows; here is only which link it is about.
 *
 * It resumes (70c, D2): the main window's pages, each with its scroll and
 * what it kept, are saved as they change and come back from the icon. What
 * a page or the shell keeps never goes into `history.state` or the
 * Navigation API's state, which Next's own writes wipe.
 */

import { readBeside } from "./beside";
import {
  APP_WINDOW,
  installLinkCapture,
  isAppWindow,
  type MenuLink,
} from "./capture";
import { claimInstance, newId } from "./instance";
import { tabKey } from "./keys";
import { isOwnLaunch, onLaunches } from "./launch";
import { navigationApi } from "./navigationApi";
import {
  activePage,
  addPage,
  closePage,
  livePlace,
  moved,
  neighbour,
  NO_PLACE,
  patchBeside,
  patchPlace,
  readKept,
  readPages,
  reopenPage,
  retitle,
  samePath,
  shutPage,
  startPages,
  stepOf,
  withoutKeys,
  type Going,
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
import { shareTabs, type OtherWindow, type Windows } from "./windows";
import { watchWork, type Work } from "./work";

export type ShellNotice =
  | {
      /** `behind`: opened behind, as asked. `held`: kept behind for this page. */
      kind: "behind" | "held";
      page: OpenPage;
    }
  | {
      /** What an action of the menu did (70i). */
      kind: "said";
      text: string;
      to?: { url: string; label: string };
    };

export type ShellSnapshot = {
  pages: readonly OpenPage[];
  active: string;
  notice: ShellNotice | null;
  /** What the live tab's Back and Forward show: an address or a title. */
  back: string | null;
  forward: string | null;
  /** What is side by side with the live page (`beside.ts`); null: nothing. */
  beside: string | null;
  /** The tab closed last. */
  closed: string | null;
  /** The app's other windows, this person's. */
  others: readonly OtherWindow[];
  /** Leaving would drop typing: the reader is being asked. */
  asking: boolean;
  /** The link the app's own menu is open on (70i). */
  menu: MenuLink | null;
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
  /** What to call a page, from the title it has and its address. */
  title: (title: string, url: string) => string;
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
  going: Going | null;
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
  /** The live tab's own page before (-1) or after (1). */
  step(by: -1 | 1): void;
  /** Closes a tab; the last one stays. */
  close(id: string): void;
  /** Opens the tab closed last again. */
  reopen(): void;
  /** A new tab, on the start page. */
  newTab(): void;
  /** Another window's page, here too. */
  openHere(url: string, title: string): void;
  /** A link's page in a tab behind this one, as a middle click does. */
  openBehind(url: string, title: string): void;
  /** Says what was done, in the notice's place. */
  say(text: string, to?: { url: string; label: string }): void;
  closeMenu(): void;
  /** Puts a page beside the live one, "" to pick one there, null for none. */
  setBeside(address: string | null): void;
  /** Moves a tab to a window of its own; the live one is copied. */
  toWindow(id: string): void;
  /** The tab list is being looked at. */
  look(): void;
  /** The answer when `asking`. */
  answer(leave: boolean): void;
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
  let menu: MenuLink | null = null;
  let session: string | null = null;
  let lastLaunch: string | null = null;
  let going: Going | null = null;
  let navigate = config.navigate;
  let stop: (() => void) | null = null;
  let noticeTimer: ReturnType<typeof setTimeout> | undefined;

  // 70e: the tabs
  let work: Work | null = null;
  let windows: Windows | null = null;
  /** What waits for an answer: it leaves a page that holds typing. */
  let question: (() => void) | null = null;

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
    const live = activePage(next);
    const named = (by: -1 | 1) => {
      const step = live && stepOf(live, by);
      return step ? step.title || step.url : null;
    };
    const shut = next.closed.at(-1)?.page;
    snapshot = {
      pages: next.pages.filter((page) => page.id !== leaving),
      active: next.active,
      notice,
      back: named(-1),
      forward: named(1),
      beside: live?.beside ?? null,
      closed: shut ? shut.title || shut.url : null,
      others: windows?.list(session) ?? [],
      asking: question !== null,
      menu,
    };
    save();
    windows?.say();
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
          pages: state.pages.map(withoutKeys),
          closed: state.closed,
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
    if (next && next.kind !== "held") {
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

  /** Shows another tab, or another of the live tab's own pages. */
  const shift = (to: Going) => {
    const page = state?.pages.find((p) => p.id === to.id);
    const url = page && (to.step ? stepOf(page, to.step) : page)?.url;
    if (!state || !url || (to.id === state.active && !to.step)) return;
    tell(null);
    if (url === here()) {
      /* The same address: the router has nothing to do, but what is on
       * screen is the other page's. */
      going = null;
      state = moved(
        state,
        { type: "replace", key: entryKey(), url },
        to,
        entryKeys(),
      );
      if (to.close) state = shutPage(state, to.close);
      startOver();
      restoreScroll();
      commit(settleStart(state, "replace"));
      settleScroll();
      return;
    }
    keepScroll();
    going = to;
    commit(state);
    /* A closed tab's entry becomes the next one's: Back is not to it. */
    navigate(url, { replace: to.close !== undefined });
  };

  /**
   * The reader leaves the live page: at once, or once they have said that
   * its typing may go.
   */
  const leave = (then: () => void) => {
    if (!state) return;
    question = work?.held() ? then : null;
    if (question) commit(state);
    else then();
  };

  const open = (address: string, title: string, behind: boolean) => {
    const url = local(address);
    if (!state || !url || url === here()) return;
    const added = addPage(state, { id: newId(), url, title });
    if (added.page.id === state.active) return;
    if (behind || config.holdsWork() || work?.held()) {
      tell({ kind: behind ? "behind" : "held", page: added.page });
      commit(added.state);
      return;
    }
    state = added.state;
    shift({ id: added.page.id });
  };

  /** The page shown mounts anew, from the place it has now. */
  const startOver = () => {
    mount = {};
    turn += 1;
    work?.clear();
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
    const before = activePage(state)?.url ?? url;
    const target = state.pages.find((page) => page.id === going?.id);
    const asked = target && going?.step ? stepOf(target, going.step) : target;
    /* Next replaces the entry on a refresh too: that is not the switch. */
    const arrived =
      type === "push" ||
      asked?.url === url ||
      (going?.close !== undefined && url !== before);
    let next = moved(
      state,
      { type, key, url },
      arrived ? going : null,
      entryKeys(),
    );
    if (arrived && going?.close) next = shutPage(next, going.close);
    if (arrived || type === "traverse") going = null;
    const switched = next.active !== state.active;
    if (switched) tell(null);
    /* Another page: whatever was typed on the last has gone with it. */
    if (switched || !samePath(before, url)) {
      work?.clear();
      question = null;
      menu = null;
    }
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
    const next = retitle(state, config.title(win.document.title, here()));
    if (next !== state) commit(next);
  };

  const saved = () => readSession(win.localStorage, config.name, Date.now());

  const goBackTo = (to: OpenPage) => {
    const page =
      state?.pages.find((p) => p.id === to.id) ??
      state?.pages.find((p) => p.url === to.url);
    if (!state || !page) return;
    going = { id: page.id };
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
    const closed = [...(record.closed ?? []), ...state.closed];
    const same = saved.find((page) => page.url === live.url);
    const last =
      saved[record.pages.findIndex((page) => page.id === record.active)];
    const others = state.pages.filter(
      (page) => page !== live && !saved.some((one) => one.url === page.url),
    );
    if (icon && last && last.url !== live.url) {
      leaving = live.id;
      state = { ...state, pages: [...saved, ...others, live], closed };
      goBackTo(last);
      return;
    }
    /* A page the window has just opened on again is where it was left. */
    const place = keeper || !same?.place ? livePlace(state) : same.place;
    state = patchPlace(
      {
        ...state,
        closed,
        pages: [
          ...saved.map((page) =>
            page === same
              ? {
                  /* Its own back and forward, unless it has some here. */
                  ...(live.back || live.forward ? {} : page),
                  ...live,
                  title: live.title || page.title,
                }
              : page,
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
    question = null;
    menu = null;
    const { back: _back, forward: _forward, ...only } = page;
    commit({
      ...state,
      pages: [{ ...only, place: NO_PLACE }],
      closed: [],
    });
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

  const go = (id: string) => {
    if (state?.active === id) return;
    leave(() => shift({ id }));
  };

  /** The live tab's own back and forward. */
  const step = (by: -1 | 1) => {
    leave(() => {
      const page = state && activePage(state);
      const to = page && stepOf(page, by);
      if (!to) return;
      const alive = entryKeys();
      const key = to.keys?.findLast((one) => alive?.includes(one));
      const push = () => shift({ id: page.id, step: by });
      if (!key) {
        push();
        return;
      }
      const { committed, finished } = navigationApi()!.traverseTo(key);
      finished.catch(() => undefined);
      /* The entry went meanwhile. Anything else is another navigation. */
      committed.catch((error: unknown) => {
        if ((error as Error | null)?.name === "InvalidStateError") push();
      });
    });
  };

  const close = (id: string) => {
    if (!state) return;
    if (notice && notice.kind !== "said" && notice.page.id === id) tell(null);
    if (id !== state.active) {
      commit(shutPage(state, id));
      return;
    }
    const next = neighbour(
      state.pages.filter((page) => page.id !== leaving),
      id,
    );
    if (next) leave(() => shift({ id: next.id, close: id }));
  };

  /** A window of its own, on purpose: it keeps its own tabs (D4a). */
  const openWindow = (url = here()) => {
    /*
     * A name of its own marks it (it lasts through reloads); `popup` asks
     * for a window where the app could be given a browser tab.
     */
    win.open(
      url,
      `${windowPrefix}${newId()}`,
      `popup,width=${win.outerWidth},height=${win.outerHeight}`,
    );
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
      let beside: Going | null = loadType === "navigate" ? stored.going : null;
      const last = activePage(pages);
      const key = entryKey();
      /* A page that sent the reader on (a renamed recipe's old address in
       * the export) keeps its entry: Back is not to it. */
      const sentOn = key !== null && !!last?.keys?.includes(key);
      if (loadType === "reload" && leaving) {
        /* Reloaded on the way back to a page: still on the way. */
        back = pages.pages.find((page) => page.id === stored.going?.id);
      }
      if (!beside && outside && last?.url !== url) {
        /* Android: a shortcut or a share loads in the window (D2). */
        const added = addPage(pages, { id: newId(), url, title: "" });
        pages = added.state;
        beside = { id: added.page.id };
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
                : loadType === "navigate" && !sentOn
                  ? "push"
                  : "replace",
            key,
            url,
            loaded: true,
          },
          beside,
          entryKeys(),
        ),
        back ? "replace" : "push",
      );
      commit(beside?.close ? shutPage(next, beside.close) : next);
    } else {
      windowId = newId();
      wide = {};
      leaving = null;
      const title = config.title(win.document.title, url);
      commit(startPages(newId(), url, title, entryKey()));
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
    win.document.documentElement.setAttribute(APP_WINDOW, "");
    work = watchWork(win, config.holdsWork);
    if ("BroadcastChannel" in win) {
      windows = shareTabs(
        win,
        config.name,
        () =>
          state && {
            owner: session,
            active: state.active,
            pages: (snapshot?.pages ?? []).map(({ id, url, title }) => ({
              id,
              url,
              title,
            })),
          },
        () => {
          if (state) commit(state);
        },
      );
    }
    const mac = /mac/i.test(win.navigator.platform);
    /** Ctrl+Tab: the tab `by` on from the one shown, or on its way. */
    const cycle = (by: -1 | 1) => {
      if (!snapshot || going?.close) return;
      const { pages, active } = snapshot;
      const from = pages.findIndex((page) => page.id === (going?.id ?? active));
      const to = pages.at((from + by) % pages.length);
      if (!to) return;
      if (to.id !== active) go(to.id);
      else if (going && going.id !== active) {
        /* Back before the switch was done: the page here stays. */
        going = null;
        navigate(here(), { replace: true });
      }
    };
    const onKey = (event: KeyboardEvent) => {
      const key = tabKey(event, mac);
      if (!key || !snapshot) return;
      if (typeof key === "object" && "by" in key) {
        /* Never a plain Tab to a field: one takes a suggestion with it. */
        event.preventDefault();
        event.stopPropagation();
        if (!question && !event.repeat) cycle(key.by);
        return;
      }
      if (question) return;
      const { pages, active } = snapshot;
      if (key === "close") {
        event.preventDefault();
        close(active);
        return;
      }
      const page = key === "last" ? pages.at(-1) : pages[key.tab];
      if (!page) return;
      event.preventDefault();
      go(page.id);
    };
    /* Before the page's own keys. */
    win.addEventListener("keydown", onKey, true);
    stops.push(() => win.removeEventListener("keydown", onKey, true));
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
        onMenu: (link) => {
          menu = link;
          if (state) commit(state);
        },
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
            const url = local(page.url);
            if (url) open(url, config.title(page.title, url), false);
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
      work?.stop();
      work = null;
      windows?.stop();
      windows = null;
      question = null;
      win.document.documentElement.removeAttribute(APP_WINDOW);
      win.history.scrollRestoration = "auto";
      win.document.documentElement.removeAttribute(RESUMING);
      keeper = null;
      primary = false;
      leaving = null;
      state = null;
      snapshot = null;
      notice = null;
      menu = null;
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
      } else commit(state);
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
      const { id } = going;
      if (leaving && here() !== config.startUrl) {
        /* The page to resume led elsewhere (a sign-in): that is it now. */
        const move = { type: "replace", key: entryKey(), url: here() } as const;
        const next = moved(state, move, { id }, entryKeys());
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
    step,
    close,
    reopen() {
      if (!state?.closed.length) return;
      leave(() => {
        const back = state && reopenPage(state, newId);
        if (!back) return;
        state = back.state;
        shift({ id: back.page.id });
      });
    },
    newTab() {
      leave(() => {
        if (!state) return;
        const page = { id: newId(), url: config.startUrl, title: "" };
        /* On purpose, so not the start page's tab that may be open. */
        state = { ...state, pages: [...state.pages, page] };
        shift({ id: page.id });
      });
    },
    openHere(address, title) {
      const url = local(address);
      if (!url) return;
      leave(() => {
        if (!state) return;
        const added = addPage(state, { id: newId(), url, title });
        state = added.state;
        shift({ id: added.page.id });
      });
    },
    openBehind: (url, title) => open(url, title, true),
    say(text, to) {
      tell({ kind: "said", text, ...(to ? { to } : {}) });
      if (state) commit(state);
    },
    closeMenu() {
      if (!menu) return;
      menu = null;
      if (state) commit(state);
    },
    setBeside(address) {
      const page = state && activePage(state);
      if (!state || !page) return;
      const beside =
        address === null
          ? undefined
          : readBeside(address && local(address), page.url);
      if (beside !== page.beside) commit(patchBeside(state, beside));
    },
    toWindow(id) {
      const page = state?.pages.find((one) => one.id === id);
      if (!state || !page) return;
      openWindow(page.url);
      if (id !== state.active) close(id);
    },
    look: () => windows?.ask(),
    answer(yes) {
      const then = question;
      question = null;
      if (!state || !then) return;
      if (yes) work?.clear();
      commit(state);
      if (yes) then();
    },
    dismiss() {
      tell(null);
      if (state) commit(state);
    },
    openWindow,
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
