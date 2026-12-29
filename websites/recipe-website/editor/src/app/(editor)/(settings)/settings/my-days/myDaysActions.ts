"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/auth";
import {
  clearMyDays,
  readMyDays,
  writeMyDays,
} from "recipe-editor/controller/agent/myDays";
import type { MyDays } from "recipe-editor/controller/agent/myDaysCheck";
import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import {
  usualFits,
  writeUsualWeek,
} from "recipe-editor/controller/agent/usualWeek";
import type { UsualDay, UsualWeek } from "recipe-website-common/util/usualWeek";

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

export interface UsualWeekResult {
  ok: boolean;
  message: string;
  /** What was saved, and how many recipes fit each dish night. */
  week?: UsualWeek;
  fits?: Partial<Record<UsualDay, number>>;
}

/** Save Your usual week, checked on the server; a failed check writes nothing. */
export async function saveUsualWeekAction(
  value: unknown,
): Promise<UsualWeekResult> {
  const session = await auth();
  if (!session?.user?.email) {
    return { ok: false, message: "Authentication required" };
  }
  try {
    const week = await writeUsualWeek(value);
    revalidatePath("/settings/my-days");
    const nights = Object.keys(week).length;
    return {
      ok: true,
      week,
      /* The week is saved whether or not the recipes can be counted. */
      fits: await usualFits(
        { contentDirectory: getContentDirectory() },
        week,
      ).catch(() => ({})),
      message:
        nights === 0
          ? "Saved: no night has a usual dinner."
          : `Saved: ${nights} night${nights === 1 ? "" : "s"} of your week.`,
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
