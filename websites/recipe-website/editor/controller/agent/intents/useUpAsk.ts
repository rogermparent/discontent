/**
 * What an ask says to use up (R15), read against the curator's other wishes:
 * "use up the spinach and what's in the fridge" is two foods to use, and its
 * list ends where another wish starts ("… and fish twice", "… and no snacks").
 * Light: the guess and the page's own read of a follow-up call it too.
 */
import { readPlanKind } from "recipe-website-common/util/planKinds";
import { findUseUp } from "recipe-website-common/util/planUseUp";
import { readWish } from "../wishes";

const OTHER_WISHES: readonly string[] = [
  "nutrient",
  "diet",
  "slot",
  "leftovers",
  "days",
  "people",
];

export function asksUseUp(ask: string): ReturnType<typeof findUseUp> {
  return findUseUp(
    ask,
    (piece) =>
      readPlanKind(piece) !== undefined ||
      OTHER_WISHES.includes(readWish(piece).about),
  );
}
