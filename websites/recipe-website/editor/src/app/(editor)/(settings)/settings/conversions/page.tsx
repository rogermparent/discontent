import { auth, redirectToLogin } from "@/auth";
import {
  PageMain,
  PageSection,
  PageHeading,
} from "recipe-website-common/components/PageLayout";
import { curationContextFor } from "recipe-editor/controller/apiContext";
import { gramsTableOf } from "recipe-website-common/util/gramsBank";
import {
  gramsBankRows,
  nutritionBankRows,
  nutritionDefaultRows,
  readGramsBankChecked,
  readNutritionBankChecked,
} from "recipe-editor/controller/curation/conversions";
import { SettingsCard } from "../../SettingsCard";
import { ConversionsEditor } from "./ConversionsEditor";
import { NutritionEditor } from "./NutritionEditor";
import { PlainNamesEditor } from "./PlainNamesEditor";

export const dynamic = "force-dynamic";

export const metadata = { title: "Conversions" };

/**
 * Settings › Conversions (51f): the gram bank — grams in one US cup of
 * each ingredient, King Arthur's chart built in, the person's own over it.
 * The edit page's "Add grams", the recipe page's "Show grams" and the
 * shopping list's totals all read it. Its own page in Settings, so a
 * change here touches no other settings page.
 */
export default async function ConversionsPage() {
  const user = await auth();
  const email = user?.user?.email;
  if (!email) return redirectToLogin("/settings/conversions");
  /* A hand edit gone wrong is said here, where it can be fixed: the good
   * entries still list, and every change refuses until the file is fixed. */
  const ctx = curationContextFor(email);
  const { entries, problem } = await readGramsBankChecked(ctx);
  /* 58b: the nutrition bank, its own card. */
  const nutrition = await readNutritionBankChecked(ctx);
  return (
    <PageMain>
      <PageSection maxWidth="4xl" grow>
        <PageHeading>Conversions</PageHeading>
        <SettingsCard
          title="Grams in a cup"
          description="What a US cup of each ingredient weighs: King Arthur Baking's ingredient weight chart is built in, and your values go over it. Add grams on the edit page, Show grams on a recipe and the shopping list's totals all read it. Each change is one commit to conversions/grams.json."
        >
          {problem ? (
            <p
              role="alert"
              data-testid="conversions-problem"
              className="mb-3 border-l-2 border-destructive pl-2 text-sm text-foreground"
            >
              {problem}. The rest of the bank is read; fix the file by hand (or
              restore it from git) before changing anything here.
            </p>
          ) : null}
          <ConversionsEditor initialRows={gramsBankRows(entries)} />
        </SettingsCard>
        <SettingsCard
          title="Nutrition"
          description="Nutrients in 100 g of each ingredient, for the recipe page's Nutrition panel and Add nutrition on the edit page: USDA FoodData Central (SR Legacy) is built in, and your entries go over it. Values are checked: in range, and adding up to their calories. Each change is one commit to conversions/nutrition.json."
        >
          {nutrition.problem ? (
            <p
              role="alert"
              data-testid="nutrition-bank-problem"
              className="mb-3 border-l-2 border-destructive pl-2 text-sm text-foreground"
            >
              {nutrition.problem}. The rest of the bank is read; fix the file by
              hand (or restore it from git) before changing anything here.
            </p>
          ) : null}
          <div className="flex flex-col gap-6">
            {/* 59a: what a plain "butter" or "milk" counts as. */}
            <PlainNamesEditor
              initialRows={nutritionDefaultRows(
                nutrition.defaults,
                nutrition.weights,
                gramsTableOf(entries),
              )}
            />
            <NutritionEditor
              initialRows={nutritionBankRows(nutrition.entries)}
            />
          </div>
        </SettingsCard>
      </PageSection>
    </PageMain>
  );
}
