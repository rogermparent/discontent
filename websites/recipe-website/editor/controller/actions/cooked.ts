"use server";

import { revalidatePath } from "next/cache";
import { getGroupBySlug } from "recipe-website-common/controller/data/readGroups";
import { resolveGroupItems } from "recipe-website-common/controller/data/resolveGroupItems";
import type { SentAnswer } from "recipe-website-common/util/planLookBack";
import { curationContextFor } from "../apiContext";
import {
  addCooked,
  readCookedLog,
  removeCooked,
  tickCooked,
  untickCooked,
  updateCooked,
} from "../curation/cooked";
import type { CurationContext } from "../curation/context";
import { saveLookBack } from "../curation/lookBack";
import { planLog, type PlanLog } from "../planLog";
import { toErrorObject } from "../curation/errors";
import { authenticateUser } from "./shared";

/**
 * The recipe page's "Made it" (71f), a plan's ticks (72a) and "How did it go?"
 * (72b). Each write is one commit authored by whoever is signed in. The answer says only whether it was saved: the page
 * reads the log per request, and `revalidatePath` sends it back, re-rendered,
 * with the action's own response.
 */
export type CookedResult = { ok: true } | { error: string };

async function cookedWrite(
  /** The page the log is read on. */
  page: string,
  run: (ctx: CurationContext) => Promise<unknown>,
): Promise<CookedResult> {
  const email = await authenticateUser();
  if (!email) return { error: "Sign in to log what you made." };
  try {
    await run(curationContextFor(email));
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
  revalidatePath(page);
  return { ok: true };
}

/** What the form holds; the seat checks it. */
export interface CookedFields {
  date: string;
  note: string;
}

export async function logCooked(
  recipe: string,
  { date, note }: CookedFields,
): Promise<CookedResult> {
  return cookedWrite(`/recipe/${recipe}`, (ctx) =>
    addCooked(ctx, { recipe, date, note }),
  );
}

export async function changeCooked(
  recipe: string,
  id: string,
  { date, note }: CookedFields,
): Promise<CookedResult> {
  return cookedWrite(`/recipe/${recipe}`, (ctx) =>
    updateCooked(ctx, id, { date, note }),
  );
}

export async function forgetCooked(
  recipe: string,
  id: string,
): Promise<CookedResult> {
  return cookedWrite(`/recipe/${recipe}`, (ctx) => removeCooked(ctx, id));
}

/** The log on a plan drawn in the browser, beside a recipe (72a). */
export async function readPlanLog(
  plan: string,
): Promise<PlanLog | { error: string }> {
  const email = await authenticateUser();
  if (!email) return { error: "Sign in to see what you made." };
  try {
    const [group, log] = await Promise.all([
      getGroupBySlug({ slug: plan }),
      readCookedLog(curationContextFor(email)),
    ]);
    return planLog(log, plan, group, await resolveGroupItems(group));
  } catch (error) {
    return { error: toErrorObject(error).error.message };
  }
}

/** A plan's row ticked made: the log's entry is the tick (72a). */
export async function tickPlanRow(
  plan: string,
  { recipe, row }: { recipe: string; row: string },
  date: string,
): Promise<CookedResult> {
  return cookedWrite(`/group/${plan}`, (ctx) =>
    tickCooked(ctx, { recipe, plan, row, date }),
  );
}

/**
 * "How did it go?" (72b): a plan's answers saved, and its dishes' notes in the
 * log. The homepage offers the next plan from them.
 */
export async function savePlanLookBack(
  plan: string,
  at: string,
  dishes: SentAnswer[],
): Promise<CookedResult> {
  const saved = await cookedWrite(`/group/${plan}`, (ctx) =>
    saveLookBack(ctx, { plan, at, dishes }),
  );
  if ("ok" in saved) revalidatePath("/");
  return saved;
}

/** One of a plan's ticks taken back, or all of them ("Start over"). */
export async function untickPlanRow(
  plan: string,
  formerSlugs: readonly string[],
  tick?: { recipe: string; row: string },
): Promise<CookedResult> {
  return cookedWrite(`/group/${plan}`, (ctx) =>
    untickCooked(ctx, {
      plans: [plan, ...formerSlugs],
      ...(tick ? { tick } : {}),
    }),
  );
}
