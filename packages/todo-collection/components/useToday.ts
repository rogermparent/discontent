import { useSyncExternalStore } from "react";
import { dayHere } from "../controller/dates";

function subscribe(changed: () => void) {
  /* Past midnight with the page open, or opened again the next day. */
  const timer = setInterval(changed, 60_000);
  document.addEventListener("visibilitychange", changed);
  return () => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", changed);
  };
}

/**
 * Today, where the person is. "" until the page runs, since the server doesn't
 * know what day it is there.
 */
export const useToday = () =>
  useSyncExternalStore(
    subscribe,
    () => dayHere(),
    () => "",
  );
