import Link from "next/link";
import { recipeMovedOrNotFound } from "../../formerSlugRedirect";
import { recipeItems } from "recipe-website-common/controller/data/readRecipeItem";
import { RecipeView } from "recipe-website-common/components/View";
import { deleteRecipe } from "../../../../../controller/actions";
import { Button } from "@discontent/component-library/components/ui/button";
import {
  PageMain,
  PageSection,
  PageActions,
} from "recipe-website-common/components/PageLayout";
import { ConfirmDeleteButton } from "@discontent/component-library/components/ConfirmDelete";
import { auth } from "@/auth";
import { readSettings } from "@/settings";
import { AddRecipeToShopping } from "recipe-website-common/components/ShoppingPage/AddToShopping";
import {
  addToShoppingList,
  createSavedShoppingList,
} from "recipe-editor/controller/actions/shopping";
import { curationContextFor } from "recipe-editor/controller/apiContext";
import { addRecipeToGroup } from "recipe-editor/controller/actions/groups";
import { readGroupChoices } from "recipe-editor/controller/curation/groups";
import { GroupPicker } from "recipe-website-common/components/GroupPicker";
import { readShoppingLists } from "recipe-editor/controller/curation/shopping";
import {
  gramsBankOrSeed,
  readGramsBankEntries,
} from "recipe-website-common/controller/data/readGramsBank";
import {
  nutritionBankOrSeed,
  readNutritionBankData,
} from "recipe-website-common/controller/data/readNutritionBank";

import { fillSourceUrl } from "recipe-editor/controller/curation/fillGaps";
import { missingHalf } from "recipe-website-common/util/recipeHalf";
import { parseRenameNotice } from "recipe-editor/controller/renameFollow";
import {
  previewTagReread,
  saveTagReread,
} from "recipe-editor/controller/actions/rereadTags";
import { RenameNotice } from "./RenameNotice";
import { RereadTagsButton } from "./RereadTagsButton";
import { OfflineGate } from "@/pwa/OfflineGate";
import { readRecipeMark } from "recipe-website-common/controller/data/readRecipeMark";
import { markMetadata } from "recipe-website-common/library/recipeMark";
import { readCooked } from "recipe-editor/controller/curation/cooked";
import { newestNoted } from "recipe-website-common/util/cookedEntry";
import { stepNumbers } from "recipe-website-common/util/stepNumbers";
import {
  readNoteChanges,
  type NoteWish,
} from "recipe-website-common/util/noteChanges";
import type { Recipe } from "recipe-website-common/controller/types";
import { CookedLog, MadeItAfterCooking } from "@/cooked/MadeIt";
import { readLeftoverViews } from "recipe-editor/controller/curation/leftovers";
import { RecipeLeftovers } from "@/leftovers/RecipeLeftovers";
import { LineChanges } from "@/changeLine/LineChanges";
import { cookToday } from "@/leftovers/today";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  const recipe = await recipeItems.read(slug);
  /* A renamed recipe's old slug answers with a permanent redirect. */
  if (!recipe) {
    return recipeMovedOrNotFound(slug, { search: await searchParams });
  }
  return {
    title: recipe?.name || slug,
    /* 72a: which version of the recipe this page is, for the worker to
     * compare a kept copy with the library's (`sw-away.js`), and which one
     * the public site has, for Share (`docs/send-recipe.md`). */
    other: markMetadata(await readRecipeMark(slug, recipe)),
  };
}

/** A note that can't be read must not take the recipe's page with it. */
function wishesOf(note: string, recipe: Recipe): NoteWish[] {
  try {
    return readNoteChanges(note, recipe);
  } catch (error) {
    console.warn("A Made it note could not be read", error);
    return [];
  }
}

export default async function RecipePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  const recipe = await recipeItems.read(slug);
  if (!recipe) {
    return recipeMovedOrNotFound(slug, { search: await searchParams });
  }
  const { date } = recipe;
  /* An import can miss a page's steps: say so to the owner, with the way on. */
  const noSteps =
    missingHalf(recipe) === "instructions" && Boolean(fillSourceUrl(recipe));
  /* 52b: the edit form's rename lands here with what it rewrote. */
  const renameNotice = parseRenameNotice(await searchParams);

  const deleteRecipeWithId = deleteRecipe.bind(null, date, slug);
  /* The shopping list is the signed-in editor's (35d): no button for a guest. */
  const email = (await auth())?.user?.email;
  const signedIn = Boolean(email);
  /* Where a link they send opens: the public site, or this editor. */
  const { siteAddress, editorAddress } = await readSettings();
  const mark = signedIn ? await readRecipeMark(slug, recipe) : undefined;
  /* 50d: the lists the add may go to; a failed read offers the main list. */
  const lists = email
    ? await readShoppingLists(curationContextFor(email)).catch(() => undefined)
    : undefined;

  /* 51: the groups the "Add to plan" button offers; a failed read offers none. */
  const groupChoices = email
    ? await readGroupChoices(curationContextFor(email), slug).catch(
        () => undefined,
      )
    : undefined;

  /* 71f: the cooked log is the cook's own: never read for a guest. A failed
     read hides it rather than saying the dish was never made. */
  const cooked = email
    ? await readCooked(
        curationContextFor(email),
        slug,
        recipe.formerSlugs,
      ).catch(() => undefined)
    : undefined;
  /* What the note up for next time asks of the recipe, line by line. */
  const noted = cooked && newestNoted(cooked);
  const wishes = noted && !noted.applied ? wishesOf(noted.note, recipe) : [];

  /* How long it says it takes, for the cook's own time beside it. */
  const says =
    recipe.totalTime || (recipe.prepTime ?? 0) + (recipe.cookTime ?? 0);
  const pace = {
    steps: stepNumbers(recipe.instructions).flat().length,
    ...(says ? { says } : {}),
  };

  /* What is left of it, as private as the log; never asked of a drink. An
     entry synced in after a rename still names the old slug. */
  const today = email && !recipe.drink ? await cookToday() : undefined;
  const leftovers =
    email && today
      ? await readLeftoverViews(curationContextFor(email), today, [
          slug,
          ...(recipe.formerSlugs ?? []),
        ]).catch(() => undefined)
      : undefined;

  /* 51f: "Show grams" works its estimates out from the gram bank. */
  const gramsBank = await readGramsBankEntries().catch(gramsBankOrSeed);
  /* 58b: the Nutrition panel works its label out from the nutrition bank. */
  const nutritionBank =
    await readNutritionBankData().catch(nutritionBankOrSeed);

  const view = (
    <RecipeView
      recipe={recipe}
      slug={slug}
      owner={signedIn}
      {...(signedIn
        ? {
            publicSite: {
              address: siteAddress,
              editor: editorAddress,
              owner: true,
              mark,
            },
          }
        : {})}
      gramsBank={gramsBank}
      nutritionBank={nutritionBank}
      tagActions={
        signedIn ? (
          <RereadTagsButton
            slug={slug}
            reread={{ preview: previewTagReread, save: saveTagReread }}
          />
        ) : undefined
      }
      ingredientActions={
        signedIn ? (
          /* With the editor out of reach it waits (`docs/away-changes.md`). */
          <AddRecipeToShopping
            recipe={slug}
            recipeName={recipe.name}
            add={addToShoppingList}
            createList={createSavedShoppingList}
            {...(lists ? { lists } : {})}
          />
        ) : undefined
      }
      {...(cooked
        ? {
            cookedLog: (
              <>
                <CookedLog
                  recipe={slug}
                  name={recipe.name}
                  entries={cooked}
                  wishes={wishes}
                  pace={pace}
                  leftovers={!recipe.drink}
                />
                {/* Leftovers come after cooking it: a dish never made, with
                        none put away, has no more on its page than before. */}
                {leftovers && today && cooked.length + leftovers.length > 0 && (
                  <RecipeLeftovers
                    recipe={slug}
                    name={recipe.name}
                    leftovers={leftovers}
                    today={today}
                  />
                )}
              </>
            ),
            afterCooking: (
              <MadeItAfterCooking
                recipe={slug}
                name={recipe.name}
                pace={pace}
                leftovers={!recipe.drink}
              />
            ),
          }
        : {})}
    />
  );

  return (
    <PageMain>
      {renameNotice && (
        <PageSection maxWidth="none" className="pb-0">
          <RenameNotice notice={renameNotice} />
        </PageSection>
      )}
      {signedIn && noSteps && (
        <PageSection maxWidth="none" className="pb-0">
          <p
            className="mx-auto w-full max-w-4xl rounded-md border border-border bg-card px-4 py-3 text-sm"
            data-testid="no-steps"
          >
            This recipe has no steps.{" "}
            <Link
              href={`/recipe/${slug}/edit#fill-from-source`}
              className="underline"
            >
              Re-read its page
            </Link>{" "}
            to look for them.
          </p>
        </PageSection>
      )}
      <PageSection maxWidth="none" className="py-0" grow>
        {signedIn ? (
          <LineChanges key={slug} slug={slug}>
            {view}
          </LineChanges>
        ) : (
          view
        )}
      </PageSection>
      {signedIn && (
        <PageActions>
          {/* 64c: a kept copy offline changes nothing here: the actions
              wait for the editor, and say so. Add to plan alone can be kept. */}
          <OfflineGate
            layout="contents"
            reason="Offline: Delete, Edit, Copy and Feature need the editor."
          >
            <form
              id="delete-recipe-form"
              action={deleteRecipeWithId}
              className="contents"
            />
            <ConfirmDeleteButton
              formId="delete-recipe-form"
              itemLabel="recipe"
              description="This removes the recipe and its uploads, and commits the removal."
            />
            <Button asChild size="sm">
              <Link href={`/recipe/${slug}/edit`}>Edit</Link>
            </Button>
            <Button asChild size="sm">
              <Link href={`/recipe/${slug}/copy`}>Copy</Link>
            </Button>
            <Button asChild size="sm">
              <Link href={`/featured-recipe/new?recipe=${slug}`}>Feature</Link>
            </Button>
            {recipe.video && recipe.instructions?.length ? (
              <Button asChild size="sm">
                <Link href={`/recipe/${slug}/video-times`}>Video steps</Link>
              </Button>
            ) : null}
          </OfflineGate>
          <GroupPicker
            recipe={slug}
            name={recipe.name}
            groups={groupChoices ?? []}
            add={addRecipeToGroup}
          />
        </PageActions>
      )}
    </PageMain>
  );
}
