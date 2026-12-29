/**
 * What a book's page says about the photos given to it: the ones being read
 * or waiting, the ones that failed, and the ones just finished, from the job
 * store.
 */
import type { BookReading } from "recipe-website-common/util/bookReading";
import type { CurationContext } from "../curation/context";
import { resolvedDirectory, type JobSpec } from "../jobs/kinds";
import { jobsDirectory } from "../jobs/location";
import { LIVE_STATUSES, listJobs, type JobMeta } from "../jobs/store";
import type { BookIndexResult } from "./readIndexPage";

/** How long a finished page stays listed: the sitting it was read in. */
export const DONE_SHOWN_MS = 12 * 60 * 60 * 1000;

type BookIndexSpec = Extract<JobSpec, { kind: "book-index" }>;

function asReading(meta: JobMeta, spec: BookIndexSpec): BookReading {
  const base = {
    job: meta.id,
    photo: spec.photos[0].name,
    model: spec.model,
  };
  if (LIVE_STATUSES.includes(meta.status)) {
    return { ...base, state: meta.status === "queued" ? "waiting" : "reading" };
  }
  if (meta.status === "done") {
    const { found, added, check, warnings } = meta.result as BookIndexResult;
    return {
      ...base,
      state: "read",
      found,
      added,
      check,
      ...(warnings?.length ? { warning: warnings[0] } : {}),
    };
  }
  return {
    ...base,
    state: "failed",
    why:
      meta.status === "cancelled"
        ? "Stopped before it was read."
        : (meta.error?.message ?? "The editor stopped while reading it."),
  };
}

/**
 * The newest reading of each photo given to `book`, in the order they were
 * given: a photo read again shows once, as its last try went.
 */
export async function bookReadings(
  ctx: Pick<CurationContext, "contentDirectory">,
  book: string,
  { dir = jobsDirectory(), now = Date.now() } = {},
): Promise<BookReading[]> {
  const here = await resolvedDirectory(ctx.contentDirectory);
  const newest = new Map<string, { meta: JobMeta; spec: BookIndexSpec }>();
  for (const meta of await listJobs(dir)) {
    const spec = meta.spec as JobSpec | undefined;
    if (spec?.kind !== "book-index" || spec.book !== book) continue;
    if ((await resolvedDirectory(spec.contentDirectory)) !== here) continue;
    const { path } = spec.photos[0];
    const other = newest.get(path);
    if (!other || meta.queuedAt > other.meta.queuedAt) {
      newest.set(path, { meta, spec });
    }
  }
  return [...newest.values()]
    .filter(
      ({ meta }) =>
        meta.status !== "done" || now - (meta.endedAt ?? 0) < DONE_SHOWN_MS,
    )
    .sort((a, b) => a.meta.queuedAt - b.meta.queuedAt)
    .map(({ meta, spec }) => asReading(meta, spec));
}
