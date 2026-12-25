"use server";

import {
  usualOffers,
  type ShoppingUsuals,
  type UsualLine,
  type UsualOffer,
} from "recipe-website-common/util/shoppingUsuals";
import { auth } from "@/auth";
import { curationContextFor } from "../apiContext";
import type { CurationContext } from "../curation/context";
import { toErrorObject } from "../curation/errors";
import {
  changeShoppingUsuals,
  readShoppingUsuals,
  readUsualsHistory,
} from "../curation/shoppingUsuals";
import type { ShoppingActionResult } from "./shopping";

/** `/shopping`'s usuals (`docs/shopping-usuals.md`), as whoever is signed in. */
async function signedIn<T>(
  run: (ctx: CurationContext) => Promise<T>,
): Promise<ShoppingActionResult<T>> {
  const email = (await auth())?.user?.email;
  if (!email) {
    return { error: "Authentication required", code: "unauthenticated" };
  }
  try {
    return await run(curationContextFor(email));
  } catch (error) {
    const { message, code } = toErrorObject(error).error;
    return { error: message, code };
  }
}

/** The usuals now, what else is typed most weeks, and what was just bought. */
export async function loadShoppingUsuals(): Promise<
  ShoppingActionResult<{
    usuals: ShoppingUsuals;
    offers: UsualOffer[];
    bought: UsualLine[];
  }>
> {
  return signedIn(async (ctx) => {
    const [usuals, { typed, bought }] = await Promise.all([
      readShoppingUsuals(ctx),
      readUsualsHistory(ctx),
    ]);
    return { usuals, offers: usualOffers(typed, usuals, Date.now()), bought };
  });
}

/** `{add?, remove?, decline?}`, one commit. */
export async function updateShoppingUsuals(
  patch: unknown,
): Promise<ShoppingActionResult<{ usuals: ShoppingUsuals }>> {
  return signedIn(async (ctx) => ({
    usuals: await changeShoppingUsuals(ctx, patch),
  }));
}
