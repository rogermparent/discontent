"use server";

import type { ShoppingUsuals } from "recipe-website-common/util/shoppingUsuals";
import { auth } from "@/auth";
import { curationContextFor } from "../apiContext";
import { toErrorObject } from "../curation/errors";
import { changeShoppingUsuals } from "../curation/shoppingUsuals";
import type { ShoppingActionResult } from "./shopping";

/**
 * `/shopping`'s usuals (`docs/shopping-usuals.md`), changed by whoever is
 * signed in: `{add?, remove?, decline?}`, one commit.
 */
export async function updateShoppingUsuals(
  patch: unknown,
): Promise<ShoppingActionResult<{ usuals: ShoppingUsuals }>> {
  const email = (await auth())?.user?.email;
  if (!email) {
    return { error: "Authentication required", code: "unauthenticated" };
  }
  try {
    return {
      usuals: await changeShoppingUsuals(curationContextFor(email), patch),
    };
  } catch (error) {
    const { message, code } = toErrorObject(error).error;
    return { error: message, code };
  }
}
