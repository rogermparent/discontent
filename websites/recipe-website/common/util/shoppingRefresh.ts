/**
 * 52d: "Refresh from the recipes" — each recipe-sourced line on a shopping
 * list read again from its recipe as the recipe is now.
 *
 * A list item keeps the words its line had when it was added (35-D2: the
 * text at 1×, its `scale`, the line's index `line`, the sub-recipes it came
 * through `for`), so a recipe fixed later ("butterm" → "buttermilk") never
 * reached the list. This works out what a refresh changes; the editor's
 * shopping seat writes it, one commit.
 *
 * **What stays.** The item's id — ticks, this list's layers (ops by id) and
 * everything else keyed by it survive — and its scale, `via`, `for` path
 * (bar the names), store and flags. **What is read again:** the text, the
 * line's index, whether the recipe marks it optional, and the recipe's and
 * sub-recipes' names.
 *
 * **How a line is found (Dd1).** By the recipe its line was written in (the
 * item's `recipe`, or the last of its `for` sub-recipes) and its stored
 * position, checked against its stored text — never position alone, which
 * a line inserted above would shift onto a different ingredient:
 *
 * 1. the line at the stored position, same text (case and spacing aside);
 * 2. else the same text at another position (the nearest): moved;
 * 3. else the line where it should be now — the stored position shifted as
 *    its nearest found neighbour's was, then the stored position itself —
 *    when it names the same ingredient (`sameIngredient`, names only, never
 *    the whole line: a deleted line's neighbour sliding up into its place
 *    shares the amount, not the name): edited;
 * 4. else it is gone from the recipe.
 *
 * A new line takes one old line at most, except two items of one position
 * (two lots, added before and after an edit) may share it. A sub-recipe
 * line is gone, too, when a recipe on its path no longer links the next.
 * A recipe that no longer exists keeps its items, reported. Lines new in a
 * recipe are not added: the list holds what was put on it.
 *
 * Pure apart from the injected `readRecipe`, and safe in the browser.
 */
import { recipeLinkSlugs } from "../controller/buildIndexValue";
import type { Recipe } from "../controller/types";
import { ALL_OPTIONS, type Picks } from "./alternatives";
import { readChoices } from "./readChoices";
import { recipeLines, type RecipeLine } from "./shoppingLines";
import { canonicalShoppingItem, type ShoppingItem } from "./shoppingTypes";
import { isNamed, shoppingNameOf } from "./shoppingView";

/** What a refresh reads of a recipe. */
export type RefreshRecipe = Pick<Recipe, "name" | "ingredients"> &
  Partial<Pick<Recipe, "instructions">>;

/** One old line as the list remembers it: its position and its words. */
export interface StoredLine {
  line?: number;
  text: string;
}

/** A line whose words changed. */
export interface RefreshUpdate {
  id: string;
  /** The recipe the line was written in (a sub-recipe's for its lines). */
  recipe: string;
  from: string;
  to: string;
}

/** A line no longer in its recipe: its item is dropped. */
export interface RefreshRemoval {
  id: string;
  recipe: string;
  text: string;
}

/** A recipe that no longer exists: its items stay as they are. */
export interface RefreshMissing {
  recipe: string;
  /** The name the list remembers it by. */
  name?: string;
  ids: string[];
}

export interface ShoppingRefreshPlan {
  /** Every item whose stored file changes, as it will be written. */
  rewrite: ShoppingItem[];
  /** The lines whose text changed (a subset of `rewrite`). */
  updated: RefreshUpdate[];
  removed: RefreshRemoval[];
  missing: RefreshMissing[];
  /** How many recipe-sourced items were read again. */
  sourced: number;
}

/** Case and spacing aside. */
function normal(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

function bigrams(text: string): Map<string, number> {
  const out = new Map<string, number>();
  for (let i = 0; i < text.length - 1; i++) {
    const pair = text.slice(i, i + 2);
    out.set(pair, (out.get(pair) ?? 0) + 1);
  }
  return out;
}

/** Sørensen–Dice over character pairs: 1 for the same text, 0 for none shared. */
export function textSimilarity(a: string, b: string): number {
  const x = normal(a);
  const y = normal(b);
  if (x === y) return 1;
  if (x.length < 2 || y.length < 2) return 0;
  const left = bigrams(x);
  const right = bigrams(y);
  let shared = 0;
  for (const [pair, n] of left) shared += Math.min(n, right.get(pair) ?? 0);
  return (2 * shared) / (x.length - 1 + (y.length - 1));
}

/** How alike two ingredient names must be to count as one line edited. */
export const SAME_NAME_SIMILARITY = 0.75;

/**
 * The ingredient a line names, as words: its shopping name key ("1/2
 * teaspoon ground cinnamon" → "cinnamon"), or the whole line folded when it
 * names none. The amount is never part of it — two lines sharing only
 * "1/2 teaspoon ground" are not alike.
 */
function nameOf(text: string): string {
  const { key } = shoppingNameOf(text);
  return isNamed(key) ? key : key.slice("text:".length);
}

/** How alike two lines' ingredient names are (Dice over the names). */
export function nameSimilarity(a: string, b: string): number {
  return textSimilarity(nameOf(a), nameOf(b));
}

/**
 * The same ingredient, edited (Dd1): the same name ("1 cup sugar" → "¾
 * cup sugar"); a name the other ends with, a word put in front ("1 cup
 * syrup" → "1 cup maple syrup"); or names mostly the same letters, ≥
 * `SAME_NAME_SIMILARITY` ("butterm" → "buttermilk"). Only the names are
 * compared, never the whole line: "1/2 teaspoon salt" → "1/2 teaspoon
 * pepper" and "2 cups chicken broth" → "2 cups chicken thighs" are other
 * lines, however much of the amount they share.
 */
export function sameIngredient(a: string, b: string): boolean {
  const left = nameOf(a);
  const right = nameOf(b);
  if (!left || !right) return false;
  if (left === right) return true;
  const [shorter, longer] =
    left.length <= right.length ? [left, right] : [right, left];
  if (longer.endsWith(` ${shorter}`)) return true;
  return textSimilarity(left, right) >= SAME_NAME_SIMILARITY;
}

/**
 * Each stored line's line in the recipe now (Dd1's steps), or `null` when
 * it is gone. `lines` are the recipe's ingredient lines as `recipeLines`
 * gives them (every alternative's).
 */
export function matchStoredLines(
  stored: readonly StoredLine[],
  lines: readonly RecipeLine[],
): (RecipeLine | null)[] {
  const byIndex = new Map(lines.map((line) => [line.line, line]));
  /* New line → the old position that took it (a position may share it). */
  const taken = new Map<number, number | undefined>();
  const found: (RecipeLine | null)[] = stored.map(() => null);
  const free = (line: RecipeLine, old: number | undefined) =>
    !taken.has(line.line) ||
    (old !== undefined && taken.get(line.line) === old);
  const take = (index: number, line: RecipeLine) => {
    found[index] = line;
    if (!taken.has(line.line)) taken.set(line.line, stored[index].line);
  };

  /* 1: in place, unchanged. */
  stored.forEach((entry, index) => {
    if (entry.line === undefined) return;
    const line = byIndex.get(entry.line);
    if (line && normal(line.text) === normal(entry.text)) take(index, line);
  });
  /* 2: the same words elsewhere, the nearest first. */
  stored.forEach((entry, index) => {
    if (found[index]) return;
    const want = normal(entry.text);
    const at = entry.line ?? 0;
    const same = lines
      .filter((line) => normal(line.text) === want && free(line, entry.line))
      .sort((a, b) => Math.abs(a.line - at) - Math.abs(b.line - at));
    if (same[0]) take(index, same[0]);
  });
  /* 3: where it should be now, if it reads as the same ingredient. */
  const order = stored
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => (a.entry.line ?? -1) - (b.entry.line ?? -1));
  for (const { entry, index } of order) {
    if (found[index]) continue;
    const candidates: RecipeLine[] = [];
    if (entry.line !== undefined) {
      const old = entry.line;
      const shift = (step: (typeof order)[number] | undefined) =>
        step && found[step.index]
          ? found[step.index]!.line - step.entry.line!
          : undefined;
      const known = order.filter(
        (other) => other.entry.line !== undefined && found[other.index],
      );
      const before = [...known].reverse().find((o) => o.entry.line! < old);
      const after = known.find((o) => o.entry.line! > old);
      const offset = shift(before) ?? shift(after) ?? 0;
      for (const at of new Set([old + offset, old])) {
        const line = byIndex.get(at);
        if (line) candidates.push(line);
      }
    } else {
      /* No stored position: the line whose name is most alike. */
      candidates.push(
        ...[...lines].sort(
          (a, b) =>
            nameSimilarity(entry.text, b.text) -
            nameSimilarity(entry.text, a.text),
        ),
      );
    }
    const line = candidates.find(
      (candidate) =>
        free(candidate, entry.line) &&
        sameIngredient(entry.text, candidate.text),
    );
    if (line) take(index, line);
  }
  return found;
}

/**
 * Every option's lines: the list holds lines from whichever was picked —
 * and, 65k, an "X or Y" line on the side the item was added on
 * (`pick`, `key:side`), so a refresh never undoes a plan row's pick.
 */
function everyLine(
  recipe: RefreshRecipe,
  pick?: string,
  /** 65k2: the fill-ins a line was filled with (`jam:apricot`). */
  fills?: readonly string[],
): RecipeLine[] {
  const picks: Picks = {};
  for (const set of readChoices(recipe).sets) picks[set.key] = ALL_OPTIONS;
  if (pick) {
    const colon = pick.indexOf(":");
    picks[pick.slice(0, colon)] = pick.slice(colon + 1);
  }
  const filled: Record<string, string> = {};
  for (const each of fills ?? []) {
    const colon = each.indexOf(":");
    filled[each.slice(0, colon)] = each.slice(colon + 1);
  }
  return recipeLines(recipe, picks, filled);
}

/** An item's side and fills as one key part (65k, 65k2); "" for none. */
function variantOf(item: ShoppingItem): string {
  if (item.for?.length) return "";
  return [item.pick ?? "", ...(item.fills ?? [])].join("\u0001");
}

/** The recipe each item's line was written in: the last sub-recipe, or its own. */
function sourceOf(item: ShoppingItem): string {
  return item.for?.length ? item.for[item.for.length - 1].slug : item.recipe!;
}

/**
 * What refreshing `items` from their recipes changes. Typed lines (`manual`,
 * or with no `recipe`) are not read. `readRecipe` answers `null` for a
 * recipe that does not exist; each is read once.
 */
export async function planShoppingRefresh(
  items: readonly ShoppingItem[],
  readRecipe: (slug: string) => Promise<RefreshRecipe | null>,
): Promise<ShoppingRefreshPlan> {
  const cache = new Map<string, Promise<RefreshRecipe | null>>();
  const read = (slug: string) => {
    let found = cache.get(slug);
    if (!found) {
      found = readRecipe(slug).catch(() => null);
      cache.set(slug, found);
    }
    return found;
  };
  /* Each recipe's lines, worked out once however many items it holds. */
  const parsed = new Map<string, RecipeLine[]>();
  const linesOf = (slug: string, recipe: RefreshRecipe, variant = "") => {
    const key = variant ? `${slug}\u0000${variant}` : slug;
    let lines = parsed.get(key);
    if (!lines) {
      const [pick, ...fills] = variant.split("\u0001");
      lines = everyLine(recipe, pick || undefined, fills);
      parsed.set(key, lines);
    }
    return lines;
  };
  const sourced = items.filter((item) => item.recipe && !item.manual);
  const missing = new Map<string, RefreshMissing>();
  const removed: RefreshRemoval[] = [];
  /* Items whose path still holds, by the recipe their line is in. */
  const bySource = new Map<string, ShoppingItem[]>();
  /* Item id → the names now, and whether its path makes it optional. */
  const pathOf = new Map<
    string,
    { recipeName: string; names: string[]; optional: boolean }
  >();

  for (const item of sourced) {
    const chain = [item.recipe!, ...(item.for ?? []).map((step) => step.slug)];
    const recipes = await Promise.all(chain.map(read));
    const lost = recipes.findIndex((recipe) => recipe === null);
    if (lost >= 0) {
      const slug = chain[lost];
      const name = lost === 0 ? item.recipeName : item.for?.[lost - 1]?.name;
      const entry = missing.get(slug) ?? {
        recipe: slug,
        ...(name ? { name } : {}),
        ids: [],
      };
      entry.ids.push(item.id);
      missing.set(slug, entry);
      continue;
    }
    /* Each recipe on the path must still link the next. */
    let linked = true;
    let optional = false;
    for (let hop = 1; hop < chain.length; hop++) {
      const linking = linesOf(chain[hop - 1], recipes[hop - 1]!).filter(
        (line) => recipeLinkSlugs(line.markdown).includes(chain[hop]),
      );
      if (linking.length === 0) {
        linked = false;
        break;
      }
      if (linking.every((line) => line.optional)) optional = true;
    }
    if (!linked) {
      removed.push({ id: item.id, recipe: sourceOf(item), text: item.text });
      continue;
    }
    pathOf.set(item.id, {
      recipeName: recipes[0]!.name,
      names: recipes.slice(1).map((recipe) => recipe!.name),
      optional,
    });
    /* 65k: a side's items are matched against the line on that side. */
    const variant = variantOf(item);
    const source = variant
      ? `${sourceOf(item)}\u0000${variant}`
      : sourceOf(item);
    bySource.set(source, [...(bySource.get(source) ?? []), item]);
  }

  const rewrite: ShoppingItem[] = [];
  const updated: RefreshUpdate[] = [];
  for (const [sourceKey, group] of bySource) {
    const [source, variant] = sourceKey.split("\u0000");
    const lines = linesOf(source, (await read(source))!, variant);
    /* One stored line per position and words, however many lots hold it. */
    const keys = new Map<string, number>();
    const stored: StoredLine[] = [];
    const keyOf = (item: ShoppingItem) =>
      `${item.line ?? ""}\u0000${normal(item.text)}`;
    for (const item of group) {
      const key = keyOf(item);
      if (!keys.has(key)) {
        keys.set(key, stored.length);
        stored.push({ line: item.line, text: item.text });
      }
    }
    const matched = matchStoredLines(stored, lines);
    for (const item of group) {
      const line = matched[keys.get(keyOf(item))!];
      if (!line) {
        removed.push({ id: item.id, recipe: source, text: item.text });
        continue;
      }
      const path = pathOf.get(item.id)!;
      const next = canonicalShoppingItem({
        ...item,
        text: line.text,
        line: line.line,
        optional: line.optional || path.optional,
        pick: item.for?.length ? undefined : line.pick,
        fills: item.for?.length ? undefined : line.fill,
        recipeName: path.recipeName,
        ...(item.for?.length
          ? {
              for: item.for.map((step, index) => ({
                ...step,
                name: path.names[index] ?? step.name,
              })),
            }
          : {}),
      });
      if (
        JSON.stringify(next) !== JSON.stringify(canonicalShoppingItem(item))
      ) {
        rewrite.push(next);
      }
      if (line.text !== item.text) {
        updated.push({
          id: item.id,
          recipe: source,
          from: item.text,
          to: line.text,
        });
      }
    }
  }
  const byId = (a: { id: string }, b: { id: string }) =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  return {
    rewrite: rewrite.sort(byId),
    updated: updated.sort(byId),
    removed: removed.sort(byId),
    missing: [...missing.values()],
    sourced: sourced.length,
  };
}

/** "3 lines updated, 1 gone, 1 recipe missing": what a refresh did. */
export function refreshSummary(
  plan: Pick<ShoppingRefreshPlan, "updated" | "removed" | "missing">,
): string {
  const lines = (n: number) => `${n} ${n === 1 ? "line" : "lines"}`;
  const parts = [
    `${lines(plan.updated.length)} updated`,
    `${plan.removed.length} gone`,
  ];
  if (plan.missing.length > 0) {
    parts.push(
      `${plan.missing.length} ${plan.missing.length === 1 ? "recipe" : "recipes"} missing`,
    );
  }
  return parts.join(", ");
}
