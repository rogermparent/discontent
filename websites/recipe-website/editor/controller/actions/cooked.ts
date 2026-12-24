"use server";

import { revalidatePath } from "next/cache";
import { curationContextFor } from "../apiContext";
import { addCooked, removeCooked, updateCooked } from "../curation/cooked";
import type { CurationContext } from "../curation/context";
import { toErrorObject } from "../curation/errors";
import { authenticateUser } from "./shared";

/**
 * The recipe page's "Made it" (71f). Each write is one commit authored by
 * whoever is signed in. The answer says only whether it was saved: the page
 * reads the log per request, and `revalidatePath` sends it back, re-rendered,
 * with the action's own response.
 */
export type CookedResult = { ok: true } | { error: string };

async function cookedWrite(
  recipe: string,
  run: (ctx: CurationContext) => Promise<unknown>,
): Promise<CookedResult> {
  const email = await authenticateUser();
  if (!email) return { error: "Sign in to log what you made." };
  try {
    await run(curationContextFor(email));
  } catch (error) {
    const { code, message, issues } = toErrorObject(error).error;
    if (code === "busy") {
      return {
        error:
          "Another change is being saved. Wait a few seconds and try again.",
      };
    }
    if (code === "unknown_recipe") {
      return { error: "This recipe is gone, so it can't be logged." };
    }
    return { error: issues?.[0]?.message ?? message };
  }
  revalidatePath(`/recipe/${recipe}`);
  return { ok: true };
}

/** What the form holds; the seat checks it. */
export interface CookedFields {
  date: string;
  note: string;
}

export async function logCooked(
  recipe: string,
  { date, note }: CookedFields,
): Promise<CookedResult> {
  return cookedWrite(recipe, (ctx) => addCooked(ctx, { recipe, date, note }));
}

export async function changeCooked(
  recipe: string,
  id: string,
  { date, note }: CookedFields,
): Promise<CookedResult> {
  return cookedWrite(recipe, (ctx) => updateCooked(ctx, id, { date, note }));
}

export async function forgetCooked(
  recipe: string,
  id: string,
): Promise<CookedResult> {
  return cookedWrite(recipe, (ctx) => removeCooked(ctx, id));
}
