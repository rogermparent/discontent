"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { contentFreshness } from "../../context/contentFreshness";

/**
 * 67r: keeps the tab's search documents in step with the content, by asking
 * `versionUrl` for the content stamps and comparing them with the stamps
 * each document was read at (its `x-content-version`) —
 *
 * - whenever the tab comes back into view (always),
 * - on window focus and on a client route change (at most every 30 s),
 * - and on the first route change after a form was submitted (the editor's
 *   create, save and delete forms redirect once they have written),
 *
 * and fetching again only the documents that moved. Nothing on load: each
 * document carries its own stamps, so there is no baseline to race. Without
 * `versionUrl` (the static export) it does nothing at all. Mounted once, in
 * `AppProviders`.
 */
export function ContentFreshnessSync({ versionUrl }: { versionUrl?: string }) {
  const pathname = usePathname();

  useEffect(() => {
    contentFreshness.configure(versionUrl);
    if (!versionUrl) return;
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void contentFreshness.check({ force: true });
      }
    };
    const onFocus = () => {
      void contentFreshness.check();
    };
    const onSubmit = () => contentFreshness.markWritten();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onFocus);
    document.addEventListener("submit", onSubmit, true);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("submit", onSubmit, true);
    };
  }, [versionUrl]);

  const shown = useRef<string | null>(null);
  useEffect(() => {
    if (shown.current === null || shown.current === pathname) {
      shown.current = pathname;
      return;
    }
    shown.current = pathname;
    void contentFreshness.routeChanged();
  }, [pathname]);

  return null;
}
