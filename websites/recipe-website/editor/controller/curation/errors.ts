/**
 * One error vocabulary for every transport.
 *
 * The CLI turns these into `{"error": {...}}` on stdout and an exit code; 22d's
 * routes will turn the same codes into status codes. Keeping the mapping in one
 * place is what stops the two from drifting — and is why `toErrorObject` also
 * understands the two error shapes that arrive from *below* this layer, the
 * engine's `SlugConflictError` and zod's `ZodError`, rather than making every
 * call site wrap them.
 */
import {
  FormerSlugConflictError,
  NewerRecordError,
  SlugConflictError,
} from "@discontent/cms/content/errors";
import {
  CommitConflictError,
  MergeInProgressError,
} from "@discontent/cms/git/commit";
import { RepositoryBusyError } from "@discontent/cms/git/writeLock";
import { z } from "zod";

export { SlugConflictError };

export type CurationErrorCode =
  | "not_found"
  | "slug_conflict"
  | "validation"
  | "unknown_recipe"
  /** A slug that named no group: featuring one, and from 23c a group item. */
  | "unknown_group"
  /**
   * A slug that named no term **record** (24c): featuring one today, and from
   * 24e every seat that takes a term.
   *
   * Never forceable, and for the sharper version of the reason `unknown_group`
   * is not when it comes from `feature`: a tag with no record is an ordinary
   * state — the folds derive the term from its carriers and the page renders —
   * so a `term` slug that resolves to nothing is not "a term not written yet",
   * it is a *record* that does not exist, and a feature of it would borrow a
   * label that was never borrowed.
   */
  | "unknown_term"
  /**
   * A sub-group item that would put a group inside itself (23c/D17).
   *
   * Never forceable, unlike `unknown_recipe` / `unknown_group`: a dangling slug
   * is a state the pages render, while a cycle is a shape the render walk
   * cannot terminate on.
   */
  | "group_cycle"
  /**
   * A term `parent` that would put a term underneath itself (31c, epic 31
   * D4) — `group_cycle`'s twin for the vocabulary's hierarchy, and 422 for the
   * same reason: the body parsed, and the shape it asks for is one the tree
   * fold could only survive, never render.
   */
  | "term_cycle"
  /**
   * A term delete that would orphan carriers (31c): recipes or groups still
   * carry the tag. A state conflict like `slug_conflict`, so 409; `unassign`
   * (or a `term_merge`) is the way past it.
   */
  | "term_in_use"
  | "import_failed"
  /**
   * A URL this server will not fetch (46a, the SSRF guard): another scheme,
   * a local or private address, a name that resolves to one, or a redirect
   * to any of those. 422 over HTTP — the body parsed, and the address it
   * names is one the importer declines to read. Not retryable: the same URL
   * is refused again.
   */
  | "url_refused"
  | "no_git_identity"
  /**
   * The content directory is not a git repository, so there is no history to
   * read and nothing a revert could undo (23d/D21).
   *
   * A conflict rather than a 404 because the *request* named something real —
   * this deployment simply is not tracking its content with git, which is a
   * state of the server and not of the resource. `gitStatus` is the one seat
   * that does not throw it: "not a repository" is exactly what the `/git` page
   * renders.
   */
  | "not_a_repo"
  /**
   * Uncommitted working changes (or a merge/revert/cherry-pick already in
   * flight), so a revert or a restore would mix the caller's commit with
   * whatever a human left half-done in the editor (23d/D21).
   *
   * Push is deliberately *not* guarded by this: the `/git` page pushes a dirty
   * tree today and nothing about sending committed history upstream depends on
   * the working tree (T47).
   */
  | "dirty_tree"
  /**
   * Git refused to apply the change: a revert whose patch does not apply, or a
   * push the remote rejected as non-fast-forward (23d/D21).
   *
   * One code for both because the answer is the same — somebody else's commits
   * are in the way, and resolving that is a human's job in `/git`. A revert
   * that conflicts is rolled back before this is thrown, so the tree the caller
   * gets back is the one they had.
   */
  | "git_conflict"
  /**
   * A revision this repository cannot resolve to a single non-merge commit
   * (23d/D21): a hash that names nothing, or a merge commit, which `git revert`
   * can only undo with a `-m` choice nobody here is in a position to make.
   */
  | "bad_revision"
  /**
   * Another write holds the content repository's write lock (epic 34,
   * D6/D10), and this one gave up waiting for it
   * (`DISCONTENT_WRITE_LOCK_TIMEOUT_MS`, 30 s by default). The engine's
   * `RepositoryBusyError`; the message names the holder — its operation, pid,
   * host and age.
   *
   * The one retryable failure: nothing was written (the lock is taken before
   * anything is), so the same call after a short wait is the answer. 503 over
   * HTTP, exit 75 (`EX_TEMPFAIL`) from the CLI.
   */
  | "busy"
  /**
   * Only ever produced over HTTP, and listed here anyway: the HTTP backend
   * rehydrates a server error body into a `CurationError`, so a code this union
   * did not know would be widened away to `internal` and a 401 would print as a
   * mystery. No local path throws it.
   */
  | "unauthenticated"
  /**
   * HTTP-only like `unauthenticated` (27b/D6): the caller is known, but its
   * token is read-scoped and the route writes.
   */
  | "forbidden"
  /**
   * The job was cancelled before it finished (epic 37, 37c): a Cancel on
   * `/jobs` or the form's panel, `recipes jobs cancel`, `POST
   * /api/jobs/<id>/cancel`, or a Ctrl-C'd CLI. Nothing after the cancel was
   * written; a write that landed before it stays (each recipe is its own
   * commit). 409 over HTTP: the request was fine, and the server's state —
   * the job's — is what ended it.
   */
  | "cancelled"
  /**
   * A retry refused because the job is still live, or a live job already
   * runs it again (37c review): the error's `job` names that live job, to
   * follow instead. 409 over HTTP, like `cancelled` — the request was
   * fine, a job's state declines it. Only `POST /api/jobs/<id>/retry` and
   * `recipes jobs retry` answer it; no MCP tool retries.
   */
  | "job_live"
  | "usage"
  | "internal";

export interface CurationErrorDetails {
  slug?: string;
  issues?: { path: string; message: string }[];
  recipes?: string[];
  groups?: string[];
  terms?: string[];
}

export class CurationError extends Error {
  constructor(
    public readonly code: CurationErrorCode,
    message: string,
    public readonly details: CurationErrorDetails = {},
  ) {
    super(message);
    this.name = "CurationError";
  }
}

export class NotFoundError extends CurationError {
  constructor(message: string, slug?: string) {
    super("not_found", message, slug ? { slug } : {});
    this.name = "NotFoundError";
  }
}

/**
 * The target is already on the homepage (epic 31, D2): `slug_conflict`, naming
 * the featured entry that holds it, so `unfeature <slug>` or `again` is the
 * caller's next move.
 */
export class AlreadyFeaturedError extends CurationError {
  constructor(target: string, existing: string) {
    super(
      "slug_conflict",
      `${target} is already featured as "${existing}". Pass again (--again) to feature it a second time.`,
      { slug: existing },
    );
    this.name = "AlreadyFeaturedError";
  }
}

export class ValidationError extends CurationError {
  constructor(message: string, issues?: { path: string; message: string }[]) {
    super("validation", message, issues ? { issues } : {});
    this.name = "ValidationError";
  }
}

/**
 * A slug that names no recipe. The `--force` hint is the default because the
 * group seats, which can store a dangling item, were its first callers; the
 * shopping list (35c), which has nothing to add from a missing recipe, passes
 * `{forceHint: false}`.
 */
export class UnknownRecipeError extends CurationError {
  constructor(
    recipes: string[],
    { forceHint = true }: { forceHint?: boolean } = {},
  ) {
    super(
      "unknown_recipe",
      `No recipe at ${recipes.length === 1 ? "slug" : "slugs"}: ${recipes.join(", ")}.` +
        (forceHint ? " Pass --force to add it anyway." : ""),
      { recipes },
    );
    this.name = "UnknownRecipeError";
  }
}

/**
 * `UnknownRecipeError`'s twin, whose `--force` hint is asked for rather than
 * assumed.
 *
 * Featuring has no force: a feature whose target does not exist renders as an
 * empty card with a borrowed name that was never borrowed, which is not a
 * legitimate state the way a dangling *group item* is (D3). So the default
 * message stops at the fact rather than offering a way past it.
 *
 * A group item naming a missing group *is* the dangling case (23c/T31), and
 * there the hint is the whole answer — so `checkItems` constructs this with
 * `{forceHint: true}`, and so does `assignTerm` (35-D10) for an `add` naming
 * a group that does not exist yet.
 */
export class UnknownGroupError extends CurationError {
  constructor(
    groups: string[],
    { forceHint = false }: { forceHint?: boolean } = {},
  ) {
    super(
      "unknown_group",
      `No group at ${groups.length === 1 ? "slug" : "slugs"}: ${groups.join(", ")}.` +
        (forceHint ? " Pass --force to add it anyway." : ""),
      { groups },
    );
    this.name = "UnknownGroupError";
  }
}

/**
 * A slug that named no term **record** (24c).
 *
 * No `forceHint` parameter at all, where `UnknownGroupError` takes one: the
 * only caller is `feature`, which has no `--force` on any of its three targets,
 * and 24e's term seats will not gain one either — a dangling *assignment* is a
 * bare string on a carrier and never reaches this error, while a dangling
 * *record reference* is the state nothing repairs.
 */
export class UnknownTermError extends CurationError {
  constructor(terms: string[]) {
    super(
      "unknown_term",
      `No term record at ${terms.length === 1 ? "slug" : "slugs"}: ${terms.join(", ")}.`,
      { terms },
    );
    this.name = "UnknownTermError";
  }
}

/**
 * A sub-group item that would make a group contain itself (23c/D17).
 *
 * `groups` is the **path**, first and last element the group being written:
 * `["b", "a", "b"]` reads as "b, inside a, inside b". A self-reference is the
 * shortest of them, `["x", "x"]`.
 *
 * There is no `--force`. The other two content failures are forceable because
 * what they describe — a slug that names nothing — is a state every page
 * already renders; a cycle is not a state at all, and the render walk that
 * follows sub-groups for a thumbnail would only be saved from it by the bounds
 * it carries for hand-edited files (T35).
 */
export class GroupCycleError extends CurationError {
  constructor(groups: string[], message?: string) {
    super(
      "group_cycle",
      message ?? `That would put a group inside itself: ${groups.join(" → ")}.`,
      { groups },
    );
    this.name = "GroupCycleError";
  }
}

/**
 * A term `parent` that would make a term its own ancestor (31c).
 *
 * `terms` is the path, read like `GroupCycleError`'s: `["a", "b", "a"]` is "a
 * would sit under b, which already sits under a". `parent === slug` is the
 * shortest, `["a", "a"]` — the case `24-T8` names, because the engine's
 * candidate scan would make such a term its own dependent.
 */
export class TermCycleError extends CurationError {
  constructor(terms: string[], message?: string) {
    super(
      "term_cycle",
      message ??
        `That would put a term underneath itself: ${terms.join(" → ")}.`,
      { terms },
    );
    this.name = "TermCycleError";
  }
}

/**
 * A term that still has carriers, refused a delete (31c).
 *
 * The carriers ride the details as `recipes` / `groups`, so a caller can see
 * exactly what `unassign: true` would touch before it asks for it.
 */
export class TermInUseError extends CurationError {
  constructor(slug: string, recipes: string[], groups: string[]) {
    const parts = [
      recipes.length > 0
        ? `${recipes.length} ${recipes.length === 1 ? "recipe" : "recipes"}`
        : undefined,
      groups.length > 0
        ? `${groups.length} ${groups.length === 1 ? "group" : "groups"}`
        : undefined,
    ].filter(Boolean);
    super(
      "term_in_use",
      `Term "${slug}" is still carried by ${parts.join(" and ")}. ` +
        "Pass unassign to remove the tag from them first, or merge the term into another.",
      {
        slug,
        ...(recipes.length > 0 ? { recipes } : {}),
        ...(groups.length > 0 ? { groups } : {}),
      },
    );
    this.name = "TermInUseError";
  }
}

export class ImportError extends CurationError {
  constructor(message: string) {
    super("import_failed", message);
    this.name = "ImportError";
  }
}

/**
 * The SSRF guard refused a URL (46a): `guardedFetch` throws it for the URL
 * asked for and for every redirect hop, the import routes before a job
 * starts. The message is a plain sentence for a person; `detail` is the
 * guard's own (`urlGuard.ts`), and `toolCode` the agent's code for it
 * (`forbidden`, or `usage` for another scheme asked for).
 */
export class UrlRefusedError extends CurationError {
  constructor(
    message: string,
    public readonly detail: string,
    public readonly toolCode: "usage" | "forbidden",
  ) {
    super("url_refused", message);
    this.name = "UrlRefusedError";
  }
}

export class NoGitIdentityError extends CurationError {
  constructor(contentDirectory: string) {
    super(
      "no_git_identity",
      `The content repository at ${contentDirectory} has no committer identity. ` +
        `Set one with \`git -C ${contentDirectory} config user.email you@example.com\` ` +
        `(and user.name), or export GIT_COMMITTER_EMAIL.`,
    );
    this.name = "NoGitIdentityError";
  }
}

/* --- git (23d/D21) ------------------------------------------------------- */

/**
 * The four git failures share `CurationErrorDetails` with everything else and
 * add no field to it: the hash, the branch and the remote all belong in the
 * message, because there is nothing a caller *does* with them programmatically
 * — a revert that conflicted is not retried with different arguments, it is
 * resolved by a person in `/git`. That is also what keeps the HTTP backend's
 * `rehydrate` unchanged (D21).
 */
export class NotARepoError extends CurationError {
  constructor(contentDirectory: string) {
    super(
      "not_a_repo",
      `The content directory at ${contentDirectory} is not a Git repository, so it has no history. ` +
        `Initialize one from Settings → Git.`,
    );
    this.name = "NotARepoError";
  }
}

export class DirtyTreeError extends CurationError {
  constructor(message: string) {
    super("dirty_tree", message);
    this.name = "DirtyTreeError";
  }
}

export class GitConflictError extends CurationError {
  constructor(message: string) {
    super("git_conflict", message);
    this.name = "GitConflictError";
  }
}

export class BadRevisionError extends CurationError {
  constructor(message: string) {
    super("bad_revision", message);
    this.name = "BadRevisionError";
  }
}

export class UnauthenticatedError extends CurationError {
  constructor(message = "Authentication required") {
    super("unauthenticated", message);
    this.name = "UnauthenticatedError";
  }
}

export class ForbiddenError extends CurationError {
  constructor(
    message = "This token is read-only; the request needs a write-scoped token.",
  ) {
    super("forbidden", message);
    this.name = "ForbiddenError";
  }
}

/**
 * A job cancelled while it ran (37c): what `runJob` throws in place of the
 * abort's reason — a plain `Error` ("interrupted (SIGINT)") that every
 * transport would otherwise call `internal`.
 */
export class CancelledError extends CurationError {
  constructor(message = "the job was cancelled") {
    super("cancelled", message);
    this.name = "CancelledError";
  }
}

/** A retry of a job that is still live, or already running again (37c review). */
export class JobLiveError extends CurationError {
  constructor(message: string) {
    super("job_live", message);
    this.name = "JobLiveError";
  }
}

export class UsageError extends CurationError {
  constructor(message: string) {
    super("usage", message);
    this.name = "UsageError";
  }
}

export interface ErrorObject {
  error: {
    code: CurationErrorCode;
    message: string;
    slug?: string;
    issues?: { path: string; message: string }[];
    recipes?: string[];
    groups?: string[];
    terms?: string[];
    /**
     * What the failed job had found worth saying before it failed (epic 37,
     * 37a review) — D6's "ran 2% on the GPU" behind a model's timeout.
     */
    warnings?: string[];
    /**
     * The job the failure ran in (37c), so its step log is one `jobs show`
     * or `/jobs/<id>` away.
     */
    job?: string;
  };
}

/** A failure's carried warnings (`withWarnings`), if any. */
export function warningsOf(error: unknown): string[] | undefined {
  if (!error || typeof error !== "object") return undefined;
  const warnings = (error as { warnings?: unknown }).warnings;
  if (!Array.isArray(warnings)) return undefined;
  const strings = warnings.filter(
    (warning): warning is string => typeof warning === "string",
  );
  return strings.length ? strings : undefined;
}

/**
 * `error` with `warnings` attached (once each, after any it carries), so
 * every transport's error object says them: `toErrorObject` reads them
 * back. A **copy** — same prototype, so `instanceof` and the code hold —
 * never the thrown object itself, which may be an abort reason another
 * caller shares. No warnings, or a thrown non-object, answers `error`
 * as it is.
 */
export function withWarnings<E>(error: E, warnings: readonly string[]): E {
  if (warnings.length === 0 || !error || typeof error !== "object") {
    return error;
  }
  const merged = [...(warningsOf(error) ?? [])];
  for (const warning of warnings) {
    if (!merged.includes(warning)) merged.push(warning);
  }
  const copy = Object.create(Object.getPrototypeOf(error)) as E;
  for (const key of Reflect.ownKeys(error)) {
    Object.defineProperty(
      copy,
      key,
      Object.getOwnPropertyDescriptor(error, key)!,
    );
  }
  Object.defineProperty(copy, "warnings", {
    value: merged,
    enumerable: true,
    writable: true,
    configurable: true,
  });
  return copy;
}

/** The job a failure ran in (`withJob`), if any. */
export function jobOf(error: unknown): string | undefined {
  if (!error || typeof error !== "object") return undefined;
  const job = (error as { job?: unknown }).job;
  return typeof job === "string" && job ? job : undefined;
}

/**
 * `error` with the job it ran in as `job` (37c), so every transport's error
 * object names it: `toErrorObject` reads it back. A copy, as `withWarnings`
 * makes one; a thrown non-object answers as it is.
 */
export function withJob<E>(error: E, job: string | undefined): E {
  if (!job || !error || typeof error !== "object") return error;
  if (jobOf(error) === job) return error;
  const copy = Object.create(Object.getPrototypeOf(error)) as E;
  for (const key of Reflect.ownKeys(error)) {
    Object.defineProperty(
      copy,
      key,
      Object.getOwnPropertyDescriptor(error, key)!,
    );
  }
  Object.defineProperty(copy, "job", {
    value: job,
    enumerable: true,
    writable: true,
    configurable: true,
  });
  return copy;
}

/** zod's issue list, flattened to something a terminal and a JSON body agree on. */
export function issuesOf(
  error: z.ZodError,
): { path: string; message: string }[] {
  return error.issues.map((issue) => ({
    path: issue.path.map(String).join(".") || "(root)",
    message: issue.message,
  }));
}

/**
 * The single object a failed command prints.
 *
 * Everything unrecognized becomes `internal` rather than leaking a stack: the
 * CLI's contract is "exactly one JSON object on stdout", and an unmapped throw
 * is still an answer.
 */
export function toErrorObject(error: unknown): ErrorObject {
  const object = errorObjectOf(error);
  const warnings = warningsOf(error);
  const job = jobOf(error);
  if (!warnings && !job) return object;
  return {
    error: {
      ...object.error,
      ...(warnings ? { warnings } : {}),
      ...(job ? { job } : {}),
    },
  };
}

function errorObjectOf(error: unknown): ErrorObject {
  /*
   * Another item's former slug (the former-slug redirects): still
   * `slug_conflict` — the retry a caller plans for is the same, another
   * slug — but the message says whose it was and how to take it anyway, and
   * the owner rides in `recipes` / `groups` as an unknown slug's would.
   */
  if (error instanceof FormerSlugConflictError) {
    const kind = error.contentType === "groups" ? "group" : "recipe";
    return {
      error: {
        code: "slug_conflict",
        message: `"${error.slug}" is a former slug of the ${kind} "${error.owner}": links to /${kind}/${error.slug} redirect there. Pick another slug, or pass reuseFormerSlug: true (--reuse-former-slug) to take it — those links will then open this ${kind} instead.`,
        slug: error.slug,
        ...(kind === "group"
          ? { groups: [error.owner] }
          : { recipes: [error.owner] }),
      },
    };
  }
  if (error instanceof SlugConflictError) {
    return {
      error: {
        code: "slug_conflict",
        message: error.message,
        slug: error.slug,
      },
    };
  }
  if (error instanceof CurationError) {
    return {
      error: {
        code: error.code,
        message: error.message,
        ...(error.details.slug ? { slug: error.details.slug } : {}),
        ...(error.details.issues ? { issues: error.details.issues } : {}),
        ...(error.details.recipes ? { recipes: error.details.recipes } : {}),
        ...(error.details.groups ? { groups: error.details.groups } : {}),
        ...(error.details.terms ? { terms: error.details.terms } : {}),
      },
    };
  }
  /*
   * The engine's three write refusals (epic 34, D7/D10), which arrive from
   * below this layer like `SlugConflictError` does. Their messages already
   * say what happened and what to do, so they pass through as they are.
   */
  if (error instanceof RepositoryBusyError) {
    return { error: { code: "busy", message: error.message } };
  }
  if (error instanceof CommitConflictError) {
    return { error: { code: "git_conflict", message: error.message } };
  }
  if (error instanceof MergeInProgressError) {
    return { error: { code: "dirty_tree", message: error.message } };
  }
  /* Newer code wrote the record: this one can't take the change. */
  if (error instanceof NewerRecordError) {
    return {
      error: { code: "validation", message: error.message, slug: error.slug },
    };
  }
  if (error instanceof z.ZodError) {
    return {
      error: {
        code: "validation",
        message: "Invalid input",
        issues: issuesOf(error),
      },
    };
  }
  if ((error as NodeJS.ErrnoException)?.code === "ENOENT") {
    return {
      error: {
        code: "not_found",
        message: (error as Error).message,
      },
    };
  }
  return {
    error: {
      code: "internal",
      message: error instanceof Error ? error.message : String(error),
    },
  };
}

/**
 * 2 for a slug conflict, 75 for `busy`, 1 for everything else.
 *
 * A conflict is the one failure a caller routinely *plans* for — the curator
 * skill retries with a different slug rather than stopping — so it is worth a
 * code of its own that a shell can branch on without parsing stdout. `busy`
 * (34d) is the other: the same command again after a short wait is the
 * answer, so it gets sysexits' `EX_TEMPFAIL`, which is what a script's retry
 * loop already tests for.
 */
export function exitCodeFor(error: unknown): 1 | 2 | 75 {
  const { code } = toErrorObject(error).error;
  if (code === "slug_conflict") return 2;
  if (code === "busy") return 75;
  return 1;
}

/**
 * Whether `error` is the repository's write lock refusing (D10), from below
 * this layer or rehydrated from an editor's 503.
 */
export function isBusyError(error: unknown): boolean {
  return (
    error instanceof RepositoryBusyError ||
    (error instanceof CurationError && error.code === "busy")
  );
}
