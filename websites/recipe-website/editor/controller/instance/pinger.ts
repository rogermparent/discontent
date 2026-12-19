/**
 * A mirror asking the workstation to sync it (epic 28, D4).
 *
 * After any HEAD move on the mirror — its editor's commits, a shell commit, a
 * push the workstation just made — and at startup, the mirror POSTs the
 * workstation's `/api/git/sync` with `WORKSTATION_SYNC_TOKEN`. It does not
 * try to tell a local commit from an incoming push: a redundant ping costs
 * the workstation one fetch that ends in `nothing`, and `nothing` pushes
 * nothing, so it cannot loop.
 *
 * Fire-and-forget with a generous timeout (the workstation's run may merge
 * and reindex). The last result is kept in `.git/discontent-ping.json` for the
 * mirror's `/git`. If the workstation is down, nothing is retried here: its
 * own startup sync catches up.
 *
 * Epic 39, D4: the answer also carries the workstation's **standing** state
 * for this mirror (a conflict since `<time>`, or clear), whatever the run's
 * outcome; it is kept with `recordStanding` (`standing.ts`), the newest
 * wins, for the mirror's conflict banner. An answer without it (a
 * workstation from before 39d, an error), or with an `asOf` more than a day
 * ahead of this clock, leaves what the mirror knew.
 *
 * Several mirrors (39d review): the workstation syncs the remote a ping
 * names, and its first mirror when it names none. A mirror says which remote
 * it is with `WORKSTATION_REMOTE` — the name in the workstation's `mirrors`
 * list — sent as `{remote}`; unset, the ping is `{}` as before, which is
 * right for the one mirror there is today.
 */
import { readFile, writeFile } from "fs/promises";
import { isAbsolute, join } from "path";
import { contentGit } from "@discontent/cms/git/client";
import { parseStanding, recordStanding, standingTooFarAhead } from "./standing";

const PING_STATE = "discontent-ping.json";

export interface PingState {
  at: string;
  ok: boolean;
  /** HTTP status, when there was a response. */
  status?: number;
  /** The workstation's sync outcome, when it answered. */
  outcome?: string;
  message?: string;
}

async function statePath(contentDirectory: string): Promise<string> {
  const raw = String(
    await contentGit({ baseDir: contentDirectory }).raw([
      "rev-parse",
      "--git-path",
      PING_STATE,
    ]),
  ).trim();
  return isAbsolute(raw) ? raw : join(contentDirectory, raw);
}

export async function readPingState(
  contentDirectory: string,
): Promise<PingState | null> {
  try {
    return JSON.parse(
      await readFile(await statePath(contentDirectory), "utf8"),
    );
  } catch {
    return null;
  }
}

async function writePingState(contentDirectory: string, state: PingState) {
  try {
    await writeFile(
      await statePath(contentDirectory),
      `${JSON.stringify(state, null, 2)}\n`,
    );
  } catch {
    /* A lost status line is fine. */
  }
}

/** A remote name as git and `/api/git/sync` accept one. */
const REMOTE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

export function workstationConfig(): {
  url: string;
  token: string;
  remote?: string;
} | null {
  const url = process.env.WORKSTATION_URL?.replace(/\/+$/, "");
  const token = process.env.WORKSTATION_SYNC_TOKEN;
  const remote = process.env.WORKSTATION_REMOTE?.trim();
  if (!url || !token) return null;
  return {
    url,
    token,
    ...(remote && REMOTE_NAME.test(remote) ? { remote } : {}),
  };
}

export async function pingWorkstation(
  contentDirectory: string,
  { timeoutMs = 120_000 }: { timeoutMs?: number } = {},
): Promise<PingState> {
  const config = workstationConfig();
  const at = new Date().toISOString();
  if (!config) {
    const state = {
      at,
      ok: false,
      message: "WORKSTATION_URL and WORKSTATION_SYNC_TOKEN are not set.",
    };
    await writePingState(contentDirectory, state);
    return state;
  }
  let state: PingState;
  try {
    const response = await fetch(`${config.url}/api/git/sync`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${config.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(config.remote ? { remote: config.remote } : {}),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const body = (await response.json().catch(() => ({}))) as {
      outcome?: string;
      message?: string;
      error?: { message?: string };
      standing?: unknown;
    };
    const standing = response.ok ? parseStanding(body.standing) : undefined;
    if (standing && !standingTooFarAhead(standing)) {
      await recordStanding(contentDirectory, standing, "ping");
    }
    state = {
      at,
      ok: response.ok,
      status: response.status,
      ...(body.outcome ? { outcome: body.outcome } : {}),
      ...(body.message || body.error?.message
        ? { message: body.message ?? body.error?.message }
        : {}),
    };
  } catch (error) {
    state = {
      at,
      ok: false,
      message: `${new URL(config.url).hostname} not reached: ${(error as Error).message}`,
    };
  }
  await writePingState(contentDirectory, state);
  return state;
}
