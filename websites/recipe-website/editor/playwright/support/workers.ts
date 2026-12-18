import { resolve } from "node:path";

/*
 * 66t2: one editor server, and one set of state, per Playwright worker.
 *
 * With `PLAYWRIGHT_WORKERS=n` the config starts n servers (`webServer` is a
 * list), on ports `PLAYWRIGHT_PORT` (3019) to 3019 + n − 1. Worker k — its
 * `testInfo.parallelIndex`, `TEST_PARALLEL_INDEX` in its process — talks to
 * server k only, and each pair owns its directories: the content, settings
 * (the session store and users' sign-ins with them), the job store and its
 * queue, and the git remotes and clones a spec makes. Nothing a spec writes
 * is seen by another worker's spec, so files run side by side as they ran
 * one after another.
 *
 * Slot 0 keeps the names a single worker always used (`test-content`, …),
 * so one worker is exactly the suite as before. Slot k ≥ 1 is
 * `test-workers/<k>/…`.
 *
 * The parallel index, not the worker index: a worker that restarts after a
 * failed test gets a new worker index but keeps its parallel index, so it
 * finds its own server and directories again.
 */

export const BASE_PORT = Number(process.env.PLAYWRIGHT_PORT) || 3019;
export const EDITOR_DIR = resolve(__dirname, "..", "..");

export type WorkerDir = "content" | "settings" | "jobs" | "remotes" | "clones";

/** This process's slot: its parallel index in a worker, 0 in the runner. */
export function workerSlot(): number {
  return Number(process.env.TEST_PARALLEL_INDEX) || 0;
}

export function workerPort(slot = workerSlot()): number {
  return BASE_PORT + slot;
}

/** A slot's directory, relative to the editor (the servers' cwd). */
export function workerDirName(kind: WorkerDir, slot = workerSlot()): string {
  return slot === 0 ? `test-${kind}` : `test-workers/${slot}/${kind}`;
}

export function workerDir(kind: WorkerDir, slot = workerSlot()): string {
  return resolve(EDITOR_DIR, workerDirName(kind, slot));
}

/**
 * The fixture pages and yt-dlp answers name their images on
 * `localhost:3019`, the first server. Another slot's server reads them as
 * its own (`resetData` and the yt-dlp mimic rewrite the port), or its
 * import would fetch them from server 0, whose content is another spec's.
 */
export const FIXTURE_ORIGIN_PORT = 3019;
