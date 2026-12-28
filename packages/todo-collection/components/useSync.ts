"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { JoinChoices } from "@discontent/cms/git/joinCopies";
import type { WaitingChange } from "../controller/changes";
import type { CopyState } from "../controller/copy";
import type { SyncAnswer } from "../controller/syncAnswer";
import type { TodoOutcome } from "../controller/types";
import {
  dropWaiting,
  holdAnswers,
  markSent,
  readWaiting,
  useWaiting,
} from "./waiting";

/**
 * How long an open page waits before it asks again whether anything changed, on
 * another copy or another device: longer where the answer is slow to come, so
 * nobody is asked all the time.
 */
const WAIT_MS = 3_000;
const WAIT_TIMES = 10;
/** Nothing for this long is no answer: a phone that has left the house. */
const REACH_MS = 6_000;

/** Out of reach, as opposed to an answer that says no. */
class OutOfReach extends Error {}

async function ask(address: string, body: unknown): Promise<Response> {
  const response = await fetch(address, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(REACH_MS),
  }).catch(() => {
    throw new OutOfReach();
  });
  /* Broken, busy, or what stands in front of the app saying that it is down. */
  if (response.status >= 500) throw new OutOfReach();
  return response;
}

export interface Sync {
  /** The last answer, once there is one. */
  answer?: SyncAnswer;
  /** The app itself didn't answer: this page is all there is. */
  away: boolean;
  /** Changes made on this device that the page has not read back yet. */
  changes: WaitingChange[];
  /** How many of them the lists don't have yet. */
  waiting: number;
  /** One of them couldn't be made after all, and why. */
  refused?: string;
  /** Sync now: after a change here, or with a person's choices. */
  now(choices?: JoinChoices): Promise<void>;
}

/**
 * Keep the page and the lists the same while it is open: send what waits here,
 * have this copy sync with the others, and read again what changed.
 */
export function useSync(
  copy: CopyState,
  {
    kept = false,
    sync = "/api/sync",
    change = "/api/change",
  }: {
    /** This is a page the device kept, drawn because the app is out of reach. */
    kept?: boolean;
    sync?: string;
    change?: string;
  } = {},
): Sync {
  const router = useRouter();
  const [answer, setAnswer] = useState<SyncAnswer>();
  const [away, setAway] = useState(kept);
  const [refused, setRefused] = useState<string>();
  const changes = useWaiting();
  const running = useRef<Promise<void>>(undefined);
  const head = useRef(copy.head);
  useEffect(() => {
    /* What was sent is on the lists that were just read. */
    if (!kept) dropWaiting(({ sent }) => !!sent);
    head.current = copy.head;
  }, [copy, kept]);

  const now = useCallback(
    async (choices?: JoinChoices) => {
      /* One at a time, so a change made during one round goes in the next. */
      while (running.current) await running.current;
      running.current = (async () => {
        try {
          let stale = false;
          await holdAnswers().catch(() => {});
          for (const { id, at, sent, ...held } of readWaiting()) {
            if (sent) continue;
            const response = await ask(change, { at, change: held });
            if (response.status === 401) {
              stale = true;
              break;
            }
            /* Not about the change, so it waits on. */
            if (response.status === 403) break;
            const outcome = (await response
              .json()
              .catch(() => ({ error: "" }))) as TodoOutcome;
            if ("error" in outcome) {
              setRefused(outcome.error || "One change couldn’t be made.");
              dropWaiting((one) => one.id === id);
            } else {
              markSent(id);
            }
            stale = true;
          }
          const response = await ask(sync, { choices });
          setAway(false);
          if (kept) {
            /* The app is back, and its own page is newer than this one. */
            if (!isTyping()) window.location.reload();
            return;
          }
          if (response.ok) {
            const found = (await response.json()) as SyncAnswer;
            setAnswer(found);
            stale ||= found.head !== head.current;
          }
          /* Signed out: the page says so when it is read again. */
          if (stale || response.status === 401) router.refresh();
        } catch (error) {
          if (!(error instanceof OutOfReach)) throw error;
          setAway(true);
        } finally {
          running.current = undefined;
        }
      })();
      await running.current;
    },
    [kept, sync, change, router],
  );

  useEffect(() => {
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
      timer = setTimeout(
        look,
        Math.min(30_000, Math.max(WAIT_MS, took * WAIT_TIMES)),
      );
    };
    const start = () => void look();
    start();
    document.addEventListener("visibilitychange", start);
    window.addEventListener("online", start);
    return () => {
      over = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", start);
      window.removeEventListener("online", start);
    };
  }, [now]);

  return {
    answer: copy.offline ? undefined : answer,
    away,
    changes,
    waiting: changes.filter(({ sent }) => !sent).length,
    refused,
    now,
  };
}

const isTyping = () =>
  document.activeElement instanceof HTMLInputElement ||
  document.activeElement instanceof HTMLTextAreaElement;
