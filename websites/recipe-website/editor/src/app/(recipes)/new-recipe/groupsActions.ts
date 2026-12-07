"use server";

/**
 * "Add groups from the source" (62n), on the new-recipe form and the edit
 * page: start a `fill-groups` job over the lines the form holds now (a
 * draft — the new recipe has no slug yet, and the edit page's typing since
 * load counts) and answer its id at once; the form's live panel follows it,
 * as Fill gaps' does. A job with no record (38-Tb5) answers through a
 * bounded long-poll. Signed in, as every editor action; nothing is written
 * (the form's Save, or Create, is the write).
 */
import { z } from "zod";
import { authenticateUser } from "recipe-editor/controller/actions/shared";
import type {
  FillGroupsResult,
  GroupsDraft,
} from "recipe-editor/controller/curation/fillGroups";
import { startSpec } from "recipe-editor/controller/jobs/kinds";
import {
  keepUnstored,
  waitUnstored,
} from "recipe-editor/controller/jobs/unstored";

export interface GroupsStartState {
  job?: string;
  /** False: the job has no record (38-Tb5) — ask `groupsResultAction`. */
  stored?: boolean;
  message?: string;
}

export interface GroupsOutcome {
  /** Still running after the wait: ask again. */
  pending?: true;
  result?: FillGroupsResult;
  message?: string;
  cancelled?: true;
}

/** A form's lists hold at most this many rows (a sanity bound, not a rule). */
const MAX_ROWS = 400;
const MAX_TEXT = 4_000;

/* Only what a grouping reads: each line's text, a heading's mark, a
 * group's name and its steps' text. The form keeps its own objects: the
 * job's answer is laid over them by text, in the browser. */
const LineSchema = z.object({
  ingredient: z.string().max(MAX_TEXT),
  type: z.literal("heading").optional(),
});
const StepSchema = z.object({ text: z.string().max(MAX_TEXT) });
const EntrySchema = z.union([
  z.object({
    name: z.string().max(MAX_TEXT),
    instructions: z.array(StepSchema).max(MAX_ROWS),
  }),
  StepSchema,
]);
const DraftSchema = z.object({
  url: z.string().max(2_048),
  ingredients: z.array(LineSchema).max(MAX_ROWS),
  instructions: z.array(EntrySchema).max(MAX_ROWS),
});

/** Start reading the groups of `draft.url` for the lines in `draft`. */
export async function groupsStartAction(
  draft: GroupsDraft,
): Promise<GroupsStartState> {
  if (!(await authenticateUser())) {
    return { message: "Sign in to add groups." };
  }
  const parsed = DraftSchema.safeParse(draft);
  if (!parsed.success)
    return { message: "The form's lines could not be read." };
  if (!/^https?:\/\//i.test(parsed.data.url.trim())) {
    return {
      message: "The recipe has no source page to read its groups from.",
    };
  }
  const clean: GroupsDraft = {
    url: parsed.data.url.trim(),
    ingredients: parsed.data.ingredients.map((line) => ({
      ingredient: line.ingredient,
      ...(line.type ? { type: line.type } : {}),
    })),
    instructions: parsed.data.instructions.map((entry) =>
      "instructions" in entry
        ? {
            name: entry.name,
            instructions: entry.instructions.map((step) => ({
              text: step.text,
            })),
          }
        : { text: entry.text },
    ),
  };
  try {
    const { job, stored, done } = await startSpec(
      { kind: "fill-groups", draft: clean },
      {},
    );
    if (stored) return { job };
    keepUnstored(job, done);
    return { job, stored: false };
  } catch (error) {
    return { message: error instanceof Error ? error.message : String(error) };
  }
}

/** A recordless grouping's outcome (39a's long-poll, as `fillResultAction`). */
export async function groupsResultAction(job: string): Promise<GroupsOutcome> {
  if (!(await authenticateUser())) {
    return { message: "Sign in to add groups." };
  }
  const answer =
    typeof job === "string"
      ? await waitUnstored<FillGroupsResult & { job: string }>(job)
      : ({ status: "missing" } as const);
  switch (answer.status) {
    case "missing":
      return {
        message: `Job ${String(job)} is not running in this editor any more — add the groups again.`,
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
