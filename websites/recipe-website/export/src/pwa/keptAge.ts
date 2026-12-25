const DAY_MS = 24 * 60 * 60_000;

/** Whole days between two moments, by this device's calendar. */
function daysBetween(then: Date, now: Date): number {
  const day = (date: Date) =>
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.round((day(now) - day(then)) / DAY_MS);
}

/**
 * How old a kept copy is, after "from": "2:05 PM today", "yesterday", "3 days
 * ago", "Dec 3". Undefined when the copy doesn't say.
 */
export function keptFrom(at: number, now = Date.now()): string | undefined {
  if (!at) return undefined;
  const then = new Date(at);
  const today = new Date(now);
  const days = daysBetween(then, today);
  if (days <= 0) {
    return `${then.toLocaleTimeString(undefined, { timeStyle: "short" })} today`;
  }
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  return then.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    ...(then.getFullYear() === today.getFullYear() ? {} : { year: "numeric" }),
  });
}
