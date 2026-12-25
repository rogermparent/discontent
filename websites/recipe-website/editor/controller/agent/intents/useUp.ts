/**
 * A whole-day plan's **use up** wishes (R15): "use up spinach", "use up
 * what's on hand" (`common/util/planUseUp.ts` reads the words and the shelf),
 * made the foods the planner holds.
 *
 * - A food the ask names is a must: a plan that uses it nowhere says so. The
 *   shelf as a whole is weighed, food by food, and what nothing uses is said;
 *   marked Must, it weighs `SHELF_MUST_WEIGHT` as much.
 * - What's on hand is read as `/make` reads it, never changed: a plan that is
 *   only held uses nothing yet.
 */
import type {
  DaysPlan,
  PlanKindReport,
  PlanKindWish,
  PoolDish,
} from "recipe-website-common/util/planDays";
import {
  foodKind,
  foodUsers,
  foodWish,
  readUseUp,
  sameFood,
  SHELF_FOODS_MAX,
  shelfFoods,
  type PlanUseUp,
  type UseUpFood,
} from "recipe-website-common/util/planUseUp";
import {
  readInventory,
  readMakeCorpus,
  readSavedStaples,
} from "../../curation/inventory";
import type { CurationContext } from "../../curation/context";
import type { Wish } from "../wishes";

/** How much more the shelf weighs when its chip is a must. */
export const SHELF_MUST_WEIGHT = 3;

export interface UseUpRead {
  /** The foods, as the planner takes them. */
  wishes: PlanKindWish[];
  /** The pool with each dish's foods among its kinds. */
  mark: (pool: readonly PoolDish[]) => PoolDish[];
  /** What was planned around, and what was left out of it. */
  notes: string[];
}

/** The foods on hand worth planning around, and how they were chosen. */
async function shelfOf(
  ctx: CurationContext,
): Promise<{ foods: UseUpFood[]; note: string }> {
  const [{ items }, saved] = await Promise.all([
    readInventory(ctx),
    readSavedStaples(),
  ]);
  const foods = shelfFoods(items, saved);
  const note =
    items.length === 0
      ? "Nothing is on hand yet, so I planned as usual: say what you have (“I have spinach and chicken”) or add it on [What can I make?](/make)."
      : foods.length === 0
        ? "Nothing on hand is something to plan a meal around (it is all staples, spices, sauces or bottles), so I planned as usual."
        : `Of ${items.length} thing${items.length === 1 ? "" : "s"} on hand I planned around ${foods.length}${foods.length === SHELF_FOODS_MAX ? ", the most a plan takes" : ""}: ${foods.map((food) => food.name).join(", ")}. What goes off soon comes first; staples, spices, sauces and bottles are left out.`;
  return { foods, note };
}

/** The foods the wishes ask to use up; nothing read when none does. */
export async function readUseUpFoods(
  ctx: CurationContext,
  wishes: readonly Wish[],
): Promise<UseUpRead> {
  const active = wishes.flatMap((wish) => {
    const read =
      wish.state === "proposed-drop" ? undefined : readUseUp(wish.text);
    return read ? [{ wish, read }] : [];
  });
  const none: UseUpRead = {
    wishes: [],
    mark: (pool) => [...pool],
    notes: [],
  };
  if (active.length === 0) return none;
  const foods: { food: UseUpFood; wish: Wish; shelf?: true }[] = [];
  for (const { wish, read } of active) {
    if (!("food" in read)) continue;
    if (foods.some((each) => sameFood(each.food.name, read.food))) continue;
    foods.push({ food: { name: read.food, weight: 1 }, wish });
  }
  const notes: string[] = [];
  const shelf = active.find(({ read }) => "onHand" in read)?.wish;
  if (shelf) {
    const { foods: picked, note } = await shelfOf(ctx);
    notes.push(note);
    for (const food of picked) {
      if (foods.some((each) => sameFood(each.food.name, food.name))) continue;
      foods.push({ food, wish: shelf, shelf: true });
    }
  }
  if (foods.length === 0) return { ...none, notes };
  const users = foodUsers(
    await readMakeCorpus(ctx),
    foods.map((each) => each.food.name),
  );
  return {
    notes,
    wishes: foods.map(({ food, wish, shelf: onShelf }) =>
      onShelf
        ? foodWish(
            wish.kind === "must"
              ? { ...food, weight: food.weight * SHELF_MUST_WEIGHT }
              : food,
            { id: wish.id, kind: "nice" },
          )
        : foodWish(food, { id: wish.id, kind: wish.kind }),
    ),
    mark: (pool) =>
      pool.map((dish) => {
        const used = users.get(dish.slug);
        return used
          ? { ...dish, kinds: [...(dish.kinds ?? []), ...used.map(foodKind)] }
          : dish;
      }),
  };
}

/** The shelf's foods and, by recipe, those it uses: the no-model picker's. */
export async function readShelf(ctx: CurationContext): Promise<{
  foods: UseUpFood[];
  users: Map<string, UseUpFood[]>;
  note: string;
}> {
  const { foods, note } = await shelfOf(ctx);
  const byName = new Map(foods.map((food) => [food.name, food]));
  const users = foodUsers(
    foods.length > 0 ? await readMakeCorpus(ctx) : [],
    foods.map((food) => food.name),
  );
  return {
    foods,
    note,
    users: new Map(
      [...users].map(([slug, names]) => [
        slug,
        names.map((name) => byName.get(name)!),
      ]),
    ),
  };
}

/** What the picked dinners use of the shelf, in lines for the answer. */
export function shelfLines(
  shelf: Awaited<ReturnType<typeof readShelf>>,
  slugs: readonly string[],
): string[] {
  const used = new Set(
    slugs.flatMap((slug) =>
      (shelf.users.get(slug) ?? []).map((food) => food.name),
    ),
  );
  const names = (list: readonly UseUpFood[]) =>
    list.map((food) => food.name).join(", ");
  const uses = shelf.foods.filter((food) => used.has(food.name));
  const rest = shelf.foods.filter((food) => !used.has(food.name));
  return [
    shelf.note,
    ...(uses.length > 0 ? [`**Uses up:** ${names(uses)}.`] : []),
    ...(rest.length > 0 ? [`Not used: ${names(rest)}.`] : []),
  ];
}

/** The plan's kind reports, and what it uses up, apart. */
export function splitUseUp(plan: Pick<DaysPlan, "kinds">): {
  kinds: PlanKindReport[];
  useUp?: PlanUseUp;
} {
  const kinds = (plan.kinds ?? []).filter((kind) => !kind.food);
  const foods = (plan.kinds ?? []).filter((kind) => kind.food);
  if (foods.length === 0) return { kinds };
  return {
    kinds,
    useUp: {
      used: foods
        .filter((kind) => kind.food!.dishes.length > 0)
        .map((kind) => ({ food: kind.label, dishes: kind.food!.dishes })),
      unused: foods
        .filter((kind) => kind.food!.dishes.length === 0)
        .map((kind) => ({
          food: kind.label,
          ...(kind.food!.fitting === 0 ? { none: true as const } : {}),
        })),
    },
  };
}
