"use server";

import { revalidatePath } from "next/cache";
import type { LeftoverEntry } from "recipe-website-common/util/leftovers";
import { curationContextFor } from "../apiContext";
import type { CurationContext } from "../curation/context";
import { toErrorObject } from "../curation/errors";
import {
  addLeftover,
  eatLeftover,
  moveLeftover,
  removeLeftover,
  updateLeftover,
} from "../curation/leftovers";
import { authenticateUser } from "./shared";

/**
 * What is left, from the leftovers page and a recipe's own. Each write is one
 * commit authored by whoever is signed in; `revalidatePath` sends the page
 * back, re-rendered, with the action's own response.
 */
export type LeftoverResult = { ok: true } | { error: string };

async function leftoverWrite(
  run: (ctx: CurationContext) => Promise<LeftoverEntry | null>,
): Promise<LeftoverResult> {
  const email = await authenticateUser();
  if (!email) return { error: "Sign in to keep track of leftovers." };
  let entry: LeftoverEntry | null;
  try {
    entry = await run(curationContextFor(email));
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
  fields: Omit<LeftoverEntry, "id" | "name"> & { id?: string; name?: string },
): Promise<LeftoverResult> {
  return leftoverWrite((ctx) => addLeftover(ctx, fields));
}

export async function changeLeftover(
  id: string,
  fields: { made?: string; portions?: number; eatBy?: string | null },
): Promise<LeftoverResult> {
  return leftoverWrite((ctx) => updateLeftover(ctx, id, fields));
}

export async function ateLeftover(
  id: string,
  all: boolean,
): Promise<LeftoverResult> {
  return leftoverWrite((ctx) => eatLeftover(ctx, id, all ? "all" : 1));
}

export async function forgetLeftover(id: string): Promise<LeftoverResult> {
  return leftoverWrite((ctx) => removeLeftover(ctx, id));
}

/** `day`: the cook's today. */
export async function shiftLeftover(
  id: string,
  place: LeftoverEntry["place"],
  day: string,
): Promise<LeftoverResult> {
  return leftoverWrite((ctx) => moveLeftover(ctx, id, place, day));
}
