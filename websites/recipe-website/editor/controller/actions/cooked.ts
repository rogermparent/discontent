"use server";

import { revalidatePath } from "next/cache";
import { getGroupBySlug } from "recipe-website-common/controller/data/readGroups";
import { resolveGroupItems } from "recipe-website-common/controller/data/resolveGroupItems";
import type { SentAnswer } from "recipe-website-common/util/planLookBack";
import { curationContextFor } from "../apiContext";
import { changeOnce } from "../curation/changeOnce";
import {
  addCooked,
  readCookedLog,
  removeCooked,
  tickCooked,
  untickCooked,
  updateCooked,
} from "../curation/cooked";
import { makeCookedPhoto, type CookedPhoto } from "../curation/cookedPhoto";
import type { CurationContext } from "../curation/context";
import { saveLookBack } from "../curation/lookBack";
import { planLog, type PlanLog } from "../planLog";
import { toErrorObject } from "../curation/errors";
import { authenticateUser } from "./shared";

/**
 * The recipe page's "Made it" (71f), a plan's ticks (72a) and "How did it go?"
 * (72b), and the kitchen diary, which lists them all (72c). Each write is one
 * commit authored by whoever is signed in. The answer says only whether it was saved: the page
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
  revalidatePath("/made");
  return { ok: true };
}

/**
 * A photo as the page sends it: `photo` in a form's data. `null` takes the
 * entry's photo off, and nothing at all leaves it.
 */
export type SentPhoto = FormData | null | undefined;

async function cookedPhoto(
  sent: SentPhoto,
): Promise<CookedPhoto | null | undefined> {
  if (!sent) return sent;
  const file = sent.get("photo");
  return file instanceof File && file.size > 0
    ? makeCookedPhoto(Buffer.from(await file.arrayBuffer()))
    : undefined;
}

/** What the form holds; the seat checks it. */
export interface CookedFields {
  date: string;
  note: string;
  /** How long it took; `null` takes the time off, and nothing leaves it. */
  minutes?: number | null;
}

export async function logCooked(
  recipe: string,
  { date, note, minutes }: CookedFields,
  photo?: SentPhoto,
): Promise<CookedResult> {
  return cookedWrite(`/recipe/${recipe}`, async (ctx) =>
    addCooked(
      ctx,
      { recipe, date, note, ...(minutes ? { minutes } : {}) },
      (await cookedPhoto(photo)) ?? undefined,
    ),
  );
}

/** `change`: the id the device gave it, for one sent again (`changeOnce`). */
export async function changeCooked(
  recipe: string,
  id: string,
  { date, note, minutes }: CookedFields,
  photo?: SentPhoto,
  change?: string,
): Promise<CookedResult> {
  return cookedWrite(`/recipe/${recipe}`, async (ctx) => {
    const picture = await cookedPhoto(photo);
    return changeOnce(ctx, change, (once) =>
      updateCooked(
        once,
        id,
        { date, note, ...(minutes === undefined ? {} : { minutes }) },
        picture,
      ),
    );
  });
}

export async function forgetCooked(
  recipe: string,
  id: string,
  change?: string,
): Promise<CookedResult> {
  return cookedWrite(`/recipe/${recipe}`, (ctx) =>
    changeOnce(ctx, change, (once) => removeCooked(once, id)),
  );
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
