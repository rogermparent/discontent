/**
 * A Made it note put into the recipe ("Less salt next time"): the lines the
 * cook approved and the note's `applied` day, as one commit, or neither.
 * `common/util/noteChanges.ts` proposes; what is written here is what the page
 * showed as the after, line by line.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { writeFileAtomic } from "@discontent/cms/fs/atomicWrite";
import { assertNoMergeInProgress } from "@discontent/cms/git/commit";
import { withWriteLock } from "@discontent/cms/git/writeLock";
import type { CookedEntry } from "recipe-website-common/util/cookedEntry";
import { z } from "zod";
import {
  LineChangeSchema,
  writeLinesLocked,
  type LineWritten,
} from "./changeLine";
import type { CurationContext } from "./context";
import {
  commitCookedFiles,
  cookedFile,
  cookedRecipe,
  CookedDaySchema,
  existingCooked,
  serializeCooked,
} from "./cooked";
import { NotFoundError } from "./errors";
import { parseInput } from "./schema";

export const NoteChangeSchema = z.strictObject({
  recipe: z.string().min(1),
  /** The entry's id. */
  entry: z.string().min(1),
  /** Its note, as the page had it. */
  note: z.string().min(1),
  changes: z.array(LineChangeSchema).max(50),
  /**
   * The day the note was done with; `null` puts it back up for next time
   * (Undo). Left out, only the recipe changes.
   */
  applied: CookedDaySchema.nullable().optional(),
});

/** What was written, to undo; `"changed"` when the page is behind. */
export async function applyCookedNote(
  ctx: CurationContext,
  raw: unknown,
): Promise<LineWritten[] | "changed"> {
  const input = parseInput(NoteChangeSchema, raw);
  return withWriteLock(
    ctx.contentDirectory,
    "cooked: apply a note",
    async () => {
      await assertNoMergeInProgress(ctx.contentDirectory);
      const entry = await existingCooked(ctx, input.entry);
      if (entry.recipe !== input.recipe) {
        const { formerSlugs = [] } = await cookedRecipe(ctx, input.recipe);
        if (!formerSlugs.includes(entry.recipe)) {
          throw new NotFoundError("That note is another recipe's.");
        }
      }
      if (entry.note !== input.note) return "changed";
      const { applied: _applied, ...rest } = entry;
      void _applied;
      const next: CookedEntry =
        input.applied === undefined
          ? entry
          : { ...rest, ...(input.applied ? { applied: input.applied } : {}) };
      const before = serializeCooked(entry);
      const after = serializeCooked(next);

      let marked = before === after;
      const file = cookedFile(entry.id);
      const absolute = path.join(ctx.contentDirectory, file);
      const written =
        input.changes.length > 0
          ? await writeLinesLocked(
              ctx,
              input.recipe,
              input.changes,
              `${input.applied === null ? "Undo a note's change" : "Change from a note"}: ${input.recipe}`,
              marked
                ? undefined
                : async () => {
                    const stored = await readFile(absolute);
                    await writeFileAtomic(absolute, after);
                    marked = true;
                    return {
                      paths: [file],
                      undo: () => writeFileAtomic(absolute, stored),
                    };
                  },
            )
          : [];
      if (written === "changed") return written;
      /* No line moved, so the recipe's write didn't carry the note's. */
      if (!marked) {
        await commitCookedFiles(
          ctx,
          [{ file, before, after }],
          `${input.applied ? "Done with a note" : "A note for next time again"}: ${entry.name}`,
        );
      }
      return written;
    },
  );
}
