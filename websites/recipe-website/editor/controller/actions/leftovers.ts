"use server";

import { revalidatePath } from "next/cache";
import type {
  LeftoverAct,
  LeftoverEntry,
} from "recipe-website-common/util/leftovers";
import { curationContextFor } from "../apiContext";
import { changeOnce } from "../curation/changeOnce";
import { toErrorObject } from "../curation/errors";
import { actOnLeftovers } from "../curation/leftovers";
import { authenticateUser } from "./shared";

/**
 * What is left, from the leftovers page and a recipe's own. Each write is one
 * commit authored by whoever is signed in; `revalidatePath` sends the page
 * back, re-rendered, with the action's own response. `change` is the id the
 * device gave it, so one whose answer was lost is made once when it is sent
 * again (`docs/away-changes.md`).
 */
export type LeftoverResult = { ok: true } | { error: string };

async function leftoverWrite(
  act: LeftoverAct,
  change?: string,
): Promise<LeftoverResult> {
  const email = await authenticateUser();
  if (!email) return { error: "Sign in to keep track of leftovers." };
  let entry: LeftoverEntry | null = null;
  try {
    const done = await changeOnce(curationContextFor(email), change, (ctx) =>
      actOnLeftovers(ctx, act, change),
    );
    if ("made" in done) entry = done.made;
  } catch (error) {
    const { code, message, issues } = toErrorObject(error).error;
    if (code === "busy") {
      return {
        error:
          "Another change is being saved. Wait a few seconds and try again.",
      };
    }
    if (code === "unknown_recipe") {
      return { error: "This recipe is gone. Type its name on Leftovers." };
    }
    return { error: issues?.[0]?.message ?? message };
  }
  revalidatePath("/leftovers");
  if (entry?.recipe) revalidatePath(`/recipe/${entry.recipe}`);
  return { ok: true };
}

/** A new one, or (with its `id`) one put back as it was by Undo. The seat checks every field. */
export async function putAwayLeftover(
  entry: Extract<LeftoverAct, { act: "put" }>["entry"],
  change?: string,
): Promise<LeftoverResult> {
  return leftoverWrite({ act: "put", entry }, change);
}

export async function changeLeftover(
  id: string,
  {
    made,
    portions,
    eatBy,
  }: { made?: string; portions?: number; eatBy?: string | null },
  change?: string,
): Promise<LeftoverResult> {
  return leftoverWrite({ act: "change", id, made, portions, eatBy }, change);
}

export async function ateLeftover(
  id: string,
  all: boolean,
  change?: string,
): Promise<LeftoverResult> {
  return leftoverWrite({ act: "ate", id, all }, change);
}

export async function forgetLeftover(
  id: string,
  change?: string,
): Promise<LeftoverResult> {
  return leftoverWrite({ act: "remove", id }, change);
}

/** `day`: the cook's today. */
export async function shiftLeftover(
  id: string,
  place: LeftoverEntry["place"],
  day: string,
  change?: string,
): Promise<LeftoverResult> {
  return leftoverWrite({ act: "move", id, place, day }, change);
}
