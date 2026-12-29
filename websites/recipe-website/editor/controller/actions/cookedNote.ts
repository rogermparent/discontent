"use server";

import { revalidatePath } from "next/cache";
import type { LineChange } from "recipe-website-common/util/changeLine";
import { curationContextFor } from "../apiContext";
import type { LineWritten } from "../curation/changeLine";
import { applyCookedNote } from "../curation/cookedNote";
import { toErrorObject } from "../curation/errors";
import { authenticateUser } from "./shared";

/**
 * "Change the recipe" under a Made it note: the lines the cook approved and
 * the note's own mark, in one commit. Undo is the same write, backwards.
 */
export type ApplyNoteResult =
  | { ok: true; written: LineWritten[] }
  /** `stale`: the page is behind; a reload shows it. */
  | { error: string; stale?: true };

export interface NoteChange {
  recipe: string;
  /** The entry's id, and its note as the page has it. */
  entry: string;
  note: string;
  changes: LineChange[];
  /** The day it was done with; `null` puts the note back up. */
  applied?: string | null;
}

export async function applyNote(change: NoteChange): Promise<ApplyNoteResult> {
  const email = await authenticateUser();
  if (!email) return { error: "Sign in to change a recipe." };
  let written: LineWritten[] | "changed";
  try {
    written = await applyCookedNote(curationContextFor(email), change);
  } catch (error) {
    const { code, message, issues } = toErrorObject(error).error;
    if (code === "busy") {
      return {
        error:
          "Another change is being saved. Wait a few seconds and try again.",
      };
    }
    if (code === "not_found") {
      return {
        error: "This recipe or note is gone, so nothing was saved.",
        stale: true,
      };
    }
    return { error: issues?.[0]?.message ?? message };
  }
  if (written === "changed") {
    return {
      error:
        "The recipe or the note was changed since the page was opened, so nothing was saved. Reload to see it as it is now.",
      stale: true,
    };
  }
  revalidatePath(`/recipe/${change.recipe}`);
  revalidatePath("/made");
  return { ok: true, written };
}
