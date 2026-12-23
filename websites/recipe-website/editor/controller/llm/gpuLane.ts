/**
 * The transcription lane (61a's Da2 rule 1, moved here in 63e): is a
 * process that owns the GPU on this machine? Read in code from `/proc`,
 * never starting, stopping or signalling anything (61-D2).
 *
 * Its own module so both Auto's look (`gpuBusy`, `aiModels.ts`) and the
 * GPU line's refusal before and during a local call (`client.ts`) read the
 * same answer — `aiModels.ts` imports the client, so the client could not
 * import it from there.
 *
 * **What counts (63e review).** The lane is not one process: a long-lived
 * driver (its script's name holds `parakeet`, its comm is `node`) spawns
 * `parakeet-cli` once per chunk, so the comm `parakeet-cli` alone reads the gaps between
 * chunks as idle. The default signature is therefore the command line:
 * any process whose `/proc/<pid>/cmdline` names `parakeet`
 * (`DEFAULT_LANE_CMDLINE`) — or whose comm is `parakeet-cli`.
 * `RECIPE_GPU_BUSY_PROCESSES` (comma-separated names) replaces it: each
 * name matches a comm (the kernel keeps 15 characters) or a command-line
 * word's basename.
 *
 * A stopped (paused) lane is `stopped`, not `running`: a new call may
 * start, as since 61a — but it still holds its VRAM, so a model of ours is
 * not left loaded beside it (`laneHolds`).
 */
import { readFile, readdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

/**
 * The comm that means the transcription lane: `parakeet-cli`, what
 * `drive.sh gpu` looks for. `RECIPE_GPU_BUSY_PROCESSES` replaces it.
 */
export const DEFAULT_GPU_BUSY_PROCESSES = ["parakeet-cli"];

export const GPU_BUSY_PROCESSES_ENV = "RECIPE_GPU_BUSY_PROCESSES";

/** The default lane signature: a command line naming this (any case). */
export const DEFAULT_LANE_CMDLINE = "parakeet";

/** The kernel keeps a process's comm to 15 characters. */
export const COMM_MAX_CHARS = 15;

/**
 * Where the running processes are read: Linux's `/proc` — or
 * `RECIPE_PROC_DIR` (the tests point it at a temp dir, as `RECIPE_DRM_DIR`
 * is for the VRAM counters, so no test reads this machine's processes).
 */
export const PROC_DIR = "/proc";

/** A process gone while we looked, or a `/proc` that is not there (a test, another OS). */
function gone(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  return code === "ENOENT" || code === "ESRCH";
}

/** Linux: every process's `comm` from `/proc/<pid>/stat`, but stopped and zombie ones. */
export async function runningProcessNames(
  dir: string = process.env.RECIPE_PROC_DIR || PROC_DIR,
): Promise<string[]> {
  let pids: string[];
  try {
    pids = (await readdir(/*turbopackIgnore: true*/ dir)).filter((name) =>
      /^\d+$/.test(name),
    );
  } catch {
    return [];
  }
  const names: string[] = [];
  await Promise.all(
    pids.map(async (pid) => {
      const stat = await readStat(dir, pid).catch(() => undefined);
      if (stat && stat.state === "running") names.push(stat.comm);
    }),
  );
  return names;
}

/** `/proc/<pid>/stat`'s comm and whether it runs, is stopped, or is a zombie. */
async function readStat(
  dir: string,
  pid: string,
): Promise<
  { comm: string; state: "running" | "stopped" | "zombie" } | undefined
> {
  const stat = await readFile(
    /*turbopackIgnore: true*/ path.join(dir, pid, "stat"),
    "utf8",
  );
  const open = stat.indexOf("(");
  const close = stat.lastIndexOf(")");
  if (open < 0 || close < open) return undefined;
  const letter = stat.slice(close + 2, close + 3);
  return {
    comm: stat.slice(open + 1, close),
    /* Stopped (paused) or traced: not computing now. A zombie holds nothing. */
    state:
      letter === "T" || letter === "t"
        ? "stopped"
        : letter === "Z"
          ? "zombie"
          : "running",
  };
}

/** The transcription lane's process names, from the environment. */
export function gpuBusyProcesses(
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  const raw = env[GPU_BUSY_PROCESSES_ENV]?.trim();
  if (!raw) return DEFAULT_GPU_BUSY_PROCESSES;
  return raw
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);
}

/** Whether a comm is the watched `name` (the kernel cut it at 15 characters). */
function sameComm(comm: string, name: string): boolean {
  return comm === name || comm === name.slice(0, COMM_MAX_CHARS);
}

/**
 * The watched name that is running among `processes`' comms, if one is
 * (the probe a test injects). A probe that fails says none. Never throws.
 */
export async function runningLane(
  processes: () => Promise<string[]> = () => runningProcessNames(),
  env: NodeJS.ProcessEnv = process.env,
): Promise<string | undefined> {
  const watched = gpuBusyProcesses(env);
  const running = await processes().catch(() => [] as string[]);
  return watched.find((name) => running.some((comm) => sameComm(comm, name)));
}

/** What `/proc` says of the lane. */
export interface LaneState {
  /** A lane process that is running: what it was matched as. */
  running?: string;
  /** A lane process that is stopped (paused): it computes nothing, and still holds VRAM. */
  stopped?: string;
  /**
   * `/proc` (or a process in it) could not be read for a reason other
   * than "not there": the lane is unknown, not absent.
   */
  unreadable?: boolean;
}

/** The lane process holding VRAM, running or paused. */
export function laneHolds(state: LaneState): string | undefined {
  return state.running ?? state.stopped;
}

/** How a matched command-line word is shown: its basename, capped. */
function shown(word: string): string {
  const base = word.slice(word.lastIndexOf("/") + 1);
  return base.length > 40 ? `${base.slice(0, 39)}…` : base;
}

/** What `comm` and `argv` match of the lane's signature, if anything. */
function laneMatch(
  comm: string,
  argv: () => Promise<string[]>,
  override: string[] | undefined,
): Promise<string | undefined> | string | undefined {
  if (override) {
    const byComm = override.find((name) => sameComm(comm, name));
    if (byComm) return byComm;
    return argv().then((words) =>
      override.find((name) =>
        words.some((word) => word.slice(word.lastIndexOf("/") + 1) === name),
      ),
    );
  }
  const byComm = DEFAULT_GPU_BUSY_PROCESSES.find((name) =>
    sameComm(comm, name),
  );
  if (byComm) return byComm;
  return argv().then((words) => {
    const word = words.find((each) =>
      each.toLowerCase().includes(DEFAULT_LANE_CMDLINE),
    );
    return word ? shown(word) : undefined;
  });
}

/**
 * The lane, from `/proc` (63e review): every process's comm and command
 * line against the signature above. Only "not there" is swallowed — a
 * process gone while we looked (ENOENT, ESRCH), or no `/proc` at all (a
 * test's missing directory, another OS): any other failure is
 * `unreadable`, never "no lane". Never throws.
 */
export async function laneState(
  env: NodeJS.ProcessEnv = process.env,
  dir: string = process.env.RECIPE_PROC_DIR || PROC_DIR,
): Promise<LaneState> {
  const raw = env[GPU_BUSY_PROCESSES_ENV]?.trim();
  const override = raw ? gpuBusyProcesses(env) : undefined;
  let pids: string[];
  try {
    pids = (await readdir(/*turbopackIgnore: true*/ dir)).filter((name) =>
      /^\d+$/.test(name),
    );
  } catch (error) {
    return gone(error) ? {} : { unreadable: true };
  }
  const state: LaneState = {};
  const self = String(process.pid);
  await Promise.all(
    pids.map(async (pid) => {
      if (pid === self) return;
      try {
        const stat = await readStat(dir, pid);
        if (!stat || stat.state === "zombie") return;
        const matched = await laneMatch(
          stat.comm,
          async () =>
            (
              await readFile(
                /*turbopackIgnore: true*/ path.join(dir, pid, "cmdline"),
                "utf8",
              )
            )
              .split("\0")
              .filter(Boolean),
          override,
        );
        if (!matched) return;
        if (stat.state === "stopped") state.stopped ??= matched;
        else state.running ??= matched;
      } catch (error) {
        if (!gone(error)) state.unreadable = true;
      }
    }),
  );
  return state;
}

/** The lane's probes, each injectable: a test's comm list, or a whole reading. */
export interface LaneProbes {
  /** Running processes' comms (61a's probe; tests inject it). */
  processes?(): Promise<string[]>;
  /** The whole reading; default `laneState()` when neither is given. */
  lane?(): Promise<LaneState>;
}

/**
 * The lane as `probes` read it: the `lane` probe (default this machine's
 * `/proc`, when no probe at all is injected), and an injected `processes`
 * list matched by comm as well. Never throws; a probe that fails says
 * nothing is running.
 */
export async function readLane(
  probes: LaneProbes = {},
  env: NodeJS.ProcessEnv = process.env,
): Promise<LaneState> {
  const state: LaneState = probes.lane
    ? await probes.lane().catch(() => ({}))
    : probes.processes
      ? {}
      : await laneState(env);
  if (!state.running && probes.processes) {
    const name = await runningLane(probes.processes, env);
    if (name) return { ...state, running: name };
  }
  return state;
}

const LOOPBACK = new Set(["127.0.0.1", "localhost", "::1", "0.0.0.0", "::"]);

/**
 * Whether `url` names this machine (63e review): a loopback name, the
 * unspecified address, this host's own name, or one of its interfaces'
 * addresses — only then are its GPU and its processes ours to read.
 */
export function thisMachine(url: string): boolean {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase().replace(/^\[|\]$/g, "");
  } catch {
    return false;
  }
  if (LOOPBACK.has(host) || host.startsWith("127.")) return true;
  try {
    if (host === os.hostname().toLowerCase()) return true;
    return Object.values(os.networkInterfaces()).some((addresses) =>
      (addresses ?? []).some(
        (each) => each.address.toLowerCase().replace(/%.*$/, "") === host,
      ),
    );
  } catch {
    return false;
  }
}
