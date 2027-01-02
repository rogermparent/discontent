"use client";

import {
  changeCooked,
  forgetCooked,
  type CookedFields,
  type CookedResult,
  type SentPhoto,
} from "recipe-editor/controller/actions/cooked";
import {
  isKept,
  useAwayAdds,
} from "recipe-website-common/context/AwayAddsContext";
import type { CookedEntry } from "recipe-website-common/util/cookedEntry";

/** A device keeps the words, not the picture. */
export const PHOTO_WAITS =
  "Couldn't reach the editor, and a photo can't wait on this device. Take it off to keep the rest, and add it later.";

/**
 * An entry put right or taken out, from the diary or its recipe's page. With
 * the editor out of reach it waits on the device (`docs/away-changes.md`).
 */
export function useDiaryWrite({
  id,
  recipe,
  name,
  date,
}: Pick<CookedEntry, "id" | "recipe" | "name" | "date">) {
  const adds = useAwayAdds();
  return {
    /** A change can wait here, so none needs the editor. */
    keeps: adds !== undefined,
    async save(fields: CookedFields, photo?: SentPhoto): Promise<CookedResult> {
      if (!adds) return changeCooked(recipe, id, fields, photo);
      if (photo !== undefined) {
        return changeCooked(recipe, id, fields, photo).catch(() => ({
          error: PHOTO_WAITS,
        }));
      }
      const answer = await adds.through(
        { kind: "diary", entry: id, recipe, name, ...fields },
        (change) => changeCooked(recipe, id, fields, undefined, change),
      );
      return isKept(answer) ? { ok: true } : answer;
    },
    async remove(): Promise<CookedResult> {
      if (!adds) return forgetCooked(recipe, id);
      const answer = await adds.through(
        { kind: "diary", entry: id, recipe, name, date, remove: true },
        (change) => forgetCooked(recipe, id, change),
      );
      return isKept(answer) ? { ok: true } : answer;
    },
  };
}
