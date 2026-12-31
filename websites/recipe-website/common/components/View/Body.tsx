/* eslint-disable @next/next/no-img-element */
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { Recipe } from "../../controller/types";

import { Badge } from "@discontent/component-library/components/ui/badge";
import Markdown from "@discontent/component-library/components/Markdown";
import { MetaBar } from "./shared";
import { Instructions } from "./Instructions";
import { MultiplierProvider } from "./Multiplier/Provider";
import { UnitProvider } from "./Units";
import { FocusViewButton } from "./FocusView";
import { KeepScreenOnToggle } from "./WakeLock";
import { VideoPlayerProvider } from "@discontent/component-library/components/VideoPlayer/Provider";
import { VideoPlayer } from "@discontent/component-library/components/VideoPlayer";
import { Ingredients } from "./Ingredients";
import { SourceLine } from "./SourceLine";
import { PathJumpLinks } from "./PathJumpLinks";
import { DrinkSpecBar } from "./DrinkSpec";
import { RecipeSchedule } from "./Schedule";
import BookmarkButton from "../BookmarkButton";
import { resolveRecipeVideoSrc } from "../../controller/recipeVideo";
import { isYouTubeUrl, videoStartSeconds } from "../../util/videoUrl";
import { formatDurationLong } from "../../util/formatDuration";
import { tagSearchHref } from "../SearchForm/queryLanguage";
import { tagLabel, type TagLabels } from "../../controller/tagRefs";
import { RecipeCardPlaceholder } from "../List/shared";
import { PathHeadsUpNotes } from "./HeadsUp";
import { stepPrep, stepUses } from "../../util/stepIngredients";
import { hasPrep, type RecipePrep } from "../../util/prepGroups";
import { bowlWeights } from "../../util/lineWeights";
import { doneWhen } from "../../util/doneTemps";
import { headsUpCandidates } from "../../util/headsUp";
import { readAnyOrLine } from "../../util/orLines";
import { readVariations } from "../../util/readChoices";
import { ChoicesProvider, PathTime, PathYield } from "./Choices";
import { drinkYieldBase, isDrinkRecipe } from "../../util/drinkCount";
import { cleanNotes } from "../../util/recipeNotes";
import { TimersProvider, TimerTray } from "./Timers";
import { RecipeNotes } from "./Notes";
import { LineExtrasProvider } from "./Swaps";
import { swapsForLines } from "../../util/swaps";
import { gramsTableOf, type GramsBankEntry } from "../../util/gramsBank";
import { viewGrams } from "../../util/suggestGrams";
import { scaleHelpOf } from "../../util/scaleHelp";
import {
  nutritionTableOfBank,
  type NutritionBank,
} from "../../util/nutritionBank";
import { nutritionPanelOf } from "../../util/nutritionPanel";
import { NutritionPanel } from "./Nutrition";
import { PrintedSize, SendRecipe, type PublicSite } from "./SendRecipe";
import { recipeShareText } from "../../util/shareText";
import { ReadyBy } from "./ReadyBy";
import { readReadyBy } from "../../util/readyByRead";
import { RECIPE_PHOTO_ATTR } from "../../photoMove/photoMove";

/* An odd recipe makes no panel rather than a broken page or export build; said once per recipe. */
const nutritionWarned = new Set<string>();
function safeNutritionPanel(
  recipe: Recipe,
  slug: string,
  tables: Parameters<typeof nutritionPanelOf>[1],
): ReturnType<typeof nutritionPanelOf> {
  try {
    return nutritionPanelOf(recipe, tables);
  } catch (error) {
    if (!nutritionWarned.has(slug)) {
      nutritionWarned.add(slug);
      console.warn(
        `Nutrition panel skipped for ${slug}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    return undefined;
  }
}

/** The recipe page's own photo, as an `<img>` takes it. */
export const RECIPE_PHOTO = {
  width: 580,
  height: 450,
  sizes: "100vw",
  className: "object-cover absolute w-full h-full inset-0 rounded-md",
  loading: "eager",
} as const;

/**
 * The recipe page's body, from a record and what goes with it. It reads
 * nothing itself: `RecipeView` reads on the server and renders it there, and
 * the installed app renders it in the browser from the library on the device
 * when the editor is out of reach (72a).
 */
export function RecipeViewBody({
  recipe,
  slug,
  tagActions,
  ingredientActions,
  cookedLog,
  afterCooking,
  gramsBank,
  nutritionBank,
  tagLabels,
  photo,
  jsonLd,
  goesWith,
  appearsIn,
  publicSite,
}: {
  recipe: Recipe;
  slug: string;
  /**
   * 71d: the editor's "Re-read tags", at the end of the tags. A recipe with
   * no tags shows none: from nothing, a re-read could only add `quick`.
   */
  tagActions?: ReactNode;
  /** The terms' labels (the tag tree); a tag without one shows as stored. */
  tagLabels?: TagLabels;
  /** The photo's attributes; none when there is no photo, or none here (D10). */
  photo?: ComponentProps<"img">;
  /** The recipe data for search engines. */
  jsonLd?: ReactNode;
  /** Where a link sent to someone opens; none: the recipe goes as text. */
  publicSite?: PublicSite;
  /** What to cook beside a main dish. */
  goesWith?: ReactNode;
  /** The plans this recipe is in. */
  appearsIn?: ReactNode;
  /**
   * 51f: the gram bank's entries (`readGramsBankEntries`), for "Show grams"
   * — the estimates are worked out here. Without it, the built-in seed alone.
   */
  gramsBank?: readonly GramsBankEntry[];
  /**
   * 58b: the nutrition bank (`readNutritionBankData`: the entries, and
   * since 59a what plain names mean), for the Nutrition panel — worked out
   * here, so the USDA seed never ships to a page the server renders.
   * Without it, the built-in seed alone.
   */
  nutritionBank?: NutritionBank;
  /**
   * Controls for the Ingredients header (35d: the editor's "Add to list"),
   * rendered inside `MultiplierProvider`. Only the editor passes them.
   */
  ingredientActions?: ReactNode;
  /**
   * 71f: "Made it" under the recipe's facts, and the same question at the
   * end of the cook view. Only the signed-in editor passes them: the log is
   * the cook's own and never on the public site.
   */
  cookedLog?: ReactNode;
  afterCooking?: ReactNode;
}) {
  const {
    name,
    prepTime,
    cookTime,
    description,
    image,
    instructions,
    ingredients,
    video,
    timelines,
    date,
    tags,
  } = recipe;
  /* 47j: the recipe's own notes, after the steps. */
  const notes = cleanNotes(recipe.notes);
  // Calculate the totalTime from prepTime and cookTime if not provided
  const totalTime = recipe.totalTime || (prepTime || 0) + (cookTime || 0);

  /* 42c1 (D3): worked out here, so neither the matcher nor `ingredientNames`
     ships to a page the server renders. */
  const stepLines = stepUses(ingredients, instructions);
  /* The USDA's number where meat finishes cooking; a drink cooks none. */
  const done = isDrinkRecipe(recipe)
    ? undefined
    : doneWhen(ingredients, instructions);
  /* 45e: every heads-up sentence, where it was found; the notes on the
     reader's path are chosen in the browser (`PathHeadsUpNotes`). */
  const headsUps = headsUpCandidates(instructions, timelines);
  /* "Ready by": the steps read here, laid out in the browser. */
  const readyRecipes = readReadyBy(recipe);
  /* 45e (G1): the recipe's sets of alternatives, as a model the browser
     can read without the matcher. */
  /* 65k: and its "X or Y" lines, for the cook to pick a side of, and for a
     plan row's `?pick=` of one. */
  const choices = readVariations(recipe, readAnyOrLine);
  const hasOptionYield = choices.sets.some((set) =>
    set.options.some((option) => option.yield),
  );
  /* 46f: options' own times. A strip cell shows when the recipe or any
     option has that time (a total whenever an option has any), so a pick
     changes its value, never the strip's shape. */
  const optionTimes = choices.sets.flatMap((set) =>
    set.options.flatMap((option) => (option.times ? [option.times] : [])),
  );
  const recipeTimes = { prepTime, cookTime, totalTime: recipe.totalTime };
  const timeCell = (
    field: "prepTime" | "cookTime" | "totalTime",
    label: string,
    own: number,
  ) =>
    own || optionTimes.some((times) => field === "totalTime" || times[field])
      ? [
          {
            label,
            value: optionTimes.length ? (
              <PathTime field={field} recipeTimes={recipeTimes} />
            ) : (
              formatDurationLong(own)
            ),
          },
        ]
      : [];
  /* 51f: "Show grams" — each measured line's bank grams, or null. */
  const gramsTable = gramsTableOf(gramsBank ?? []);
  const gramsShown = viewGrams(ingredients ?? [], gramsTable).map(
    (grams) => grams ?? null,
  );
  /* 58b: the label, as numbers; none when no line counts. */
  const nutrition = safeNutritionPanel(recipe, slug, {
    grams: gramsTable,
    nutrition: nutritionTableOfBank(nutritionBank ?? { entries: [] }),
  });
  /* 42c2: a drink's scaler counts drinks, from its yield's count. */
  const isDrink = isDrinkRecipe(recipe);
  /* "Out of it?": what each line can be swapped for. Not on a drink, whose
     lines the table wasn't written for. */
  const swaps = isDrink
    ? []
    : swapsForLines(ingredients, [name, ...(recipe.tags ?? [])]);
  const drinkBase = isDrink ? drinkYieldBase(recipe.recipeYield) : undefined;
  /* Nothing at all for a recipe whose steps nobody grouped. */
  const prepGroups = stepPrep(ingredients, instructions, stepLines);
  const prep: RecipePrep | undefined =
    instructions && hasPrep(prepGroups)
      ? {
          instructions,
          uses: stepLines,
          groups: prepGroups,
          /* A drink is poured by the ounce, not weighed. */
          ...(isDrink
            ? {}
            : {
                weights: bowlWeights(
                  ingredients ?? [],
                  choices.lines ?? [],
                  gramsTable,
                ),
              }),
        }
      : undefined;
  /* "My pan" and "What I have", beside a food's scaler. */
  const scaleHelp = isDrink ? undefined : scaleHelpOf(recipe, gramsShown);

  return (
    <MultiplierProvider slug={slug} drinkBase={drinkBase} scaleHelp={scaleHelp}>
      {/* oz · ml · parts (27c): one mode for the list, the batching note and
          the focus view, worked out from the stored lines. */}
      <UnitProvider
        lines={(ingredients ?? []).map(({ ingredient }) => ingredient)}
        drink={isDrink}
      >
        <LineExtrasProvider
          slug={slug}
          ingredients={ingredients}
          grams={gramsShown}
          swaps={swaps}
        >
          <VideoPlayerProvider>
            {/* 42c2: timers in step text, shared by the page and the cook
              view, so a running one survives the view opening and closing. */}
            <TimersProvider recipe={name} page={`/recipe/${slug}`}>
              <ChoicesProvider slug={slug} choices={choices}>
                {jsonLd}
                <div className="print-paper w-full h-full p-2 print:p-0 grow flex flex-col flex-nowrap">
                  <div className="container mx-auto lg:flex lg:flex-row justify-center print:w-full print:max-w-full">
                    {/* 42c1: no frame at all for a recipe with neither a photo nor
                  a video — it was an empty 16:10 (phone) or 24rem (desktop)
                  block above the recipe. */}
                    {(image || video) && (
                      <div className="aspect-[16/10] w-full lg:aspect-auto lg:h-96 lg:max-w-96 lg:mr-4 print:hidden relative">
                        {photo ? (
                          <img
                            {...photo}
                            alt={`Photo of ${name}`}
                            /* Where a card's photo moves to; a video covers
                               its own. */
                            {...(video ? {} : { [RECIPE_PHOTO_ATTR]: slug })}
                          />
                        ) : (
                          image &&
                          !video && (
                            /* Named, but not on this editor (D10): not copied here
                       yet, or dropped. A monogram, not an empty frame. */
                            <div
                              className="absolute inset-0 overflow-hidden rounded-md"
                              data-testid="recipe-image-missing"
                            >
                              <RecipeCardPlaceholder name={name} />
                            </div>
                          )
                        )}
                        {video && (
                          <VideoPlayer
                            src={resolveRecipeVideoSrc(slug, video)}
                            title={`Video: ${name}`}
                            className="object-cover absolute w-full h-full inset-0"
                            /* A recipe from a several-recipe video starts at its
                       chapter (36e): YouTube's `t=` is not read by the
                       embed, its `start` player parameter is; Vimeo's
                       `#t=` is not read either, so the player seeks
                       there (38c). */
                            {...(videoStartSeconds(video) === undefined
                              ? {}
                              : isYouTubeUrl(video)
                                ? {
                                    config: {
                                      youtube: {
                                        start: videoStartSeconds(video),
                                      },
                                    },
                                  }
                                : { start: videoStartSeconds(video) })}
                          />
                        )}
                      </div>
                    )}
                    <div className="flex-1 max-w-xl mx-auto lg:mx-0 print:max-w-full">
                      {/* The buttons drop below a name whose longest word
                          leaves them no room (`basis` is that word). */}
                      <div className="flex flex-row flex-wrap items-start justify-between gap-y-2 mt-4 mb-6">
                        <h1 className="min-w-0 shrink grow basis-[min-content] text-3xl font-bold break-words mr-2 sm:mr-4">
                          {name}
                        </h1>
                        <div className="ml-auto flex flex-row items-center gap-1 sm:gap-2 print:hidden">
                          {/* 65h: the screen stays on while cooking from
                              the page, where the browser can. First in the
                              row: it appears after hydration, and Cook view
                              and the bookmark must not move under a tap. */}
                          <KeepScreenOnToggle className="-mr-1 sm:mr-0" />
                          <FocusViewButton
                            name={name}
                            slug={slug}
                            drink={recipe.drink}
                            isDrink={isDrink}
                            ingredients={ingredients}
                            instructions={instructions}
                            uses={stepLines}
                            prep={prep}
                            doneWhen={done}
                            notes={notes}
                            afterCooking={afterCooking}
                          />
                          <SendRecipe
                            slug={slug}
                            recipe={{
                              name,
                              description,
                              recipeYield: recipe.recipeYield,
                              times: recipeTimes,
                              ingredients: ingredients ?? [],
                              instructions: instructions ?? [],
                              notes,
                              source: recipe.source,
                            }}
                            about={recipeShareText(recipe)}
                            photo={photo}
                            site={publicSite}
                          />
                          <BookmarkButton
                            className="touch-tall"
                            recipe={{ slug, date, name, image }}
                          />
                        </div>
                      </div>
                      <PrintedSize />
                      {tags && tags.length > 0 && (
                        <div
                          className="flex flex-row flex-wrap items-center gap-1.5 mb-4 print:hidden"
                          aria-label="Tags"
                        >
                          {tags.map((tag) => (
                            <Badge
                              key={tag}
                              asChild
                              variant="secondary"
                              /* The 6px between two rows of them too. */
                              className="relative overflow-visible after:absolute after:-inset-y-[3px] after:inset-x-0"
                            >
                              <Link href={tagSearchHref(tag)}>
                                {tagLabel(tagLabels, tag)}
                              </Link>
                            </Badge>
                          ))}
                          {tagActions}
                        </div>
                      )}
                      {description && (
                        <div className="my-2">
                          <Markdown>{description}</Markdown>
                        </div>
                      )}
                      <SourceLine
                        source={recipe.source}
                        pageVideo={!!recipe.pageVideo && !video}
                      />
                      {/* Canonical meta strip — Prep · Cook · Total · Yield. Yield scales
                  in place with the Ingredients-header scaler (both share the
                  MultiplierProvider). Fills the hero's formerly-dead right half. */}
                      <MetaBar
                        items={[
                          ...timeCell("prepTime", "Prep", prepTime || 0),
                          ...timeCell("cookTime", "Cook", cookTime || 0),
                          ...timeCell("totalTime", "Total", totalTime),
                          ...(recipe.recipeYield || hasOptionYield
                            ? [
                                {
                                  label: "Yield",
                                  value: (
                                    <PathYield
                                      recipeYield={recipe.recipeYield}
                                    />
                                  ),
                                },
                              ]
                            : []),
                        ]}
                      />
                      <DrinkSpecBar drink={recipe.drink} />
                      {cookedLog}
                      <ReadyBy slug={slug} recipes={readyRecipes} />
                      {/* 45e: its count follows the reader's path, as the
                        steps do; the server renders the default's. */}
                      <PathJumpLinks
                        headings={(ingredients ?? []).map(
                          ({ type }) => type === "heading",
                        )}
                        entrySteps={choices.entrySteps}
                      />
                    </div>
                  </div>
                  {/*
                   * The recipe in cooking order (42c1, canvas B): the ingredients a
                   * sticky rail beside the steps from `lg`, each step with what it
                   * uses, and the heads-up above them. At 1600px and wider (unless
                   * the reader turned it off) a third column takes the heads-up,
                   * the cook schedule and "Appears in" (canvas C). One DOM for
                   * every layout; the grid areas in `recipe.css` place it.
                   */}
                  <div className="recipe-body w-full p-2 print:block print:w-full print:max-w-full">
                    {timelines && timelines.length > 0 && (
                      <div className="recipe-area-schedule min-w-0">
                        <RecipeSchedule timelines={timelines} />
                      </div>
                    )}
                    <PathHeadsUpNotes
                      candidates={headsUps}
                      entrySteps={choices.entrySteps}
                      className="recipe-area-headsup mx-auto mb-3 w-full max-w-xl lg:max-w-none"
                    />
                    {/* The scaler used to sit in a full-width sticky bar here; it now
                lives in the Ingredients header (PR 11), where recipe sites put
                it. */}
                    <Ingredients
                      slug={slug}
                      ingredients={ingredients}
                      prep={prep}
                      drink={recipe.drink}
                      actions={ingredientActions}
                      footer={
                        nutrition ? <NutritionPanel data={nutrition} /> : null
                      }
                      className="recipe-area-ingredients"
                    />
                    {/* 47j: the notes follow the steps in their column; a
                      recipe without them renders exactly as before. */}
                    {notes.length > 0 ? (
                      <div className="recipe-area-steps min-w-0">
                        <Instructions
                          slug={slug}
                          instructions={instructions}
                          ingredients={ingredients}
                          uses={stepLines}
                          prep={prep}
                          done={done}
                          noteCount={notes.length}
                        />
                        <RecipeNotes notes={notes} />
                      </div>
                    ) : (
                      <Instructions
                        slug={slug}
                        instructions={instructions}
                        ingredients={ingredients}
                        uses={stepLines}
                        prep={prep}
                        done={done}
                        className="recipe-area-steps"
                      />
                    )}
                    {/* After the recipe itself, because it is about the recipe rather
                than part of it, and because it is the one block here that
                reads a *different* content type's derived state (22b/D4). */}
                    <div className="recipe-area-appears min-w-0">
                      {goesWith}
                      {appearsIn}
                    </div>
                  </div>
                </div>
                <TimerTray variant="floating" />
              </ChoicesProvider>
            </TimersProvider>
          </VideoPlayerProvider>
        </LineExtrasProvider>
      </UnitProvider>
    </MultiplierProvider>
  );
}
