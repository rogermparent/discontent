"use server";

/**
 * "Get ready to cook" (65i), on the edit page and the new-recipe form: start
 * a `ready` job over what the form holds now (a draft — the new recipe has
 * no slug yet, and the edit page's typing since load counts) and answer its
 * id at once; the strip's live panel follows it, as Add groups' does. A job
 * with no record (38-Tb5) answers through a bounded long-poll. Signed in,
 * as every editor action; nothing is written (Save, or Create, is).
 */
import { z } from "zod";
import { authenticateUser } from "recipe-editor/controller/actions/shared";
import type {
  ReadyDraft,
  ReadyProposal,
} from "recipe-editor/controller/curation/readyToCook";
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

/** A form's lists hold at most this many rows (a sanity bound, not a rule). */
const MAX_ROWS = 400;
const MAX_TEXT = 4_000;
const MAX_MINUTES = 100_000;

/* What a proposal reads: each line's text, a heading's mark, a group's
 * name and its steps' text, name and stored uses (a stored list is kept),
 * the times and the yield. The form keeps its own objects: the answer is
 * laid over them by text, in the browser. */
const LineSchema = z.object({
  ingredient: z.string().max(MAX_TEXT),
  type: z.literal("heading").optional(),
  choice: z.string().max(MAX_TEXT).optional(),
});
const StepSchema = z.object({
  text: z.string().max(MAX_TEXT),
  name: z.string().max(MAX_TEXT).optional(),
  uses: z.array(z.string().max(MAX_TEXT)).max(MAX_ROWS).optional(),
  prep: z
    .array(
      z.object({
        name: z.string().max(MAX_TEXT).optional(),
        note: z.string().max(MAX_TEXT).optional(),
        uses: z.array(z.string().max(MAX_TEXT)).max(MAX_ROWS).optional(),
      }),
    )
    .max(MAX_ROWS)
    .optional(),
});
const EntrySchema = z.union([
  z.object({
    name: z.string().max(MAX_TEXT),
    instructions: z.array(StepSchema).max(MAX_ROWS),
    choice: z.string().max(MAX_TEXT).optional(),
  }),
  StepSchema,
]);
const SectionSchema = z.object({
  name: z.string().max(MAX_TEXT).optional(),
  lines: z.array(z.string().max(MAX_TEXT)).max(MAX_ROWS),
});
const DraftSchema = z.object({
  url: z.string().max(2_048).optional(),
  name: z.string().max(MAX_TEXT).optional(),
  ingredients: z.array(LineSchema).max(MAX_ROWS),
  instructions: z.array(EntrySchema).max(MAX_ROWS),
  prepTime: z.number().min(0).max(MAX_MINUTES).optional(),
  cookTime: z.number().min(0).max(MAX_MINUTES).optional(),
  totalTime: z.number().min(0).max(MAX_MINUTES).optional(),
  recipeYield: z.string().max(MAX_TEXT).optional(),
  /* The card's groups the import read (62n): laid with no fetch. Only a
   * card's — a model's or the steps' are never taken from a client. */
  sourceGroups: z
    .object({
      how: z.literal("card"),
      by: z.string().max(200),
      ingredients: z.array(SectionSchema).max(MAX_ROWS).optional(),
      steps: z.array(SectionSchema).max(MAX_ROWS).optional(),
    })
    .optional(),
});

/** Start getting the form's recipe ready to cook. */
export async function readyStartAction(
  draft: ReadyDraft,
): Promise<ReadyStartState> {
  if (!(await authenticateUser())) {
    return { message: "Sign in to get a recipe ready to cook." };
  }
  const parsed = DraftSchema.safeParse(draft);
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
