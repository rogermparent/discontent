"use server";

/**
 * "Read everything" on the edit page and the new-recipe form: start one
 * `read-all` job over the recipe as the form holds it, hand a recordless
 * job's outcome back through the bounded long-poll (38-Tb5), and keep the
 * nutrition values an accept takes. Signed in, as every editor action. The
 * recipe itself is written by the form's own Save.
 */
import { authenticateUser } from "recipe-editor/controller/actions/shared";
import { curationContextFor } from "recipe-editor/controller/apiContext";
import { ReadAllDraftSchema } from "recipe-editor/controller/curation/readyDraft";
import type { NutritionValues } from "recipe-editor/controller/curation/readAllReview";
import { corpusOf, startSpec } from "recipe-editor/controller/jobs/kinds";
import {
  keepUnstored,
  waitUnstored,
} from "recipe-editor/controller/jobs/unstored";
import type {
  ReadAllDraft,
  ReadAllResult,
} from "recipe-editor/controller/readAll";
import { saveNutritionToBankAction } from "../recipe/[slug]/edit/nutritionActions";

export interface ReadAllStart {
  job?: string;
  /** False: the job has no record (38-Tb5); ask `readAllResultAction`. */
  stored?: boolean;
  message?: string;
}

export interface ReadAllOutcome {
  /** Still running after the wait: ask again. */
  pending?: true;
  result?: ReadAllResult;
  message?: string;
  cancelled?: true;
}

const SIGN_IN = "Sign in to read a recipe with AI.";

/** Start the read; `slug` is the edit page's recipe, none for a new one. */
export async function readAllStartAction(
  slug: string | undefined,
  draft: ReadAllDraft,
): Promise<ReadAllStart> {
  const email = await authenticateUser();
  if (!email) return { message: SIGN_IN };
  const parsed = ReadAllDraftSchema.safeParse(draft);
  if (!parsed.success || (slug !== undefined && typeof slug !== "string")) {
    return { message: "The form's recipe could not be read." };
  }
  const { url, ...rest } = parsed.data;
  try {
    const ctx = curationContextFor(email);
    const { job, stored, done } = await startSpec(
      {
        kind: "read-all",
        ...corpusOf(ctx),
        ...(slug ? { slug } : {}),
        draft: {
          ...rest,
          ...(url && /^https?:\/\//i.test(url) ? { url } : {}),
        },
      },
      { ctx },
    );
    if (stored) return { job };
    keepUnstored(job, done);
    return { job, stored: false };
  } catch (error) {
    return { message: error instanceof Error ? error.message : String(error) };
  }
}

export async function readAllResultAction(
  job: string,
): Promise<ReadAllOutcome> {
  if (!(await authenticateUser())) return { message: SIGN_IN };
  const answer =
    typeof job === "string"
      ? await waitUnstored<ReadAllResult & { job: string }>(job)
      : ({ status: "missing" } as const);
  switch (answer.status) {
    case "missing":
      return {
        message:
          "That read is not running in this editor any more. Read again.",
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

/**
 * Keep the nutrition values an accept took, each checked as "Save to the
 * bank" checks it. Pressing again after a failure keeps the rest: a value
 * kept already changes nothing.
 */
export async function keepNutritionAction(
  values: NutritionValues,
): Promise<{ ok: true } | { message: string }> {
  if (!(await authenticateUser())) return { message: SIGN_IN };
  if (!Array.isArray(values)) return { message: "Those values can't be read." };
  for (const { key, per100g, each } of values) {
    const saved = await saveNutritionToBankAction({
      key,
      ...(per100g ? { per100g } : {}),
      ...(each ? { each } : {}),
    });
    if (!saved.said) {
      return { message: saved.message ?? `Nothing was kept for ${key}.` };
    }
  }
  return { ok: true };
}
