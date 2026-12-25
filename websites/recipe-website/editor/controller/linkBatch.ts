/**
 * 62m: a batch of pasted links, run on the server — the person can close
 * the page (Roger, 2026-12-07: "drop in a bunch of links to sequentially
 * import and see the status of").
 *
 * The batch's record (`curation/linkBatchStore.ts`) is the state; this
 * module drives it: a chunk of waiting links at a time
 * (`LINK_BATCH_CHUNK`, as the roundup picker's) runs as an `import-list`
 * job with `links` and the batch named (`spec.batch`), whose sink writes
 * each link's row as it goes; when the job ends, the next chunk starts,
 * until no link waits or the person stops it. One driver per batch in this
 * process (`driving`): a record that says `running` with no driver here is
 * a batch the editor stopped under (a restart) — read back as stopped, its
 * half-read link waiting again, for Resume.
 *
 * A held link ("Needs you") is opened in the form with its reading
 * (`/new-recipe?batch=<id>&link=<n>`); once a recipe from its page is here
 * — saved from the form — the row reads Imported (`recheckLinkBatch`).
 */
import { sourceUrlKey } from "recipe-website-common/util/sourceUrlKey";
import type { CurationContext } from "./curation/context";
import { NotFoundError, ValidationError } from "./curation/errors";
import { existingBySource } from "./curation/importList";
import {
  countLinks,
  isBatchId,
  listLinkBatches,
  newLinkBatch,
  pruneLinkBatches,
  readLinkBatch,
  readLinkDraft,
  updateLinkBatch,
  writeLinkBatch,
  type LinkBatch,
  type LinkBatchCounts,
  type LinkBatchItem,
} from "./curation/linkBatchStore";
import type { RecipeActionState } from "./formImport";
import { jobsDirectory } from "./jobs/location";
import type { LlmMode } from "./llm/mode";
import type { ModelChoice } from "./llm/modelChoice";

/** Links one chunk job reads (the roundup picker's `ROUNDUP_CHUNK`). */
export const LINK_BATCH_CHUNK = 3;

interface DrivingGlobal {
  __discontentLinkBatchesDriving?: Set<string>;
}

/** The batches a driver in this process runs now. */
function driving(): Set<string> {
  const global = globalThis as DrivingGlobal;
  return (global.__discontentLinkBatchesDriving ??= new Set());
}

/** For tests: forget this process's drivers, as a restart would. */
export function forgetLinkBatchDrivers(): void {
  driving().clear();
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** What a page or a list reads of a batch: the record and its counts. */
export interface LinkBatchView extends LinkBatch {
  counts: LinkBatchCounts;
}

function view(batch: LinkBatch): LinkBatchView {
  return { ...batch, counts: countLinks(batch.items) };
}

export interface StartLinkBatchInput {
  links: string[];
  model?: ModelChoice;
  llm?: LlmMode;
  /** The shares these links came from (`LinkBatch.changes`). */
  changes?: string[];
}

/**
 * Begin a batch: the record, every link waiting or already here (by
 * source, before anything is fetched), and its driver. Answers the record
 * and the driver's promise (`running`), which a server action hands to
 * `after()` so the writes' revalidation runs (37-T26).
 */
export async function startLinkBatch(
  ctx: CurationContext,
  { links, model, llm, changes }: StartLinkBatchInput,
  { dir = jobsDirectory() }: { dir?: string } = {},
): Promise<{ batch: LinkBatchView; running: Promise<void> }> {
  if (links.length === 0) {
    throw new ValidationError("Paste at least one http(s) link.");
  }
  /* Each page once, as the seat takes them. */
  const seen = new Set<string>();
  const unique = links.filter((url) => {
    const key = sourceUrlKey(url) ?? url;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const existing = await existingBySource(ctx, unique);
  const batch = newLinkBatch(ctx.contentDirectory, unique, existing.found, {
    ...(model ? { model } : {}),
    ...(llm ? { llm } : {}),
    warnings: existing.warnings,
    ...(changes ? { changes } : {}),
  });
  await pruneLinkBatches(dir).catch(() => undefined);
  /* Driven here before the record says running: a read in between is
   * never taken for an orphan. */
  driving().add(batch.id);
  try {
    await writeLinkBatch(dir, batch);
  } catch (error) {
    driving().delete(batch.id);
    throw error;
  }
  return { batch: view(batch), running: drive(ctx, dir, batch.id, true) };
}

/** Each link of `chunk` that still says importing, failed with `message`. */
function failImporting(
  batch: LinkBatch,
  chunk: ReadonlySet<string>,
  message: string,
): LinkBatch | undefined {
  let changed = false;
  const items = batch.items.map((item): LinkBatchItem => {
    if (item.state !== "importing" || !chunk.has(item.url)) return item;
    changed = true;
    return {
      n: item.n,
      url: item.url,
      state: "failed",
      ...(item.name ? { name: item.name } : {}),
      ...(item.job ? { job: item.job } : {}),
      error: { code: "import_failed", message },
      updatedAt: Date.now(),
    };
  });
  return changed ? { ...batch, items } : undefined;
}

/**
 * The driver's last write (62m review 3): done, unless a link waits again
 * — a Retry whose Resume found this driver still running and left the
 * link to it. Then nothing is written and the driver goes on.
 */
export function doneUnlessWaiting(current: LinkBatch): LinkBatch | undefined {
  if (current.items.some((item) => item.state === "waiting")) return undefined;
  const { job: _job, ...rest } = current;
  void _job;
  return { ...rest, status: "done" };
}

/**
 * Run the batch's waiting links, a chunk job at a time, until none waits
 * or it is asked to stop. Never throws: what goes wrong is the record's.
 */
async function drive(
  ctx: CurationContext,
  dir: string,
  id: string,
  claimed = false,
): Promise<void> {
  if (!claimed) {
    if (driving().has(id)) return;
    driving().add(id);
  }
  try {
    const { corpusOf, startSpec } = await import("./jobs/kinds");
    for (;;) {
      const batch = await readLinkBatch(dir, id);
      if (!batch) return;
      if (batch.status === "stopping" || batch.status === "stopped") {
        await updateLinkBatch(dir, id, (current) => {
          const { job: _job, ...rest } = current;
          void _job;
          return { ...rest, status: "stopped" };
        });
        return;
      }
      const chunk = batch.items
        .filter((item) => item.state === "waiting")
        .slice(0, LINK_BATCH_CHUNK);
      if (chunk.length === 0) {
        /* Decided inside the write (review 3): a Retry that landed since
         * the read above is driven, not stranded under "done". */
        const finished = await updateLinkBatch(dir, id, doneUnlessWaiting);
        if (!finished || finished.status === "done") return;
        continue;
      }
      const urls = new Set(chunk.map((item) => item.url));
      let started;
      try {
        started = await startSpec(
          {
            kind: "import-list",
            ...corpusOf(ctx),
            batch: id,
            options: {
              links: chunk.map((item) => item.url),
              limit: chunk.length,
              ...(batch.llm ? { llm: batch.llm } : {}),
              ...(batch.model ? { model: batch.model } : {}),
            },
          },
          { ctx, dir },
        );
      } catch (error) {
        await updateLinkBatch(dir, id, (current) => ({
          ...current,
          status: "stopped",
          note: `Could not start the next links: ${describe(error)}`,
        }));
        return;
      }
      await updateLinkBatch(dir, id, (current) => ({
        ...current,
        job: started.job,
        jobs: [...current.jobs, started.job],
      }));
      let failure: string | undefined;
      try {
        await started.done;
      } catch (error) {
        failure = describe(error);
      }
      const after = await updateLinkBatch(dir, id, (current) => {
        const failed = failImporting(
          current,
          urls,
          failure ?? "The import ended before this link was read.",
        );
        const next = failed ?? current;
        if (!failure) return failed;
        /* A chunk job that failed whole (a cancel from /jobs, a crash):
         * stop, so Resume is the person's. */
        return {
          ...next,
          status: "stopped",
          note: `The import job ${started.job} ended: ${failure}`,
        };
      });
      if (!after || after.status !== "running") continue;
      /* No link of the chunk moved: stop rather than start it again. */
      const stuck = after.items.filter(
        (item) => urls.has(item.url) && item.state === "waiting",
      );
      if (stuck.length === chunk.length) {
        await updateLinkBatch(dir, id, (current) => ({
          ...current,
          status: "stopped",
          note: `The import job ${started.job} read none of its links — Resume to try again.`,
        }));
        return;
      }
    }
  } catch (error) {
    await updateLinkBatch(dir, id, (current) => ({
      ...current,
      status: "stopped",
      note: `The batch stopped: ${describe(error)}`,
    })).catch(() => undefined);
  } finally {
    driving().delete(id);
  }
}

/**
 * A batch as it stands: one that says it runs with no driver in this
 * process (the editor restarted) is stopped, its half-read link waiting
 * again. Undefined when there is no such batch, or it is another corpus's.
 */
export async function readLinkBatchView(
  ctx: CurationContext,
  id: string,
  { dir = jobsDirectory() }: { dir?: string } = {},
): Promise<LinkBatchView | undefined> {
  if (!isBatchId(id)) return undefined;
  let batch = await readLinkBatch(dir, id);
  if (!batch || batch.contentDirectory !== ctx.contentDirectory) {
    return undefined;
  }
  if (
    (batch.status === "running" || batch.status === "stopping") &&
    !driving().has(id)
  ) {
    batch =
      (await updateLinkBatch(dir, id, (current) => {
        if (
          (current.status !== "running" && current.status !== "stopping") ||
          driving().has(id)
        ) {
          return undefined;
        }
        const { job: _job, note: _note, ...rest } = current;
        void _job;
        void _note;
        return {
          ...rest,
          status: "stopped",
          ...(current.status === "stopping"
            ? {}
            : {
                note: "The editor stopped while this batch ran — Resume to go on.",
              }),
          items: current.items.map((item) =>
            item.state === "importing"
              ? {
                  n: item.n,
                  url: item.url,
                  state: "waiting" as const,
                  ...(item.name ? { name: item.name } : {}),
                  updatedAt: Date.now(),
                }
              : item,
          ),
        };
      })) ?? batch;
  }
  return view(batch);
}

/**
 * A held or failed link that is here now — saved from the form, or by
 * hand — reads Imported (by its source: `existingBySource`).
 */
export async function recheckLinkBatch(
  ctx: CurationContext,
  id: string,
  { dir = jobsDirectory() }: { dir?: string } = {},
): Promise<LinkBatchView | undefined> {
  const batch = await readLinkBatchView(ctx, id, { dir });
  if (!batch) return undefined;
  const open = batch.items.filter(
    (item) => item.state === "needs-you" || item.state === "failed",
  );
  if (open.length === 0) return batch;
  const { found } = await existingBySource(
    ctx,
    open.map((item) => item.url),
  );
  if (found.size === 0) return batch;
  const updated = await updateLinkBatch(dir, id, (current) => {
    let changed = false;
    const items = current.items.map((item): LinkBatchItem => {
      if (item.state !== "needs-you" && item.state !== "failed") return item;
      const slug = found.get(sourceUrlKey(item.url) ?? "");
      if (!slug) return item;
      changed = true;
      return savedFromForm(item, slug);
    });
    return changed ? { ...current, items } : undefined;
  });
  return updated ? view(updated) : batch;
}

/**
 * A held (or failed) row the person saved from the form: Imported, by the
 * form. A page of several recipes keeps why it was held, so the row can
 * say the others are still to import (review 5: one recipe settles the
 * row; the rest go through the form from the link).
 */
function savedFromForm(item: LinkBatchItem, slug: string): LinkBatchItem {
  return {
    n: item.n,
    url: item.url,
    state: "imported",
    slug,
    ...(item.name ? { name: item.name } : {}),
    ...(item.job ? { job: item.job } : {}),
    ...(item.needs?.code === "several" ? { needs: item.needs } : {}),
    by: "form",
    updatedAt: Date.now(),
  };
}

/**
 * The form saved a batch's held link (62m review 5): its row reads
 * Imported at once, by batch and link — not found by its source later, so
 * a source URL changed in the form still settles it. Only a row still held
 * or failed; another corpus's batch is left alone. Answers whether it
 * settled the row.
 */
export async function settleLinkFromForm(
  contentDirectory: string,
  id: string,
  n: number,
  slug: string,
  { dir = jobsDirectory() }: { dir?: string } = {},
): Promise<boolean> {
  if (!isBatchId(id) || !Number.isInteger(n) || n < 1 || !slug) return false;
  let settled = false;
  await updateLinkBatch(dir, id, (current) => {
    if (current.contentDirectory !== contentDirectory) return undefined;
    let changed = false;
    const items = current.items.map((item): LinkBatchItem => {
      if (item.n !== n) return item;
      if (item.state !== "needs-you" && item.state !== "failed") return item;
      changed = true;
      return savedFromForm(item, slug);
    });
    settled = changed;
    return changed ? { ...current, items } : undefined;
  });
  return settled;
}

/** The batch and link a form save came from (hidden fields), if any. */
export function batchLinkOf(
  formData: FormData,
): { id: string; n: number } | undefined {
  const id = formData.get("fromBatch");
  const n = Number(formData.get("fromBatchLink"));
  if (!isBatchId(id) || !Number.isInteger(n) || n < 1) return undefined;
  return { id, n };
}

/**
 * The recipe a successful create landed on, from the redirect it throws
 * (`NEXT_REDIRECT;<type>;/recipe/<slug>…;<status>;`); undefined for any
 * other error.
 */
export function redirectedRecipeSlug(error: unknown): string | undefined {
  const digest =
    error && typeof error === "object"
      ? (error as { digest?: unknown }).digest
      : undefined;
  if (typeof digest !== "string" || !digest.startsWith("NEXT_REDIRECT;")) {
    return undefined;
  }
  const target = digest.split(";")[2] ?? "";
  const match = /^\/recipe\/([^/?#]+)/.exec(target);
  if (!match) return undefined;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return undefined;
  }
}

/**
 * What `/new-recipe?batch=<id>&link=<n>` opens (62m review 4): the batch
 * read as this corpus's (rechecked by source first), and the row — `held`
 * with its kept reading while it still needs you; `settled` once it is
 * imported, skipped or anything else, so a reopened tab cannot Create a
 * second copy. Undefined: no such batch or link here.
 */
export async function openHeldLink(
  ctx: CurationContext,
  id: string,
  n: number,
  { dir = jobsDirectory() }: { dir?: string } = {},
): Promise<
  | {
      batch: LinkBatchView;
      item: LinkBatchItem;
      held: true;
      draft?: RecipeActionState;
    }
  | { batch: LinkBatchView; item: LinkBatchItem; held: false }
  | undefined
> {
  if (!Number.isInteger(n) || n < 1) return undefined;
  const batch = await recheckLinkBatch(ctx, id, { dir });
  const item = batch?.items.find((entry) => entry.n === n);
  if (!batch || !item) return undefined;
  if (item.state !== "needs-you") return { batch, item, held: false };
  const draft = item.draft ? await readLinkDraft(dir, id, n) : undefined;
  return { batch, item, held: true, ...(draft ? { draft } : {}) };
}

async function requireBatch(
  ctx: CurationContext,
  id: string,
  dir: string,
): Promise<LinkBatchView> {
  const batch = await readLinkBatchView(ctx, id, { dir });
  if (!batch) throw new NotFoundError(`No batch of links "${id}".`);
  return batch;
}

/** Stop after the link being read: the rest wait for Resume. */
export async function stopLinkBatch(
  ctx: CurationContext,
  id: string,
  { dir = jobsDirectory() }: { dir?: string } = {},
): Promise<LinkBatchView> {
  await requireBatch(ctx, id, dir);
  const updated = await updateLinkBatch(dir, id, (current) =>
    current.status === "running"
      ? {
          ...current,
          /* With no chunk running now, nothing is left to finish. */
          status: driving().has(id) ? "stopping" : "stopped",
        }
      : undefined,
  );
  return view(updated!);
}

/**
 * Go on with the waiting links (after Stop, a restart, or a Retry). The
 * driver's promise is the caller's to hand to `after()`.
 */
export async function resumeLinkBatch(
  ctx: CurationContext,
  id: string,
  { dir = jobsDirectory() }: { dir?: string } = {},
): Promise<{ batch: LinkBatchView; running: Promise<void> }> {
  await requireBatch(ctx, id, dir);
  const updated = await updateLinkBatch(dir, id, (current) => {
    if (!current.items.some((item) => item.state === "waiting")) {
      return undefined;
    }
    if (current.status === "running" && driving().has(id)) return undefined;
    const { note: _note, ...rest } = current;
    void _note;
    return { ...rest, status: "running" };
  });
  const running =
    updated?.status === "running" && !driving().has(id)
      ? drive(ctx, dir, id)
      : Promise.resolve();
  return { batch: view(updated!), running };
}

/** A failed link, or one held for you, read again: it waits its turn. */
export async function retryLink(
  ctx: CurationContext,
  id: string,
  n: number,
  { dir = jobsDirectory() }: { dir?: string } = {},
): Promise<{ batch: LinkBatchView; running: Promise<void> }> {
  const batch = await requireBatch(ctx, id, dir);
  const item = batch.items.find((entry) => entry.n === n);
  if (!item) throw new NotFoundError(`The batch has no link ${n}.`);
  if (item.state !== "failed" && item.state !== "skipped") {
    throw new ValidationError(
      `Link ${n} is ${item.state === "needs-you" ? "waiting for you — open it in the form" : item.state}; only a failed or skipped link is tried again.`,
    );
  }
  await updateLinkBatch(dir, id, (current) => ({
    ...current,
    items: current.items.map((entry): LinkBatchItem =>
      entry.n === n
        ? {
            n: entry.n,
            url: entry.url,
            state: "waiting",
            ...(entry.name ? { name: entry.name } : {}),
            updatedAt: Date.now(),
          }
        : entry,
    ),
  }));
  return resumeLinkBatch(ctx, id, { dir });
}

/** A link you don't want: skipped, by you. Its draft stays until pruned. */
export async function skipLink(
  ctx: CurationContext,
  id: string,
  n: number,
  { dir = jobsDirectory() }: { dir?: string } = {},
): Promise<LinkBatchView> {
  const batch = await requireBatch(ctx, id, dir);
  const item = batch.items.find((entry) => entry.n === n);
  if (!item) throw new NotFoundError(`The batch has no link ${n}.`);
  if (
    item.state !== "needs-you" &&
    item.state !== "failed" &&
    item.state !== "waiting"
  ) {
    throw new ValidationError(`Link ${n} is ${item.state}: nothing to skip.`);
  }
  const updated = await updateLinkBatch(dir, id, (current) => {
    const items = current.items.map((entry): LinkBatchItem =>
      entry.n === n && entry.state !== "importing"
        ? {
            n: entry.n,
            url: entry.url,
            state: "skipped",
            ...(entry.name ? { name: entry.name } : {}),
            ...(entry.job ? { job: entry.job } : {}),
            reason: "skipped by you",
            by: "you",
            updatedAt: Date.now(),
          }
        : entry,
    );
    const waiting = items.some((entry) => entry.state === "waiting");
    return {
      ...current,
      items,
      ...(!waiting && current.status === "stopped"
        ? { status: "done" as const }
        : {}),
    };
  });
  return view(updated!);
}

/** This corpus's batches, newest first, with their counts. */
export async function listLinkBatchViews(
  ctx: CurationContext,
  { dir = jobsDirectory(), limit }: { dir?: string; limit?: number } = {},
): Promise<LinkBatchView[]> {
  const batches = await listLinkBatches(dir, ctx.contentDirectory, limit);
  return batches.map(view);
}

/**
 * The links that wait for the person, across this corpus's batches. A
 * batch with held links is rechecked by source first (review 5), so a
 * link saved elsewhere clears the chip without its page being opened.
 */
export async function linksNeedingYou(
  ctx: CurationContext,
  { dir = jobsDirectory() }: { dir?: string } = {},
): Promise<{ count: number; batches: { id: string; count: number }[] }> {
  const batches = await listLinkBatches(dir, ctx.contentDirectory);
  const rows: { id: string; count: number }[] = [];
  for (const listed of batches) {
    if (!listed.items.some((item) => item.state === "needs-you")) continue;
    const batch =
      (await recheckLinkBatch(ctx, listed.id, { dir }).catch(
        () => undefined,
      )) ?? listed;
    const count = batch.items.filter(
      (item) => item.state === "needs-you",
    ).length;
    if (count > 0) rows.push({ id: batch.id, count });
  }
  return {
    count: rows.reduce((sum, row) => sum + row.count, 0),
    batches: rows,
  };
}
