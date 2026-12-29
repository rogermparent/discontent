import { readContentFileOrNull } from "@discontent/cms/content/readContentFile";
import { readContentStamps } from "@discontent/cms/lmdb/contentStamp";
import type { TermNode } from "../tagExpansion";
import {
  goesWithPicks,
  goesWithShortlist,
  isMainDish,
  readStepFacts,
  type GoesWithPick,
  type GoesWithSlot,
  type StepFacts,
} from "../../util/goesWith";
import { mealKey } from "../../util/dinnerMeal";
import { readBook, type SuggestBook } from "../../util/suggestPicker";
import { recipeContentConfig } from "../recipeContentConfig";
import { tagTermContentConfig } from "../tagTermContentConfig";
import type { Recipe, RecipeEntryKey, RecipeEntryValue } from "../types";
import { getSearchCorpus } from "./read";
import { groupItems } from "./readGroupItem";
import { groupsByRecipeReads } from "./readGroupsByRecipe";
import { uncachedTagReads } from "./uncachedTagReads";

/** A plan is read whole, so not more than this many of a dish's plans. */
const PLANS_READ = 24;

/** The book as the picker reads it, and what is worked out from it as asked. */
interface Shelf {
  book: SuggestBook;
  terms: TermNode[];
  images: Map<string, string>;
  /** The recipes each one's lines link to. */
  links: Map<string, string[]>;
  steps: Map<string, Promise<StepFacts | undefined>>;
}

/**
 * The shelf as it stood at `stamp`, kept while the recipes and the terms do:
 * reading a thousand recipes is for the first main dish opened after a
 * change, not for each. A build's pages all share the one.
 */
let kept: { stamp: string; shelf: Promise<Shelf> } | undefined;

async function readShelf(): Promise<Shelf> {
  const [{ recipes }, tree] = await Promise.all([
    getSearchCorpus(),
    uncachedTagReads.tree(),
  ]);
  const terms = Object.entries(tree ?? {}).map(
    ([slug, { label, parent, aliases }]): TermNode => ({
      slug,
      label,
      parent,
      aliases,
      record: true,
    }),
  );
  return {
    book: readBook(recipes, terms),
    terms,
    images: new Map(
      recipes.flatMap(({ slug, image }) => (image ? [[slug, image]] : [])),
    ),
    links: new Map(
      recipes.flatMap(({ slug, ingredientRecipeLinks }) =>
        ingredientRecipeLinks
          ? [[slug, ingredientRecipeLinks.map((link) => link.slug)]]
          : [],
      ),
    ),
    steps: new Map(),
  };
}

async function shelf(): Promise<Shelf> {
  /* Before the reads: a write that lands during them is read next time. */
  const stamp = JSON.stringify(
    await readContentStamps([recipeContentConfig, tagTermContentConfig]),
  );
  if (kept?.stamp === stamp) return kept.shelf;
  const entry = { stamp, shelf: readShelf() };
  kept = entry;
  entry.shelf.catch(() => {
    if (kept === entry) kept = undefined;
  });
  return entry.shelf;
}

function stepsOf(from: Shelf, slug: string) {
  let read = from.steps.get(slug);
  if (!read) {
    read = readContentFileOrNull<Recipe, RecipeEntryValue, RecipeEntryKey>({
      config: recipeContentConfig,
      slug,
    }).then(
      (recipe) =>
        recipe
          ? readStepFacts(recipe.instructions, recipe.cookTime)
          : undefined,
      () => undefined,
    );
    from.steps.set(slug, read);
  }
  return read;
}

/** On how many meal plans each recipe is eaten at the same meal as `slug`. */
async function eatenTogether(slug: string): Promise<Map<string, number>> {
  const entries = (await groupsByRecipeReads.read())?.[slug] ?? [];
  const plans = [
    ...new Set(
      entries.flatMap(({ slug: plan, kind }) =>
        kind === "meal-plan" ? [plan] : [],
      ),
    ),
  ].slice(0, PLANS_READ);
  const together = new Map<string, number>();
  for (const plan of await Promise.all(
    plans.map((id) => groupItems.read(id)),
  )) {
    const items = plan?.items ?? [];
    const meals = new Set(
      items.flatMap((item) => (item.recipe === slug ? [mealKey(item)] : [])),
    );
    const beside = new Set(
      items.flatMap((item) =>
        item.recipe && item.recipe !== slug && meals.has(mealKey(item))
          ? [item.recipe]
          : [],
      ),
    );
    for (const recipe of beside) {
      together.set(recipe, (together.get(recipe) ?? 0) + 1);
    }
  }
  return together;
}

/** A slot's picks with the photos their rows show. */
export interface GoesWithData extends Omit<GoesWithSlot, "picks"> {
  picks: Array<GoesWithPick & { image?: string }>;
}

/** What goes with a main dish (`util/goesWith.ts`); none for anything else. */
export async function readGoesWith(
  slug: string,
  { yours = false }: { yours?: boolean } = {},
): Promise<GoesWithData[]> {
  const from = await shelf();
  const main = from.book.find(({ recipe }) => recipe.slug === slug);
  if (!main || !isMainDish(main)) return [];
  const shortlist = goesWithShortlist(from.book, slug, {
    terms: from.terms,
    plans: await eatenTogether(slug),
    leaveOut: new Set(from.links.get(slug)),
    yours,
  });
  const facts = new Map<string, StepFacts | undefined>();
  await Promise.all(
    [
      slug,
      ...shortlist.flatMap(({ slot, candidates }) =>
        slot === "drink"
          ? []
          : candidates.map(({ entry }) => entry.recipe.slug),
      ),
    ].map(async (each) => facts.set(each, await stepsOf(from, each))),
  );
  return goesWithPicks(shortlist, facts.get(slug), (each) =>
    facts.get(each),
  ).map(({ slot, picks }) => ({
    slot,
    picks: picks.map((pick) => {
      const image = from.images.get(pick.slug);
      return image ? { ...pick, image } : pick;
    }),
  }));
}
