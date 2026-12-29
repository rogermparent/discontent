"use server";

import type { LineChange } from "recipe-website-common/util/changeLine";
import { curationContextFor } from "../apiContext";
import {
  LINE_CHANGED,
  writeLineChange,
  type LineWritten,
} from "../curation/changeLine";
import { toErrorObject } from "../curation/errors";
import { authenticateUser } from "./shared";

/**
 * "Change this" on a recipe's line: one line, one commit, authored by whoever
 * is signed in. The context's own hook revalidates the recipe and what lists
 * it, so the action's response brings the page back with the new line.
 */
export type ChangeLineResult =
  | { ok: true; written: LineWritten }
  /** `stale`: the page is behind the recipe; a reload shows it. */
  | { error: string; stale?: true };

export async function saveLine(
  slug: string,
  change: LineChange,
): Promise<ChangeLineResult> {
  const email = await authenticateUser();
  if (!email) return { error: "Sign in to change a recipe." };
  try {
    const written = await writeLineChange(
      curationContextFor(email),
      slug,
      change,
    );
    return written === "changed"
      ? { error: LINE_CHANGED, stale: true }
      : { ok: true, written };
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
        error: "This recipe was renamed or deleted, so nothing was saved.",
        stale: true,
      };
    }
    return { error: issues?.[0]?.message ?? message };
  }
}
