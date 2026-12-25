import { auth, redirectToLogin } from "@/auth";
import { PartyPlanner } from "@/drinkParty/PartyPlanner";
import {
  PageMain,
  PageSection,
} from "recipe-website-common/components/PageLayout";
import { readDrinkMenu } from "recipe-website-common/controller/data/readDrinkMenu";
import { readDrinkParty } from "recipe-website-common/controller/data/readDrinkParty";
import {
  addToShoppingList,
  createSavedShoppingList,
} from "recipe-editor/controller/actions/shopping";
import { curationContextFor } from "recipe-editor/controller/apiContext";
import { readShoppingLists } from "recipe-editor/controller/curation/shopping";

export const metadata = { title: "Drinks for a party" };

/** The host's, as the menu maker is (`docs/drinks-menu.md`). */
export default async function DrinksParty() {
  const session = await auth();
  const email = session?.user?.email;
  if (!email) return redirectToLogin("/drinks/party");
  const [{ drinks: choices }, party, lists] = await Promise.all([
    readDrinkMenu(),
    readDrinkParty(),
    readShoppingLists(curationContextFor(email)).catch(() => undefined),
  ]);
  return (
    <PageMain>
      <PageSection maxWidth="none" grow className="mx-auto max-w-6xl pb-12">
        <PartyPlanner
          choices={choices}
          {...party}
          add={addToShoppingList}
          createList={createSavedShoppingList}
          {...(lists ? { lists } : {})}
        />
      </PageSection>
    </PageMain>
  );
}
