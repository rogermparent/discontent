import { auth, redirectToLogin } from "@/auth";
import { RoundMaker } from "@/drinkRound/RoundMaker";
import {
  PageMain,
  PageSection,
} from "recipe-website-common/components/PageLayout";
import { readDrinkMenu } from "recipe-website-common/controller/data/readDrinkMenu";
import { readDrinkRound } from "recipe-website-common/controller/data/readDrinkRound";

export const metadata = { title: "Mix a round" };

/** The host's, as the menu maker is (`docs/drinks-menu.md`). */
export default async function DrinksRound() {
  const session = await auth();
  if (!session?.user?.email) return redirectToLogin("/drinks/round");
  const [{ drinks: choices }, drinks] = await Promise.all([
    readDrinkMenu(),
    readDrinkRound(),
  ]);
  return (
    <PageMain>
      <PageSection maxWidth="none" grow className="mx-auto max-w-6xl pb-12">
        <RoundMaker choices={choices} drinks={drinks} />
      </PageSection>
    </PageMain>
  );
}
