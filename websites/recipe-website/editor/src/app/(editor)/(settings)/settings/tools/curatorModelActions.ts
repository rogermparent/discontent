"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/auth";
import { curatorSetup } from "recipe-editor/controller/agent/curator";
import {
  writeCuratorModelSetting,
  type CuratorModelSetting,
} from "recipe-editor/controller/llm/curatorModelSetting";

export interface CuratorModelResult {
  ok: boolean;
  message: string;
  /** What was saved, on success. */
  saved?: CuratorModelSetting;
}

/** Save Settings › Tools › "Who answers the curator". */
export async function saveCuratorModelAction(value: {
  model: string;
  newerWebTools: boolean;
}): Promise<CuratorModelResult> {
  const session = await auth();
  if (!session?.user?.email) {
    return { ok: false, message: "Authentication required" };
  }
  try {
    const setup = curatorSetup();
    const saved = await writeCuratorModelSetting(value, setup);
    revalidatePath("/settings/tools");
    revalidatePath("/curator");
    const option = setup?.models?.find(({ id }) => id === saved.model);
    return {
      ok: true,
      saved,
      message: `Saved: ${option?.name ?? saved.model} answers the curator from now on.`,
    };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : "Could not save.",
    };
  }
}
