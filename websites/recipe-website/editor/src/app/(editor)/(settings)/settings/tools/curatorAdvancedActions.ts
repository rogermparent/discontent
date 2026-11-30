"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/auth";
import { writeRenameTakenSlugs } from "recipe-editor/controller/agent/takenSlugs";

export interface CuratorAdvancedResult {
  ok: boolean;
  message: string;
  /** The switch as saved, on success. */
  renameTakenSlugs?: boolean;
}

/**
 * Save Settings › Tools › Advanced's "Rename taken slugs automatically"
 * (54a). A bad value answers its message and writes nothing.
 */
export async function saveCuratorAdvancedAction(
  renameTakenSlugs: boolean,
): Promise<CuratorAdvancedResult> {
  const session = await auth();
  if (!session?.user?.email) {
    return { ok: false, message: "Authentication required" };
  }
  try {
    const saved = await writeRenameTakenSlugs(renameTakenSlugs);
    revalidatePath("/settings/tools");
    return {
      ok: true,
      renameTakenSlugs: saved,
      message: saved
        ? "Saved: a taken slug is renamed to <slug>-<site> without asking."
        : "Saved: a taken slug waits for you, with “Import as …” offered.",
    };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : "Could not save.",
    };
  }
}
