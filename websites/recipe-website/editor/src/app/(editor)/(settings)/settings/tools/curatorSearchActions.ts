"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/auth";
import { writeClaudeSearch } from "recipe-editor/controller/agent/searchSetting";

export interface CuratorSearchResult {
  ok: boolean;
  message: string;
  /** The switch as saved, on success. */
  claudeSearch?: boolean;
}

/**
 * Save Settings › Tools › Advanced's "Search with Claude on Claude runs"
 * (63g). A bad value answers its message and writes nothing.
 */
export async function saveCuratorSearchAction(
  claudeSearch: boolean,
): Promise<CuratorSearchResult> {
  const session = await auth();
  if (!session?.user?.email) {
    return { ok: false, message: "Authentication required" };
  }
  try {
    const saved = await writeClaudeSearch(claudeSearch);
    revalidatePath("/settings/tools");
    return {
      ok: true,
      claudeSearch: saved,
      message: saved
        ? "Saved: a Claude run searches with Claude, SearXNG as the fallback."
        : "Saved: every run searches through SearXNG.",
    };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : "Could not save.",
    };
  }
}
