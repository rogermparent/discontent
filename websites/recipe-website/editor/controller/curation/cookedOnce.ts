/**
 * "Made it" under an id of the device's own (`docs/away-changes.md`): a dish
 * marked away from home is sent until its answer is heard, and logged once.
 */
import { withWriteLock } from "@discontent/cms/git/writeLock";
import type { CookedEntry } from "recipe-website-common/util/cookedEntry";
import { committedBefore } from "./committedBefore";
import type { CurationContext } from "./context";
import {
  addCooked,
  COOKED_DIRECTORY,
  CookedAddSchema,
  readCookedLog,
} from "./cooked";
import { parseInput } from "./schema";

const CookedOnceSchema = CookedAddSchema.required({ id: true });

/**
 * Log one cooking, unless it has been: its entry is there (or was, and has
 * been taken out since), or the same note is already on that dish that day.
 */
export async function addCookedOnce(
  ctx: CurationContext,
  raw: unknown,
): Promise<CookedEntry> {
  const input = parseInput(CookedOnceSchema, raw);
  const { id, recipe, date, note, minutes } = input;
  return withWriteLock(ctx.contentDirectory, "cooked: add once", async () => {
    const logged = (await readCookedLog(ctx)).find(
      (entry) =>
        entry.id === id ||
        (note &&
          entry.note === note &&
          entry.recipe === recipe &&
          entry.date === date),
    );
    if (logged) return logged;
    const removed = await committedBefore(
      ctx,
      [id],
      (each) => `${COOKED_DIRECTORY}/${each}.json`,
    );
    return removed.length > 0
      ? {
          id,
          recipe,
          name: recipe,
          date,
          ...(note ? { note } : {}),
          ...(minutes ? { minutes } : {}),
        }
      : addCooked(ctx, input);
  });
}
