"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { JoinChoices } from "@discontent/cms/git/joinCopies";
import type { CopyState } from "../controller/copy";
import type { SyncAnswer } from "../controller/syncAnswer";

/**
 * How long an open page waits before it asks again whether another copy changed
 * something: longer where the shared repository is slow to answer, so a host is
 * not asked all the time.
 */
const WAIT_MS = 3_000;
const WAIT_TIMES = 10;

export interface Sync {
  /** The last answer, once there is one. */
  answer?: SyncAnswer;
  /** Sync now: after a change here, or with a person's choices. */
  now(choices?: JoinChoices): Promise<void>;
}

/** Keep this copy the same as the others while the page is open and online. */
export function useSync(copy: CopyState, address = "/api/sync"): Sync {
  const router = useRouter();
  const [answer, setAnswer] = useState<SyncAnswer>();
  const on = copy.shared && !copy.offline;
  const running = useRef<Promise<void>>(undefined);
  const head = useRef(copy.head);
  useEffect(() => {
    head.current = copy.head;
  }, [copy.head]);

  const now = useCallback(
    async (choices?: JoinChoices) => {
      if (!on) return;
      /* One at a time, so a change made during one round goes in the next. */
      while (running.current) await running.current;
      running.current = (async () => {
        try {
          const response = await fetch(address, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ choices }),
          });
          if (!response.ok) return;
          const found = (await response.json()) as SyncAnswer;
          setAnswer(found);
          if (found.head !== head.current) router.refresh();
        } catch {
          /* The app itself is out of reach: the next round asks again. */
        } finally {
          running.current = undefined;
        }
      })();
      await running.current;
    },
    [on, address, router],
  );

  useEffect(() => {
    if (!on) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let over = false;
    const look = async () => {
      clearTimeout(timer);
      if (document.visibilityState !== "visible") return;
      const started = Date.now();
      if (!running.current) await now();
      if (over) return;
      const took = Date.now() - started;
      clearTimeout(timer);
      timer = setTimeout(look, Math.max(WAIT_MS, took * WAIT_TIMES));
    };
    const start = () => void look();
    start();
    document.addEventListener("visibilitychange", start);
    return () => {
      over = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", start);
    };
  }, [on, now]);

  return { answer: on ? answer : undefined, now };
}
