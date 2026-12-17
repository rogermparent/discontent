// 65k: Classic Linzer Cookies' ingredient lines and a few of its steps,
// copied (never read from the content repo) — the recipe Roger split into
// an almond batch and a pistachio batch.

import type { Recipe } from "recipe-website-common/controller/types";

export const LINZER_INGREDIENTS = [
  '<Multiplyable baseNumber="2/3" /> cup (<Multiplyable baseNumber="65" />g) almonds or pistachios*',
  '<Multiplyable baseNumber="1/3" /> cup (<Multiplyable baseNumber="67" />g) packed light or dark brown sugar',
  '<Multiplyable baseNumber="2 1/2" /> cups (<Multiplyable baseNumber="313" />g) all-purpose flour (spooned & leveled), plus more for rolling out',
  '<Multiplyable baseNumber="1/2" /> teaspoon baking powder',
  '<Multiplyable baseNumber="1" /> teaspoon ground cinnamon',
  '<Multiplyable baseNumber="1/2" /> teaspoon salt',
  '<Multiplyable baseNumber="1" /> cup (<Multiplyable baseNumber="16" /> Tbsp; <Multiplyable baseNumber="226" />g) unsalted butter, softened to room temperature',
  '<Multiplyable baseNumber="1/3" /> cup (<Multiplyable baseNumber="67" />g) granulated sugar',
  '<Multiplyable baseNumber="1" /> large egg, at room temperature',
  '<Multiplyable baseNumber="1 1/2" /> teaspoons pure vanilla extract',
  '<Multiplyable baseNumber="1/2" /> cup (about <Multiplyable baseNumber="150" />g) jam or preserves, such as raspberry or apricot',
  '<Multiplyable baseNumber="2" /> Tablespoons confectioners’ sugar, for dusting',
];

export function linzerRecipe(): Recipe {
  return {
    name: "Classic Linzer Cookies",
    date: 1_700_000_000_000,
    ingredients: LINZER_INGREDIENTS.map((ingredient) => ({ ingredient })),
    instructions: [
      {
        name: "",
        text: "Place the nuts and brown sugar in a food processor. Pulse into a very fine crumb. Set aside.",
      },
      {
        name: "",
        text: "In a medium bowl, whisk together the flour, baking powder, cinnamon, and salt. Set aside.",
      },
      {
        name: "",
        text: "Spread 1/2 teaspoon of jam on the bottom of each whole cookie. Carefully top each with a donut cookie.",
      },
    ],
  } as Recipe;
}
