"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { XIcon } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { prefetchSearchCorpus } from "recipe-website-common/components/SearchForm/searchCorpus";
import { bindKeptShoppingSession } from "recipe-website-common/util/shoppingOfflineDb";
import { appState } from "recipe-website-common/state/appState";
import { BUILD_STAMP } from "./build";
import { markKeptCopy } from "./offlineState";
import { useEditorBack } from "./editorBack";
import { refreshOvernight } from "./overnight";
import { timersRunning } from "./timersRunning";
import {
  SESSION_KEY,
  WORKER_SESSION_EVENT,
  ask,
  purgeOfflineCopies,
  tellSession,
} from "./offlineSession";
import {
  PURGE_PENDING,
  canRegister,
  isKeptPath,
  scriptUrl,
  sessionChanged,
  sessionMarker,
  shouldRegister,
  workerBuild,
} from "./serviceWorkerRules";

/** 71a: after a load, once the page has its own documents. */
const KEEP_SEARCH_AFTER_MS = 4_000;

/**
 * 71a: ask the worker for what an offline search still lacks, once this page
 * has read the documents the worker compares the rest with (it keeps each
 * as it is answered). No page reads them just by loading.
 */
function keepSearch(): void {
  if (!navigator.serviceWorker?.controller) return;
  void prefetchSearchCorpus().then(() =>
    navigator.serviceWorker.controller?.postMessage({ type: "keep-search" }),
  );
}

/** How often an open app looks for a new build. */
const CHECK_EVERY_MS = 30 * 60_000;

async function latestBuild(): Promise<string | undefined> {
  try {
    const response = await fetch("/api/version", { cache: "no-store" });
    const { build } = (await response.json()) as { build?: string };
    return build || undefined;
  } catch {
    return undefined;
  }
}

/** "Saved copy from …": when the kept copy this page is was kept. */
function keptAtLabel(at: number): string {
  return new Date(at).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

/**
 * 64b: registers the editor's service worker (`public/sw.js`) and brings a
 * new build to an installed app — the export's registrar (66d) with the
 * editor's rules.
 *
 * - Only on the HTTPS origin, or loopback under TEST_MODE
 *   (`canRegister`); production builds only (`next dev`'s static files are
 *   not hashed, and a cache-first copy would serve stale code). Anywhere
 *   else it does nothing, and the editor works as it always did.
 * - The worker's URL carries this page's build stamp. A page registers it
 *   only when no worker runs, the running one is its own build's, or
 *   `/api/version` says this page is the newest (`shouldRegister`).
 * - An open app asks `/api/version` when it comes back into view, when the
 *   device comes back online, and every half hour; a newer build than the
 *   running worker's registers its worker.
 * - A new worker of *this page's* build (a fresh page under an old worker)
 *   takes over at once and quietly. One of a newer build waits, and **New
 *   version — Reload** shows once it is installed. Reload asks first while
 *   kitchen timers run. A waiting worker also takes over quietly when the
 *   page is hidden.
 * - The kept copies are one session's (D8): when the page is rendered for
 *   another session than the last (`session`: signed out, in, or another
 *   account), the worker purges them, and the marker records the new
 *   session only once it says it has — until then it reads "pending", so
 *   the next load purges again. Each load also tells the worker when the
 *   session ends: a copy is never served past it.
 * - A soft navigation to a kept page asks the worker to keep it ("keep").
 * - A few seconds after a load, and when the app comes back into view, it
 *   asks the worker to keep what `/search` and ⌘K need offline
 *   ("keep-search", 71a).
 * - It asks the browser to wake the worker about once a day, to bring the kept
 *   copies up to date with the app closed (`overnight.ts`).
 * - A page that is a kept copy (served offline) says so: "Saved copy from
 *   <time>", and "The editor is back" once it answers (72a).
 * - It tells the worker the public site's address (72a), which the worker
 *   reads from while the editor is out of reach.
 */
export function ServiceWorker({
  session,
  publicSite,
  allowLoopback,
  children,
}: {
  /** The signed-in session: a hash of the user's id, and when it ends. */
  session: { key: string; until: number } | null;
  /** 72a: Settings › Export › Site address, for a signed-in owner. */
  publicSite?: string;
  allowLoopback: boolean;
  /** Notices that share this one's place, under the others. */
  children?: ReactNode;
}) {
  const [ready, setReady] = useState(false);
  const [asking, setAsking] = useState(false);
  const registration = useRef<ServiceWorkerRegistration | undefined>(undefined);
  const reloading = useRef(false);

  const [keptAt, setKeptAt] = useState<number | undefined>(undefined);
  const back = useEditorBack(keptAt !== undefined);
  const pathname = usePathname();
  const search = useSearchParams()?.toString() ?? "";
  /* 71a: `/search`'s `?q=` follows the typing: the page is the same one. */
  const address =
    search && pathname !== "/search" ? `${pathname}?${search}` : pathname;
  const firstAddress = useRef(true);
  const marker = sessionMarker(session?.key);
  const sessionKey = session?.key ?? null;
  const until = session?.until ?? null;
  /* The session to tell a worker that starts or takes over later. */
  const untilRef = useRef(until);
  useEffect(() => {
    untilRef.current = until;
  }, [until]);

  /*
   * 64d (69d review): the shopping outbox is one account's. Every load says
   * who this page is for; another account's outbox goes, and nothing — the
   * worker's replay included — sends it unless its owner is signed in.
   */
  useEffect(() => {
    void bindKeptShoppingSession(sessionKey);
    appState().belongTo(sessionKey);
  }, [sessionKey]);

  /* D8: the kept copies are one session's. */
  useEffect(() => {
    let cancelled = false;
    let before: string | null;
    try {
      before = localStorage.getItem(SESSION_KEY);
    } catch {
      return; /* No storage: nothing to compare. */
    }
    if (!sessionChanged(before, marker)) {
      try {
        if (before !== marker) localStorage.setItem(SESSION_KEY, marker);
      } catch {
        /* Full: told again next load. */
      }
      void tellSession(until);
      return;
    }
    try {
      localStorage.setItem(SESSION_KEY, PURGE_PENDING);
    } catch {
      /* The marker stays as it was: the next load purges too. */
    }
    void purgeOfflineCopies(until).then((done) => {
      /* A reply for a session this page no longer is: never recorded. */
      if (!done || cancelled) return;
      try {
        localStorage.setItem(SESSION_KEY, marker);
      } catch {
        /* Still pending: the next load purges again. */
      }
    });
    return () => {
      cancelled = true;
    };
  }, [marker, until]);

  /* 71a: search works offline. Only signed in: a guest keeps nothing. */
  useEffect(() => {
    if (until === null) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(keepSearch, KEEP_SEARCH_AFTER_MS);
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") soon();
    };
    soon();
    const container = navigator.serviceWorker;
    container?.addEventListener("controllerchange", soon);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearTimeout(timer);
      container?.removeEventListener("controllerchange", soon);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [marker, until]);

  /* A kept page reached by a soft navigation (its search included:
   * `/shopping?list=…`): the worker fetches and keeps it — a full load is
   * kept as it is answered. A new page is no kept copy: the notice goes. */
  useEffect(() => {
    if (firstAddress.current) {
      firstAddress.current = false;
      return;
    }
    setKeptAt(undefined);
    markKeptCopy(false);
    if (!isKeptPath(pathname)) return;
    navigator.serviceWorker?.controller?.postMessage({
      type: "keep",
      url: address,
    });
  }, [address, pathname]);

  /* 72a: the editor answers again (`useEditorBack`; the browser's `online`
   * alone is any network): the controls may write again. */
  useEffect(() => {
    if (back) markKeptCopy(false);
  }, [back]);

  /* Each time a worker has heard the session: the first load's comes late. */
  useEffect(() => {
    const arrange = () => void refreshOvernight(until !== null);
    arrange();
    window.addEventListener(WORKER_SESSION_EVENT, arrange);
    return () => window.removeEventListener(WORKER_SESSION_EVENT, arrange);
  }, [until]);

  /* 72a: a purge forgets the address with everything else, so it is said
   * again each time the worker has heard the session. */
  useEffect(() => {
    if (until === null) return;
    const tell = () =>
      navigator.serviceWorker?.controller?.postMessage({
        type: "site",
        address: publicSite ?? null,
      });
    tell();
    window.addEventListener(WORKER_SESSION_EVENT, tell);
    return () => window.removeEventListener(WORKER_SESSION_EVENT, tell);
  }, [until, publicSite]);

  /* Is this page a kept copy? The worker knows which it answered so. */
  useEffect(() => {
    const controller = navigator.serviceWorker?.controller;
    if (!controller) return;
    let stopped = false;
    void ask<{ keptAt?: number | null }>(
      controller,
      { type: "kept-at" },
      5_000,
    ).then((answer) => {
      if (stopped || !answer?.keptAt) return;
      setKeptAt(answer.keptAt);
      /* 64c: the editor is out of reach: write controls go quiet. */
      markKeptCopy(true);
    });
    return () => {
      stopped = true;
    };
  }, []);

  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;
    if (
      !canRegister(
        {
          protocol: location.protocol,
          hostname: location.hostname,
          secure: window.isSecureContext,
        },
        allowLoopback,
      )
    ) {
      return;
    }
    let stopped = false;
    const container = navigator.serviceWorker;
    /** What the host last said the newest build is. */
    let latest: string | undefined;

    /* A waiting worker: this page's build takes over quietly; a newer one
     * is offered once the host says this page is old. */
    const settle = (reg: ServiceWorkerRegistration) => {
      const waiting = reg.waiting;
      if (!waiting || !container.controller) return;
      if (workerBuild(waiting) === BUILD_STAMP) {
        waiting.postMessage({ type: "skip-waiting" });
      } else if (latest !== undefined && latest !== BUILD_STAMP) {
        setReady(true);
      }
    };
    const watch = (reg: ServiceWorkerRegistration) => {
      if (registration.current === reg) return;
      registration.current = reg;
      settle(reg);
      reg.addEventListener("updatefound", () => {
        const worker = reg.installing;
        worker?.addEventListener("statechange", () => {
          if (worker.state === "installed" && !stopped) settle(reg);
        });
      });
    };
    const register = async (build: string) => {
      const reg = await container.register(scriptUrl(build), {
        scope: "/",
        updateViaCache: "none",
      });
      if (!stopped) watch(reg);
      return reg;
    };

    const check = async () => {
      try {
        if (!navigator.onLine) return;
        latest = await latestBuild();
        const reg =
          registration.current ?? (await container.getRegistration("/"));
        if (stopped) return;
        if (reg) watch(reg);
        if (!latest) return;
        const known = [reg?.active, reg?.waiting, reg?.installing].map(
          workerBuild,
        );
        if (!known.includes(latest)) {
          /* A build newer than any worker here: its worker, to wait. */
          await register(latest);
        } else if (reg) {
          settle(reg);
        }
      } catch {
        /* `getRegistration` rejects in Firefox's private mode; a register
         * can fail offline. The next check tries again. */
      }
    };

    const start = async () => {
      const reg = await container.getRegistration("/");
      const active = workerBuild(reg?.active);
      if (active !== undefined && active !== BUILD_STAMP) {
        latest = await latestBuild();
      }
      if (stopped) return;
      if (shouldRegister(active, BUILD_STAMP, latest)) {
        await register(BUILD_STAMP);
        /* A first visit: the worker learns the session once it runs (it
         * keeps nothing until it knows one). */
        void tellSession(untilRef.current);
      } else if (reg) {
        /* An old page: the running worker stays; a newer one, if any, waits. */
        watch(reg);
        await check();
      }
    };

    /* A safe moment: the page is hidden. The new worker takes over then. */
    const activateWaiting = () => {
      registration.current?.waiting?.postMessage({ type: "skip-waiting" });
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") void check();
      else activateWaiting();
    };
    const onOnline = () => void check();
    const onControllerChange = () => {
      if (reloading.current) {
        window.location.reload();
        return;
      }
      /* A worker took over (a first install, or an update): tell it. */
      void tellSession(untilRef.current);
    };

    void start().catch(() => undefined);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", onOnline);
    container.addEventListener("controllerchange", onControllerChange);
    const timer = setInterval(() => void check(), CHECK_EVERY_MS);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", onOnline);
      container.removeEventListener("controllerchange", onControllerChange);
      clearInterval(timer);
    };
  }, [allowLoopback]);

  const reload = (force = false) => {
    if (!force && timersRunning()) {
      setAsking(true);
      return;
    }
    setAsking(false);
    reloading.current = true;
    const waiting = registration.current?.waiting;
    if (waiting) {
      waiting.postMessage({ type: "skip-waiting" });
      /* `controllerchange` reloads; if it never comes, reload anyway. */
      setTimeout(() => window.location.reload(), 3000);
    } else {
      window.location.reload();
    }
  };

  return (
    <div className="pointer-events-none fixed inset-x-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-50 mx-auto flex max-w-sm flex-col gap-2 md:bottom-4 print:hidden">
      {/* Always there, so a screen reader hears it filled. */}
      <div role="status" data-testid="kept-copy-region">
        {keptAt !== undefined ? (
          <p
            data-testid="kept-copy"
            className="pointer-events-auto flex items-center gap-2 rounded-lg border border-border bg-card py-1 pr-1 pl-4 text-sm shadow-lg"
          >
            <span className="flex-1">
              Saved copy from{" "}
              <time dateTime={new Date(keptAt).toISOString()}>
                {keptAtLabel(keptAt)}
              </time>
              .{" "}
              {back
                ? "The editor is back."
                : "The editor isn\u2019t answering."}
            </span>
            {back ? (
              <Button
                type="button"
                size="sm"
                className="min-h-11"
                onClick={() => window.location.reload()}
              >
                Reload
              </Button>
            ) : null}
            {/* WCAG 2.4.11: it can always be moved off a focused control. */}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="min-h-11 min-w-11"
              aria-label="Dismiss"
              onClick={() => setKeptAt(undefined)}
            >
              <XIcon aria-hidden="true" />
            </Button>
          </p>
        ) : null}
      </div>
      {ready ? (
        <div
          role="status"
          data-testid="app-update"
          className="pointer-events-auto flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card px-4 py-3 text-sm shadow-lg"
        >
          {asking ? (
            <>
              <span className="flex-1">
                Timers are running — reload anyway? They would stop.
              </span>
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="min-h-11 min-w-11"
                  onClick={() => setAsking(false)}
                >
                  Later
                </Button>
                <Button
                  type="button"
                  size="sm"
                  className="min-h-11 min-w-11"
                  onClick={() => reload(true)}
                >
                  Reload anyway
                </Button>
              </div>
            </>
          ) : (
            <>
              <span className="flex-1">New version</span>
              <Button
                type="button"
                size="sm"
                className="min-h-11 min-w-11"
                onClick={() => reload()}
              >
                Reload
              </Button>
            </>
          )}
        </div>
      ) : null}
      {children}
    </div>
  );
}
