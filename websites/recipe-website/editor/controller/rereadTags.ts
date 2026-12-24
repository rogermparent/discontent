/**
 * "Re-read tags" on the recipe page and `/search`'s selection (71d): the
 * terminal's `recipes retag` (65b, `agent/retag.ts`) for the browser. The
 * same reading of `vegetarian`, `quick` and the ingredient tags, but each
 * change is ticked by a person, so a doubt can be taken off one at a time.
 *
 * Outside `curation/`, which imports nothing of the curator's.
 */
import type {
  RereadPick,
  RereadPreview,
  RereadSaved,
} from "recipe-website-common/util/rereadTags";
import type { Recipe } from "recipe-website-common/controller/types";
import { knownTags } from "./agent/intents/askTags";
import {
  RETAG_TAGS,
  retaggedTags,
  retagRecipe,
  type RetagDiff,
} from "./agent/retag";
import { countOf, withBatchCommit } from "./curation/batch";
import type { CurationContext } from "./curation/context";
import { NotFoundError } from "./curation/errors";
import { getRecipe, updateRecipe } from "./curation/recipes";

/** Of the tags code reads, those this content has: nothing is coined. */
async function readableTags(ctx: CurationContext): Promise<Set<string>> {
  return new Set(await knownTags(ctx, RETAG_TAGS));
}

/** Read each recipe's tags again; nothing is written. */
export async function previewReread(
  ctx: CurationContext,
  slugs: readonly string[],
): Promise<RereadPreview> {
  const known = await readableTags(ctx);
  const preview: RereadPreview = { read: 0, recipes: [], unread: [] };
  for (const slug of new Set(slugs)) {
    let recipe: Recipe;
    try {
      ({ recipe } = await getRecipe(ctx, slug));
    } catch {
      /* Gone, or a broken file: the rest are still worth reading. */
      preview.unread.push(slug);
      continue;
    }
    preview.read += 1;
    const diff = retagRecipe(recipe, { known });
    if (diff.add.length + diff.doubts.length > 0) {
      preview.recipes.push({ slug, name: recipe.name, ...diff });
    }
  }
  return preview;
}

/**
 * Write the ticked changes, one commit for the lot. Each recipe is read
 * again under the write lock, and only a change it still reads that way is
 * made: what a page asks for is never trusted past the reading, and a
 * recipe edited in between keeps the edit.
 */
export async function saveReread(
  ctx: CurationContext,
  picks: readonly RereadPick[],
): Promise<RereadSaved> {
  const known = await readableTags(ctx);
  const updated: string[] = [];
  let skipped = 0;
  const message = () =>
    updated.length === 1
      ? `Re-read tags: ${updated[0]}`
      : `Re-read tags (${countOf(updated.length, "recipe")})`;
  await withBatchCommit(ctx, message, async (batchCtx) => {
    for (const pick of picks) {
      const asked = pick.add.length + pick.remove.length;
      let recipe: Recipe;
      try {
        ({ recipe } = await getRecipe(batchCtx, pick.slug));
      } catch (error) {
        if (!(error instanceof NotFoundError)) throw error;
        skipped += asked;
        continue;
      }
      const now = retagRecipe(recipe, { known });
      const diff: RetagDiff = {
        add: now.add.filter((change) => pick.add.includes(change.tag)),
        doubts: now.doubts.filter((change) => pick.remove.includes(change.tag)),
      };
      const changes = diff.add.length + diff.doubts.length;
      skipped += asked - changes;
      if (changes === 0) continue;
      const tags = retaggedTags(recipe.tags ?? [], diff, { remove: true });
      await updateRecipe(batchCtx, pick.slug, {
        tags: tags.length > 0 ? tags : null,
      });
      updated.push(pick.slug);
    }
  });
  return { ok: true, updated, skipped };
}
