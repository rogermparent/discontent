import { auth, redirectToLogin } from "@/auth";
import { KitchenDiary } from "@/cooked/KitchenDiary";
import { curationContextFor } from "recipe-editor/controller/apiContext";
import { readCookedLog } from "recipe-editor/controller/curation/cooked";
import { RecipeThumb } from "recipe-website-common/components/Homepage/RecipeThumb";
import {
  PageMain,
  PageSection,
} from "recipe-website-common/components/PageLayout";
import { recipeItems } from "recipe-website-common/controller/data/readRecipeItem";
import { kitchenDiary } from "recipe-website-common/util/cookedEntry";

export const dynamic = "force-dynamic";

export const metadata = { title: "Kitchen diary" };

/** The kitchen diary (72c): the Made it log by month, the cook's alone. */
export default async function MadePage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string | string[] }>;
}) {
  const { month: asked } = await searchParams;
  const named =
    typeof asked === "string" && /^\d{4}-\d{2}$/.test(asked)
      ? asked
      : undefined;
  const email = (await auth())?.user?.email;
  if (!email) {
    return redirectToLogin(named ? `/made?month=${named}` : "/made");
  }
  const log = await readCookedLog(curationContextFor(email));
  const { months, month, entries } = kitchenDiary(log, named);
  const rows = await Promise.all(
    entries.map(async (entry) => {
      /* Deleted since, or renamed on another device: the entry has its name. */
      const recipe = await recipeItems
        .read(entry.recipe)
        .catch(() => undefined);
      const name = recipe?.name ?? entry.name;
      return {
        ...entry,
        name,
        open: Boolean(recipe),
        picture: (
          <RecipeThumb slug={entry.recipe} image={recipe?.image} name={name} />
        ),
      };
    }),
  );
  return (
    <PageMain>
      <PageSection maxWidth="none" className="py-0" grow>
        <KitchenDiary
          key={month}
          months={months}
          month={month}
          entries={rows}
          year={String(new Date().getFullYear())}
        />
      </PageSection>
    </PageMain>
  );
}
