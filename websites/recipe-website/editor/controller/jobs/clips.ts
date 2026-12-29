/**
 * The pages the "Save recipe" bookmark sent, in the job store:
 * `<jobs dir>/clips/<sha256>.html`, as `photos.ts` keeps an import's photos
 * and for the same reasons — a job's record stays small, and Retry reads the
 * same page. A page may be one only its reader can open, so it stays in this
 * local, gitignored store, is served by no route, and goes with the last job
 * that names it (`pruneClips`).
 */
import { createHash } from "node:crypto";
import { readFile, readdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { writeFileAtomic } from "@discontent/cms/fs/atomicWrite";
import { ValidationError } from "../curation/errors";

export const CLIPS_DIR = "clips";
/** A clip's path in a spec; anything else names no file of ours. */
export const CLIP_FILE = /^clips\/[0-9a-f]{32}\.html$/;
/** How long a page no job names is kept: its job may not exist yet. */
export const CLIP_GRACE_MS = 60 * 60 * 1000;

/** A stored page, as a spec names it. */
export interface StoredClip {
  path: string;
  bytes: number;
}

export async function storeClip(
  dir: string,
  html: string,
): Promise<StoredClip> {
  const bytes = Buffer.from(html, "utf8");
  const name = createHash("sha256").update(bytes).digest("hex").slice(0, 32);
  const relative = `${CLIPS_DIR}/${name}.html`;
  const target = path.join(dir, relative);
  /* Written again when it is there already: the prune's grace restarts. */
  await writeFileAtomic(target, bytes);
  return { path: relative, bytes: bytes.length };
}

/** The stored page; one pruned since says to save the page again. */
export async function readClipFile(
  dir: string,
  clip: StoredClip,
): Promise<string> {
  if (typeof clip?.path !== "string" || !CLIP_FILE.test(clip.path)) {
    throw new ValidationError("That is not a saved page's path.");
  }
  try {
    return await readFile(path.join(dir, clip.path), "utf8");
  } catch {
    throw new ValidationError(
      "The saved page is no longer kept: open the recipe and press Save recipe again.",
    );
  }
}

/** Remove the pages no remaining job names, once older than `graceMs`. */
export async function pruneClips(
  dir: string,
  specs: readonly unknown[],
  {
    now = Date.now(),
    graceMs = CLIP_GRACE_MS,
  }: { now?: number; graceMs?: number } = {},
): Promise<number> {
  const folder = path.join(dir, CLIPS_DIR);
  const names = await readdir(folder).catch(() => [] as string[]);
  const kept = new Set(
    specs.flatMap((spec) => {
      const named = (spec as { clip?: { path?: unknown } } | undefined)?.clip
        ?.path;
      return typeof named === "string" ? [path.basename(named)] : [];
    }),
  );
  let removed = 0;
  for (const name of names) {
    if (kept.has(name)) continue;
    const file = path.join(folder, name);
    const info = await stat(file).catch(() => null);
    if (info && now - info.mtimeMs > graceMs) {
      await rm(file, { force: true });
      removed += 1;
    }
  }
  return removed;
}
