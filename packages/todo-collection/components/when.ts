import { useSyncExternalStore } from "react";

const WEEK = 6 * 24 * 60 * 60 * 1000;
const never = () => () => {};

/**
 * "Wed 9:30 PM", or "Dec 9, 9:30 PM" for a save more than a week before the
 * newest one. Empty until the page is running, since the server doesn't know
 * the reader's own time zone.
 */
export function useWhen(newest: number): (at: number) => string {
  const ready = useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
  return (at) => {
    if (!ready) return "";
    const date = new Date(at);
    const time = date.toLocaleTimeString([], {
      hour: "numeric",
      minute: "2-digit",
    });
    return newest - at < WEEK
      ? `${date.toLocaleDateString([], { weekday: "short" })} ${time}`
      : `${date.toLocaleDateString([], { month: "short", day: "numeric" })}, ${time}`;
  };
}
