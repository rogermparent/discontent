"use client";

import { useCallback, useEffect, useState } from "react";
import type { CuratorWaiting } from "recipe-editor/controller/agent/waiting";
import { postReview, queuedPollDelay } from "./ReviewPanel";

/** One decision as the review takes it (`postReview`'s). */
export type WaitingDecision = Parameters<typeof postReview>[1][number];

/**
 * 65e: `GET /api/agent/waiting`, read on mount and on `reload`, and again
 * every few seconds while something is working or a queued Import is in
 * flight (so a row goes Queued → Importing… → Imported on its own), more
 * slowly after a failed read, never giving up (62k's `queuedPollDelay`).
 *
 * `decide` sends decisions to each conversation's own review — one POST
 * per run, in turn — and reads the list again; it answers the first
 * refusal in the editor's words, or nothing when every one was taken.
 */
export function useWaiting(enabled = true): {
  waiting?: CuratorWaiting;
  error?: string;
  reload: () => void;
  decide: (
    byRun: ReadonlyMap<string, readonly WaitingDecision[]>,
  ) => Promise<string | undefined>;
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

  const moving =
    (waiting?.working.length ?? 0) > 0 ||
    (waiting?.done.some((done) => done.item.call.state === "queued") ?? false);
  useEffect(() => {
    if (!enabled || !moving) return;
    const timer = setTimeout(
      () => setReads((count) => count + 1),
      queuedPollDelay(ended.failures),
    );
    return () => clearTimeout(timer);
  }, [enabled, moving, ended]);

  const reload = useCallback(() => setReads((count) => count + 1), []);
  const decide = useCallback(
    async (byRun: ReadonlyMap<string, readonly WaitingDecision[]>) => {
      let refused: string | undefined;
      for (const [run, decisions] of byRun) {
        if (decisions.length === 0) continue;
        const answer = await postReview(run, [...decisions]);
        if ("error" in answer && refused === undefined) refused = answer.error;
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
