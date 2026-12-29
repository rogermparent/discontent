"use server";

import { z } from "zod";
import { curationContextFor } from "../apiContext";
import { toErrorObject } from "../curation/errors";
import {
  foldRecipe,
  undoFold,
  type UndoFoldResult,
} from "../curation/recipeFold";
import { TAKE_KEYS } from "../curation/recipeFoldTakes";
import { setApart, unsetApart } from "../curation/recipeTwins";
import { authenticateUser } from "./shared";

/*
 * The buttons on `/duplicates`: fold one recipe into another, undo a fold,
 * and say that two are two. Signed in only, and only ever a person's press:
 * no tool of the agents' reaches these.
 */

const SIGN_IN = "Sign in to change recipes.";
const BAD = "That didn’t come through right. Reload the page and try again.";

const Slug = z.string().min(1).max(200);
const Fold = z.strictObject({
  keep: Slug,
  fold: Slug,
  take: z.array(z.enum(TAKE_KEYS)).max(TAKE_KEYS.length),
  version: z.string().min(1).max(200),
});
const Pair = z.tuple([Slug, Slug]);

export type Said<T = object> = ({ ok: true } & T) | { error: string };

async function asPerson<T extends object>(
  run: (ctx: ReturnType<typeof curationContextFor>) => Promise<T>,
): Promise<Said<T>> {
  const email = await authenticateUser();
  if (!email) return { error: SIGN_IN };
  try {
    return { ok: true, ...(await run(curationContextFor(email))) };
  } catch (error) {
    return { error: toErrorObject(error).error.message };
  }
}

export async function foldTwins(
  input: unknown,
): Promise<Said<{ warnings: string[] }>> {
  const parsed = Fold.safeParse(input);
  if (!parsed.success) return { error: BAD };
  return asPerson(async (ctx) => {
    const { warnings } = await foldRecipe(ctx, parsed.data);
    return { warnings };
  });
}

export async function undoTwinFold(
  commit: unknown,
): Promise<Said<UndoFoldResult>> {
  if (typeof commit !== "string") return { error: BAD };
  return asPerson((ctx) => undoFold(ctx, commit));
}

/** `apart`: these are two recipes; not `apart`: ask about them again. */
export async function answerTwins(
  slugs: unknown,
  apart: unknown,
): Promise<Said> {
  const parsed = Pair.safeParse(slugs);
  if (!parsed.success) return { error: BAD };
  return asPerson(async (ctx) => {
    await (apart === true ? setApart : unsetApart)(ctx, parsed.data);
    return {};
  });
}
