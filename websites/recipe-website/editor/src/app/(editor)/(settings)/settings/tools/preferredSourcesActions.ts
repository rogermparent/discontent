"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/auth";
import {
  writePreferredSources,
  writePreferredSourcesAutoImport,
} from "recipe-editor/controller/agent/preferredSources";

export interface PreferredSourcesResult {
  ok: boolean;
  message: string;
  /** What was saved, on success. */
  sources?: string[];
  /** 53b: the "Import from these without asking" switch, as saved. */
  autoImport?: boolean;
}

/**
 * Save the preferred recipe sites (51g, b03): the checked list replaces the
 * saved one — and, given, 53b's "Import from these without asking" switch.
 * A failed check answers its message and writes nothing.
 */
export async function savePreferredSourcesAction(
  sources: string[],
  autoImport?: boolean,
): Promise<PreferredSourcesResult> {
  const session = await auth();
  if (!session?.user?.email) {
    return { ok: false, message: "Authentication required" };
  }
  try {
    const saved = await writePreferredSources(sources);
    const auto =
      autoImport === undefined
        ? undefined
        : await writePreferredSourcesAutoImport(autoImport);
    revalidatePath("/settings/tools");
    return {
      ok: true,
      sources: saved,
      ...(auto !== undefined ? { autoImport: auto } : {}),
      message: `${
        saved.length
          ? `Saved: ${saved.length} preferred ${saved.length === 1 ? "site" : "sites"}.`
          : "Saved: no preferred sites, the open web only."
      }${
        auto === undefined
          ? ""
          : auto
            ? " Their picks are imported without asking."
            : " Every import waits for you."
      }`,
    };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : "Could not save.",
    };
  }
}
