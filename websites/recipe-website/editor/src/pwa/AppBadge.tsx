"use client";

import { useEffect } from "react";
import {
  BADGE_POLL_MS,
  CURATOR_DECIDED_EVENT,
  applyBadge,
  badgeSupported,
  publishWaitingCount,
  refreshWaitingCount,
} from "./waitingCount";

/**
 * 65h: the installed app's icon shows how many curator changes wait on you
 * (the Badging API). Mounted once by the root layout; draws nothing.
 *
 * Signed in with the curator set up (`signedIn`: the root layout passes
 * the curator's own rule, so nothing polls where there is no curator), it
 * reads `GET /api/agent/waiting/count` when the app opens,
 * when it comes back into view or takes focus (at most every 30 s), after a
 * decision on `/curator`, and every 5 minutes while in view — never while
 * hidden. 0 clears the badge, and so does a signed-out page (or one with
 * no curator). Where the
 * browser has no Badging API it does nothing at all.
 */
export function AppBadge({ signedIn }: { signedIn: boolean }) {
  useEffect(() => {
    if (!signedIn) {
      publishWaitingCount(undefined);
      applyBadge(0);
      return;
    }
    if (!badgeSupported()) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let active = true;
    const visible = () => document.visibilityState === "visible";
    const schedule = () => {
      clearTimeout(timer);
      if (active && visible()) timer = setTimeout(poll, BADGE_POLL_MS);
    };
    const poll = () => {
      void refreshWaitingCount({ force: true }).finally(schedule);
    };
    const onShow = () => {
      if (!visible()) {
        clearTimeout(timer);
        return;
      }
      void refreshWaitingCount().finally(schedule);
    };
    poll();
    window.addEventListener("focus", onShow);
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener(CURATOR_DECIDED_EVENT, poll);
    return () => {
      active = false;
      clearTimeout(timer);
      window.removeEventListener("focus", onShow);
      document.removeEventListener("visibilitychange", onShow);
      window.removeEventListener(CURATOR_DECIDED_EVENT, poll);
    };
  }, [signedIn]);
  return null;
}

export default AppBadge;
