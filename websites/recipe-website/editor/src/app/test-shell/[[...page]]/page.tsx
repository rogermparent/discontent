import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ShellSpike } from "@/pwa/shellSpike/ShellSpike";
import { ViewsSpike } from "@/pwa/shellSpike/ViewsSpike";
import { RecipeViewsSpike } from "@/pwa/shellSpike/RecipeViewsSpike";
import { recipeItems } from "recipe-website-common/controller/data/readRecipeItem";
import { RecipeView } from "recipe-website-common/components/View";

/**
 * 70a spike: the app shell's prototype, `/test-shell/<a|b|c>`, and N views
 * in one page, `/test-shell/views` (item e). Test-only:
 * a 404 unless the server runs with TEST_MODE, which only Playwright's
 * `dev:test` and `start:test` set (68r's deploy scan,
 * `test/urlGuard.test.ts`, holds every deploy path to that). Read per
 * request (`connection()`), never at build, so no build can bake it on.
 * See `docs/agent-epic-70.md`, 70a.
 */
export const metadata = { title: "Shell spike", robots: { index: false } };

/** When this render ran: a change after an action says the route rendered again. */
function renderStamp() {
  return Date.now();
}

export default async function ShellSpikePage({
  params,
  searchParams,
}: {
  params: Promise<{ page?: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  if (!process.env.TEST_MODE) notFound();
  const { page = ["a"] } = await params;
  const name = page[0] ?? "a";
  if (page.length > 1 || !["a", "b", "c", "views", "recipe"].includes(name)) {
    notFound();
  }
  /* Item (e): N views in one page, each with its route in shell state. */
  if (name === "views") return <ViewsSpike />;
  const { q, slug } = await searchParams;
  /* Item (e) on the real recipe page: its own server render first. */
  if (name === "recipe") {
    if (typeof slug !== "string") notFound();
    const recipe = await recipeItems.read(slug);
    if (!recipe) notFound();
    return (
      <RecipeViewsSpike
        slug={slug}
        group="weeknight-favourites"
        serverRenderedAt={renderStamp()}
        first={<RecipeView recipe={recipe} slug={slug} />}
      />
    );
  }
  /* A new mount per page and query, as a real page would be. */
  return <ShellSpike key={`${name}?${String(q ?? "")}`} page={name} />;
}
