"use server";

import { z } from "zod";
import {
  REREAD_MAX,
  type RereadPreview,
  type RereadSaved,
} from "recipe-website-common/util/rereadTags";
import { curationContextFor } from "../apiContext";
import { toErrorObject } from "../curation/errors";
import { previewReread, saveReread } from "../rereadTags";
import { authenticateUser } from "./shared";

/*
 * 71d: the server actions behind "Re-read tags" (the recipe page, and the
 * selection on `/search`). Signed in only, the reading too: it is the
 * editor's own tool, and up to 500 files of work.
 */

const SIGN_IN = "Sign in to change tags.";

const Slugs = z.array(z.string().min(1)).min(1).max(REREAD_MAX);
const Tags = z.array(z.string().min(1)).max(50);
const Picks = z
  .array(z.object({ slug: z.string().min(1), add: Tags, remove: Tags }))
  .min(1)
  .max(REREAD_MAX);

export async function previewTagReread(
  slugs: unknown,
): Promise<RereadPreview | { error: string }> {
  const parsed = Slugs.safeParse(slugs);
  if (!parsed.success) {
    return { error: `Pick between 1 and ${REREAD_MAX} recipes.` };
  }
  const email = await authenticateUser();
  if (!email) return { error: SIGN_IN };
  try {
    return await previewReread(curationContextFor(email), parsed.data);
  } catch (error) {
    return { error: toErrorObject(error).error.message };
  }
}

export async function saveTagReread(
  picks: unknown,
): Promise<RereadSaved | { error: string }> {
  const parsed = Picks.safeParse(picks);
  if (!parsed.success) return { error: "Tick at least one change." };
  const email = await authenticateUser();
  if (!email) return { error: SIGN_IN };
  try {
    return await saveReread(curationContextFor(email), parsed.data);
  } catch (error) {
    return { error: toErrorObject(error).error.message };
  }
}
