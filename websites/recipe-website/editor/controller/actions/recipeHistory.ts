"use server";

import {
  ContentChangedError,
  ContentGoneError,
} from "@discontent/cms/content/errors";
import { z } from "zod";
import { curationContextFor } from "../apiContext";
import { NotFoundError, toErrorObject } from "../curation/errors";
import { putBackRecipe } from "../recipeHistory";
import { authenticateUser } from "./shared";

export type PutBackOutcome =
  | { ok: true }
  /** Something else saved the recipe since the page was read. */
  | { changed: true }
  | { error: string };

const Input = z.strictObject({
  slug: z.string().min(1).max(300),
  commit: z.string().min(1).max(64),
  parts: z.array(z.string().max(40)).min(1).max(40),
  base: z.string().min(1).max(64),
});

/** "Put it back" on a recipe's earlier version: one new save. */
export async function putBackVersion(input: unknown): Promise<PutBackOutcome> {
  const parsed = Input.safeParse(input);
  if (!parsed.success) return { error: "Pick what to put back." };
  const email = await authenticateUser();
  if (!email) return { error: "Sign in to put a version back." };
  const { slug, ...rest } = parsed.data;
  try {
    await putBackRecipe(curationContextFor(email), slug, rest);
    return { ok: true };
  } catch (error) {
    if (error instanceof ContentChangedError) return { changed: true };
    if (error instanceof ContentGoneError || error instanceof NotFoundError) {
      return {
        error:
          "This recipe was renamed or deleted since you opened this page, so nothing was put back.",
      };
    }
    return { error: toErrorObject(error).error.message };
  }
}
