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
 */

import { installLinkCapture, isAppWindow } from "./capture";
import { claimInstance, newId } from "./instance";
import { isOwnLaunch, onLaunches } from "./launch";
import { navigationApi } from "./navigationApi";
import {
  activePage,
  addPage,
  closePage,
  moved,
  readPages,
  retitle,
  startPages,
  type OpenPage,
  type Pages,
} from "./pages";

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
  navigate: (url: string) => void;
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
};

export type Shell = {
  subscribe(listener: () => void): () => void;
  /** Null outside the app window. */
  getSnapshot(): ShellSnapshot | null;
  setNavigate(navigate: (url: string) => void): void;
  /** Who is signed in; another person's pages are dropped (D8). */
  setSession(session: string | null): void;
  /** The router has shown a page (the fallback, and its title). */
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

const NOTICE_MS = 6_000;

/** One per document: React may remount its component, the shell stays. */
export function createShell(win: Window, config: ShellConfig): Shell {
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

  const here = () =>
    win.location.pathname + win.location.search + win.location.hash;
  const entryKey = () => navigationApi()?.currentEntry?.key ?? null;
  const entryKeys = () =>
    navigationApi()
      ?.entries()
      .map((entry) => entry.key) ?? null;

  const commit = (next: Pages) => {
    state = next;
    snapshot = { pages: next.pages, active: next.active, notice };
    save();
    for (const listener of listeners) listener();
  };
  const save = () => {
    if (!state) return;
    try {
      win.sessionStorage.setItem(
        recordKey,
        JSON.stringify({
          pages: state,
          session,
          window: win.name,
          lastLaunch,
          going,
        } satisfies Stored),
      );
    } catch {
      /* No storage: the list lasts as long as the document. */
    }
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
      commit({ ...state, active: id });
      return;
    }
    going = id;
    commit(state);
    navigate(page.url);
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
    const next = moved(
      state,
      { type, key, url },
      arrived ? going : null,
      entryKeys(),
    );
    if (arrived || type === "traverse") going = null;
    if (next.active !== state.active) tell(null);
    commit(next);
  };

  const readTitle = () => {
    if (!state || going) return;
    const next = retitle(state, win.document.title);
    if (next !== state) commit(next);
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
    if (stored && stored.session === session) {
      let pages = stored.pages;
      let beside: string | null = loadType === "navigate" ? stored.going : null;
      if (
        !beside &&
        loadType === "navigate" &&
        win.document.referrer === "" &&
        activePage(pages)?.url !== url
      ) {
        /* Android: a shortcut or a share loads in the window (D2). */
        const added = addPage(pages, { id: newId(), url, title: "" });
        pages = added.state;
        beside = added.page.id;
      }
      commit(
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
          },
          beside,
          entryKeys(),
        ),
      );
    } else {
      const id = newId();
      const pages = startPages(id, url, win.document.title);
      const key = entryKey();
      commit(key ? { ...pages, owners: { [key]: id } } : pages);
    }

    const stops: (() => void)[] = [];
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
    if ("locks" in win.navigator && "BroadcastChannel" in win) {
      stops.push(
        claimInstance({
          name: config.name,
          explicit,
          /*
           * Only a window that has just opened hands its page on. One in
           * use, or a tab just moved into the app, may hold work.
           */
          settled: !opening || !fresh || win.history.length > 1,
          onHandoff: (page) => {
            /* The icon again: this window is already where you were. */
            if (page.launched && local(page.url) === config.startUrl) return;
            open(page.url, page.title, false);
          },
          close: () => win.close(),
        }),
      );
    }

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
    setNavigate(next) {
      navigate = next;
    },
    setSession(next) {
      if (!begun) {
        begun = true;
        session = next;
        /* A guest's pages stay theirs as they sign in. */
        const stored = load();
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
      const other = session !== null && session !== next;
      session = next;
      if (!state) return;
      const page = activePage(state);
      if (other && page) {
        tell(null);
        commit({ ...state, pages: [page] });
      } else save();
    },
    located() {
      if (!state) return;
      if (!navigationApi() && activePage(state)?.url !== here()) {
        track("push", null);
      }
      readTitle();
    },
    arrived() {
      if (!state || !going) return;
      /* It led back to the address already here: no page of its own. */
      const id = going;
      going = null;
      commit(closePage(state, id));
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
      if (state) {
        const page = activePage(state);
        tell(null);
        if (page) commit({ ...state, pages: [page] });
      }
      try {
        win.sessionStorage.removeItem(recordKey);
      } catch {
        /* Nothing kept. */
      }
    },
  };
}
