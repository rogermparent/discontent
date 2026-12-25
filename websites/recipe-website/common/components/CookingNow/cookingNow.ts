/**
 * The dishes on the go in the cook view: which recipes were opened there, and
 * how far each has got. The app's stored state (`state/kinds.ts`,
 * `cookingNow`): 12 hours a dish, in every tab and window, gone at sign-out.
 * Its ticks, scale and timers are each kept in their own place, so going back
 * to a dish finds all of them.
 *
 * A dish is one recipe: its timers and ticks go by the recipe's page, so two
 * batches of one recipe with different picks are one dish, the last opened.
 */

import { appState } from "../../state/appState";
import { cookingNow, type CookingDish } from "../../state/kinds";
import { PICK_PARAM } from "../../util/alternatives";
import { COOK_VIEW_PARAM } from "../../util/cookViewParam";
import { FILL_PARAM } from "../../util/fills";
import { remainingMs, type KitchenTimer } from "../../util/kitchenTimers";

/** More than anyone cooks at once; the ones left longest go first. */
export const MOST_DISHES = 8;

export const dishPage = ({ slug }: Pick<CookingDish, "slug">) =>
  `/recipe/${slug}`;

/** Its cook view, as it was opened. */
export const dishHref = (dish: Pick<CookingDish, "slug" | "query">) =>
  `${dishPage(dish)}?${dish.query ? `${dish.query}&` : ""}${COOK_VIEW_PARAM}=1`;

/** The cook view of the recipe at `page`, as it is being cooked if it is. */
export function cookHref(
  page: string,
  list: readonly CookingDish[] = dishes(),
): string {
  const dish = list.find((each) => dishPage(each) === page);
  return dish ? dishHref(dish) : `${page}?${COOK_VIEW_PARAM}=1`;
}

/** What of a recipe page's address goes back with the dish. */
export function dishQuery(search: string): string {
  const all = new URLSearchParams(search);
  const kept = new URLSearchParams();
  for (const name of ["scale", PICK_PARAM, FILL_PARAM]) {
    for (const value of all.getAll(name)) kept.append(name, value);
  }
  return kept.toString();
}

const dishes = () => appState().get(cookingNow) ?? [];

function keep(next: CookingDish[]) {
  appState().set(cookingNow, "", next.length > 0 ? next : undefined);
}

/**
 * Says where a dish is. The cook view being open puts it on the list; the
 * recipe's page alone (its ticks are the same ones) only moves on a dish that
 * is there, on the same path through the recipe's alternatives, and never
 * changes the address it goes back to: the page may have been opened plain,
 * from a search, with the dish cooking at a plan's scale. A finished one comes
 * off.
 */
export function moveDish(
  dish: Omit<CookingDish, "at">,
  {
    open,
    finished = false,
    now,
  }: { open: boolean; finished?: boolean; now: number },
): void {
  const list = dishes();
  const had = list.find(({ slug }) => slug === dish.slug);
  if (!open && had?.about !== dish.about) return;
  if (finished) return dropDish(dish.slug);
  const where = open || !had ? dish : { ...dish, query: had.query };
  const { at, ...before } = had ?? { at: 0 };
  const same = (Object.keys(where) as (keyof typeof where)[]).every(
    (key) => (before as Partial<CookingDish>)[key] === where[key],
  );
  /* Opened again counts as touched, but not on every render. */
  if (same && (!open || now - at < 60_000)) return;
  const moved = { ...where, at: now };
  const next = had
    ? list.map((each) => (each === had ? moved : each))
    : [...list, moved];
  if (next.length > MOST_DISHES) {
    const oldest = next.reduce((a, b) => (b.at < a.at ? b : a));
    next.splice(next.indexOf(oldest), 1);
  }
  keep(next);
}

/** Its last step is done, or the cook took it off. Its timers run on. */
export function dropDish(slug: string): void {
  const list = dishes();
  if (list.some((dish) => dish.slug === slug)) {
    keep(list.filter((dish) => dish.slug !== slug));
  }
}

/** The dish's timer that is up next: one that is done, else the soonest. */
export function dishTimer(
  { slug }: Pick<CookingDish, "slug">,
  timers: readonly KitchenTimer[],
  now: number,
): KitchenTimer | undefined {
  const own = timers.filter(
    ({ page, status }) => page === dishPage({ slug }) && status !== "paused",
  );
  return own.reduce<KitchenTimer | undefined>(
    (first, timer) =>
      !first || remainingMs(timer, now) < remainingMs(first, now)
        ? timer
        : first,
    undefined,
  );
}

/** The dish the strip names: the one whose timer is up first, else the last
 * one worked on. */
export function leadDish(
  list: readonly CookingDish[],
  timers: readonly KitchenTimer[],
  now: number,
): CookingDish | undefined {
  const left = (dish: CookingDish) => {
    const timer = dishTimer(dish, timers, now);
    return timer ? remainingMs(timer, now) : Infinity;
  };
  return [...list].sort((a, b) => {
    const [x, y] = [left(a), left(b)];
    return x === y ? b.at - a.at : x - y;
  })[0];
}

/** "step 2 of 6", or "not started". */
export function dishStep({ step, of, started }: CookingDish): string {
  return started ? `step ${Math.min(step + 1, of)} of ${of}` : "not started";
}
