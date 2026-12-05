"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/auth";
import {
  writeImportModelSetting,
  writeTaskModelSetting,
} from "recipe-editor/controller/llm/importModelSetting";
import {
  MODEL_CHOICE_WORDS,
  type ModelChoice,
} from "recipe-editor/controller/llm/modelChoice";

export interface ImportModelResult {
  ok: boolean;
  message: string;
  /** The default as saved, on success. */
  choice?: ModelChoice;
}

/**
 * Save Settings › Tools' "AI model for imports" (61a). Checked on the
 * server (`writeImportModelSetting`): one of Auto, Local or Claude, and
 * Local or Claude only when it is set up here. A refused value answers its
 * message and writes nothing.
 */
export async function saveImportModelAction(
  choice: unknown,
): Promise<ImportModelResult> {
  const session = await auth();
  if (!session?.user?.email) {
    return { ok: false, message: "Authentication required" };
  }
  try {
    const saved = await writeImportModelSetting(choice);
    revalidatePath("/settings/tools");
    revalidatePath("/new-recipe");
    return {
      ok: true,
      choice: saved,
      message: `Saved: imports read with ${MODEL_CHOICE_WORDS[saved]} unless one asks otherwise.`,
    };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : "Could not save.",
    };
  }
}

/**
 * 61b: save Settings › Tools' "AI model for other tasks", checked on the
 * server as imports' default is (`writeTaskModelSetting`).
 */
export async function saveTaskModelAction(
  choice: unknown,
): Promise<ImportModelResult> {
  const session = await auth();
  if (!session?.user?.email) {
    return { ok: false, message: "Authentication required" };
  }
  try {
    const saved = await writeTaskModelSetting(choice);
    revalidatePath("/settings/tools");
    revalidatePath("/shopping");
    return {
      ok: true,
      choice: saved,
      message: `Saved: the other AI tasks use ${MODEL_CHOICE_WORDS[saved]} unless one asks otherwise.`,
    };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : "Could not save.",
    };
  }
}
