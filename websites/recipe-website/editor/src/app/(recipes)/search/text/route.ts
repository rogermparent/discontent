import {
  versionedResponse,
  versionedSearchCorpus,
} from "recipe-editor/controller/contentVersion";
import {
  readRecipeTexts,
  recipeTextDocument,
} from "recipe-website-common/controller/data/readRecipeTexts";

/**
 * Every recipe's steps and notes as plain words (71a), by slug: what
 * `/search`'s "Also look in steps and notes" matches in the browser.
 *
 * By far the largest search document (about 1.4 MB for a thousand recipes,
 * 440 KB compressed) and the only one read from the recipe files rather than
 * an index, so it is fetched only once someone turns that on and types.
 *
 * Kept per content version while this process lives: the version is the one
 * the slugs' read began at, so any write reads the files again, and a write
 * that lands meanwhile leaves the document marked older, never newer.
 */
let kept: { version: string; body: Promise<unknown> } | undefined;

export async function GET() {
  const { version, corpus } = await versionedSearchCorpus();
  if (version !== undefined && kept?.version === version) {
    return versionedResponse(await kept.body, version);
  }
  const body = readRecipeTexts(corpus.recipes.map(({ slug }) => slug)).then(
    recipeTextDocument,
  );
  if (version !== undefined) {
    const entry = { version, body };
    kept = entry;
    /* A failed read is not kept: the next request reads again. */
    body.catch(() => {
      if (kept === entry) kept = undefined;
    });
  }
  return versionedResponse(await body, version);
}
