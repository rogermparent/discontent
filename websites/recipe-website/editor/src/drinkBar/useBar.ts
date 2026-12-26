"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { BarMenu, BarView } from "recipe-website-common/util/bar";

/** How often the page asks for the orders while it is looked at. */
export const BAR_ASK_MS = 3000;

export type BarAction =
  | { action: "open"; menu: BarMenu; place?: string }
  | { action: "menu"; menu: BarMenu }
  | { action: "ready" | "waiting" | "remove"; id: string }
  | { action: "close" };

async function send(body?: BarAction): Promise<BarView> {
  const response = await fetch("/api/bar", {
    cache: "no-store",
    ...(body
      ? {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }
      : {}),
  });
  const answer = (await response.json().catch(() => null)) as
    (BarView & { error?: { message?: string } }) | null;
  if (response.status === 401) {
    throw new Error("You're signed out. Sign in again to see the orders.");
  }
  if (!response.ok || !answer) {
    throw new Error(
      answer?.error?.message ?? "The editor couldn't do that. Try again.",
    );
  }
  return answer;
}

const idsOf = (bar: BarView) =>
  new Set(bar.open ? bar.orders.map(({ id }) => id) : []);

/**
 * The bar as it is: asked for every few seconds while the page is in view, and
 * at once when it is shown again. The phone buzzes for an order it hadn't
 * shown.
 */
export function useBar(first: BarView): {
  bar: BarView;
  /** Why the page may be out of date, or what the last press ran into. */
  problem: string | undefined;
  busy: boolean;
  act: (action: BarAction) => Promise<void>;
} {
  const [bar, setBar] = useState(first);
  const [lost, setLost] = useState<string>();
  const [refused, setRefused] = useState<string>();
  const [busy, setBusy] = useState(false);
  const seen = useRef(idsOf(first));
  /** Counts presses: an answer asked for before one is older than it. */
  const presses = useRef(0);

  const show = useCallback((next: BarView) => {
    const ids = idsOf(next);
    if ([...ids].some((id) => !seen.current.has(id))) {
      navigator.vibrate?.(200);
    }
    seen.current = ids;
    setLost(undefined);
    setBar(next);
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let over = false;
    const ask = async () => {
      clearTimeout(timer);
      if (document.hidden) return;
      const asked = presses.current;
      try {
        const next = await send();
        if (!over && asked === presses.current) show(next);
      } catch (error) {
        if (!over && asked === presses.current) {
          setLost(
            error instanceof TypeError
              ? "Can't reach the editor, so new orders don't show yet."
              : (error as Error).message,
          );
        }
      }
      clearTimeout(timer);
      if (!over) timer = setTimeout(() => void ask(), BAR_ASK_MS);
    };
    const again = () => void ask();
    void ask();
    document.addEventListener("visibilitychange", again);
    window.addEventListener("online", again);
    return () => {
      over = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", again);
      window.removeEventListener("online", again);
    };
  }, [show]);

  const act = useCallback(
    async (action: BarAction) => {
      presses.current++;
      setBusy(true);
      setRefused(undefined);
      try {
        const next = await send(action);
        presses.current++;
        show(next);
      } catch (error) {
        presses.current++;
        setRefused(
          error instanceof TypeError
            ? "That didn't reach the editor. Try again."
            : (error as Error).message,
        );
      } finally {
        setBusy(false);
      }
    },
    [show],
  );

  return { bar, problem: refused ?? lost, busy, act };
}
