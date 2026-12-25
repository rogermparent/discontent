"use server";

import { revalidatePath } from "next/cache";
import { resumeContentConfig } from "../resumeContentConfig";
import { rebuildIndex } from "@discontent/cms/content/rebuildIndex";
import { revalidateDerivedState } from "@discontent/cms/content/next/revalidateDerived";

export default async function rebuildResumeIndex() {
  await rebuildIndex({ config: resumeContentConfig });
  /*
   * The third of §11.4's three invalidation seats. Like portfolio's, it expires
   * nothing today — resume declares no pagination index and no aggregate, so
   * this is the `item:resume` catch-all and no entry carries it — and the value
   * is that the seat now exists and derives, so declaring an index is the only
   * edit an adoption needs.
   *
   * **`revalidatePath("/")` stays, and it is not the redundancy the recipe seat
   * dropped.** Resume's lists are read on every visit, with no tag on them, so
   * nothing on the server is stale after a rebuild. The copy of the homepage
   * the browser's router holds is, and this is what drops it.
   */
  revalidateDerivedState([resumeContentConfig]);
  revalidatePath("/");
}
