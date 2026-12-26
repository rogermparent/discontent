import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { auth, redirectToLogin } from "@/auth";
import { HistoryList } from "@/history/HistoryList";
import { PutBack } from "@/history/PutBack";
import { SavedAt } from "@discontent/component-library/components/History/SavedAt";
import {
  PageHeading,
  PageMain,
  PageSection,
} from "recipe-website-common/components/PageLayout";
import { curationContextFor } from "recipe-editor/controller/apiContext";
import { NotFoundError } from "recipe-editor/controller/curation/errors";
import { getRecipe } from "recipe-editor/controller/curation/recipes";
import {
  readRecipeHistory,
  readRecipeVersion,
} from "recipe-editor/controller/recipeHistory";
import { recipeMovedOrNotFound } from "../../../formerSlugRedirect";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Earlier versions" };

const orNothing = (error: unknown) => {
  if (error instanceof NotFoundError) return undefined;
  throw error;
};

/**
 * `/recipe/<slug>/history`: a recipe's versions and what each save changed;
 * with `?version=`, one of them beside the recipe as it is now, to put back.
 */
export default async function RecipeHistoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  const search = await searchParams;
  const commit = typeof search.version === "string" ? search.version : "";
  const email = (await auth())?.user?.email;
  if (!email) {
    return redirectToLogin(
      `/recipe/${slug}/history${commit ? `?version=${encodeURIComponent(commit)}` : ""}`,
    );
  }
  const ctx = curationContextFor(email);
  const found = await getRecipe(ctx, slug).catch(orNothing);
  if (!found) {
    return recipeMovedOrNotFound(slug, { suffix: "/history", search });
  }
  const { recipe } = found;

  if (commit) {
    const version = await readRecipeVersion(ctx, slug, commit).catch(orNothing);
    if (!version) notFound();
    return (
      <PageMain>
        <PageSection>
          <p className="mb-2 text-sm">
            <Link href={`/recipe/${slug}/history`} className="underline">
              All versions
            </Link>
          </p>
          <PageHeading as="h1" className="mb-1">
            {version.name || recipe.name}
          </PageHeading>
          <p className="mb-4">
            As saved <SavedAt at={version.at} />. Below is what would change if
            you go back to it.
          </p>
          <PutBack key={version.base} slug={slug} version={version} />
        </PageSection>
      </PageMain>
    );
  }

  const history = await readRecipeHistory(ctx, slug, {
    all: search.show === "all",
  });
  return (
    <PageMain>
      <PageSection>
        <PageHeading as="h1" className="mb-1">
          Earlier versions
        </PageHeading>
        <p className="mb-4">
          <Link href={`/recipe/${slug}`} className="underline">
            {recipe.name}
          </Link>
        </p>
        {search.done ? (
          <p
            role="status"
            className="mb-4 rounded-md border border-border bg-card px-4 py-3 text-sm"
          >
            Put back. The version from before is still in the list below.
          </p>
        ) : null}
        <HistoryList slug={slug} history={history} />
      </PageSection>
    </PageMain>
  );
}
