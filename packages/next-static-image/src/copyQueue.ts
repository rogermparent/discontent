import { availableParallelism } from "node:os";
import { stat } from "fs-extra";
import sharp from "sharp";
import { queuePossibleImageResize } from "./resizeImage";

/*
 * A photo's copies made behind the pages that show it.
 *
 * Only a server that can also make a copy when a browser asks for it
 * (`getPhotoCopy`) may turn this on, with `makeCopiesBehind`. Everything else,
 * the static export's build above all, has pages wait for every copy.
 */

/** One width of one photo. */
export interface PhotoCopy {
  srcPath: string;
  resultPath: string;
  width: number;
  quality: number;
}

export interface CopiesBehind {
  /** Wraps the making of each copy, as a write into the output directory. */
  run(what: string, make: () => Promise<void>): Promise<void>;
  /**
   * A photo turned out not to be readable, or to be readable again: pages
   * drawn before that show the wrong one of its picture and its fallback.
   */
  onReadableChange?(srcPath: string): void;
}

interface Job extends PhotoCopy {
  /** Someone is looking at the gap: before every copy nobody asked for. */
  urgent: boolean;
  started: boolean;
  /** Settles when the copy is made, or can't be (`error`). Never rejects. */
  done: Promise<{ error?: Error }>;
  settle(result: { error?: Error }): void;
}

interface State {
  behind?: CopiesBehind;
  /** Waiting and running, by `resultPath`: one file is made once at a time. */
  jobs: Map<string, Job>;
  running: number;
  /** Photos `sharp` could not read, by path. */
  unreadable: Map<string, { mtimeMs: number; at: number; error: Error }>;
}

/* On `globalThis`: Next bundles pages, routes and the start hook apart. */
const STATE = Symbol.for("@discontent/next-static-image/copyQueue");
const state = (): State =>
  ((globalThis as unknown as Record<symbol, State | undefined>)[STATE] ??= {
    jobs: new Map(),
    running: 0,
    unreadable: new Map(),
  });

/*
 * `sharp` and the file system share libuv's four threads, so all of them on
 * photos would hold up every page's reads. One is always left; and copies
 * nobody is waiting for take one (two on a big machine), so a sync of many
 * photos leaves a small server usable.
 */
const MOST = 3;
const MOST_UNASKED = availableParallelism() >= 8 ? 2 : 1;

/** How long a photo that could not be read is left alone. */
const TRY_AGAIN_MS = 10 * 60_000;

/** From now on, pages in this process don't wait for copies. */
export function makeCopiesBehind(options: CopiesBehind): void {
  state().behind = options;
}

/** For tests: back to pages that wait. */
export function waitForCopies(): void {
  state().behind = undefined;
}

export const copiesAreBehind = () => state().behind !== undefined;

function next(): Job | undefined {
  const { jobs, running } = state();
  if (running >= MOST) return undefined;
  let pick: Job | undefined;
  for (const job of jobs.values()) {
    if (job.started) continue;
    if (job.urgent) return job;
    /* Narrow first: every photo gets its small copies before any its big. */
    if (!pick || job.width < pick.width) pick = job;
  }
  return running < MOST_UNASKED ? pick : undefined;
}

function pump(): void {
  for (let job = next(); job; job = next()) {
    job.started = true;
    void start(job);
  }
}

async function start(job: Job): Promise<void> {
  const current = state();
  current.running += 1;
  let error: Error | undefined;
  try {
    await make(job);
  } catch (e) {
    error = e instanceof Error ? e : new Error(String(e));
  }
  current.running -= 1;
  current.jobs.delete(job.resultPath);
  job.settle({ error });
  pump();
}

async function make({ srcPath, resultPath, width, quality }: PhotoCopy) {
  const { behind, unreadable } = state();
  const srcMtime = (await stat(srcPath)).mtime;
  const known = unreadable.get(srcPath);
  if (
    known?.mtimeMs === srcMtime.getTime() &&
    Date.now() - known.at < TRY_AGAIN_MS
  ) {
    throw known.error;
  }

  /* Only `sharp`'s own refusals say anything about the photo: a full disk or
     a refused write has a code or never got this far. */
  let refusal: Error | undefined;
  const work = async () => {
    try {
      await queuePossibleImageResize({
        srcPath,
        srcMtime,
        width,
        quality,
        resultPath,
      });
    } catch (e) {
      if (e instanceof Error && !("code" in e)) refusal = e;
      throw e;
    }
  };
  try {
    await (behind ? behind.run(`photo copy ${resultPath}`, work) : work());
  } catch (e) {
    /* Replaced or deleted meanwhile, it was not this photo's fault. */
    const now = refusal && (await stat(srcPath).catch(() => undefined));
    if (refusal && now?.mtime.getTime() === srcMtime.getTime()) {
      noteUnreadable(srcPath, srcMtime, refusal);
    }
    throw e;
  }
  if (known && unreadable.delete(srcPath)) behind?.onReadableChange?.(srcPath);
}

function noteUnreadable(srcPath: string, srcMtime: Date, error: Error) {
  const { behind, unreadable } = state();
  const mtimeMs = srcMtime.getTime();
  const known = unreadable.get(srcPath);
  unreadable.set(srcPath, { mtimeMs, at: Date.now(), error });
  if (known?.mtimeMs === mtimeMs) return;
  console.warn(`No copies of the photo ${srcPath}: ${error.message}`);
  behind?.onReadableChange?.(srcPath);
}

/**
 * Has one copy made: soon, or next when `urgent`. A copy already waiting or
 * being made is joined, and moved up if it has become urgent.
 */
export function queueCopy(
  copy: PhotoCopy,
  { urgent = false }: { urgent?: boolean } = {},
): Promise<{ error?: Error }> {
  const { jobs } = state();
  const waiting = jobs.get(copy.resultPath);
  if (waiting) {
    if (urgent && !waiting.urgent) {
      waiting.urgent = true;
      pump();
    }
    return waiting.done;
  }
  let settle!: Job["settle"];
  const done = new Promise<{ error?: Error }>((resolve) => (settle = resolve));
  jobs.set(copy.resultPath, { ...copy, urgent, started: false, done, settle });
  pump();
  return done;
}

/**
 * Throws, for a page about to name copies that are not made yet, when the
 * photo is known not to be readable or plainly isn't a picture: the page
 * shows its fallback instead of a gap that would never fill. `copy` is what a
 * photo left alone long enough is tried again with.
 */
export async function assertReadable(copy: PhotoCopy, srcMtime: Date) {
  const { srcPath } = copy;
  const known = state().unreadable.get(srcPath);
  if (known?.mtimeMs === srcMtime.getTime()) {
    if (Date.now() - known.at >= TRY_AGAIN_MS) void queueCopy(copy);
    throw known.error;
  }
  try {
    await sharp(srcPath).metadata();
  } catch (e) {
    /* No one to tell: no page has shown it as a picture. */
    state().unreadable.set(srcPath, {
      mtimeMs: srcMtime.getTime(),
      at: Date.now(),
      error: e as Error,
    });
    throw e;
  }
}
