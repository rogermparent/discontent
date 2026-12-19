/**
 * `gitSync` — one sync with one mirror, from the workstation (epic 28, D3).
 *
 * The workstation is the only place a merge happens (D1): it fetches the
 * mirror, merges the mirror's commits in, and pushes the result back. The
 * mirror never pushes. The CLI (`recipes git sync`), the API
 * (`POST /api/git/sync`), MCP (`git_sync`, held back) and — from 28c — the
 * workstation's event-driven runner all call this.
 *
 * Steps, in order, each recorded in the result:
 *
 * 1. `preflight` — refuse on a mirror; a merge already in progress here is
 *    `blocked`; with `mirror.sshHost`, the mirror's own tree is checked over
 *    ssh, so uncommitted work there (a failed import, a shell edit) is
 *    reported as `mirror_dirty` instead of surfacing later as a refused push.
 * 2. `fetch` the mirror's remote. Unreachable → `unreachable`.
 * 3. `merge` when the mirror has commits we don't — `gitPull`, which rebuilds
 *    every index and fires `onBulkChange`, and aborts a conflict, leaving the
 *    tree as it was → `conflict`. Never auto-resolved: a person pulls from
 *    `/git`, where the resolver is. **The only step under the repository's
 *    write lock** (34d, epic 34 D6): the merge, its abort and the rebuild.
 *    Fetch, media and push are network and run under the sync's repo lock
 *    alone (`instance/lock.ts`), so writes keep landing meanwhile. Lock order
 *    is always the repo lock, then the write lock; a write never takes the
 *    repo lock, so the two cannot deadlock. The merge reuses this fetch
 *    (`gitPull`'s `fetched`), so it waits for the lock once. A write that
 *    holds the lock past `SYNC_LOCK_TIMEOUT_MS` → `busy`, nothing merged; the
 *    workstation's runner retries (`instance/start.ts`).
 * 4. `media` — git-annex content both ways and the `git-annex` branch
 *    (`annex.ts`, 28e), once both sides are annexed; `skipped` before.
 *    A failure here does not stop the push — the commits still go, the
 *    mirror shows a placeholder for content it lacks (D10) — but the
 *    outcome is `error`, so it is seen and retried.
 * 5. `push` when we have commits the mirror doesn't. The mirror's
 *    `updateInstead` refusing because its tree is dirty → `mirror_dirty`; a
 *    non-fast-forward (it committed after our fetch) → `raced`, which the
 *    commit's own trigger retries.
 *
 * **Bounded network** (39b review, M2): the sync holds the repository's
 * line (`jobs/repo.ts`) from start to end, so a fetch or push that hangs
 * would hold every rebuild behind it. Both run on `networkGit`: cut off
 * after `SYNC_NETWORK_IDLE_MS` without a byte from git, and — over ssh —
 * after a minute of unanswered keepalives (`syncSshCommand`). Both measure
 * silence, not duration, so a large transfer that keeps moving is never cut
 * short. Either cut-off is `unreachable`.
 *
 * The outcome is folded into `.git/discontent-sync.json` (`syncState.ts`) and
 * returned. Expected failures are outcomes, not throws: an unattended caller
 * wants a status, not an exception. Only a misuse throws (a mirror calling it,
 * an unknown remote, no repository).
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { type SimpleGit } from "simple-git";
import { contentGit, gitWithEnv } from "@discontent/cms/git/client";
import {
  recordSyncAttempt,
  type MirrorSyncState,
  type SyncOutcome,
} from "@discontent/cms/git/syncState";
import { isMirror, mirrorRefusal } from "recipe-website-common/config/role";
import { jobContext, type JobRun } from "../jobs/context";
import type { CurationContext } from "./context";
import {
  CurationError,
  DirtyTreeError,
  ForbiddenError,
  GitConflictError,
  NotARepoError,
  ValidationError,
  isBusyError,
} from "./errors";
import { syncMedia } from "./annex";
import { gitPull, mergeInProgress } from "./git";
import { directoryIsGitRepo } from "@discontent/cms/git/commit";

export interface SyncMirrorTarget {
  /** ssh host for the mirror-dirty preflight, e.g. `uraninite`. */
  sshHost?: string;
  /** The mirror's content directory on that host, e.g. `~/recipes`. */
  dir?: string;
}

export interface GitSyncOptions {
  /** The mirror's remote name here. Defaults to the upstream's remote. */
  remote?: string;
  mirror?: SyncMirrorTarget;
  /** The merge step's wait for the write lock; `SYNC_LOCK_TIMEOUT_MS` by default. Not on the wire. */
  lockTimeoutMs?: number;
  /** The fetch's and push's idle cut-off; `SYNC_NETWORK_IDLE_MS` by default (tests). Not on the wire. */
  networkIdleMs?: number;
  /**
   * The `git-sync` job this sync runs in (epic 39 D2): the merge's rebuild
   * logs its `reindex.<type>` steps there. Not on the wire.
   */
  job?: JobRun;
}

export type SyncStepName = "preflight" | "fetch" | "merge" | "media" | "push";

export interface SyncStep {
  step: SyncStepName;
  status: "ok" | "skipped" | "failed";
  detail?: string;
}

export interface SyncResult {
  remote: string;
  branch: string;
  outcome: SyncOutcome;
  message?: string;
  /** Commits brought in from the mirror. */
  pulled: number;
  /** Commits sent to the mirror. */
  pushed: number;
  steps: SyncStep[];
  /** HEAD after the sync. */
  head: string;
  state: MirrorSyncState;
}

/* `execFile`, not `execa`: execa is ESM-only and the CLI runs under `tsx` as
 * CommonJS (the same reason as `controller/ytdlp.ts`). */
const run = promisify(execFile);

/**
 * How long the merge step waits for the repository's write lock (34d): twice
 * the engine's 30 s default. A sync runs unattended, and the long holder is a
 * multi-record batch (17.5 s for a 209-recipe rename on the workstation), so
 * waiting it out beats a failed run — while staying well inside the 120 s a
 * mirror's ping waits for the answer (`instance/pinger.ts`).
 */
export const SYNC_LOCK_TIMEOUT_MS = 60_000;

const REMOTE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const HOST_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._@-]*$/;
const DIR_PATTERN = /^~?[A-Za-z0-9._/-]+$/;

const UNREACHABLE =
  /could not read from remote|connection (refused|timed out|closed)|could not resolve|no route to host|network is unreachable|operation timed out|host key verification failed|permission denied \(publickey|not responding|block timeout reached/i;

/**
 * How long a fetch or push may go without a byte on git's stdout or stderr
 * (simple-git's `timeout.block`) before it is killed — the backstop for a
 * transport the ssh keepalives do not cover (a local path, an http remote,
 * a hook that hangs). Silence, not duration: generous, because git prints
 * nothing while it transfers without `--progress`.
 */
export const SYNC_NETWORK_IDLE_MS = 10 * 60_000;

/** `ServerAliveInterval` × `ServerAliveCountMax`: a dead link is dropped after a minute. */
const SSH_KEEPALIVE = [
  "-o",
  "ServerAliveInterval=15",
  "-o",
  "ServerAliveCountMax=4",
];

/**
 * The ssh command git uses for this sync's fetch and push: keepalives, so a
 * mirror that stops answering mid-transfer (a sleeping laptop, a dropped
 * Wi-Fi link) ends the sync within a minute instead of never, and a 10 s
 * connect timeout like the preflight's. `undefined` — git's own choice —
 * when the person has set `GIT_SSH_COMMAND`, `GIT_SSH` or the repository's
 * `core.sshCommand`: theirs wins (ssh's own config may carry the same
 * options).
 */
export async function syncSshCommand(
  git: SimpleGit,
  env: NodeJS.ProcessEnv = process.env,
): Promise<string | undefined> {
  if (env.GIT_SSH_COMMAND || env.GIT_SSH) return undefined;
  const configured = String(
    await git.raw(["config", "--get", "core.sshCommand"]).catch(() => ""),
  ).trim();
  if (configured) return undefined;
  return ["ssh", "-o", "ConnectTimeout=10", ...SSH_KEEPALIVE].join(" ");
}

/** A git for the fetch and push: the idle cut-off, and `syncSshCommand`. */
async function networkGit(
  baseDir: string,
  git: SimpleGit,
  idleMs: number,
): Promise<SimpleGit> {
  const options = { baseDir, timeout: { block: idleMs } };
  const ssh = await syncSshCommand(git);
  /*
   * The person's own `GIT_SSH_COMMAND` (the Pi's container sets one) reaches
   * git through `contentGit`'s `INHERITED_GIT_ENV`; simple-git 4 would strip
   * it from a plain `simpleGit()`.
   */
  if (!ssh) return contentGit(options);
  /*
   * The one variable added here, which `gitWithEnv` allows by name:
   * simple-git refuses `GIT_SSH_COMMAND` (and `-c core.sshCommand`, the only
   * other way to hand git ssh options) unless asked. The value is the
   * constant above.
   */
  return gitWithEnv(options, { GIT_SSH_COMMAND: ssh });
}
const MIRROR_DIRTY =
  /unstaged changes|uncommitted|working (directory|tree) .*(dirty|changes)|would be overwritten/i;
const NON_FAST_FORWARD = /non-fast-forward|fetch first|\[rejected\]/i;

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

function firstLine(text: string): string {
  return (
    text
      .split("\n")
      .map((line) => line.trim())
      .find(Boolean) ?? ""
  );
}

async function count(git: SimpleGit, range: string): Promise<number> {
  const raw = String(await git.raw(["rev-list", "--count", range])).trim();
  const value = Number(raw);
  return Number.isFinite(value) ? value : 0;
}

/** The mirror's `git status --porcelain`, over ssh; `null` when not configured. */
async function mirrorDirtyFiles(
  mirror: SyncMirrorTarget | undefined,
): Promise<string[] | null> {
  if (!mirror?.sshHost || !mirror.dir) return null;
  if (!HOST_PATTERN.test(mirror.sshHost) || !DIR_PATTERN.test(mirror.dir)) {
    throw new ValidationError("Invalid mirror ssh host or directory.", [
      { path: "mirror", message: "Unsafe ssh host or directory" },
    ]);
  }
  const { stdout } = await run(
    "ssh",
    [
      "-o",
      "BatchMode=yes",
      "-o",
      "ConnectTimeout=10",
      mirror.sshHost,
      `git -C ${mirror.dir} status --porcelain`,
    ],
    { timeout: 30_000 },
  );
  return stdout
    .split("\n")
    .map((line) => line.trimEnd())
    .filter(Boolean);
}

export async function gitSync(
  ctx: CurationContext,
  {
    remote,
    mirror,
    lockTimeoutMs,
    networkIdleMs = SYNC_NETWORK_IDLE_MS,
    job,
  }: GitSyncOptions = {},
): Promise<SyncResult> {
  if (isMirror()) {
    throw new ForbiddenError(mirrorRefusal("syncing"));
  }
  if (!(await directoryIsGitRepo(ctx.contentDirectory))) {
    throw new NotARepoError(ctx.contentDirectory);
  }
  const git = contentGit({ baseDir: ctx.contentDirectory });
  const status = await git.status();
  const branch = status.current;
  if (!branch || status.detached) {
    throw new ValidationError("Sync needs a branch checked out.", [
      { path: "branch", message: "Detached HEAD" },
    ]);
  }
  const target = remote ?? status.tracking?.split("/")[0];
  if (!target) {
    throw new ValidationError(
      "No mirror to sync with: pass `remote`, or set an upstream.",
      [{ path: "remote", message: "No remote" }],
    );
  }
  if (!REMOTE_PATTERN.test(target)) {
    throw new ValidationError(`Invalid remote "${target}".`, [
      { path: "remote", message: "Invalid remote name" },
    ]);
  }
  const remotes = (await git.getRemotes()).map((entry) => entry.name);
  if (!remotes.includes(target)) {
    throw new ValidationError(`No remote named "${target}".`, [
      { path: "remote", message: "Unknown remote" },
    ]);
  }
  const remoteBranch = `${target}/${branch}`;

  const steps: SyncStep[] = [];
  let pulled = 0;
  let pushed = 0;
  /* 39d: a conflict's record links the job that hit it. */
  const jobId = jobContext(job).jobId;

  async function finish(
    outcome: SyncOutcome,
    message?: string,
  ): Promise<SyncResult> {
    const head = String(await git.revparse(["HEAD"])).trim();
    const state = await recordSyncAttempt(ctx.contentDirectory, {
      remote: target as string,
      outcome,
      message,
      pulled,
      pushed,
      ...(jobId ? { job: jobId } : {}),
    });
    return {
      remote: target as string,
      branch: branch as string,
      outcome,
      ...(message ? { message } : {}),
      pulled,
      pushed,
      steps,
      head,
      state,
    };
  }

  /* 1. preflight ---------------------------------------------------------- */
  if (await mergeInProgress(ctx.contentDirectory)) {
    steps.push({
      step: "preflight",
      status: "failed",
      detail: "merge in progress",
    });
    return finish(
      "blocked",
      "A merge is in progress here. Finish or abort it on the Git page, then sync.",
    );
  }
  let mirrorDirty: string[] | null = null;
  try {
    mirrorDirty = await mirrorDirtyFiles(mirror);
  } catch (error) {
    if (error instanceof CurationError) throw error;
    steps.push({
      step: "preflight",
      status: "failed",
      detail: firstLine(messageOf(error)),
    });
    return finish(
      "unreachable",
      `Could not reach ${mirror?.sshHost} over ssh: ${firstLine(messageOf(error))}`,
    );
  }
  steps.push({
    step: "preflight",
    status: "ok",
    ...(mirrorDirty === null ? { detail: "mirror tree not checked" } : {}),
  });

  /* 2. fetch -------------------------------------------------------------- */
  const network = await networkGit(ctx.contentDirectory, git, networkIdleMs);
  try {
    await network.raw(["fetch", "--prune", target]);
    steps.push({ step: "fetch", status: "ok" });
  } catch (error) {
    const line = firstLine(messageOf(error));
    steps.push({ step: "fetch", status: "failed", detail: line });
    return finish(
      UNREACHABLE.test(messageOf(error)) ? "unreachable" : "error",
      `Fetching ${target} failed: ${line}`,
    );
  }

  /* 3. merge -------------------------------------------------------------- */
  const behind = await count(git, `HEAD..${remoteBranch}`).catch(() => 0);
  if (behind > 0) {
    try {
      /* Fetched above: one locked wait, no second fetch (`fetched`). */
      const result = await gitPull(ctx, {
        remote: target,
        lockTimeoutMs: lockTimeoutMs ?? SYNC_LOCK_TIMEOUT_MS,
        fetched: true,
        ...(job ? { job } : {}),
      });
      pulled = result.newCommits;
      steps.push({
        step: "merge",
        status: "ok",
        detail: `${result.fastForward ? "fast-forwarded" : "merged"} ${result.newCommits}`,
      });
    } catch (error) {
      steps.push({
        step: "merge",
        status: "failed",
        detail: firstLine(messageOf(error)),
      });
      if (error instanceof GitConflictError) {
        return finish("conflict", error.message);
      }
      if (error instanceof DirtyTreeError) {
        return finish(
          "blocked",
          `Uncommitted changes here stop the merge: ${error.message}`,
        );
      }
      /*
       * A write held the lock past the sync's wait (34d): nothing was merged
       * and nothing is wrong, so `busy`, not a failure (no tally, no desktop
       * notification). The workstation's runner schedules a retry.
       */
      if (isBusyError(error)) {
        return finish(
          "busy",
          `Nothing was merged: ${messageOf(error)} The next sync tries again.`,
        );
      }
      throw error;
    }
  } else {
    steps.push({ step: "merge", status: "skipped" });
  }

  /* 4. media -------------------------------------------------------------- */
  const media = await syncMedia(ctx.contentDirectory, target);
  steps.push({
    step: "media",
    status: media.status,
    ...(media.detail ? { detail: media.detail } : {}),
  });
  const mediaMoved = (media.received ?? 0) + (media.sent ?? 0);

  /* 5. push --------------------------------------------------------------- */
  /*
   * The push names `branch`, read before the network steps: if a checkout
   * moved HEAD meanwhile (34d), refuse rather than send a branch this sync
   * did not merge into.
   */
  const current = (await git.status()).current;
  if (current !== branch) {
    steps.push({
      step: "push",
      status: "skipped",
      detail: `branch changed to ${current ?? "a detached HEAD"}`,
    });
    return finish(
      "error",
      `The branch changed from ${branch} to ${current ?? "a detached HEAD"} during the sync, so nothing was pushed. Sync again.`,
    );
  }
  const ahead = await count(git, `${remoteBranch}..HEAD`).catch(() => 0);
  if (ahead === 0) {
    steps.push({ step: "push", status: "skipped" });
  } else if (mirrorDirty && mirrorDirty.length > 0) {
    steps.push({
      step: "push",
      status: "skipped",
      detail: "mirror tree dirty",
    });
    return finish(
      "mirror_dirty",
      `${mirror?.sshHost} has uncommitted changes (${mirrorDirty.slice(0, 3).join("; ")}${mirrorDirty.length > 3 ? "; …" : ""}), so ${ahead} commit${ahead === 1 ? "" : "s"} could not be sent. Commit or discard them there.`,
    );
  } else {
    try {
      await network.raw(["push", target, `${branch}:${branch}`]);
      pushed = ahead;
      steps.push({ step: "push", status: "ok", detail: `${ahead}` });
    } catch (error) {
      const text = messageOf(error);
      steps.push({ step: "push", status: "failed", detail: firstLine(text) });
      if (MIRROR_DIRTY.test(text)) {
        return finish(
          "mirror_dirty",
          `${target} refused the push: its working tree has uncommitted changes.`,
        );
      }
      if (NON_FAST_FORWARD.test(text)) {
        return finish(
          "raced",
          `${target} committed while syncing; the next sync brings it in.`,
        );
      }
      return finish(
        UNREACHABLE.test(text) ? "unreachable" : "error",
        `Pushing to ${target} failed: ${firstLine(text)}`,
      );
    }
  }

  if (media.status === "failed") {
    return finish(
      "error",
      `Commits synced, but copying media with ${target} failed: ${media.detail}`,
    );
  }
  return finish(
    pulled > 0 || pushed > 0 || mediaMoved > 0 ? "synced" : "nothing",
  );
}
