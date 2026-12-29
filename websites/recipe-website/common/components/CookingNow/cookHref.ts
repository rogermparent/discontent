/**
 * Where a dish on the go is cooked. Apart from the list itself
 * (`cookingNow.ts`), which is the browser's: the editor links its alerts there
 * too.
 */
import type { CookingDish } from "../../state/kinds";
import { COOK_VIEW_PARAM } from "../../util/cookViewParam";

type Dish = Pick<CookingDish, "slug" | "query">;

export const dishPage = ({ slug }: Pick<CookingDish, "slug">) =>
  `/recipe/${slug}`;

/** Its cook view, as it was opened. */
export const dishHref = (dish: Dish) =>
  `${dishPage(dish)}?${dish.query ? `${dish.query}&` : ""}${COOK_VIEW_PARAM}=1`;

/** The cook view of the recipe at `page`, as it is being cooked if it is. */
export function cookHref(page: string, list: readonly Dish[]): string {
  const dish = list.find((each) => dishPage(each) === page);
  return dish ? dishHref(dish) : `${page}?${COOK_VIEW_PARAM}=1`;
}
