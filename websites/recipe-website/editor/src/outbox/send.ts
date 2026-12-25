"use client";

import {
  AWAY_CHANGES_MAX,
  type AwayResult,
  type KeptChange,
} from "recipe-website-common/util/awayChanges";
import { SHOPPING_OWNER_HEADER } from "recipe-website-common/util/shoppingOutbox";
import {
  OUTBOX_LOCK,
  announceOutbox,
  readOutbox,
  settle,
  updateOutbox,
} from "./store";

/** A long wait: each change is a commit, and one sent again is made once. */
const CALL_TIMEOUT_MS = 30_000;

/**
 * How a send went. `sent`: everything that could go went (maybe nothing).
 * `later`: the editor is out of reach, or busy. `signin`: the session is over.
 * `owner`: the editor has another account signed in.
 */
export type SendOutcome = "sent" | "later" | "signin" | "owner";

/** One sender at a time, across this browser's tabs and its worker. */
function withLock<T>(run: () => Promise<T>): Promise<T> {
  const locks = (navigator as Navigator & { locks?: LockManager }).locks;
  return locks ? (locks.request(OUTBOX_LOCK, run) as Promise<T>) : run();
}

async function call(
  owner: string,
  changes: readonly KeptChange[],
): Promise<AwayResult[] | Exclude<SendOutcome, "sent">> {
  let response: Response;
  let body: { results?: unknown } | null;
  try {
    response = await fetch("/api/outbox", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        [SHOPPING_OWNER_HEADER]: owner,
      },
      body: JSON.stringify({
        changes: changes.map(({ id, change }) => ({ id, change })),
      }),
      signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
    });
    body = await response.json().catch(() => null);
  } catch {
    return "later";
  }
  if (response.status === 401 || response.status === 403) return "signin";
  if (response.status === 409) return "owner";
  return response.ok && Array.isArray(body?.results)
    ? (body.results as AwayResult[])
    : "later";
}

/**
 * Send what `owner` made here and is waiting. Each change leaves the device
 * only on the editor's word; one it can't make stays, with why.
 */
export function sendOutbox(owner: string): Promise<SendOutcome> {
  return withLock(async () => {
    for (;;) {
      const batch = (await readOutbox()).waiting
        .filter((kept) => kept.owner === owner && !kept.why)
        .slice(0, AWAY_CHANGES_MAX);
      if (batch.length === 0) return "sent";
      const results = await call(owner, batch);
      if (typeof results === "string") return results;
      const asked = new Set(batch.map(({ id }) => id));
      await updateOutbox((state) => settle(state, asked, results, Date.now()));
      announceOutbox();
      const settled = results.filter(({ state }) => state !== "later");
      if (settled.length < batch.length) return "later";
    }
  });
}
