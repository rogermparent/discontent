"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { BUILD_STAMP } from "./build";
import {
  OWN_CACHE,
  canRegister,
  scriptUrl,
  sessionChanged,
  shouldRegister,
  workerBuild,
  type PageSession,
} from "./serviceWorkerRules";

/** How often an open app looks for a new build. */
const CHECK_EVERY_MS = 30 * 60_000;
/** Who the last page here was rendered for (`sessionChanged`). */
const SESSION_KEY = "recipe-sw-session";

/** Kitchen timers running or paused on the page: a reload would lose them. */
function timersRunning(): boolean {
  return (
    document.querySelector(
      '[data-timer-status="running"], [data-timer-status="paused"]',
    ) !== null
  );
}

async function latestBuild(): Promise<string | undefined> {
  try {
    const response = await fetch("/api/version", { cache: "no-store" });
    const { build } = (await response.json()) as { build?: string };
    return build || undefined;
  } catch {
    return undefined;
  }
}

/**
 * D8: delete every cache the worker keeps — the pages, their static files
 * and the shell — then have the worker fetch the shell again, as this
 * session sees it. Run from the page: Cache Storage is the same.
 */
async function purgeOfflineCopies(): Promise<void> {
  if (!("caches" in window)) return;
  try {
    for (const name of await caches.keys()) {
      if (OWN_CACHE.test(name)) await caches.delete(name);
    }
  } catch {
    return;
  }
  const reg = await navigator.serviceWorker
    ?.getRegistration("/")
    .catch(() => undefined);
  if (!reg) return;
  /* `ready` waits out an install in progress, whose shell this purge may
   * have taken: the worker that is active then fetches it again. */
  const ready = await navigator.serviceWorker.ready;
  ready.active?.postMessage({ type: "refresh-shell" });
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
 * - Signing out or in (`signedIn` changes from the last page's) deletes
 *   every kept copy (D8; `sessionChanged`).
 */
export function ServiceWorker({
  signedIn,
  allowLoopback,
}: {
  signedIn: boolean;
  allowLoopback: boolean;
}) {
  const [ready, setReady] = useState(false);
  const [asking, setAsking] = useState(false);
  const registration = useRef<ServiceWorkerRegistration | undefined>(undefined);
  const reloading = useRef(false);

  /* D8: the kept copies are one session's. */
  useEffect(() => {
    const now: PageSession = signedIn ? "owner" : "guest";
    let before: string | null = null;
    try {
      before = localStorage.getItem(SESSION_KEY);
      localStorage.setItem(SESSION_KEY, now);
    } catch {
      return; /* No storage: nothing to compare. */
    }
    if (sessionChanged(before, now)) void purgeOfflineCopies();
  }, [signedIn]);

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
        await register(latest).catch(() => undefined);
      } else if (reg) {
        settle(reg);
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
      if (reloading.current) window.location.reload();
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

  if (!ready) return null;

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
    <div
      role="status"
      data-testid="app-update"
      className="fixed inset-x-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-50 mx-auto flex max-w-sm flex-wrap items-center gap-3 rounded-lg border border-border bg-card px-4 py-3 text-sm shadow-lg md:bottom-4 print:hidden"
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
  );
}
