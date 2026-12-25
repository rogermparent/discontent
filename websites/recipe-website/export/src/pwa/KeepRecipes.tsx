"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { isAppWindow } from "recipe-website-common/shell/capture";
import { requestPersistentStorage } from "./persist";
import { askWorker, hasWorker, savesData } from "./worker";

/** After the page's own requests, and not for one only passed through. */
const OPENED_AFTER_MS = 4_000;
const BOOK_AFTER_MS = 6_000;
/** The whole book on a poor connection: the worker's limits, and some. */
export const BOOK_ASK_MS = 180_000;

/**
 * What this browser keeps without being asked, told to the worker
 * (`public/sw.js`):
 *
 * - each recipe and plan opened, also by a link inside the site, which loads
 *   no page for the worker to keep;
 * - in the installed app, every recipe ("the book"). In a browser tab only a
 *   reader's own press starts it (`KeptHere`), and once it is here either
 *   keeps it up to date, a day at a time.
 *
 * Neither while the reader's browser is set to save data.
 */
export function KeepRecipes() {
  const pathname = usePathname();

  useEffect(() => {
    if (!hasWorker() || savesData()) return;
    const timer = setTimeout(
      () => void askWorker({ type: "opened", path: pathname }, 0),
      OPENED_AFTER_MS,
    );
    return () => clearTimeout(timer);
  }, [pathname]);

  useEffect(() => {
    if (!hasWorker() || savesData()) return;
    const keep = (start: boolean) => {
      if (start) void requestPersistentStorage();
      void askWorker({ type: "book", start }, 0);
    };
    const onLook = () => {
      if (document.visibilityState === "visible") keep(isAppWindow(window));
    };
    /* Installed just now, from this tab. */
    const onInstalled = () => keep(true);
    const timer = setTimeout(onLook, BOOK_AFTER_MS);
    document.addEventListener("visibilitychange", onLook);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onLook);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  return null;
}
