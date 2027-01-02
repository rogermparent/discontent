/**
 * The editor instance's background work (epic 28): started once per server
 * process from `src/instrumentation.ts`.
 *
 * Every role:
 * - **watches the content repository's refs** (`watchRefs`), and
 * - **reindexes when HEAD moved without the editor** (D12): a push received
 *   from the workstation, a `git commit` in a shell. The
 *   editor's own commits advance the index stamp, so they never trigger it
 *   (the stamp is re-read after a short settle, since it lands just after
 *   HEAD moves);
 * - **has the copies made of each photo a commit brought** (`photos.ts`),
 *   its own commits' too, so pages find them ready;
 * - **refreshes its caches after another process's engine write**
 *   (`refreshAfterForeignWrites`), which leaves the indexes in step and so
 *   asks for no reindex;
 * - **reindexes once at start when the index version moved** (epic 39 D1):
 *   the indexes were built by code whose declared specs differ from this
 *   process's, or by code from before the version stamp;
 * - **retries a failed rebuild** of its own a bounded number of times (40c,
 *   `rebuildRetry.ts`): 1, 5 and 15 minutes after each failure in a row,
 *   until one succeeds, a newer HEAD move asks anyway, or it shuts down.
 *
 * Every rebuild and every sync here runs as a job (epic 39 D2: `reindex`,
 * `git-sync`) in the repository's line (`jobs/repo.ts`), so `/jobs` shows
 * them beside imports.
 *
 * A **workstation** with mirrors in its settings also runs the **sync
 * runner** (D4): at startup, after every HEAD move that was not its own, on
 * a mirror's ping (through `/api/git/sync`) and on "Sync now" — one
 * `gitSync` per mirror, serialised in-process and locked across processes,
 * with a desktop notification when a mirror needs a person (D5) — and,
 * since epic 39 (D5), a POST to `RECIPE_NOTIFY_URL` when set, and a daily
 * reminder while a conflict or a dirty mirror stands (`attention.ts`). After
 * each sync it also tells the mirror's editor when a conflict starts or
 * clears (39 D4, `standing.ts`).
 *
 * A **mirror** with `WORKSTATION_URL`/`WORKSTATION_SYNC_TOKEN` **pings** the
 * workstation after every HEAD move and at startup.
 *
 * Both ask again when a try does not get there, after growing waits and for as
 * long as it takes (`syncRetry.ts`), and as soon as the computer wakes.
 *
 * Off under TEST_MODE (Playwright's server) unless `INSTANCE_EVENTS=on`, and
 * off with `INSTANCE_EVENTS=off` anywhere. The state lives on `globalThis` so
 * a dev server's module reloads never stack a second watcher.
 */
import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import {
  directoryIsGitRepo,
  flushPendingIndex,
} from "@discontent/cms/git/commit";
import { readHead, readIndexFreshness } from "@discontent/cms/git/indexStamp";
import { readSyncState } from "@discontent/cms/git/syncState";
import { contentGit } from "@discontent/cms/git/client";
import { isOwnCommit } from "@discontent/cms/git/ownCommits";
import { watchRefs, type RefWatcher } from "@discontent/cms/git/watchRefs";
import {
  getEditorRole,
  type EditorRole,
} from "recipe-website-common/config/role";
import { readSettings } from "../../src/settings";
import { updateAnnexedWorktree } from "../curation/annex";
import {
  advanceStampPastUnindexed,
  changesOnlyUnindexed,
} from "../curation/unindexed";
import { currentIndexVersion } from "../indexVersion";
import { jobContext, type JobRun } from "../jobs/context";
import { outsideQueue, repoResource } from "../jobs/queue";
import { gitSync, type SyncResult } from "../curation/sync";
import { CurationError } from "../curation/errors";
import { lastReceived, noteWorkstationHolds } from "../sync/waiting";
import { LockBusyError, withRepoLock } from "./lock";
import { mirrorTargets } from "./mirrors";
import { noteAttention, REMINDER_CHECK_MS } from "./attention";
import { queueChangedPhotos } from "./photos";
import { pingWorkstation, workstationConfig, type PingState } from "./pinger";
import { refreshEditor } from "./refresh";
import { pushSiteSettings } from "./siteSettings";
import { pushStanding } from "./standing";
import { type CoalescedTask } from "./coalesce";
import { createRetryingRebuild, type RetryingRebuild } from "./rebuildRetry";
import {
  createSyncRunner,
  onlyAsksAgain,
  type SyncRunner,
  type SyncTrigger,
} from "./runner";
import {
  createSyncRetry,
  watchForWake,
  wakeTimes,
  type SyncRetry,
} from "./syncRetry";

export interface Instance {
  role: EditorRole;
  contentDirectory: string;
  runner?: SyncRunner<SyncResult[]>;
  pinger?: SyncRunner<PingState>;
  watcher?: RefWatcher;
  /** D12's reindex; kicked after every sync in case one was deferred. */
  reindexIfForeign?: CoalescedTask;
  /** 40c: its bounded retry after a failure. */
  rebuildRetry?: RetryingRebuild;
  /** Run `fn` exclusively with every other sync in this process. */
  exclusive<T>(fn: () => Promise<T>): Promise<T>;
  /**
   * A mirror's schedule for asking again (`syncRetry.ts`). Here, not in this
   * module: a page and a route each load a copy of it, and a sync that a ping
   * asked for must wait on the same schedule as the runner's.
   */
  retryFor(remote: string): SyncRetry;
  /** When the other editor is asked again, while that is waited for (epoch ms). */
  nextTry(remote?: string): number | undefined;
  /** 39d, D5: the hourly look for a reminder that is due (workstation). */
  reminderTimer?: ReturnType<typeof setInterval>;
  close(): void;
}

interface InstanceGlobal {
  __discontentInstance?: Instance;
  __discontentInstanceStarting?: Promise<Instance | undefined>;
}

const g = globalThis as InstanceGlobal;

export function getInstance(): Instance | undefined {
  return g.__discontentInstance;
}

function enabled(): boolean {
  const flag = process.env.INSTANCE_EVENTS?.toLowerCase();
  if (flag === "off" || flag === "0" || flag === "false") return false;
  if (process.env.TEST_MODE) return flag === "on" || flag === "1";
  return true;
}

/** A promise chain: `exclusive` callers run one after another. */
function createMutex() {
  let tail: Promise<unknown> = Promise.resolve();
  return function exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const result = tail.then(fn, fn);
    tail = result.catch(() => undefined);
    return result;
  };
}

/** Syncs in progress in this process; D12's reindex waits them out. */
let activeSyncs = 0;

/** The HEAD every mirror a run synced was left with, if it is one. */
function sharedHead(results: SyncResult[]): string | null {
  const heads = new Set(results.map((result) => result.head));
  return heads.size === 1 ? [...heads][0] : null;
}

/**
 * Whether, and how soon, a sync that ended this way is tried again. `thrown`:
 * it ended on an error the sync itself does not know.
 */
function askAgainAfter(
  retry: SyncRetry,
  outcome: SyncResult["outcome"] | "thrown",
): void {
  switch (outcome) {
    case "nothing":
    case "synced":
      return retry.arrived();
    case "conflict":
      return retry.never();
    case "mirror_dirty":
    case "blocked":
      return retry.slowly();
    default:
      return retry.again();
  }
}

/**
 * How long a stale stamp must stay stale before D12 calls it foreign. The
 * editor's own commit moves HEAD first and advances the stamp just after
 * (`advanceIndexedHead`); on the Pi that gap can outlast the watcher's
 * debounce, and the editor rebuilt its indexes after its own writes.
 */
export const FOREIGN_SETTLE_MS = 2000;

/**
 * D12: rebuild the indexes if HEAD moved without the editor. A stale stamp is
 * re-read after `settleMs`, so a commit the editor is still finishing is not
 * mistaken for a foreign one. Answers whether it rebuilt.
 *
 * Epic 39 D1: also when the indexes were built by other code — the index
 * version (`currentIndexVersion`) differs from the one the last full rebuild
 * wrote, or none was written (the first start after 39b). That is what the
 * check at start catches after a deploy or `pnpm workstation update` that
 * moved a spec: one rebuild, as a `reindex` job (D2) in the repository's
 * line, and the version is written with the HEAD stamp. Both stale at once
 * is still one rebuild.
 */
export async function reindexWhenForeign(
  contentDirectory: string,
  { settleMs = FOREIGN_SETTLE_MS }: { settleMs?: number } = {},
): Promise<boolean> {
  const version = currentIndexVersion();
  let freshness = await readIndexFreshness(contentDirectory, { version });
  if (!freshness.stale && !freshness.versionStale) return false;
  if (freshness.stale) {
    await new Promise((resolve) => setTimeout(resolve, settleMs));
    freshness = await readIndexFreshness(contentDirectory, { version });
    if (!freshness.stale && !freshness.versionStale) return false;
  }
  /*
   * Commits that touch only the shopping list or the inventory (another
   * device's ticks, synced in) change nothing an index or a page cache holds
   * (35c review): move the stamp, skip the rebuild and the refresh. Not when
   * the code that built the indexes changed: then everything rebuilds.
   */
  if (
    !freshness.versionStale &&
    (await advanceStampPastUnindexed(contentDirectory))
  ) {
    console.info(
      "[instance] HEAD moved outside the editor only in files no index reads; no reindex",
    );
    return false;
  }
  const reason = freshness.versionStale
    ? freshness.indexedVersion
      ? `index version changed (${freshness.indexedVersion} → ${version})`
      : "no index version recorded yet"
    : "HEAD moved outside the editor";
  console.info(`[instance] ${reason}; reindexing`);
  const { runSpec } = await import("../jobs/kinds");
  /*
   * The job re-reads freshness once it has the line (39b review, L3): a
   * deploy's `POST /api/reindex` or a sync's merge just ahead of it may
   * have rebuilt already, and then it records "already fresh" and stops.
   * A failure is the job's (`failed` on `/jobs`) and is not retried here:
   * the instance's task retries it a bounded number of times (40c,
   * `rebuildRetry.ts`), the next HEAD move asks again, and until then the
   * stale-index banner says so.
   */
  const result = await runSpec({
    kind: "reindex",
    contentDirectory,
    trigger: "instance",
    reason,
    onlyChanged: true,
  });
  if (result.skipped) return false;
  await refreshEditor();
  return true;
}

/**
 * Refresh the caches when HEAD moved by a write another process made with the
 * engine: the CLI's or an MCP server's. Such a write keeps the indexes and
 * their stamp in step, so `reindexWhenForeign` has nothing to do, but this
 * process's cached records and pages still say what they said before it.
 * `RECIPE_EDITOR_URL` has the writer tell the editor precisely and at once;
 * this is for a writer that wasn't told where the editor is. Answers whether
 * it refreshed. Nothing to do when every commit is this process's own, or
 * they touch only what no cache holds.
 */
export async function refreshAfterForeignWrites(
  contentDirectory: string,
  head: string,
  previous: string | null,
  refresh: () => Promise<void> = refreshEditor,
): Promise<boolean> {
  const commits = previous
    ? await contentGit({ baseDir: contentDirectory })
        .raw(["rev-list", "--max-count=500", `${previous}..${head}`])
        .then((out) => String(out).split("\n").filter(Boolean))
        .catch(() => [head])
    : [head];
  if (commits.every(isOwnCommit)) return false;
  if (await changesOnlyUnindexed(contentDirectory, previous, head)) {
    return false;
  }
  await refresh();
  return true;
}

/**
 * Sync one mirror on the workstation, the way every trigger does — as a
 * `git-sync` job (39b, epic 39 D2): in the repository's line, then inside
 * the process mutex and the sync lock, with the ssh preflight read off the
 * remote's URL. Used by the runner, `/api/git/sync` and Sync now. Answers
 * the sync's result with the job's id as `job` (a sync that merged nothing
 * in and needs no look leaves no record — `syncWorthRecording`; the id is
 * then a job that no longer exists, answered 404 / `not_found`).
 */
export async function syncMirror(
  contentDirectory: string,
  remote: string | undefined,
  triggers: readonly SyncTrigger[] = ["manual"],
): Promise<SyncResult & { job: string }> {
  const { runSpec } = await import("../jobs/kinds");
  return runSpec({
    kind: "git-sync",
    contentDirectory,
    ...(remote ? { remote } : {}),
    triggers: [...triggers],
  });
}

/* --- the git-sync job's work ------------------------------------------- */

/** Syncs outside a running instance (TEST_MODE), one at a time. */
const fallbackExclusive = createMutex();

/** The instance's mutex when it runs this repository, else the fallback. */
function exclusiveFor(contentDirectory: string): Instance["exclusive"] {
  const instance = getInstance();
  return instance && sameDirectory(instance.contentDirectory, contentDirectory)
    ? instance.exclusive
    : fallbackExclusive;
}

function sameDirectory(a: string, b: string): boolean {
  return repoResource(a) === repoResource(b);
}

/**
 * A sync that lost the sync lock to another process's (39b review, L1):
 * `busy`, with one skipped `preflight` step naming the holder. Nothing was
 * fetched or written, and the sync state file is left to the winner, which
 * records its own attempt; `state` is the remote's record as it stands, with
 * this attempt's outcome. Not worth a row on `/jobs` (`syncWorthRecording`).
 */
async function lockRaceResult(
  contentDirectory: string,
  remote: string | undefined,
  error: LockBusyError,
): Promise<SyncResult> {
  const git = contentGit({ baseDir: contentDirectory });
  const status = await git.status().catch(() => null);
  const name = remote ?? status?.tracking?.split("/")[0] ?? "";
  const previous = name
    ? (await readSyncState(contentDirectory))[name]
    : undefined;
  const message = `${error.message} This sync did nothing; that one records its own.`;
  return {
    remote: name,
    branch: status?.current ?? "",
    outcome: "busy",
    message,
    pulled: 0,
    pushed: 0,
    steps: [{ step: "preflight", status: "skipped", detail: error.message }],
    head: (await readHead(contentDirectory)) ?? "",
    state: {
      ...previous,
      remote: name,
      lastAttempt: new Date().toISOString(),
      outcome: "busy",
      message,
      consecutiveFailures: previous?.consecutiveFailures ?? 0,
    },
  };
}

/**
 * One sync, as the `git-sync` job runs it (`jobs/kinds.ts`), already in the
 * repository's line: the sync's steps go into the job's log as they ended
 * (`sync.<step>`), and the merge's rebuild as `reindex.<type>` steps.
 */
export async function runMirrorSync(
  contentDirectory: string,
  remote: string | undefined,
  job: JobRun = {},
  triggers: readonly string[] = [],
): Promise<SyncResult> {
  const { log } = jobContext(job);
  const settings = await readSettings();
  const targets = await mirrorTargets(
    contentDirectory,
    remote ? [remote] : (settings.mirrors ?? []),
  );
  const target = remote
    ? targets.find((candidate) => candidate.remote === remote)
    : targets[0];
  /* Only a running instance asks again, and only its own mirrors: not a
   * script's sync, nor one with a remote that is no mirror. */
  const own = getInstance();
  const retry =
    own?.runner &&
    target &&
    sameDirectory(own.contentDirectory, contentDirectory) &&
    (settings.mirrors ?? []).includes(target.remote)
      ? own.retryFor(target.remote)
      : undefined;
  return exclusiveFor(contentDirectory)(async () => {
    activeSyncs += 1;
    let ended: SyncResult["outcome"] | "thrown" | undefined = "thrown";
    try {
      const result = await log.step(
        "sync",
        { remote: remote ?? target?.remote },
        async (step) => {
          const synced = await withRepoLock(contentDirectory, () =>
            gitSync(
              { contentDirectory, onBulkChange: () => void refreshEditor() },
              {
                ...(remote
                  ? { remote }
                  : target
                    ? { remote: target.remote }
                    : {}),
                ...(target?.sshHost
                  ? { mirror: { sshHost: target.sshHost, dir: target.dir } }
                  : {}),
                job,
                again: onlyAsksAgain(triggers),
              },
            ),
          ).catch((error: unknown) => {
            /* L1: another process's sync holds the lock — `busy`, not a failure. */
            if (!(error instanceof LockBusyError)) {
              /* Set up wrongly (no branch, no such remote): a person's. */
              if (error instanceof CurationError) ended = undefined;
              throw error;
            }
            return lockRaceResult(
              contentDirectory,
              remote ?? target?.remote,
              error,
            );
          });
          for (const entry of synced.steps) {
            (entry.status === "failed" ? log.warn : log.info)(
              `sync.${entry.step}`,
              entry.detail,
              { status: entry.status },
            );
          }
          ended = synced.outcome;
          step.set({
            outcome: synced.outcome,
            pulled: synced.pulled,
            pushed: synced.pushed,
          });
          return synced;
        },
      );
      /* D7: a mirror that is in step gets the site settings too. */
      if (
        target &&
        (result.outcome === "nothing" || result.outcome === "synced")
      ) {
        const sent = await pushSiteSettings(contentDirectory, target);
        /* A failure is logged when it changes, not on every sync: a mirror
         * on an older image answered 404 to each one until redeployed. */
        if (
          sent.status === "sent" ||
          (sent.status === "failed" && !sent.repeated)
        ) {
          console.info(
            `[sync] ${target.remote} site settings: ${sent.status}` +
              (sent.status === "failed" ? ` — ${sent.error}` : ""),
          );
        }
      }
      /*
       * 39d, D4: the mirror's editor hears when a conflict starts or clears,
       * whichever trigger found it — a ping's answer says it too, but the
       * workstation's own syncs answer no one. Logged like the settings.
       */
      const record = result.remote || target?.remote;
      /*
       * Not after `unreachable` (39d review): the mirror's editor is down
       * too, most likely, and each sync would wait out the send. The
       * mirror's startup ping asks anyway, and the next reachable sync sends.
       */
      if (record && result.outcome !== "unreachable") {
        const told = await pushStanding(
          contentDirectory,
          target?.remote === record ? target : { remote: record },
        );
        if (
          told.status === "sent" ||
          (told.status === "failed" && !told.repeated)
        ) {
          console.info(
            `[sync] ${record} told of the standing state: ${told.status}` +
              (told.status === "failed" ? ` — ${told.error}` : ""),
          );
        }
      }
      /*
       * 39d, D5: a person hears of a new state (or a reminder that is due)
       * only from a running instance — never from a test server's or a
       * script's sync, which would pop notifications on the desk.
       */
      const instance = getInstance();
      if (
        record &&
        instance &&
        sameDirectory(instance.contentDirectory, contentDirectory)
      ) {
        await noteAttention(contentDirectory, record);
      }
      return result;
    } finally {
      activeSyncs -= 1;
      if (retry && ended) askAgainAfter(retry, ended);
      /*
       * A HEAD move that arrived mid-sync gets its re-check now — outside
       * this job's hold on the repository's line, which is let go as soon
       * as this returns; the rebuild waits in line like any other.
       */
      outsideQueue(() => void getInstance()?.reindexIfForeign?.kick());
    }
  });
}

export async function startInstance(): Promise<Instance | undefined> {
  if (g.__discontentInstance) return g.__discontentInstance;
  if (g.__discontentInstanceStarting) return g.__discontentInstanceStarting;
  if (!enabled()) return undefined;
  g.__discontentInstanceStarting = start().finally(() => {
    g.__discontentInstanceStarting = undefined;
  });
  return g.__discontentInstanceStarting;
}

async function start(): Promise<Instance | undefined> {
  const contentDirectory = getContentDirectory();
  if (!(await directoryIsGitRepo(contentDirectory))) return undefined;
  /* Taking the lock puts back a save that the last editor died in the middle
   * of (`git/journal.ts`): now, rather than at the next save. */
  await flushPendingIndex(contentDirectory, { lockTimeoutMs: 5_000 }).catch(
    () => false,
  );
  const role = getEditorRole();
  const exclusive = createMutex();

  /* --- D12: reindex when HEAD moved without the editor ------------------ */
  /*
   * Coalesced, never dropped: a HEAD move that lands mid-rebuild (or mid-sync,
   * whose merge rebuilds anyway) is re-checked once the rebuild is done. A
   * failure is retried after 1, 5 and 15 minutes (40c, `rebuildRetry.ts`).
   */
  const rebuildRetry = createRetryingRebuild({
    rebuild: () => reindexWhenForeign(contentDirectory),
    blocked: () => activeSyncs > 0,
  });
  const reindexIfForeign = rebuildRetry.task;

  /*
   * The remotes whose wait is over: a run that waits alone asked for syncs
   * only those, so one mirror out of reach does not have the others synced.
   */
  const retries = new Map<string, SyncRetry>();
  const due = new Set<string>();

  /*
   * --- D4/D5: the workstation's runner ----------------------------------
   * A person is told by `runMirrorSync` itself (39d: `noteAttention`, once
   * per new state, persisted), so a ping's sync and Sync now tell too.
   */
  async function runAll(triggers: SyncTrigger[]): Promise<SyncResult[]> {
    const settings = await readSettings();
    const mirrors = settings.mirrors ?? [];
    /* A mirror taken off the list is asked for no more. */
    for (const [remote, retry] of retries) {
      if (mirrors.includes(remote)) continue;
      retry.dispose();
      retries.delete(remote);
    }
    const waited = [...due];
    due.clear();
    const targets = await mirrorTargets(
      contentDirectory,
      triggers.every((trigger) => trigger === "retry")
        ? mirrors.filter((remote) => waited.includes(remote))
        : mirrors,
    );
    const results: SyncResult[] = [];
    for (const target of targets) {
      try {
        const result = await syncMirror(
          contentDirectory,
          target.remote,
          triggers,
        );
        /* A night with the mirror off is one line, not one a try. */
        if (!result.repeated) {
          console.info(
            `[sync] ${target.remote} (${triggers.join(",")}): ${result.outcome}` +
              (result.message ? ` — ${result.message}` : ""),
          );
        }
        results.push(result);
      } catch (error) {
        if (error instanceof LockBusyError) {
          console.info(`[sync] ${target.remote}: ${error.message}`);
          continue;
        }
        throw error;
      }
    }
    return results;
  }

  let pingRetry: SyncRetry | undefined;
  /*
   * A wake is a start for all either side knows: the other editor may have
   * gone on without this one, and what waited here waited asleep.
   */
  const stopWakeWatch = watchForWake((asleepMs) => {
    console.info(
      `[instance] woke after ${Math.round(asleepMs / 1000)} s; asking the other editor`,
    );
    for (const retry of retries.values()) retry.woke();
    pingRetry?.woke();
    instance.runner?.request("wake");
    instance.pinger?.request("wake");
  }, wakeTimes());

  const instance: Instance = {
    role,
    contentDirectory,
    exclusive,
    reindexIfForeign,
    rebuildRetry,
    retryFor(remote) {
      let retry = retries.get(remote);
      if (!retry) {
        retry = createSyncRetry(() => {
          due.add(remote);
          instance.runner?.request("retry");
        });
        retries.set(remote, retry);
      }
      return retry;
    },
    nextTry: (remote) =>
      (remote === undefined ? pingRetry : retries.get(remote))?.nextAt,
    close() {
      rebuildRetry.dispose();
      for (const retry of retries.values()) retry.dispose();
      pingRetry?.dispose();
      stopWakeWatch();
      if (instance.reminderTimer) clearInterval(instance.reminderTimer);
      instance.watcher?.close();
      instance.runner?.dispose();
      instance.pinger?.dispose();
      g.__discontentInstance = undefined;
    },
  };

  const settings = await readSettings();
  /*
   * Always on a workstation, mirrors or not: the list is read per run, so a
   * mirror added on `/git` is synced without a restart, and a run with none
   * is one settings read.
   */
  if (role === "workstation") {
    instance.runner = createSyncRunner({
      run: runAll,
      headAfterRun: sharedHead,
    });
    /*
     * 39d, D5: a reminder is due a day after the last word about a conflict
     * or a dirty mirror, sync or no sync; the clock is on disk, so a
     * restart neither repeats nor resets it.
     */
    instance.reminderTimer = setInterval(() => {
      /*
       * Inside the instance's mutex (39d review), so it never runs beside
       * this process's sync; its write is one locked step on the sync state
       * (`updateMirrorState`), so another process's sync recording meanwhile
       * keeps its fields. Neither takes the repository's line or the sync
       * lock: nothing here waits on them, so no order to keep.
       */
      void exclusive(async () => {
        for (const remote of (await readSettings()).mirrors ?? []) {
          await noteAttention(contentDirectory, remote);
        }
      }).catch(() => undefined);
    }, REMINDER_CHECK_MS);
    instance.reminderTimer.unref?.();
  }
  if (role === "mirror" && workstationConfig()) {
    const retry = createSyncRetry(() => instance.pinger?.request("retry"));
    pingRetry = retry;
    instance.pinger = createSyncRunner({
      run: async () => {
        const state = await pingWorkstation(contentDirectory);
        /* An answer without an outcome is not one that says it arrived. */
        askAgainAfter(
          retry,
          state.ok
            ? ((state.outcome as SyncResult["outcome"]) ?? "error")
            : "unreachable",
        );
        return state;
      },
      debounceMs: 2000,
    });
  }

  instance.watcher = await watchRefs(contentDirectory, {
    onChange: async (head, previous) => {
      /* Annexed content that arrived with a push (28e) becomes real files
       * before the reindex reads them. */
      await updateAnnexedWorktree(contentDirectory);
      /* What the workstation pushed here, it holds: that waits for nothing. */
      if (role === "mirror") {
        const received = await lastReceived(contentDirectory);
        if (received) await noteWorkstationHolds(contentDirectory, received);
      }
      await queueChangedPhotos(contentDirectory, previous, head);
      /* This move asks by itself: a pending retry would only repeat it. */
      rebuildRetry.headMoved();
      await reindexIfForeign();
      await refreshAfterForeignWrites(contentDirectory, head, previous);
      instance.runner?.headMoved(head);
      instance.pinger?.request("change");
    },
  });

  g.__discontentInstance = instance;
  console.info(
    `[instance] ${role}: watching ${contentDirectory}` +
      (instance.runner
        ? `; syncing ${settings.mirrors?.join(", ") || "no mirrors yet"}`
        : "") +
      (instance.pinger ? `; pinging ${workstationConfig()?.url}` : ""),
  );

  void reindexIfForeign();
  instance.runner?.request("startup");
  instance.pinger?.request("startup");
  return instance;
}
