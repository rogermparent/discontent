/**
 * How a site's command line and MCP server say that something didn't work.
 *
 * One vocabulary for both: `{error: {code, message, …}}`. A message never
 * carries what an item holds, only its slug and the names of fields: what a
 * tool answers leaves this machine.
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

export type ToolErrorCode =
  /** Input the schema refuses; `issues` names each field. */
  | "validation"
  | "not_found"
  /** Another item is already at that slug. */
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

export interface ToolErrorObject {
  error: {
    code: ToolErrorCode;
    message: string;
    slug?: string;
    issues?: { path: string; message: string }[];
  };
}

export class ToolError extends Error {
  constructor(
    readonly code: ToolErrorCode,
    message: string,
    readonly details: Omit<ToolErrorObject["error"], "code" | "message"> = {},
  ) {
    super(message);
    this.name = "ToolError";
  }
}

export function toErrorObject(error: unknown): ToolErrorObject {
  const answer = (
    code: ToolErrorCode,
    message: string,
    details: ToolError["details"] = {},
  ) => ({ error: { code, message, ...details } });

  if (error instanceof ToolError) {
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
      `Nothing was saved: something is already at "${error.slug}".`,
      { slug: error.slug },
    );
  }
  if (error instanceof ContentChangedError) {
    /* Never `error.current`: it is the whole item, withheld fields included. */
    return answer("changed", `${error.message} Read it again first.`, {
      slug: error.slug,
    });
  }
  if (error instanceof ContentGoneError || error instanceof InvalidSlugError) {
    return answer("not_found", `There is nothing at "${error.slug}".`, {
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
    /* The parser's message quotes the file it was reading. */
    return answer("internal", "The stored file isn't valid JSON.");
  }
  return answer(
    "internal",
    error instanceof Error ? error.message : String(error),
  );
}
