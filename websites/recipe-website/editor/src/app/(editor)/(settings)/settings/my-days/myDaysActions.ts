"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/auth";
import {
  clearMyDays,
  readMyDays,
  writeMyDays,
} from "recipe-editor/controller/agent/myDays";
import type { MyDays } from "recipe-editor/controller/agent/myDaysCheck";

export interface MyDaysResult {
  ok: boolean;
  message: string;
  /** What was saved, on success. */
  myDays?: MyDays;
}

/**
 * Save Settings › My days (58e2): checked on the server (`parseMyDays`),
 * then written to this editor's `settings.json`. A failed check answers
 * its message and writes nothing.
 */
export async function saveMyDaysAction(value: unknown): Promise<MyDaysResult> {
  const session = await auth();
  if (!session?.user?.email) {
    return { ok: false, message: "Authentication required" };
  }
  try {
    const saved = await writeMyDays(value);
    revalidatePath("/settings/my-days");
    return {
      ok: true,
      myDays: saved,
      message: `Saved: ${saved.slots.join(", ")}; for ${saved.people}; ${
        saved.targets.length === 0
          ? "no daily targets"
          : `${saved.targets.length} daily target${saved.targets.length === 1 ? "" : "s"}`
      }.`,
    };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : "Could not save.",
    };
  }
}

/** Forget My days (58e2): the planner's own defaults again. */
export async function resetMyDaysAction(): Promise<MyDaysResult> {
  const session = await auth();
  if (!session?.user?.email) {
    return { ok: false, message: "Authentication required" };
  }
  try {
    await clearMyDays();
    revalidatePath("/settings/my-days");
    const { myDays } = await readMyDays();
    return {
      ok: true,
      myDays,
      message: "Back to the defaults: nothing of yours is saved.",
    };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : "Could not reset.",
    };
  }
}
