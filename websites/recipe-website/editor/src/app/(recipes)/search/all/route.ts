import {
  versionedResponse,
  versionedSearchCorpus,
} from "recipe-editor/controller/contentVersion";

/**
 * The display half of the search corpus — everything the client renders from
 * the fetched array, and nothing else. `ingredients` is stripped and served
 * separately by `search/ingredients` (F4a).
 *
 * Why the line falls here: this document is fetched on **every** page load, and
 * `ingredients` was ~80% of it (199 of 247 KiB across the 436-recipe corpus)
 * while never being rendered from this array — it exists only to build the
 * FlexSearch index (in memory, on first need, since 42s) and to back
 * `ingredient:` filters. `description` and the times stay: the ⌘K palette
 * renders descriptions, and `time:`/sort read the times.
 *
 * `versionedSearchCorpus` (`getSearchCorpus`'s read), not `getRecipes`: the client fetches this route and its
 * sibling at the same moment, and two concurrent full-index reads race the
 * environment cache. See that function.
 */
export async function GET() {
  /* 67r: with the version the shared read began at (`versionedSearchCorpus`). */
  const { version, corpus } = await versionedSearchCorpus();
  return versionedResponse(
    corpus.recipes.map(({ ingredients: _ingredients, ...recipe }) => recipe),
    version,
  );
}
