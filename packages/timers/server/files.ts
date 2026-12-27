import { randomBytes } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

/** What a file holds, or undefined where there is none to read. */
export async function readJson(file: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(/*turbopackIgnore: true*/ file, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      console.warn(`[timers] ${path.basename(file)} can't be read: ${error}`);
    }
    return undefined;
  }
}

/** Written whole or not at all, and for this user's eyes only. */
export async function writePrivateJson(file: string, data: unknown) {
  await mkdir(/*turbopackIgnore: true*/ path.dirname(file), {
    recursive: true,
    mode: 0o700,
  });
  const half = `${file}.${randomBytes(4).toString("hex")}.tmp`;
  try {
    await writeFile(/*turbopackIgnore: true*/ half, JSON.stringify(data), {
      mode: 0o600,
    });
    await rename(/*turbopackIgnore: true*/ half, file);
  } catch (error) {
    await rm(/*turbopackIgnore: true*/ half, { force: true });
    throw error;
  }
}

/** One at a time, in order; one that fails holds up none after it. */
export function inTurn() {
  let last: Promise<unknown> = Promise.resolve();
  return <T>(task: () => Promise<T>): Promise<T> => {
    const run = last.then(task);
    last = run.catch(() => undefined);
    return run;
  };
}
