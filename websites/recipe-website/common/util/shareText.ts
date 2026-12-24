import { flattenMarkdown } from "../controller/buildIndexValue";
import type { Recipe } from "../controller/types";
import { formatDurationLong } from "./formatDuration";
import { recipeOnPath, timesOnPath } from "./readChoices";

/** Chat apps cut a link's description at about two lines. */
export const SHARE_TEXT_MAX = 200;

/** Markdown as a link's one-line description, cut at a word. */
export function shareText(markdown: string | undefined): string {
  return clip(flattenMarkdown(markdown ?? ""));
}

function clip(text: string): string {
  if (text.length <= SHARE_TEXT_MAX) return text;
  const cut = text.slice(0, SHARE_TEXT_MAX);
  const end = cut.lastIndexOf(" ");
  return `${(end > 0 ? cut.slice(0, end) : cut).replace(/[\s,;:.–—-]+$/, "")}…`;
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** A recipe's own description, or what its page says at a glance. */
export function recipeShareText(stored: Recipe): string {
  /* Some old imports begin with their source's address, "Imported from" or
     not: a link's preview is no place for another link. */
  const own = clip(
    flattenMarkdown(stored.description ?? "").replace(
      /^(?:Imported from:? )?https?:\/\/\S+\s*/i,
      "",
    ),
  );
  if (own) return own;
  const recipe = recipeOnPath(stored);
  const { totalTime } = timesOnPath(stored);
  const lines = (recipe.ingredients ?? []).filter(({ type }) => !type).length;
  const servings = recipe.recipeYield?.trim();
  return [
    totalTime ? formatDurationLong(totalTime) : "",
    servings && /^\d+$/.test(servings) ? `Serves ${servings}` : servings,
    lines ? count(lines, "ingredient") : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** "7 recipes: Onion Soup, Lemonade, Salt Brine and 4 more." */
export function listShareText(names: string[], total = names.length): string {
  if (total === 0 || names.length === 0) return "";
  const shown = names.slice(0, 3);
  const more = total - shown.length;
  const listed = more
    ? `${shown.join(", ")} and ${more} more`
    : shown.length > 1
      ? `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}`
      : shown[0];
  return `${count(total, "recipe")}: ${listed}.`;
}
