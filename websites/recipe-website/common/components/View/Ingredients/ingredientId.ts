/** An ingredient line's anchor on the recipe page, from 1: `#ingredient-3`. */
export function ingredientId(line: number): string {
  return `ingredient-${line}`;
}
