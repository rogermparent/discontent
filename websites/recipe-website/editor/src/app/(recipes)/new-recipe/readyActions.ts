"use server";

/**
 * "Get ready to cook" (65i), on the edit page and the new-recipe form: start
 * a `ready` job over what the form holds now (a draft — the new recipe has
 * no slug yet, and the edit page's typing since load counts) and answer its
 * id at once; the strip's live panel follows it, as Add groups' does. A job
 * with no record (38-Tb5) answers through a bounded long-poll. Signed in,
 * as every editor action; nothing is written (Save, or Create, is).
 */
import { authenticateUser } from "recipe-editor/controller/actions/shared";
import type {
  ReadyDraft,
  ReadyProposal,
} from "recipe-editor/controller/curation/readyToCook";
import { ReadyDraftSchema } from "recipe-editor/controller/curation/readyDraft";
import { startSpec } from "recipe-editor/controller/jobs/kinds";
import {
  keepUnstored,
  waitUnstored,
} from "recipe-editor/controller/jobs/unstored";

export interface ReadyStartState {
  job?: string;
  /** False: the job has no record (38-Tb5) — ask `readyResultAction`. */
  stored?: boolean;
  message?: string;
}

export interface ReadyOutcome {
  /** Still running after the wait: ask again. */
  pending?: true;
  result?: ReadyProposal;
  message?: string;
  cancelled?: true;
}

/** Start getting the form's recipe ready to cook. */
export async function readyStartAction(
  draft: ReadyDraft,
): Promise<ReadyStartState> {
  if (!(await authenticateUser())) {
    return { message: "Sign in to get a recipe ready to cook." };
  }
  const parsed = ReadyDraftSchema.safeParse(draft);
  if (!parsed.success) {
    return { message: "The form's recipe could not be read." };
  }
  const url = parsed.data.url?.trim();
  const clean: ReadyDraft = {
    ...parsed.data,
    ...(url && /^https?:\/\//i.test(url) ? { url } : { url: undefined }),
  };
  if (!clean.url) delete clean.url;
  try {
    const { job, stored, done } = await startSpec(
      { kind: "ready", draft: clean },
      {},
    );
    if (stored) return { job };
    keepUnstored(job, done);
    return { job, stored: false };
  } catch (error) {
    return { message: error instanceof Error ? error.message : String(error) };
  }
}

/** A recordless proposal's outcome (39a's long-poll, as Add groups'). */
export async function readyResultAction(job: string): Promise<ReadyOutcome> {
  if (!(await authenticateUser())) {
    return { message: "Sign in to get a recipe ready to cook." };
  }
  const answer =
    typeof job === "string"
      ? await waitUnstored<ReadyProposal & { job: string }>(job)
      : ({ status: "missing" } as const);
  switch (answer.status) {
    case "missing":
      return {
        message: `Job ${String(job)} is not running in this editor any more — press Get ready to cook again.`,
      };
    case "pending":
      return { pending: true };
    case "done":
      return { result: answer.value };
    default: {
      const { error } = answer;
      const cancelled =
        !!error &&
        typeof error === "object" &&
        (error as { code?: unknown }).code === "cancelled";
      return {
        message: error instanceof Error ? error.message : String(error),
        ...(cancelled ? { cancelled: true as const } : {}),
      };
    }
  }
}
