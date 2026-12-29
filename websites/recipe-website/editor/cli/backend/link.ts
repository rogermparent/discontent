import type { HealthResult } from "../../controller/curation/health";

/**
 * A site path made absolute on an editor (41i, Di5): `inventory_makeable`'s
 * `link` (`/make?q=…`) on the editor that answered — the `--remote` origin,
 * or `RECIPE_EDITOR_URL` for a local run. Without a base that parses as an
 * http(s) URL, the path stays as it is.
 */
export function absoluteLink(link: string, base?: string): string {
  if (!base) return link;
  try {
    const origin = new URL(base);
    if (origin.protocol !== "http:" && origin.protocol !== "https:") {
      return link;
    }
    return new URL(link, origin.origin).href;
  } catch {
    return link;
  }
}

/** A health report whose pages to fix (never a file's path) are absolute. */
export function withFixLinks(
  result: HealthResult,
  base?: string,
): HealthResult {
  return {
    ...result,
    problems: result.problems.map((problem) =>
      problem.fix.startsWith("/")
        ? { ...problem, fix: absoluteLink(problem.fix, base) }
        : problem,
    ),
    /* An editor from before this list answers without it. */
    halfRecipes: (result.halfRecipes ?? []).map((recipe) => ({
      ...recipe,
      fix: absoluteLink(recipe.fix, base),
    })),
  };
}
