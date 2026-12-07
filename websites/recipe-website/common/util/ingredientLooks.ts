/**
 * A source line that reads as an ingredient: it starts (after a bullet) with
 * an amount, and is not a numbered step, a timestamp, a time ("10 minutes
 * later…"), a link, a promotion (`%`, "code"), a temperature, or a sentence.
 *
 * 36a's gap filler (`extractRecipe.ts`) puts back the lines a model skipped
 * by it; since 62a the linked import's not-a-recipe look
 * (`recipePageCheck.ts`) counts them. Pure.
 */
export function looksLikeIngredient(raw: string): boolean {
  const text = raw.replace(/^[\s*•▪-]+/, "");
  return (
    /^(\d|[¼-¾⅐-⅞])/.test(text) &&
    !/^\d{1,2}\s*[.)]\s/.test(text) &&
    !/^\d{1,2}:\d{2}/.test(text) &&
    !/^[\d\s/.,–-]+\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?|days?)\b/i.test(
      text,
    ) &&
    !/https?:|www\.|%|°|\bcode\b/i.test(text) &&
    !/[.!?]$/.test(text) &&
    !/[.!?]\s+\p{Lu}/u.test(text) &&
    text.length <= 120
  );
}
