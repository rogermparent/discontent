import { tagLabel, type TagLabels } from "../../../controller/tagRefs";
import { Recipe as JsonLDRecipe, WithContext } from "schema-dts";
import { Recipe } from "../../../controller/types";
import { flattenMarkdown } from "recipe-website-common/controller/buildIndexValue";
import { absoluteUrl } from "../../../config/siteAddress";
import {
  PAGE_NUTRIENTS,
  PAGE_NUTRIENT_PROPERTIES,
  PAGE_NUTRIENT_UNITS,
  type PageNutrition,
} from "../../../util/pageNutrition";
import { minutesToDuration } from "recipe-website-common/util/isoDuration";
import {
  recipeOnPath,
  timesOnPath,
} from "recipe-website-common/util/readChoices";

function buildJsonLDIngredients(
  recipe: Recipe,
): JsonLDRecipe["recipeIngredient"] {
  const { ingredients } = recipe;

  const recipeIngredient = [];

  if (ingredients) {
    for (const ingredient of ingredients) {
      if (!ingredient.type) {
        recipeIngredient.push(flattenMarkdown(ingredient.ingredient));
      }
    }
  }

  return recipeIngredient as JsonLDRecipe["recipeIngredient"];
}

export function buildJsonLDInstructions(
  recipe: Recipe,
): JsonLDRecipe["recipeInstructions"] {
  const { instructions } = recipe;

  const recipeInstructions = [];

  if (instructions) {
    for (const instructionEntry of instructions) {
      if ("instructions" in instructionEntry) {
        recipeInstructions.push({
          "@type": "HowToSection",
          /* The group's own name (G6: every section used to be "To Store"). */
          name: instructionEntry.name || undefined,
          itemListElement: instructionEntry.instructions.map(
            ({ text, name }) => ({
              "@type": "HowToStep",
              text: flattenMarkdown(text),
              name,
            }),
          ),
        });
      } else {
        recipeInstructions.push({
          "@type": "HowToStep",
          text: flattenMarkdown(instructionEntry.text),
          name: instructionEntry.name,
        });
      }
    }
  }

  return recipeInstructions as JsonLDRecipe["recipeInstructions"];
}

/** The source page's own label, a serving, in schema.org's words. */
function buildJsonLDNutrition({
  perServing,
  servingSize,
  lessThan,
}: PageNutrition): JsonLDRecipe["nutrition"] {
  const stated = PAGE_NUTRIENTS.flatMap((nutrient) => {
    const value = perServing[nutrient];
    if (value === undefined) return [];
    /* Stored as half the bound the page gave, "<1 g". */
    const amount = lessThan?.[nutrient] ? `<${value * 2}` : `${value}`;
    const unit = PAGE_NUTRIENT_UNITS[nutrient];
    return [
      [
        PAGE_NUTRIENT_PROPERTIES[nutrient],
        `${amount} ${unit === "kcal" ? "calories" : unit}`,
      ],
    ];
  });
  return {
    "@type": "NutritionInformation",
    ...(servingSize ? { servingSize } : {}),
    ...Object.fromEntries(stated),
  } as JsonLDRecipe["nutrition"];
}

/**
 * The recipe as schema.org JSON-LD. `image` and `video` are the sources the
 * page itself renders (a transformed image path; `resolveRecipeVideoSrc`'s
 * URL or upload path), made absolute here once the site's address is known.
 *
 * Since 26d it carries what the recipe stores beyond the lists: the
 * description (flattened, as the index flattens it), the yield, the times as
 * ISO-8601 durations, the video, and — for a drink — `recipeCategory: "Drink"`
 * and its method as `cookingMethod`.
 */
export function buildRecipeJsonLD(
  stored: Recipe,
  image: string | undefined,
  video?: string,
  /** Slug refs: the term labels the keywords are written in. */
  tagLabels?: TagLabels,
): JsonLDRecipe {
  /* 45e (G2, G6): one recipe for a crawler — the default option of each
     set of alternatives, its lines, its steps and its yield. */
  const recipe = recipeOnPath(stored);
  const { name } = recipe;

  const jsonLD: WithContext<JsonLDRecipe> = {
    "@context": "https://schema.org",
    "@type": "Recipe",
    ...(image ? { image: absoluteUrl(image) } : {}),
    name,
    recipeIngredient: buildJsonLDIngredients(recipe),
    recipeInstructions: buildJsonLDInstructions(recipe),
  };

  const description = recipe.description
    ? flattenMarkdown(recipe.description)
    : "";
  if (description) jsonLD.description = description;

  if (recipe.date > 0) {
    jsonLD.datePublished = new Date(recipe.date).toISOString().slice(0, 10);
  }
  if (recipe.source?.author) {
    jsonLD.author = { "@type": "Person", name: recipe.source.author };
  }
  /* Recipes from before 58c can hold a scraped `{ calories }` here, which is
     no page label and must not break the page. */
  if (Object.keys(recipe.nutrition?.perServing ?? {}).length > 0) {
    jsonLD.nutrition = buildJsonLDNutrition(recipe.nutrition!);
  }

  if (recipe.recipeYield) jsonLD.recipeYield = recipe.recipeYield;

  /* The default path's times exactly as the page shows them (46f, Df1):
     a missing total is prep + cook, an option's times field by field. */
  const times = timesOnPath(stored);
  const prepTime = minutesToDuration(times.prepTime);
  const cookTime = minutesToDuration(times.cookTime);
  const totalTime = minutesToDuration(times.totalTime);
  if (prepTime) jsonLD.prepTime = prepTime;
  if (cookTime) jsonLD.cookTime = cookTime;
  if (totalTime) jsonLD.totalTime = totalTime;

  if (video) {
    jsonLD.video = {
      "@type": "VideoObject",
      name,
      contentUrl: absoluteUrl(video),
    };
  }

  /* A drink spec's presence is what makes a recipe a drink (25a/D1). */
  if (recipe.drink) {
    jsonLD.recipeCategory = "Drink";
    if (recipe.drink.method) jsonLD.cookingMethod = recipe.drink.method;
  }

  // schema.org keywords: a comma-separated list of the recipe's tags.
  if (recipe.tags && recipe.tags.length > 0) {
    jsonLD.keywords = recipe.tags
      .map((tag) => (tagLabels ? tagLabel(tagLabels, tag) : tag))
      .join(", ");
  }

  // The citation, in the vocabulary a crawler already reads (D6/22a).
  // `isBasedOn` is schema.org's "derived from this work" — exactly what an
  // imported or adapted recipe's `source.url` is.
  if (recipe.source?.url) {
    jsonLD.isBasedOn = recipe.source.url;
  }

  return jsonLD;
}

/**
 * JSON for an inline `<script type="application/ld+json">`. `JSON.stringify`
 * leaves `<` alone, so a recipe name holding `</script>` (from an imported
 * page, or pasted text's first line) would close the tag and run what
 * follows: a stored XSS. `<` is the same character to a JSON parser
 * and nothing to the HTML tokenizer; `>` and `&` are escaped alike.
 */
export function serializeJsonLD(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026");
}

export function RecipeJsonLD({
  recipe,
  image,
  video,
  tagLabels,
}: {
  recipe: Recipe;
  image?: string;
  video?: string;
  tagLabels?: TagLabels;
}) {
  const recipeJsonLD = buildRecipeJsonLD(recipe, image, video, tagLabels);
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: serializeJsonLD(recipeJsonLD) }}
    />
  );
}
