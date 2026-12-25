/**
 * A made-up recipe site and a history of saves over it, using the recipe
 * site's own content types: what `test/coreRecipes.test.ts` runs through the
 * engine and through the core on each store.
 */
import type { AnyContentTypeConfig } from "@discontent/cms/content/types";
import { recipeContentTypes } from "../../websites/recipe-website/editor/controller/contentTypes";

export const recipeTypes: AnyContentTypeConfig[] = recipeContentTypes;

export type Step =
  | { op: "create"; type: string; slug: string; data: Record<string, unknown> }
  | {
      op: "update";
      type: string;
      slug: string;
      to?: string;
      change: (data: Record<string, unknown>) => Record<string, unknown>;
    }
  | { op: "delete"; type: string; slug: string };

const START = 1_700_000_000_000;
const DAY = 86_400_000;
const TAGS = ["dinner", "soup", "quick", "italian", "dessert", "drink"];

export function recipe(i: number): Record<string, unknown> {
  return {
    name: `Recipe number ${i}`,
    date: START + i * DAY,
    description: `A dish.\n\nGoes with [another](/recipe/recipe-${i + 1}).`,
    tags: TAGS.filter((_, t) => (i + t) % (t + 2) === 0),
    ingredients: [
      { ingredient: `<Multiplyable baseNumber="${i % 5}" /> cups flour` },
      { ingredient: "salt" },
    ],
    instructions: [{ name: "", text: "Mix and bake." }],
    prepTime: i % 40,
    cookTime: 20,
  };
}

export function recipeHistory(count: number): Step[] {
  const steps: Step[] = [];
  for (const [i, tag] of TAGS.entries()) {
    steps.push({
      op: "create",
      type: "tag-terms",
      slug: tag,
      data: {
        label: tag[0].toUpperCase() + tag.slice(1),
        date: START + i,
        ...(tag === "soup" ? { parent: "dinner" } : {}),
        ...(tag === "quick" ? { pinned: ["recipe-3"] } : {}),
      },
    });
  }
  for (let i = 0; i < count; i++) {
    steps.push({
      op: "create",
      type: "recipes",
      slug: `recipe-${i}`,
      data: recipe(i),
    });
  }
  steps.push(
    {
      op: "create",
      type: "groups",
      slug: "week-one",
      data: {
        name: "Week one",
        date: START + 5 * DAY,
        kind: "meal-plan",
        tags: ["dinner"],
        items: [{ recipe: "recipe-3" }, { recipe: "recipe-4", note: "Twice" }],
      },
    },
    {
      op: "create",
      type: "groups",
      slug: "season",
      data: {
        name: "Season",
        date: START + 6 * DAY,
        kind: "collection",
        items: [{ group: "week-one" }, { recipe: "recipe-3" }],
      },
    },
    {
      op: "create",
      type: "featured-recipes",
      slug: "pick",
      data: { recipe: "recipe-3", date: START + 7 * DAY, note: "Try it" },
    },
    {
      op: "create",
      type: "featured-recipes",
      slug: "plan-pick",
      data: { group: "week-one", date: START + 8 * DAY },
    },
    {
      op: "create",
      type: "pages",
      slug: "about",
      data: { name: "About", content: "Hello", date: START },
    },
    /* A new title: one list page moves, and the feature that borrows it. */
    {
      op: "update",
      type: "recipes",
      slug: "recipe-3",
      change: (data) => ({ ...data, name: "Tomato soup" }),
    },
    /* A rename: links, plan items, the feature and a pinned slug follow. */
    {
      op: "update",
      type: "recipes",
      slug: "recipe-3",
      to: "tomato-soup",
      change: (data) => ({ ...data, tags: ["soup", "quick"] }),
    },
    /* An older date moves it across list pages. */
    {
      op: "update",
      type: "recipes",
      slug: "recipe-7",
      change: (data) => ({ ...data, date: START - DAY }),
    },
    {
      op: "update",
      type: "tag-terms",
      slug: "dinner",
      to: "supper",
      change: (data) => ({ ...data, label: "Supper" }),
    },
    {
      op: "update",
      type: "groups",
      slug: "week-one",
      to: "first-week",
      change: (data) => ({ ...data, name: "First week" }),
    },
    { op: "delete", type: "recipes", slug: "recipe-4" },
    { op: "delete", type: "featured-recipes", slug: "pick" },
    /* Nothing changes. */
    {
      op: "update",
      type: "recipes",
      slug: "recipe-5",
      change: (data) => data,
    },
  );
  return steps;
}
