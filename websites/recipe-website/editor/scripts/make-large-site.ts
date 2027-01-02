/*
 * A made-up recipe site of a real one's size, for `check-export-size.mjs`.
 *
 *   pnpm exec tsx scripts/make-large-site.ts <new-dir> [--recipes 1500]
 *
 * Everything in it is invented and comes out the same every time: recipes of
 * an everyday length, each with a photo, tags with their terms, plans, drinks
 * and the homepage's picks, in about the numbers a site of that many recipes
 * has. Unlike `seed-scale-corpus.ts`, it needs no content to start from, and
 * it has the photos and plans that an export makes files of.
 *
 * It writes only inside `<new-dir>`, and refuses one that exists.
 */
import { mkdir, writeFile, copyFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import sharp from "sharp";
import { rebuildIndex } from "@discontent/cms/content/rebuildIndex";
import type {
  FeaturedRecipe,
  Group,
  Recipe,
  TagTerm,
} from "recipe-website-common/controller/types";
import { recipeContentTypes } from "../controller/contentTypes";

const DAY = 24 * 60 * 60 * 1000;
const NEWEST = Date.UTC(2026, 11, 1);

/** The widths of the photos people add: most are no wider than 1200. */
const PHOTOS = [
  { width: 1200, height: 800 },
  { width: 1200, height: 1200 },
  { width: 800, height: 1000 },
  { width: 2400, height: 1600 },
];

const KINDS = [
  ["Soup", "soup"],
  ["Salad", "salad"],
  ["Curry", "main"],
  ["Pie", "dessert"],
  ["Stew", "main"],
  ["Tart", "dessert"],
  ["Noodles", "pasta"],
  ["Cookies", "cookies"],
  ["Flatbread", "bread"],
  ["Sour", "drink"],
] as const;
const MAINS = [
  "Chicken",
  "Lentil",
  "Mushroom",
  "Salmon",
  "Pumpkin",
  "Black Bean",
  "Cherry",
  "Lemon",
  "Cauliflower",
  "Almond",
  "Ginger",
  "Tomato",
  "Apple",
];
const WAYS = [
  "Roasted",
  "Smoky",
  "Weeknight",
  "Braised",
  "Crisp",
  "Spiced",
  "Slow",
];
const LINES = [
  ["2", "tablespoons olive oil"],
  ["1", "large onion, finely chopped"],
  ["3", "cloves garlic, minced"],
  ["1 1/2", "cups all-purpose flour"],
  ["4", "cups low-sodium vegetable stock"],
  ["1/2", "teaspoon ground cumin"],
  ["1/4", "cup fresh lemon juice"],
  ["3/4", "cup whole milk, at room temperature"],
  ["2", "large eggs"],
  ["1", "teaspoon kosher salt, plus more to taste"],
  ["6", "ounces sharp cheddar, grated"],
  ["1", "bunch flat-leaf parsley, leaves picked"],
];
const STEPS = [
  "Heat the oven to 400°F and set a rack in the middle. Line a rimmed baking sheet with parchment.",
  "Warm the oil in a wide pan over medium heat. Add the onion with a pinch of salt and cook, stirring now and then, until soft and golden, about 12 minutes.",
  "Stir in the garlic and spices and cook until they smell good, about 1 minute.",
  "Pour in the stock, scrape up what is stuck to the pan, and bring it to a boil. Lower the heat and simmer for 25 minutes.",
  "Whisk the eggs and milk in a bowl, then fold in the flour until no dry streaks are left.",
  "Taste, and add more salt or lemon juice if it needs it. Rest for 10 minutes before serving.",
];
const TAG_COUNT = 190;

function numericFlag(name: string, fallback: number): number {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return fallback;
  const value = Number(process.argv[index + 1]);
  if (!Number.isInteger(value) || value < 20) {
    throw new Error(`--${name} wants a whole number, 20 or more`);
  }
  return value;
}

const at = <T>(list: readonly T[], index: number): T =>
  list[index % list.length];

/** Runs `make` for 0…count-1, a few at a time. */
async function each(count: number, make: (index: number) => Promise<void>) {
  let next = 0;
  const worker = async () => {
    while (next < count) await make(next++);
  };
  await Promise.all(Array.from({ length: 8 }, worker));
}

async function writeJson(path: string, value: unknown) {
  await mkdir(resolve(path, ".."), { recursive: true });
  await writeFile(path, JSON.stringify(value, null, 2));
}

const tagSlug = (index: number) => `tag-${String(index).padStart(3, "0")}`;
const recipeSlug = (index: number) => {
  const [kind] = at(KINDS, index);
  return `${at(WAYS, index)}-${at(MAINS, index)}-${kind}-${index}`
    .toLowerCase()
    .replaceAll(" ", "-");
};

function madeUpRecipe(index: number): Recipe {
  const [kind, tag] = at(KINDS, index);
  const name = `${at(WAYS, index)} ${at(MAINS, index)} ${kind} ${index}`;
  return {
    name,
    description: `${name}, the way it is made on a busy evening: one pan, little washing up, and enough left for lunch the next day.`,
    date: NEWEST - index * (DAY / 4),
    /* A few have none, and a few were renamed: each old address is a page. */
    ...(index % 50 === 9 ? {} : { image: "photo.jpg" }),
    ...(index % 40 === 7 ? { formerSlugs: [`once-called-${index}`] } : {}),
    tags: [tag, tagSlug(index % TAG_COUNT), tagSlug((index * 7) % TAG_COUNT)],
    ingredients: Array.from({ length: 9 }, (_, line) => {
      const [amount, food] = at(LINES, index + line * 5);
      return {
        ingredient: `<Multiplyable baseNumber="${amount}" /> ${food}`,
      };
    }),
    instructions: STEPS.map((text) => ({ text })),
    prepTime: 15 + (index % 4) * 5,
    cookTime: 25 + (index % 6) * 10,
    recipeYield: "4 servings",
    source: {
      name: "A made-up kitchen",
      url: `https://example.com/recipes/${index}`,
    },
  } as Recipe;
}

async function main() {
  const target = process.argv[2];
  if (!target || target.startsWith("--")) {
    throw new Error("usage: make-large-site.ts <new-dir> [--recipes N]");
  }
  if (existsSync(target)) throw new Error(`${target} already exists`);
  const recipes = numericFlag("recipes", 1500);
  const plans = Math.round(recipes / 18);
  const features = Math.round(recipes / 30);

  await mkdir(target, { recursive: true });
  const photos = await Promise.all(
    PHOTOS.map(async ({ width, height }, index) => {
      const path = join(target, `photo-${index}.jpg`);
      const hue = (index * 90) % 360;
      await sharp(
        Buffer.from(
          `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
            `<rect width="100%" height="100%" fill="hsl(${hue} 40% 40%)"/>` +
            `<circle cx="50%" cy="50%" r="35%" fill="hsl(${hue} 60% 70%)"/></svg>`,
        ),
      )
        .jpeg({ quality: 70 })
        .toFile(path);
      return path;
    }),
  );
  const addPhoto = async (kind: string, slug: string, index: number) => {
    const directory = join(target, "uploads", kind, slug, "uploads");
    await mkdir(directory, { recursive: true });
    await copyFile(at(photos, index), join(directory, "photo.jpg"));
  };

  await each(recipes, async (index) => {
    const slug = recipeSlug(index);
    const recipe = madeUpRecipe(index);
    await writeJson(
      join(target, "recipes", "data", slug, "recipe.json"),
      recipe,
    );
    if (recipe.image) await addPhoto("recipe", slug, index);
  });
  await each(TAG_COUNT, (index) =>
    writeJson(
      join(target, "taxonomies/tag/data", tagSlug(index), "term.json"),
      {
        label: `Tag ${index}`,
        date: NEWEST - index * DAY,
        description: "Recipes that go together.",
        ...(index % 20 === 0 ? { aliases: [`Also tag ${index}`] } : {}),
      } satisfies TagTerm,
    ),
  );
  await each(plans, (index) =>
    writeJson(join(target, "groups", "data", `week-${index}`, "group.json"), {
      name: `Week ${index}`,
      date: NEWEST - index * 7 * DAY,
      kind: "meal-plan",
      items: ["Mon", "Tue", "Wed", "Thu", "Fri"].map((label, day) => ({
        recipe: recipeSlug((index * 5 + day) % recipes),
        label,
      })),
    } satisfies Group),
  );
  await each(features, (index) =>
    writeJson(
      join(
        target,
        "featured-recipes/data",
        `pick-${index}`,
        "featured-recipe.json",
      ),
      {
        recipe: recipeSlug(index * 3),
        date: NEWEST - index * 3 * DAY,
        note: "Worth making this week.",
      } satisfies FeaturedRecipe,
    ),
  );

  for (const config of recipeContentTypes) {
    await rebuildIndex({
      config: config as Parameters<typeof rebuildIndex>[0]["config"],
      contentDirectory: resolve(target),
    });
  }
  console.log(
    `${recipes} recipes, ${plans} plans and ${features} homepage picks in ${target}`,
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
