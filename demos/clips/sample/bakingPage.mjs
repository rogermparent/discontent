/*
 * The page the import clip reads: a recipe on a made-up baking site, served
 * from this machine under a reserved name (RFC 2606's `.example`), with the
 * schema.org data most recipe pages carry.
 */
import { createServer } from "node:http";
import { picture } from "./art.mjs";

export const BAKING_HOST = "sunday-baking.example";

const recipe = {
  "@context": "https://schema.org",
  "@type": "Recipe",
  name: "Lemon oat bars",
  description: "A sharp lemon filling on a buttery oat crust.",
  image: "/lemon-oat-bars.jpg",
  author: { "@type": "Person", name: "Sample Baker" },
  publisher: { "@type": "Organization", name: "Sunday Baking" },
  recipeYield: "12 bars",
  prepTime: "PT20M",
  cookTime: "PT35M",
  totalTime: "PT55M",
  recipeCategory: "Dessert",
  recipeIngredient: [
    "1 1/2 cups rolled oats",
    "1 cup flour",
    "3/4 cup butter, melted",
    "1 1/4 cups sugar",
    "3 eggs",
    "1/2 cup lemon juice",
  ],
  recipeInstructions: [
    "Mix the rolled oats, flour and melted butter, and press into a tin.",
    "Bake the crust at 350°F for 15 minutes.",
    "Whisk the sugar, eggs and lemon juice, and pour over the crust.",
    "Bake for 20 minutes more, then cool and cut into bars.",
  ].map((text) => ({ "@type": "HowToStep", text })),
};

export async function serveBakingPage(port) {
  const image = await picture("lemon-oat-bars");
  const server = createServer((request, response) => {
    if (request.url === recipe.image) {
      response.writeHead(200, { "content-type": "image/jpeg" }).end(image);
      return;
    }
    const data = { ...recipe, image: `http://${BAKING_HOST}${recipe.image}` };
    response
      .writeHead(200, { "content-type": "text/html; charset=utf-8" })
      .end(
        `<!doctype html><html lang="en"><title>${recipe.name}</title>` +
          `<script type="application/ld+json">${JSON.stringify(data)}</script>` +
          `<h1>${recipe.name}</h1><p>${recipe.description}</p></html>`,
      );
  });
  await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
  return server;
}
