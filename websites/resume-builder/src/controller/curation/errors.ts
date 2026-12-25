/**
 * How the command line and the MCP server say that something didn't work.
 *
 * One vocabulary for both: `{error: {code, message, …}}`. A message never
 * carries what a resume holds, only its slug and the names of fields.
 */
import {
  ContentChangedError,
  ContentGoneError,
  SlugConflictError,
} from "@discontent/cms/content/errors";
import { InvalidSlugError } from "@discontent/cms/content/filesystem";
import { MergeInProgressError } from "@discontent/cms/git/commit";
import { RepositoryBusyError } from "@discontent/cms/git/writeLock";
import { ZodError } from "zod";

export type ResumeErrorCode =
  /** Input the schema refuses; `issues` names each field. */
  | "validation"
  | "not_found"
  /** Another resume is already at that slug. */
  | "slug_conflict"
  /** It was edited since the version the caller read. Read it again. */
  | "changed"
  /** Another write is under way; the same call after a moment is the answer. */
  | "busy"
  /** The content repository is in the middle of a merge or the like. */
  | "dirty_tree"
  /** The content repository has no name and email to commit with. */
  | "no_git_identity"
  | "usage"
  | "internal";

export interface ResumeErrorObject {
  error: {
    code: ResumeErrorCode;
    message: string;
    slug?: string;
    issues?: { path: string; message: string }[];
  };
}

export class ResumeError extends Error {
  constructor(
    readonly code: ResumeErrorCode,
    message: string,
    readonly details: Omit<ResumeErrorObject["error"], "code" | "message"> = {},
  ) {
    super(message);
    this.name = "ResumeError";
  }
}

export function toErrorObject(error: unknown): ResumeErrorObject {
  const answer = (
    code: ResumeErrorCode,
    message: string,
    details: ResumeError["details"] = {},
  ) => ({ error: { code, message, ...details } });

  if (error instanceof ResumeError) {
    return answer(error.code, error.message, error.details);
  }
  if (error instanceof ZodError) {
    return answer(
      "validation",
      "Nothing was saved: some fields can't be used.",
      {
        issues: error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      },
    );
  }
  if (error instanceof SlugConflictError) {
    return answer(
      "slug_conflict",
      `Nothing was saved: another resume is already at "${error.slug}".`,
      { slug: error.slug },
    );
  }
  if (error instanceof ContentChangedError) {
    /* Never `error.current`: it is the whole resume, contact details included. */
    return answer("changed", `${error.message} Read it again first.`, {
      slug: error.slug,
    });
  }
  if (error instanceof ContentGoneError || error instanceof InvalidSlugError) {
    return answer("not_found", `There is no resume at "${error.slug}".`, {
      slug: error.slug,
    });
  }
  if (error instanceof RepositoryBusyError) {
    return answer("busy", `Nothing was saved. ${error.message}`);
  }
  if (error instanceof MergeInProgressError) {
    return answer("dirty_tree", `Nothing was saved. ${error.message}`);
  }
  if (error instanceof SyntaxError) {
    /* The parser's message quotes the file, which may be the phone number. */
    return answer("internal", "That resume's file isn't valid JSON.");
  }
  return answer(
    "internal",
    error instanceof Error ? error.message : String(error),
  );
}
