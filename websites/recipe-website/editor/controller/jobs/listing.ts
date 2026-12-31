/**
 * The job list's filters and limits (37c), dependency-free: the CLI's
 * command table and the MCP registry load at startup, and must not pull the
 * store and the queue in with them (35q's lazy startup).
 */

/** Every status a job can have (`store.ts`'s `JobStatus`). */
export const JOB_STATUS_NAMES = [
  "queued",
  "running",
  "done",
  "failed",
  "cancelled",
  "interrupted",
] as const;

/** The list's status filter: a status, or `live` (queued and running). */
export const JOB_STATUS_FILTERS = [...JOB_STATUS_NAMES, "live"] as const;

/** Every job kind (`kinds.ts`'s `JobKind`, which checks this list). */
export const JOB_KIND_NAMES = [
  "import-url",
  "import-text",
  "import-photo",
  "inspect",
  "inspect-list",
  "import-list",
  "form-url",
  "form-text",
  "form-photo",
  /* The "Save recipe" bookmark: a page as the person had it open. */
  "form-clip",
  "form-batch",
  /* 39b (epic 39 D2): the repository's own long operations. */
  "reindex",
  "git-sync",
  /* 44c (epic 44, E2): a run of the editor's agent. */
  "agent",
  /* 45b: a recipe's gaps filled from its source (the edit page, `recipes fill`). */
  "fill",
  /* 62n: "Add groups from the source" (the forms, `recipes fill --groups`). */
  "fill-groups",
  /* 65i: "Get ready to cook" (the forms, `recipes ready`). */
  "ready",
  /* "Read everything" on the forms: every part of the above in one read. */
  "read-all",
  /* 46f: the model looks for alternatives in a recipe's steps (the edit page). */
  "choices",
  /* 51f: grams for a recipe's lines asked of a model, one line at a time. */
  "grams",
  /* 58b: nutrition per 100 g and piece weights asked of a model, one ingredient at a time. */
  "nutrition",
  /* 47i: "Edit with AI" on the edit page (a request, or step uses). */
  "edit",
  /* 49b: the shopping list's merges asked of a model (a note, or look for more). */
  "shopping-merge",
  /* 50b: "Tidy with the model" over the shopping list (a run, or one card). */
  "shopping-tidy",
  /* 50e: recipes already here, read again for the recipes they link. */
  "linked-scan",
  /* 59b: the source pages' own nutrition labels, read (and with apply, written). */
  "nutrition-backfill",
  /* A photo of a paper cookbook's index page, read into the book's lines. */
  "book-index",
] as const;

/**
 * The kinds that reuse a kept reading (38c) — and, for photos, a kept
 * transcription — so Retry offers "Read it again" (`fresh`, 39a).
 */
export const KEPT_READING_KINDS: readonly string[] = [
  "import-url",
  "import-text",
  "import-photo",
];

/**
 * The kinds Retry refuses (39b review, L6; `kinds.ts`'s `retrySpecFor` says
 * why): the job page shows no Retry for them.
 */
export const NOT_RETRIED_KINDS = ["reindex", "git-sync", "agent"] as const;

/**
 * The batch of links a recorded `import-list` job was a chunk of (62m), if
 * it was one: its spec's `batch`.
 */
export function batchOfSpec(spec: unknown): string | undefined {
  if (!spec || typeof spec !== "object") return undefined;
  const { kind, batch } = spec as { kind?: unknown; batch?: unknown };
  return kind === "import-list" && typeof batch === "string" && batch
    ? batch
    : undefined;
}

/** Why a batch's chunk is not retried, and where to go instead. */
export function batchRetryText(batch: string): string {
  return `A chunk of a batch of links is not retried here: retry it from the batch page, /import/batch/${batch} (Retry on a failed link, or Resume).`;
}

/** `GET /api/jobs`, `recipes jobs list`, MCP `job_list`: at most this many rows. */
export const JOB_LIST_MAX_LIMIT = 300;
export const JOB_LIST_DEFAULT_LIMIT = 50;
