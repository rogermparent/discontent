"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Button } from "@discontent/component-library/components/ui/button";
import { BUILD_STAMP } from "./build";
import {
  OWN_CACHE,
  PURGE_PENDING,
  canRegister,
  isKeptPath,
  scriptUrl,
  sessionChanged,
  sessionMarker,
  shouldRegister,
  workerBuild,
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

/** Resolves to `promise`'s value, or `undefined` after `ms`. */
function within<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
  return Promise.race([
    promise,
    new Promise<undefined>((resolve) => setTimeout(resolve, ms)),
  ]);
}

/** The active worker, waiting out an install in progress; or undefined. */
async function activeWorker(): Promise<ServiceWorker | undefined> {
  try {
    const container = navigator.serviceWorker;
    if (!container) return undefined;
    const reg = await container.getRegistration("/");
    if (!reg) return undefined;
    if (reg.active) return reg.active;
    return (await within(container.ready, 15_000))?.active ?? undefined;
  } catch {
    return undefined; /* Firefox's private mode rejects. */
  }
}

/** Send `message` with a reply port; the reply, or undefined after `ms`. */
function ask<T>(
  worker: ServiceWorker,
  message: object,
  ms: number,
): Promise<T | undefined> {
  const channel = new MessageChannel();
  const reply = new Promise<T>((resolve) => {
    channel.port1.onmessage = (event) => resolve(event.data as T);
  });
  worker.postMessage(message, [channel.port2]);
  return within(reply, ms).finally(() => channel.port1.close());
}

/**
 * D8: every cache the worker keeps — the pages, their static files, the
 * shell, the session — deleted by the worker under `waitUntil`, which then
 * fetches the shell again as this session sees it. `true` once it says it
 * is done; with no worker here, the page deletes them itself.
 */
async function purgeOfflineCopies(until: number | null): Promise<boolean> {
  if (!("caches" in window)) return true;
  const worker = await activeWorker();
  if (worker) {
    const answer = await ask<{ type: string }>(
      worker,
      { type: "purge", until },
      30_000,
    );
    return answer?.type === "purged";
  }
  try {
    for (const name of await caches.keys()) {
      if (OWN_CACHE.test(name)) await caches.delete(name);
    }
    return true;
  } catch {
    return false;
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
 * - A page that is a kept copy (served offline) says so: "Saved copy from
 *   <time>".
 */
export function ServiceWorker({
  session,
  allowLoopback,
}: {
  /** The signed-in session: a hash of the user's id, and when it ends. */
  session: { key: string; until: number } | null;
  allowLoopback: boolean;
}) {
  const [ready, setReady] = useState(false);
  const [asking, setAsking] = useState(false);
  const registration = useRef<ServiceWorkerRegistration | undefined>(undefined);
  const reloading = useRef(false);

  const [keptAt, setKeptAt] = useState<number | undefined>(undefined);
  const pathname = usePathname();
  const firstPath = useRef(true);
  const marker = sessionMarker(session?.key);
  const until = session?.until ?? null;

  /* D8: the kept copies are one session's. */
  useEffect(() => {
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
      void activeWorker().then((worker) =>
        worker?.postMessage({ type: "session", until }),
      );
      return;
    }
    try {
      localStorage.setItem(SESSION_KEY, PURGE_PENDING);
    } catch {
      /* The marker stays as it was: the next load purges too. */
    }
    void purgeOfflineCopies(until).then((done) => {
      if (!done) return;
      try {
        localStorage.setItem(SESSION_KEY, marker);
      } catch {
        /* Still pending: the next load purges again. */
      }
    });
  }, [marker, until]);

  /* A kept page reached by a soft navigation: the worker fetches and keeps
   * it (a full load is kept as it is answered). */
  useEffect(() => {
    if (firstPath.current) {
      firstPath.current = false;
      return;
    }
    if (!isKeptPath(pathname)) return;
    navigator.serviceWorker?.controller?.postMessage({
      type: "keep",
      url: location.pathname + location.search,
    });
  }, [pathname]);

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
      if (!stopped && answer?.keptAt) setKeptAt(answer.keptAt);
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

  if (!ready && keptAt === undefined) return null;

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
    <div className="fixed inset-x-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-50 mx-auto flex max-w-sm flex-col gap-2 md:bottom-4 print:hidden">
      {keptAt !== undefined ? (
        <p
          role="status"
          data-testid="kept-copy"
          className="rounded-lg border border-border bg-card px-4 py-2 text-sm shadow-lg"
        >
          Saved copy from{" "}
          <time dateTime={new Date(keptAt).toISOString()}>
            {keptAtLabel(keptAt)}
          </time>
          . You&apos;re offline.
        </p>
      ) : null}
      {ready ? (
        <div
          role="status"
          data-testid="app-update"
          className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card px-4 py-3 text-sm shadow-lg"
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
    </div>
  );
}
