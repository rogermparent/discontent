import { readContentStamps } from "@discontent/cms/lmdb/contentStamp";
import {
  recipesByProduce,
  seasonItems,
  type SeasonItem,
} from "../../util/inSeason";
import type { ProduceKey, RegionKey } from "../../util/produceSeasons";
import { recipeContentConfig } from "../recipeContentConfig";
import { DRINK_ROOT } from "../drinksPage";
import { tagSlug } from "../tagSlug";
import { tagTermContentConfig } from "../tagTermContentConfig";
import { subtreeKeys } from "../tagVocabulary";
import { getSearchCorpus, type MassagedRecipeEntry } from "./read";
import { uncachedTagReads } from "./uncachedTagReads";

type Matches = Map<ProduceKey, MassagedRecipeEntry[]>;

async function readMatches(): Promise<Matches> {
  const [{ recipes }, tree] = await Promise.all([
    getSearchCorpus(),
    uncachedTagReads.tree(),
  ]);
  const drinks = new Set(subtreeKeys(tree ?? {}, DRINK_ROOT));
  return recipesByProduce(recipes, ({ tags }) =>
    (tags ?? []).some((tag) => drinks.has(tagSlug(tag))),
  );
}

/**
 * Every line of the book is read once a change, not once a visit: the match
 * is kept while the recipes and the terms stand, as `readGoesWith`'s is.
 */
let kept: { stamp: string; matches: Promise<Matches> } | undefined;

async function matches(): Promise<Matches> {
  /*
   * Before the reads: a write that lands during them is read next time.
   * Awaited though it answers at once today: a promise here would stringify
   * the same whatever was written, and the first match would stay for good.
   */
  const stamp = JSON.stringify(
    await readContentStamps([recipeContentConfig, tagTermContentConfig]),
  );
  if (kept?.stamp === stamp) return kept.matches;
  const entry = { stamp, matches: readMatches() };
  kept = entry;
  entry.matches.catch(() => {
    if (kept === entry) kept = undefined;
  });
  return entry.matches;
}

/** A region's year of produce with the book's recipes (`util/inSeason.ts`). */
export async function readInSeason(region: RegionKey): Promise<SeasonItem[]> {
  return seasonItems(region, await matches());
}
