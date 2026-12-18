"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { BUILD_STAMP } from "./build";

/** How often an open app looks for a new build. */
const CHECK_EVERY_MS = 30 * 60_000;

/**
 * The worker's URL: its build, and the site's baked mode when it isn't the
 * dark default (67b: the worker's own offline page follows it).
 */
export function scriptUrl(build: string, mode?: string): string {
  const baked = mode === "light" || mode === "system" ? `&mode=${mode}` : "";
  return `/sw.js?build=${encodeURIComponent(build)}${baked}`;
}

/** The build a worker was registered for (its `?build=`). */
export function workerBuild(
  worker: Pick<ServiceWorker, "scriptURL"> | null | undefined,
): string | undefined {
  if (!worker) return undefined;
  try {
    return new URL(worker.scriptURL).searchParams.get("build") ?? undefined;
  } catch {
    return undefined;
  }
}

/**
 * Whether this page registers its own build's worker (66d review): when no
 * worker runs yet, when the running one is this build's, or when the host
 * says this page is the newest build. Never an old page (a copy served
 * offline, a tab left open) bringing its older worker back.
 */
export function shouldRegister(
  active: string | undefined,
  page: string,
  latest: string | undefined,
): boolean {
  return active === undefined || active === page || latest === page;
}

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
    const response = await fetch("/app-version", { cache: "no-store" });
    const { build } = (await response.json()) as { build?: string };
    return build || undefined;
  } catch {
    return undefined;
  }
}

/**
 * 66d: registers the reader site's service worker (`public/sw.js`) and brings
 * a new build to an installed copy — the editor's 64b registrar (PR #42) for
 * a static site.
 *
 * - The worker's URL carries this page's build stamp. A page registers it
 *   only when no worker runs, the running one is its own build's, or
 *   `/app-version` says this page is the newest (`shouldRegister`).
 * - An open app asks `/app-version` when it comes back into view, when the
 *   device comes back online, and every half hour; a newer build than the
 *   running worker's registers its worker.
 * - A new worker of *this page's* build (a fresh page under an old worker)
 *   takes over at once and quietly: nothing to reload. One of a newer build
 *   waits, and **Update ready — Reload** shows once it is installed and the
 *   host says this page is old. Reload asks first while kitchen timers run.
 *   A waiting worker also takes over quietly when the page is hidden.
 * - Production only: `next dev`'s `/_next/static/` files are not hashed, and
 *   a cache-first copy would serve stale code.
 */
export function ServiceWorker({ mode }: { mode?: string } = {}) {
  const [ready, setReady] = useState(false);
  const [asking, setAsking] = useState(false);
  const registration = useRef<ServiceWorkerRegistration | undefined>(undefined);
  const reloading = useRef(false);

  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;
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
      const reg = await container.register(scriptUrl(build, mode), {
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
  }, [mode]);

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
          <span className="flex-1">Update ready</span>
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
