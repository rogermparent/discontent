import Link from "next/link";
import { recipeItems } from "recipe-website-common/controller/data/readRecipeItem";
import type { RenameNotice as Notice } from "recipe-editor/controller/renameFollow";

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * 52b: what a rename from the edit form rewrote, said once on the page it
 * lands on — the recipes whose links now point here (by name, linked), then
 * the meal plans, collections and shopping-list items, counted. Read from
 * the redirect's query (`renameNoticeQuery`), so a reload says it again and
 * a bare visit says nothing.
 */
export async function RenameNotice({ notice }: { notice: Notice }) {
  const recipes = await Promise.all(
    notice.recipes.map(async (slug) => ({
      slug,
      name: (await recipeItems.read(slug).catch(() => undefined))?.name,
    })),
  );
  const more = notice.recipeTotal - recipes.length;
  const others = [
    notice.plans > 0 && plural(notice.plans, "meal plan", "meal plans"),
    notice.terms > 0 && plural(notice.terms, "collection", "collections"),
    notice.shoppingItems > 0 &&
      plural(notice.shoppingItems, "shopping-list item", "shopping-list items"),
  ].filter((part): part is string => Boolean(part));

  return (
    <div
      role="status"
      data-testid="rename-notice"
      className="mx-auto w-full max-w-4xl rounded-md border border-border bg-card px-4 py-3 text-sm"
    >
      <p>
        Renamed from <code>{notice.previousSlug}</code>.{" "}
        {recipes.length > 0 && (
          <>
            Links to it now point here in{" "}
            {recipes.map((recipe, index) => (
              <span key={recipe.slug}>
                {index > 0 &&
                  (index === recipes.length - 1 && more === 0 ? " and " : ", ")}
                <Link href={`/recipe/${recipe.slug}`} className="underline">
                  {recipe.name ?? recipe.slug}
                </Link>
              </span>
            ))}
            {more > 0 && ` and ${plural(more, "more recipe", "more recipes")}`}
            .{" "}
          </>
        )}
        {others.length > 0 && (
          <>
            {recipes.length > 0 ? "Also updated: " : "Updated: "}
            {others.join(", ")}.
          </>
        )}
      </p>
      {notice.skipped > 0 && (
        <p className="mt-1">
          Some shopping-list items could not be updated and still name{" "}
          <code>{notice.previousSlug}</code>; the editor&apos;s log says which.
        </p>
      )}
    </div>
  );
}
