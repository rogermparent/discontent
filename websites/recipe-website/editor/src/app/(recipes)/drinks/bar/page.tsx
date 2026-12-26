import { auth, redirectToLogin } from "@/auth";
import { BarPage } from "@/drinkBar/BarPage";
import { barView } from "recipe-editor/controller/bar";
import {
  PageMain,
  PageSection,
} from "recipe-website-common/components/PageLayout";
import { readDrinkMenu } from "recipe-website-common/controller/data/readDrinkMenu";

export const metadata = { title: "The bar" };

/** The host's, as the menu maker is (`docs/drinks-menu.md` › The bar). */
export default async function DrinksBar() {
  const session = await auth();
  if (!session?.user?.email) return redirectToLogin("/drinks/bar");
  const [bar, { drinks }] = await Promise.all([barView(), readDrinkMenu()]);
  return (
    <PageMain>
      <PageSection maxWidth="none" grow className="mx-auto max-w-6xl pb-12">
        <BarPage bar={bar} drinks={drinks} />
      </PageSection>
    </PageMain>
  );
}
