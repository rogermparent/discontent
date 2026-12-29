import { auth, redirectToLogin } from "@/auth";
import { LeftoversPage } from "@/leftovers/LeftoversPage";
import { cookToday } from "@/leftovers/today";
import { curationContextFor } from "recipe-editor/controller/apiContext";
import { readLeftoverViews } from "recipe-editor/controller/curation/leftovers";
import { RecipeThumb } from "recipe-website-common/components/Homepage/RecipeThumb";
import {
  PageMain,
  PageSection,
} from "recipe-website-common/components/PageLayout";
import { recipeItems } from "recipe-website-common/controller/data/readRecipeItem";

export const dynamic = "force-dynamic";

export const metadata = { title: "Leftovers" };

/** `/leftovers`: what is in the fridge and the freezer, the cook's alone. */
export default async function Leftovers() {
  const email = (await auth())?.user?.email;
  if (!email) return redirectToLogin("/leftovers");
  const today = await cookToday();
  const views = await readLeftoverViews(curationContextFor(email), today);
  const entries = await Promise.all(
    views.map(async (view) => {
      const recipe =
        view.open && view.recipe
          ? await recipeItems.read(view.recipe).catch(() => undefined)
          : undefined;
      return {
        ...view,
        picture: (
          <RecipeThumb
            slug={view.recipe ?? view.name}
            image={recipe?.image}
            name={view.name}
          />
        ),
      };
    }),
  );
  return (
    <PageMain>
      <PageSection maxWidth="none" className="px-0 py-0 sm:px-4" grow>
        <LeftoversPage entries={entries} today={today} />
      </PageSection>
    </PageMain>
  );
}
