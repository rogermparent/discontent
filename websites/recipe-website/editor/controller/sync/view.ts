/**
 * Everything Sync & upkeep (48d) shows beyond `getSyncStatus`: the other
 * side, what moved and which way, the sentence, and the sync records —
 * read once per render, from the repository and its `.git` records only.
 */
import {
  readSyncState,
  type SyncStateFile,
} from "@discontent/cms/git/syncState";
import {
  getEditorRole,
  getWorkstationName,
  type EditorRole,
} from "recipe-website-common/config/role";
import { contentGit } from "@discontent/cms/git/client";
import { readSettings } from "../../src/settings";
import type { CommitSummary, SyncStatus } from "../curation/git";
import { readPingState, type PingState } from "../instance/pinger";
import { readStanding } from "../instance/standing";
import { getInstance } from "../instance/start";
import { directionOf, type Direction } from "./moved";
import {
  peerOf,
  readMachineFacts,
  type MachineFacts,
  type Peer,
} from "./machines";
import { syncSentence, type SyncSentence } from "./sentence";

export interface SyncView {
  role: EditorRole;
  peer?: Peer;
  mirrors: string[];
  facts: MachineFacts;
  sentence: SyncSentence;
  /** Where each listed commit was made and went, by hash. */
  directions: Record<string, Direction>;
  syncState: SyncStateFile;
  ping: PingState | null;
  /** The other editor is asked again at this time (epoch ms). */
  nextTry?: number;
  /** The same for each of a workstation's mirrors. */
  nextTries: Record<string, number | undefined>;
  workstationConflictSince?: string;
  /** When this was read (epoch ms): "Today" in the history is this day. */
  now: number;
}

/** When the running editor asks again, if it is waiting to. */
function nextTryOf(remote?: string): number | undefined {
  return getInstance()?.nextTry(remote);
}

async function peerFor(
  status: Pick<SyncStatus, "branch" | "upstream"> & {
    remotes: { name: string }[];
  },
  role: EditorRole,
) {
  const mirrors =
    role === "mirror" ? [] : ((await readSettings()).mirrors ?? []);
  const peer = peerOf({
    role,
    branch: status.branch,
    upstream: status.upstream,
    mirrors,
    remotes: status.remotes.map((remote) => remote.name),
    workstationName: getWorkstationName(),
  });
  return { peer, mirrors };
}

function directionsOf(
  commits: CommitSummary[],
  peer: Peer | undefined,
  facts: MachineFacts,
): Record<string, Direction> {
  const directions: Record<string, Direction> = {};
  for (const commit of commits) {
    const direction = directionOf({
      hasPeer: Boolean(peer && facts.peerRefKnown),
      unsent: facts.unsent.has(commit.hash),
      localEmail: facts.localEmail,
      committerEmail: facts.committers.get(commit.hash),
    });
    if (direction) directions[commit.hash] = direction;
  }
  return directions;
}

export async function readSyncView(
  contentDirectory: string,
  status: SyncStatus,
): Promise<SyncView> {
  const role = getEditorRole();
  const { peer, mirrors } = await peerFor(status, role);
  const [facts, syncState, ping, standing] = await Promise.all([
    readMachineFacts(
      contentDirectory,
      peer,
      status.log.map((commit) => commit.hash),
    ),
    role === "mirror"
      ? Promise.resolve({} as SyncStateFile)
      : readSyncState(contentDirectory),
    role === "mirror" ? readPingState(contentDirectory) : Promise.resolve(null),
    role === "mirror" ? readStanding(contentDirectory) : Promise.resolve(null),
  ]);
  /* The peer's own counts when its ref is here; else the upstream's. */
  const counted = facts.peerRefKnown
    ? { ahead: facts.ahead, behind: facts.behind }
    : { ahead: status.ahead, behind: status.behind };
  const nextTries = Object.fromEntries(
    mirrors.map((name) => [name, nextTryOf(name)]),
  );
  const nextTry =
    role === "mirror" ? nextTryOf() : nextTries[peer?.remote ?? ""];
  const sentence = syncSentence({
    role,
    peer: peer?.name,
    ...(role === "mirror" && ping && !ping.ok
      ? { unheard: ping.status === undefined ? "unreachable" : "refused" }
      : {}),
    detached: status.detached,
    dirty: status.dirty,
    dirtyCount: status.dirtyCount,
    merge: {
      inProgress: status.merge.inProgress,
      unresolved: status.merge.conflicted.length,
    },
    upstream: status.upstream,
    hasRemote: status.remotes.length > 0,
    linked: !peer || facts.peerRefKnown,
    ...counted,
    indexStale: status.indexStale && !status.indexVersionStale,
    indexVersionStale: status.indexVersionStale,
    mirrors: mirrors
      .map((name) => syncState[name])
      .filter((entry) => entry !== undefined)
      .map((entry) => ({
        name: entry.remote,
        outcome: entry.outcome,
        consecutiveFailures: entry.consecutiveFailures,
        conflictSince: entry.conflictSince,
        message: entry.message,
      })),
    workstationConflictSince: standing?.conflict?.since,
  });
  return {
    role,
    peer,
    mirrors,
    facts,
    sentence,
    directions: directionsOf(status.log, peer, facts),
    syncState,
    ping,
    nextTry,
    nextTries,
    workstationConflictSince: standing?.conflict?.since,
    now: Date.now(),
  };
}

/**
 * The directions of a later page of the history ("Load more"): the other
 * side from the branch, its upstream and the remotes alone — no full status.
 */
export async function readDirections(
  contentDirectory: string,
  commits: CommitSummary[],
): Promise<Record<string, Direction>> {
  const git = contentGit({ baseDir: contentDirectory });
  const [state, remotes] = await Promise.all([git.status(), git.getRemotes()]);
  const { peer } = await peerFor(
    {
      branch: state.current ?? undefined,
      upstream: state.tracking ?? undefined,
      remotes: remotes.map((remote) => ({ name: remote.name })),
    },
    getEditorRole(),
  );
  const facts = await readMachineFacts(
    contentDirectory,
    peer,
    commits.map((commit) => commit.hash),
  );
  return directionsOf(commits, peer, facts);
}
