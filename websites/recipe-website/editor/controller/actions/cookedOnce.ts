"use server";

import { revalidatePath } from "next/cache";
import { curationContextFor } from "../apiContext";
import { addCookedOnce } from "../curation/cookedOnce";
import { toErrorObject } from "../curation/errors";
import type { CookedFields, CookedResult } from "./cooked";
import { authenticateUser } from "./shared";

/**
 * "Made it" under the device's own `id`: when its answer is lost, the page
 * keeps it and sends it again (`docs/away-changes.md`), and it is logged once.
 */
export async function logCookedOnce(
  recipe: string,
  { date, note, minutes }: CookedFields,
  id: string,
): Promise<CookedResult> {
  const email = await authenticateUser();
  if (!email) return { error: "Sign in to log what you made." };
  try {
    await addCookedOnce(curationContextFor(email), {
      id,
      recipe,
      date,
      note,
      ...(minutes ? { minutes } : {}),
    });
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
  revalidatePath("/made");
  return { ok: true };
}
