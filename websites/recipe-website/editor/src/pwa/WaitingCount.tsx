"use client";

import { useEffect } from "react";
import { refreshWaitingCount, useWaitingCount } from "./waitingCount";

/**
 * 65h (65f's f05): " (3)" after the homepage's "Waiting on you" — how many
 * held changes wait, the icon badge's count (`GET /api/agent/waiting/count`,
 * read once here when the badge has not read it lately). Nothing while
 * none wait or before the count is known, so the link reads as it always
 * did.
 */
export function WaitingCount() {
  const count = useWaitingCount();
  useEffect(() => {
    void refreshWaitingCount();
  }, []);
  if (!count) return null;
  return <span data-testid="waiting-count"> ({count})</span>;
}

export default WaitingCount;
