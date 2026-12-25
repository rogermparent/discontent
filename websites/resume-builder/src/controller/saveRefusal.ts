import {
  InvalidSlugError,
  getContentItemDirectory,
} from "@discontent/cms/content/filesystem";
import {
  NewerRecordError,
  SlugConflictError,
} from "@discontent/cms/content/errors";
import type { ContentTypeConfig } from "@discontent/cms/content/types";
import { MergeInProgressError } from "@discontent/cms/git/commit";
import { RepositoryBusyError } from "@discontent/cms/git/writeLock";
import { exists } from "fs-extra";
import type { ResumeFormState } from "./formState";
import { resumeContentConfig } from "./resumeContentConfig";

/** Whether another resume already lives at `slug`. */
export async function isSlugTaken(slug: string): Promise<boolean> {
  return exists(
    getContentItemDirectory(
      resumeContentConfig as unknown as ContentTypeConfig,
      slug,
    ),
  );
}

/**
 * The form's answer to a save that was refused, not one that broke: the
 * address is taken or can't be one, the content repository is busy or
 * mid-merge, or a newer version of the site wrote what is there. Anything else
 * is thrown on. An error that leaves the action replaces the page, and the
 * filled-in form with it.
 */
export function saveRefusal(error: unknown): ResumeFormState {
  if (error instanceof SlugConflictError) {
    return {
      errors: { slug: ["Already taken by another resume."] },
      message: `Nothing was saved: another resume is already at "${error.slug}". Change the company, the job, or the slug under Advanced.`,
    };
  }
  if (error instanceof InvalidSlugError) {
    return {
      errors: { slug: ["Not a usable address."] },
      message: `Nothing was saved: "${error.slug}" can't be a resume's address. Type another slug under Advanced.`,
    };
  }
  if (
    error instanceof RepositoryBusyError ||
    error instanceof MergeInProgressError ||
    error instanceof NewerRecordError
  ) {
    return { errors: {}, message: `Nothing was saved. ${error.message}` };
  }
  throw error;
}
