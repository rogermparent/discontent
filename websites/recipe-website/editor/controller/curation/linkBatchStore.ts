/**
 * 62m: a batch of pasted links, as the job store keeps it —
 * `<jobs dir>/batches/<id>.json`, and each held link's reading beside it
 * (`<id>.draft-<n>.json`) for the form to open.
 *
 * The record is the batch's state: each link's place (Waiting → Importing…
 * → Imported / Needs you / Failed / Already here / Skipped), the chunk jobs
 * that read them, and whether the person asked it to stop. The chunk jobs
 * write it as they go (`linkBatchSink`, the `import-list` job's sink), so a
 * fresh load — the same URL later, another device — reads it as it stands;
 * the jobs hold the steps (`/jobs`).
 *
 * One writer per record at a time in this process (`updateLinkBatch`'s
 * chain). The CLI and MCP never touch a batch: only the editor's own
 * server actions and its chunk jobs do.
 */
import { mkdir, readFile, readdir, rm } from "node:fs/promises";
import path from "node:path";
import { writeJsonAtomic } from "@discontent/cms/fs/atomicWrite";
import { ulid, ulidTime } from "@discontent/cms/util/ulid";
import { sourceUrlKey } from "recipe-website-common/util/sourceUrlKey";
import type { RecipeActionState } from "../formImport";
import type { LlmMode } from "../llm/mode";
import type { ModelChoice } from "../llm/modelChoice";
import type { ImportListItemResult } from "./importList";
import type { LinksSink, NeedsYou } from "./linksImport";

/** Where a link is (62m). */
export type LinkState =
  | "waiting"
  | "importing"
  | "imported"
  | "needs-you"
  | "failed"
  | "existing"
  | "skipped";

export interface LinkBatchItem {
  /** 1-based, as pasted. */
  n: number;
  url: string;
  state: LinkState;
  /** The recipe's name once read. */
  name?: string;
  /** `imported` / `existing`: where it is. */
  slug?: string;
  /** `needs-you`: why, and the offer. */
  needs?: NeedsYou;
  /** `skipped`: why (not a recipe, or skipped by you). */
  reason?: string;
  /** `failed`: the import's error. */
  error?: { code: string; message: string };
  /** The chunk job that read it last. */
  job?: string;
  /** A reading is kept for the form (`<id>.draft-<n>.json`). */
  draft?: true;
  /**
   * Who settled it, when not the batch: `form` — saved from the form after
   * it needed you (found by its source); `you` — skipped from the list.
   */
  by?: "form" | "you";
  updatedAt: number;
}

/**
 * `running`: a chunk job reads its links; `stopping`: the person asked it
 * to stop — the link being read finishes, no other starts; `stopped`:
 * nothing runs, links wait for Resume; `done`: no link waits.
 */
export type LinkBatchStatus = "running" | "stopping" | "stopped" | "done";

export interface LinkBatch {
  /** A ULID: the batch's URL, `/import/batch/<id>`. */
  id: string;
  createdAt: number;
  updatedAt: number;
  /** The corpus it imports into: a batch is read back only there. */
  contentDirectory: string;
  /** 61a's "Read with", for every chunk. */
  model?: ModelChoice;
  llm?: LlmMode;
  status: LinkBatchStatus;
  /** Why it stopped when nobody asked (the editor restarted, a job failed). */
  note?: string;
  /** The chunk job reading now. */
  job?: string;
  /** Every chunk job, in order. */
  jobs: string[];
  items: LinkBatchItem[];
  /** The recipe index is missing, so nothing was marked "already here". */
  warnings?: string[];
  /** The shares a device sent it for: the same one sent again starts nothing. */
  changes?: string[];
}

/** What the list's count line says. */
export interface LinkBatchCounts {
  total: number;
  waiting: number;
  importing: number;
  imported: number;
  needsYou: number;
  failed: number;
  existing: number;
  skipped: number;
}

const BATCH_ID = /^[0-9A-HJKMNP-TV-Z]{26}$/;

/** How many batches are kept, and for how long (as the jobs: 14 days). */
export const LINK_BATCH_KEEP = 40;
export const LINK_BATCH_KEEP_MS = 14 * 24 * 60 * 60 * 1000;

export function batchesDirectory(jobsDir: string): string {
  return path.join(jobsDir, "batches");
}

function batchPath(jobsDir: string, id: string): string {
  return path.join(batchesDirectory(jobsDir), `${id}.json`);
}

function draftPath(jobsDir: string, id: string, n: number): string {
  return path.join(batchesDirectory(jobsDir), `${id}.draft-${n}.json`);
}

/** Whether `id` names a batch (a ULID): anything else reads as none. */
export function isBatchId(id: unknown): id is string {
  return typeof id === "string" && BATCH_ID.test(id);
}

export function countLinks(items: readonly LinkBatchItem[]): LinkBatchCounts {
  const counts: LinkBatchCounts = {
    total: items.length,
    waiting: 0,
    importing: 0,
    imported: 0,
    needsYou: 0,
    failed: 0,
    existing: 0,
    skipped: 0,
  };
  for (const item of items) {
    if (item.state === "needs-you") counts.needsYou += 1;
    else counts[item.state] += 1;
  }
  return counts;
}

/** A new batch's record: every link waiting, or already here. */
export function newLinkBatch(
  contentDirectory: string,
  links: readonly string[],
  existing: ReadonlyMap<string, string>,
  {
    model,
    llm,
    warnings,
    changes,
    now = Date.now(),
  }: {
    model?: ModelChoice;
    llm?: LlmMode;
    warnings?: string[];
    changes?: readonly string[];
    now?: number;
  } = {},
): LinkBatch {
  const items = links.map((url, index): LinkBatchItem => {
    const slug = existing.get(sourceUrlKey(url) ?? "");
    return {
      n: index + 1,
      url,
      state: slug ? "existing" : "waiting",
      ...(slug ? { slug } : {}),
      updatedAt: now,
    };
  });
  return {
    id: ulid(now),
    createdAt: now,
    updatedAt: now,
    contentDirectory,
    ...(model ? { model } : {}),
    ...(llm ? { llm } : {}),
    status: items.some((item) => item.state === "waiting") ? "running" : "done",
    jobs: [],
    items,
    ...(warnings?.length ? { warnings } : {}),
    ...(changes?.length ? { changes: [...changes] } : {}),
  };
}

export async function writeLinkBatch(
  jobsDir: string,
  batch: LinkBatch,
): Promise<void> {
  await mkdir(batchesDirectory(jobsDir), { recursive: true });
  await writeJsonAtomic(batchPath(jobsDir, batch.id), batch);
}

/** A batch's record, or undefined (no such batch, an unreadable file). */
export async function readLinkBatch(
  jobsDir: string,
  id: string,
): Promise<LinkBatch | undefined> {
  if (!isBatchId(id)) return undefined;
  try {
    const parsed = JSON.parse(
      await readFile(batchPath(jobsDir, id), "utf8"),
    ) as LinkBatch;
    return parsed && Array.isArray(parsed.items) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

interface ChainGlobal {
  __discontentLinkBatchChains?: Map<string, Promise<unknown>>;
}

function chains(): Map<string, Promise<unknown>> {
  const global = globalThis as ChainGlobal;
  return (global.__discontentLinkBatchChains ??= new Map());
}

/**
 * Read, change and write a batch; undefined when it is gone. `patch` answers
 * the batch to write, or undefined to leave it as read. Changes to one
 * batch run one after another in this process.
 */
export function updateLinkBatch(
  jobsDir: string,
  id: string,
  patch: (batch: LinkBatch) => LinkBatch | undefined,
): Promise<LinkBatch | undefined> {
  const key = batchPath(jobsDir, id);
  const map = chains();
  const previous = map.get(key) ?? Promise.resolve();
  const next = previous.then(async () => {
    const batch = await readLinkBatch(jobsDir, id);
    if (!batch) return undefined;
    const changed = patch(batch);
    if (!changed) return batch;
    const written = { ...changed, updatedAt: Date.now() };
    await writeLinkBatch(jobsDir, written);
    return written;
  });
  const tail = next.catch(() => undefined);
  map.set(key, tail);
  void tail.then(() => {
    if (map.get(key) === tail) map.delete(key);
  });
  return next;
}

/** Change the item whose URL is `url` (as pasted, or another spelling). */
export function withItem(
  batch: LinkBatch,
  url: string,
  change: (item: LinkBatchItem) => LinkBatchItem | undefined,
): LinkBatch | undefined {
  const key = sourceUrlKey(url) ?? url;
  let changed = false;
  const items = batch.items.map((item) => {
    if (item.url !== url && (sourceUrlKey(item.url) ?? item.url) !== key) {
      return item;
    }
    const next = change(item);
    if (!next) return item;
    changed = true;
    return { ...next, updatedAt: Date.now() };
  });
  return changed ? { ...batch, items } : undefined;
}

export async function writeLinkDraft(
  jobsDir: string,
  id: string,
  n: number,
  draft: RecipeActionState,
): Promise<void> {
  await mkdir(batchesDirectory(jobsDir), { recursive: true });
  await writeJsonAtomic(draftPath(jobsDir, id, n), draft);
}

/** A held link's reading, as the form fills itself from it. */
export async function readLinkDraft(
  jobsDir: string,
  id: string,
  n: number,
): Promise<RecipeActionState | undefined> {
  if (!isBatchId(id) || !Number.isInteger(n) || n < 1) return undefined;
  try {
    return JSON.parse(
      await readFile(draftPath(jobsDir, id, n), "utf8"),
    ) as RecipeActionState;
  } catch {
    return undefined;
  }
}

/** Every batch of this corpus, newest first, at most `limit`. */
export async function listLinkBatches(
  jobsDir: string,
  contentDirectory?: string,
  limit = LINK_BATCH_KEEP,
): Promise<LinkBatch[]> {
  let names: string[];
  try {
    names = await readdir(batchesDirectory(jobsDir));
  } catch {
    return [];
  }
  const ids = names
    .filter((name) => name.endsWith(".json") && !name.includes(".draft-"))
    .map((name) => name.slice(0, -".json".length))
    .filter(isBatchId)
    .sort()
    .reverse();
  const batches: LinkBatch[] = [];
  for (const id of ids) {
    if (batches.length >= limit) break;
    const batch = await readLinkBatch(jobsDir, id);
    if (!batch) continue;
    if (contentDirectory && batch.contentDirectory !== contentDirectory) {
      continue;
    }
    batches.push(batch);
  }
  return batches;
}

/**
 * Keep the newest `LINK_BATCH_KEEP` batches, none older than 14 days —
 * their drafts with them — but never one that is running.
 */
export async function pruneLinkBatches(
  jobsDir: string,
  now = Date.now(),
): Promise<string[]> {
  let names: string[];
  try {
    names = await readdir(batchesDirectory(jobsDir));
  } catch {
    return [];
  }
  const ids = names
    .filter((name) => name.endsWith(".json") && !name.includes(".draft-"))
    .map((name) => name.slice(0, -".json".length))
    .filter(isBatchId)
    .sort()
    .reverse();
  const removed: string[] = [];
  for (const [index, id] of ids.entries()) {
    if (index < LINK_BATCH_KEEP && now - ulidTime(id) <= LINK_BATCH_KEEP_MS) {
      continue;
    }
    const batch = await readLinkBatch(jobsDir, id);
    if (batch?.status === "running" || batch?.status === "stopping") continue;
    for (const name of names) {
      if (name === `${id}.json` || name.startsWith(`${id}.draft-`)) {
        await rm(path.join(batchesDirectory(jobsDir), name), { force: true });
      }
    }
    removed.push(id);
  }
  return removed;
}

/** What a chunk's result means for its link's row. */
export function itemFromResult(
  item: LinkBatchItem,
  result: ImportListItemResult,
  { job, draft }: { job?: string; draft: boolean },
): LinkBatchItem {
  const kept = {
    n: item.n,
    url: item.url,
    ...(job ? { job } : item.job ? { job: item.job } : {}),
    updatedAt: Date.now(),
    ...(result.name && result.name !== result.url ? { name: result.name } : {}),
  };
  switch (result.status) {
    case "imported":
    case "existing":
      return {
        ...kept,
        state: result.status,
        ...(result.slug ? { slug: result.slug } : {}),
      };
    case "needs-you":
      return {
        ...kept,
        state: "needs-you",
        ...(result.needs ? { needs: result.needs } : {}),
        ...(draft ? { draft: true as const } : {}),
      };
    case "not-a-recipe":
    case "skipped":
      return {
        ...kept,
        state: "skipped",
        reason:
          result.warnings?.[0] ??
          (result.status === "not-a-recipe" ? "not a recipe page" : "skipped"),
      };
    case "would-import":
      /* A dry run is never a batch's; read as still waiting. */
      return { ...kept, state: "waiting" };
    case "failed":
      return {
        ...kept,
        state: "failed",
        error: result.error
          ? { code: result.error.code, message: result.error.message }
          : { code: "import_failed", message: "The import failed." },
      };
  }
}

/**
 * The `import-list` job's sink for a batch's chunk (62m): each link's row
 * is written as it is begun and as it ends, its reading kept when it is
 * held, and the batch's `stopping` asked before each one.
 */
export function linkBatchSink(
  jobsDir: string,
  id: string,
  job?: string,
): LinksSink {
  return {
    async stopRequested() {
      const batch = await readLinkBatch(jobsDir, id);
      return (
        !batch || batch.status === "stopping" || batch.status === "stopped"
      );
    },
    async started(url) {
      /*
       * 62m review 1: a link is claimed only while it still waits. One the
       * person skipped after this chunk began (its links were fixed at the
       * start) is theirs: answered false, never read or written.
       */
      let claimed = false;
      await updateLinkBatch(jobsDir, id, (batch) =>
        withItem(batch, url, (item) => {
          if (item.state !== "waiting") return undefined;
          claimed = true;
          return {
            n: item.n,
            url: item.url,
            state: "importing",
            ...(item.name ? { name: item.name } : {}),
            ...(job ? { job } : {}),
            updatedAt: Date.now(),
          };
        }),
      );
      return claimed;
    },
    async ended(result, draft) {
      const batch = await readLinkBatch(jobsDir, id);
      const item = batch?.items.find(
        (entry) =>
          entry.url === result.url ||
          (sourceUrlKey(entry.url) ?? entry.url) ===
            (sourceUrlKey(result.url) ?? result.url),
      );
      /* Only the row this chunk claimed (review 1): never one settled since. */
      if (!item || item.state !== "importing") return;
      if (draft) await writeLinkDraft(jobsDir, id, item.n, draft);
      await updateLinkBatch(jobsDir, id, (current) =>
        withItem(current, item.url, (entry) =>
          entry.state === "importing"
            ? itemFromResult(entry, result, { job, draft: !!draft })
            : undefined,
        ),
      );
    },
  };
}
