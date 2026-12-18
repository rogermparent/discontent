"use client";

import { useCallback, useEffect, useState } from "react";
import type { CuratorWaiting } from "recipe-editor/controller/agent/waiting";
import {
  postReview,
  queuedPollDelay,
  useRefreshWhenQueuedEnds,
} from "./ReviewPanel";
import { publishWaitingCount } from "@/pwa/waitingCount";

/** One decision as the review takes it (`postReview`'s). */
export type WaitingDecision = Parameters<typeof postReview>[1][number];

/**
 * 65e review: the list is read again this often while a run works or an
 * Import is queued (the read walks every recent conversation: not every
 * 2 s on a Pi), and not at all while nothing moves.
 */
export const WAITING_POLL_MS = 5_000;

/** Each refused run's words, by run; empty when every run took its own. */
export type WaitingRefusals = ReadonlyMap<string, string>;

/**
 * 65e: `GET /api/agent/waiting`, read on mount and on `reload`, and again
 * every few seconds while something is working or a queued Import is in
 * flight (so a row goes Queued → Importing… → Imported on its own), more
 * slowly after a failed read, never giving up (62k's `queuedPollDelay`).
 *
 * `decide` sends decisions to each conversation's own review — one POST
 * per run, in turn, a refusal not stopping the rest — and reads the list
 * again; it answers each refused run with the editor's words.
 */
export function useWaiting(enabled = true): {
  waiting?: CuratorWaiting;
  error?: string;
  reload: () => void;
  decide: (
    byRun: ReadonlyMap<string, readonly WaitingDecision[]>,
  ) => Promise<WaitingRefusals>;
} {
  const [waiting, setWaiting] = useState<CuratorWaiting>();
  const [error, setError] = useState<string>();
  const [reads, setReads] = useState(0);
  const [ended, setEnded] = useState({ count: 0, failures: 0 });
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    fetch("/api/agent/waiting", {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        const body = (await response.json().catch(() => undefined)) as
          (CuratorWaiting & { error?: { message?: string } }) | undefined;
        if (!response.ok || !body?.lines) {
          throw new Error(
            body?.error?.message ?? `The editor answered ${response.status}.`,
          );
        }
        return body;
      })
      .then((body) => {
        if (controller.signal.aborted) return;
        /* 65h: the list's own count is the badge's (no second read). */
        publishWaitingCount(body.pending);
        setWaiting(body);
        setError(undefined);
        setEnded((before) => ({ count: before.count + 1, failures: 0 }));
      })
      .catch((failure: unknown) => {
        if (controller.signal.aborted) return;
        setError(failure instanceof Error ? failure.message : String(failure));
        setEnded((before) => ({
          count: before.count + 1,
          failures: before.failures + 1,
        }));
      });
    return () => controller.abort();
  }, [enabled, reads]);

  const queuedIds = waiting?.done
    .filter((done) => done.item.call.state === "queued")
    .map((done) => `${done.run}:${done.item.call.id}`);
  const queued = queuedIds ?? [];
  /* 67r: a queued Import that ended may have written a recipe. */
  useRefreshWhenQueuedEnds(queuedIds);
  const moving = (waiting?.working.length ?? 0) > 0 || queued.length > 0;
  useEffect(() => {
    if (!enabled || !moving) return;
    const timer = setTimeout(
      () => setReads((count) => count + 1),
      Math.max(WAITING_POLL_MS, queuedPollDelay(ended.failures)),
    );
    return () => clearTimeout(timer);
  }, [enabled, moving, ended]);

  const reload = useCallback(() => setReads((count) => count + 1), []);
  const decide = useCallback(
    async (byRun: ReadonlyMap<string, readonly WaitingDecision[]>) => {
      const refused = new Map<string, string>();
      for (const [run, decisions] of byRun) {
        if (decisions.length === 0) continue;
        const answer = await postReview(run, [...decisions]);
        if ("error" in answer) refused.set(run, answer.error);
      }
      setReads((count) => count + 1);
      return refused;
    },
    [],
  );
  return {
    ...(waiting ? { waiting } : {}),
    ...(error ? { error } : {}),
    reload,
    decide,
  };
}
