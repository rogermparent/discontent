"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { runUpdateGuards } from "recipe-website-common/util/appUpdateGuard";
import { BUILD_STAMP } from "./build";

/** How often an open app looks for a new build. */
const CHECK_EVERY_MS = 30 * 60_000;
/** How often the offline page and icons are fetched again. */
const SHELL_EVERY_MS = 60 * 60_000;
const SHELL_AT_KEY = "sw-shell-at";

function scriptUrl(build: string): string {
  return `/sw.js?build=${encodeURIComponent(build)}`;
}

/**
 * 64b: registers the service worker (`public/sw.js`) and brings updates to
 * an installed app without a reinstall.
 *
 * - The worker's URL carries this page's build stamp, so a page of a new
 *   build registers a new worker. An open app also asks `/api/version` when it
 *   comes back into view and every half hour; a newer build registers its
 *   worker at once, and the page offers **Update ready — Reload**.
 * - A new worker waits. It takes over when the person presses Reload, or
 *   quietly when the page is hidden — and only after `runUpdateGuards`: the
 *   shopping list's outbox written to the device, a clear in its Undo window
 *   queued. Taking over never reloads a page the person is looking at.
 * - Production only: `next dev`'s `/_next/static/` files are not hashed, and
 *   a cache-first copy would serve stale code.
 */
export function ServiceWorker() {
  const [ready, setReady] = useState(false);
  const registration = useRef<ServiceWorkerRegistration | undefined>(undefined);
  const reloading = useRef(false);

  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;
    let stopped = false;
    const container = navigator.serviceWorker;

    const watch = (reg: ServiceWorkerRegistration) => {
      registration.current = reg;
      /* A first install is no update: nothing controls the page yet. */
      if (reg.waiting && container.controller) setReady(true);
      reg.addEventListener("updatefound", () => {
        const worker = reg.installing;
        worker?.addEventListener("statechange", () => {
          if (worker.state === "installed" && container.controller) {
            setReady(true);
          }
        });
      });
    };
    const register = (build: string) =>
      container
        .register(scriptUrl(build), { scope: "/", updateViaCache: "none" })
        .then((reg) => {
          if (!stopped) watch(reg);
          return reg;
        });

    const refreshShell = (reg: ServiceWorkerRegistration) => {
      try {
        const last = Number(localStorage.getItem(SHELL_AT_KEY) || 0);
        if (Date.now() - last < SHELL_EVERY_MS) return;
        localStorage.setItem(SHELL_AT_KEY, String(Date.now()));
      } catch {
        /* No storage: refresh each load. */
      }
      reg.active?.postMessage({ type: "refresh-shell" });
    };

    const check = async () => {
      const reg = registration.current;
      if (!reg || !navigator.onLine) return;
      try {
        await reg.update();
      } catch {
        /* Offline, or the script did not load: the next check. */
      }
      try {
        const response = await fetch("/api/version", { cache: "no-store" });
        const { build } = (await response.json()) as { build?: string };
        if (build && build !== BUILD_STAMP) {
          /* This page is an old build: reload brings the new one. */
          setReady(true);
          await register(build);
        }
      } catch {
        /* As above. */
      }
    };

    /* A safe moment: the page is hidden. The new worker takes over then. */
    const activateWaiting = async () => {
      const waiting = registration.current?.waiting;
      if (!waiting) return;
      await runUpdateGuards();
      waiting.postMessage({ type: "skip-waiting" });
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") void check();
      else void activateWaiting();
    };
    const onControllerChange = () => {
      if (reloading.current) window.location.reload();
    };

    void register(BUILD_STAMP)
      .then((reg) => container.ready.then(() => refreshShell(reg)))
      .catch(() => undefined);
    document.addEventListener("visibilitychange", onVisibility);
    container.addEventListener("controllerchange", onControllerChange);
    const timer = setInterval(() => void check(), CHECK_EVERY_MS);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", onVisibility);
      container.removeEventListener("controllerchange", onControllerChange);
      clearInterval(timer);
    };
  }, []);

  if (!ready) return null;

  const reload = async () => {
    reloading.current = true;
    await runUpdateGuards();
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
      className="fixed inset-x-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-50 mx-auto flex max-w-sm items-center gap-3 rounded-lg border border-border bg-card px-4 py-3 text-sm shadow-lg md:bottom-4 print:hidden"
    >
      <span className="flex-1">Update ready</span>
      <Button type="button" size="sm" onClick={() => void reload()}>
        Reload
      </Button>
    </div>
  );
}
