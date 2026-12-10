/**
 * The transcription lane (61a's Da2 rule 1, moved here in 63e): is a
 * process that owns the GPU running on this machine? Read in code from
 * `/proc`, never starting, stopping or signalling anything (61-D2).
 *
 * Its own module so both Auto's look (`gpuBusy`, `aiModels.ts`) and the
 * GPU line's refusal before a local call (`checkGpuFit`, `client.ts`) read
 * the same answer — `aiModels.ts` imports the client, so the client could
 * not import it from there.
 */
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";

/**
 * The processes whose running means the GPU is the transcription lane's:
 * `RECIPE_GPU_BUSY_PROCESSES` (comma-separated), else `parakeet-cli` —
 * what `drive.sh gpu` looks for. A stopped one (paused) does not count.
 */
export const DEFAULT_GPU_BUSY_PROCESSES = ["parakeet-cli"];

export const GPU_BUSY_PROCESSES_ENV = "RECIPE_GPU_BUSY_PROCESSES";

/**
 * Where the running processes are read: Linux's `/proc` — or
 * `RECIPE_PROC_DIR` (the tests point it at a temp dir, as `RECIPE_DRM_DIR`
 * is for the VRAM counters, so no test reads this machine's processes).
 */
export const PROC_DIR = "/proc";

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
      try {
        const stat = await readFile(
          /*turbopackIgnore: true*/ path.join(dir, pid, "stat"),
          "utf8",
        );
        const open = stat.indexOf("(");
        const close = stat.lastIndexOf(")");
        if (open < 0 || close < open) return;
        const state = stat.slice(close + 2, close + 3);
        /* Stopped (paused), traced or a zombie: not using the GPU now. */
        if (state === "T" || state === "t" || state === "Z") return;
        names.push(stat.slice(open + 1, close));
      } catch {
        /* Gone while we looked. */
      }
    }),
  );
  return names;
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

/**
 * The watched process that is running now, if one is: `processes` is the
 * probe (default this machine's `/proc`). A probe that fails says none
 * (61a's Da2: a failed probe is not busy). Never throws.
 */
export async function runningLane(
  processes: () => Promise<string[]> = () => runningProcessNames(),
  env: NodeJS.ProcessEnv = process.env,
): Promise<string | undefined> {
  const watched = gpuBusyProcesses(env);
  const running = await processes().catch(() => [] as string[]);
  return watched.find((name) => running.includes(name));
}
