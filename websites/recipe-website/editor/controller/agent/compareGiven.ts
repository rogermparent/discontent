/**
 * The recipes a comparison was given, checked before it starts: apart from the
 * plan itself (`intents/compare.ts`), which reads the nutrition table.
 */
import {
  COMPARE_SET_MAX,
  COMPARE_SET_MIN,
} from "recipe-website-common/util/compareSetLink";

/** The recipes to compare, checked: at least two, by slug, each once. */
export function checkCompare(
  value: unknown,
): { ok: true; slugs: string[] } | { ok: false; error: string } {
  const slugs = Array.isArray(value)
    ? [
        ...new Set(
          value.map((slug) => (typeof slug === "string" ? slug.trim() : "")),
        ),
      ]
    : [];
  if (
    slugs.length < COMPARE_SET_MIN ||
    slugs.length > COMPARE_SET_MAX ||
    slugs.some((slug) => !slug || slug.length > 200 || /^\.|[/\\\0]/.test(slug))
  ) {
    return {
      ok: false,
      error: `compare is the slugs of ${COMPARE_SET_MIN} to ${COMPARE_SET_MAX} recipes, each once.`,
    };
  }
  return { ok: true, slugs };
}
