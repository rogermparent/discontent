/*
 * The recipe site's sample content: five made-up recipes and one sign-in that
 * exists for the length of a recording.
 */
import { execFileSync } from "node:child_process";
import { cp, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { EDITOR, WORK } from "../lib/paths.mjs";
import { picture } from "./art.mjs";

export const KITCHEN = "Sample Kitchen";
/** The Playwright suite's own user, which only a test server accepts. */
export const SIGN_IN = { email: "admin@nextmail.com", password: "password" };

const HOUR = 3_600_000;

const RECIPES = {
  "miso-noodle-bowl": {
    name: "Miso noodle bowl",
    description: "A fast bowl for a cold night, with an egg on top.",
    recipeYield: "2 servings",
    prepTime: 10,
    cookTime: 10,
    ingredients: [
      "4 cups vegetable stock",
      "3 tablespoons white miso",
      "8 ounces wheat noodles",
      "2 eggs",
      "2 scallions, sliced",
    ],
    steps: [
      "Boil the eggs for 7 minutes, then cool and peel them.",
      "Warm the vegetable stock and whisk in the white miso.",
      "Cook the wheat noodles, divide them, and pour the stock over.",
      "Top with the eggs and the scallions.",
    ],
  },
  "skillet-cornbread": {
    name: "Skillet cornbread",
    description: "Crisp at the edge, soft in the middle.",
    recipeYield: "8 wedges",
    prepTime: 10,
    cookTime: 22,
    ingredients: [
      "1 1/2 cups cornmeal",
      "1/2 cup flour",
      "1 tablespoon baking powder",
      "1 cup buttermilk",
      "2 eggs",
      "4 tablespoons butter",
    ],
    steps: [
      "Heat the oven to 425°F with the skillet inside.",
      "Stir the cornmeal, flour and baking powder, then the buttermilk and eggs.",
      "Melt the butter in the hot skillet, pour the batter in and bake for 22 minutes.",
    ],
  },
  "pear-overnight-oats": {
    name: "Pear overnight oats",
    description: "Stir it at night, eat it on the way out.",
    recipeYield: "2 jars",
    prepTime: 10,
    ingredients: ["1 cup rolled oats", "1 1/4 cups milk", "1 ripe pear"],
    steps: [
      "Stir the rolled oats into the milk and chill overnight.",
      "Slice the pear over the top.",
    ],
  },
  "chickpeas-and-peppers": {
    name: "Sheet-pan chickpeas and peppers",
    description: "One pan, and the oven does the work.",
    recipeYield: "4 servings",
    prepTime: 10,
    cookTime: 30,
    ingredients: [
      "2 cans chickpeas, drained",
      "3 bell peppers, sliced",
      "3 tablespoons olive oil",
      "1 teaspoon smoked paprika",
    ],
    steps: [
      "Toss the chickpeas and bell peppers with the olive oil and smoked paprika.",
      "Roast at 425°F for 30 minutes, stirring once.",
    ],
  },
  "tomato-soup": {
    name: "Tomato soup",
    description: "Two cans of tomatoes and half an hour.",
    recipeYield: "4 servings",
    prepTime: 5,
    cookTime: 25,
    ingredients: [
      "2 tablespoons butter",
      "1 onion, chopped",
      "2 cans whole tomatoes",
      "1/2 cup cream",
    ],
    steps: [
      "Cook the onion in the butter until soft, about 8 minutes.",
      "Add the whole tomatoes and simmer for 15 minutes.",
      "Blend, then stir in the cream.",
    ],
  },
};

function git(directory, ...args) {
  execFileSync("git", args, { cwd: directory, stdio: "ignore" });
}

/** Writes the sample site to `content` and builds its indexes. */
export async function makeKitchen(content) {
  const yesterday = new Date().setUTCHours(-6, 0, 0, 0);
  await Promise.all(
    Object.entries(RECIPES).map(async ([slug, recipe], index) => {
      const { steps, ingredients, ...rest } = recipe;
      const data = join(content, "recipes", "data", slug);
      const uploads = join(content, "uploads", "recipe", slug, "uploads");
      await mkdir(data, { recursive: true });
      await mkdir(uploads, { recursive: true });
      const image = `${slug}.jpg`;
      await writeFile(join(uploads, image), await picture(slug));
      await writeFile(
        join(data, "recipe.json"),
        JSON.stringify(
          {
            ...rest,
            image,
            /* One day, so the front page has them in a row. */
            date: yesterday - index * HOUR,
            totalTime: (rest.prepTime ?? 0) + (rest.cookTime ?? 0),
            ingredients: ingredients.map((ingredient) => ({ ingredient })),
            instructions: steps.map((text) => ({ text })),
          },
          null,
          2,
        ),
      );
    }),
  );
  await mkdir(join(content, "transformed-images"), { recursive: true });
  await cp(
    join(EDITOR, "playwright", "fixtures", "users"),
    join(content, "users"),
    { recursive: true },
  );
  execFileSync("node_modules/.bin/tsx", ["cli/index.ts", "reindex"], {
    cwd: EDITOR,
    env: {
      ...process.env,
      CONTENT_DIRECTORY: content,
      RECIPE_JOBS_DIR: join(WORK, "jobs"),
    },
    stdio: "inherit",
  });
  await writeFile(
    join(content, ".gitignore"),
    ["index", "aggregates", "pagination", "transformed-images", "users"]
      .map((name) => `${name}/\n`)
      .join("") + ".pagination-changes.json\n",
  );
  git(content, "init", "-q");
  git(content, "config", "user.name", "Sample Cook");
  git(content, "config", "user.email", "cook@example.com");
  git(content, "add", ".");
  git(content, "commit", "-qm", "Add five recipes");
}
