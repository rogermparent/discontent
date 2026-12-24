import { auth, redirectToLogin } from "@/auth";
import { MenuMaker } from "@/drinkMenu/MenuMaker";
import { readSettings } from "@/settings";
import {
  PageHeading,
  PageMain,
  PageSection,
} from "recipe-website-common/components/PageLayout";
import { readDrinkMenu } from "recipe-website-common/controller/data/readDrinkMenu";

export const metadata = { title: "Drinks menu for guests" };

/**
 * Making the menu is the host's, so it asks for a sign-in; the menu itself is
 * a page of the public site (`docs/drinks-menu.md`), and never opens here.
 */
export default async function DrinksMenu() {
  const session = await auth();
  if (!session?.user?.email) return redirectToLogin("/drinks/menu");
  const [data, settings] = await Promise.all([readDrinkMenu(), readSettings()]);
  return (
    <PageMain>
      <PageSection maxWidth="none" grow className="mx-auto max-w-6xl pb-12">
        <div className="mb-8 print:hidden">
          <PageHeading as="h1" className="mb-1">
            Drinks menu for guests
          </PageHeading>
          <p className="m-0 max-w-prose text-muted-foreground">
            Pick the drinks, then let guests scan the code. They see this menu
            on your public site, and nothing in this app.
          </p>
        </div>
        <MenuMaker data={data} siteAddress={settings.siteAddress} />
      </PageSection>
    </PageMain>
  );
}
