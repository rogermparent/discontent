import type { Recipe } from "../../websites/recipe-website/common/controller/types";

/**
 * Six made-up recipes for one dish under different names, and three that are
 * easily taken for it: what `compare` is tested on. Not anyone's recipes.
 */

/** A line as it is stored: its first number tagged. */
export const line = (text: string) => ({
  ingredient: text.replace(
    /^[\d/. ]*\d/,
    (amount) => `<Multiplyable baseNumber="${amount}" />`,
  ),
});
const heading = (ingredient: string) => ({
  type: "heading" as const,
  ingredient,
});

const recipe = (
  name: string,
  rest: Partial<Recipe> & { ingredients: Recipe["ingredients"] },
  steps: string[],
): Recipe =>
  ({
    name,
    date: 1,
    ...rest,
    instructions: steps.map((text) => ({ text })),
  }) as Recipe;

export const SHORTBREADS: Readonly<Record<string, Recipe>> = {
  "millionaires-shortbread": recipe(
    "Millionaire's Shortbread",
    {
      recipeYield: "24 squares",
      prepTime: 30,
      cookTime: 35,
      totalTime: 180,
      ingredients: [
        heading("Shortbread"),
        line("2 cups all-purpose flour"),
        line("1/2 cup granulated sugar"),
        line("1 cup unsalted butter, softened"),
        line("1/2 teaspoon salt"),
        heading("Caramel"),
        line("1 can (14 oz) sweetened condensed milk"),
        line("1/2 cup unsalted butter"),
        line("1/2 cup light brown sugar"),
        line("2 tablespoons golden syrup"),
        heading("Topping"),
        line("8 oz semisweet chocolate, chopped"),
      ],
    },
    [
      "Preheat the oven to 350°F and line a 9x13 inch pan with parchment.",
      "Cream the butter and sugar until fluffy, then mix in the flour and salt. Press into the pan and prick all over with a fork.",
      "Bake for 20 to 25 minutes, until golden at the edges. Let cool.",
      "Stir the condensed milk, butter, brown sugar and golden syrup over medium heat until bubbling, then boil for 5 minutes, stirring the whole time.",
      "Pour the caramel over the shortbread and leave it to set for 1 hour.",
      "Melt the chocolate and spread it over the caramel. Cut into squares once set.",
    ],
  ),
  "easy-millionaire-shortbread": recipe(
    "Easy Millionaire Shortbread",
    {
      recipeYield: "16 squares",
      prepTime: 20,
      cookTime: 20,
      totalTime: 80,
      ingredients: [
        line("1 1/2 cups all-purpose flour"),
        line("1/3 cup granulated sugar"),
        line("1/2 cup butter"),
        line("1 can (14 oz) sweetened condensed milk"),
        line("1/4 cup butter"),
        line("1/4 cup light brown sugar"),
        line("6 oz milk chocolate"),
        line("flaky salt"),
      ],
    },
    [
      "Heat the oven to 350°F. Line an 8x8 inch pan.",
      "Rub the butter into the flour and sugar until it looks like sand, then press it into the pan. Bake for 20 minutes.",
      "Put the condensed milk, butter and brown sugar in a large bowl and microwave for 6 minutes, stirring every minute, until thick.",
      "Pour over the base. Melt the chocolate in the microwave and spread it on top. Sprinkle with flaky salt.",
    ],
  ),
  "brown-butter-millionaires-shortbread": recipe(
    "Brown Butter Millionaire's Shortbread",
    {
      recipeYield: "24 bars",
      prepTime: 45,
      cookTime: 45,
      totalTime: 270,
      ingredients: [
        line("2 cups all-purpose flour"),
        line("1/4 cup rice flour"),
        line("1/2 cup granulated sugar"),
        line("1 1/2 cups unsalted butter"),
        line("1/2 teaspoon salt"),
        line("1 can (14 oz) sweetened condensed milk"),
        line("1/2 cup unsalted butter"),
        line("1/2 cup dark brown sugar"),
        line("2 tablespoons golden syrup"),
        line("8 oz dark chocolate"),
      ],
    },
    [
      "Brown the butter in a light pan until it smells nutty, then chill until firm.",
      "Beat the cold browned butter with the sugar, then mix in both flours and the salt. Press into a 9x13 inch pan and chill for 1 hour.",
      "Bake at 325°F for 35 to 40 minutes.",
      "Boil the condensed milk, butter, brown sugar and golden syrup for 6 minutes, stirring, until it thickens. Pour over the base and leave to set.",
      "Melt the dark chocolate over simmering water and spread it over the caramel.",
    ],
  ),
  "salted-caramel-millionaire-bars": recipe(
    "Salted Caramel Millionaire Bars",
    {
      recipeYield: "24 bars",
      prepTime: 40,
      cookTime: 45,
      totalTime: 210,
      ingredients: [
        line("2 cups all-purpose flour"),
        line("1/2 cup powdered sugar"),
        line("1 cup unsalted butter"),
        line("2 cups granulated sugar"),
        line("1/2 cup water"),
        line("1 cup heavy cream"),
        line("6 tablespoons unsalted butter"),
        line("1 1/2 teaspoons sea salt"),
        line("8 oz dark chocolate"),
      ],
    },
    [
      "Preheat the oven to 350°F. Line a 9x13 inch pan.",
      "Mix the flour, powdered sugar and butter to a dough and press it into the pan. Bake for 25 minutes.",
      "Cook the sugar and water without stirring until deep amber.",
      "Take it off the heat and pour in the cream, then the butter. It will bubble up.",
      "Boil until a candy thermometer reads 245°F, then stir in the sea salt and pour it over the base.",
      "Once the caramel is firm, melt the chocolate and spread it on top.",
    ],
  ),
  "caramel-shortbread-bars": recipe(
    "Caramel Shortbread Bars",
    {
      recipeYield: "20 bars",
      prepTime: 30,
      cookTime: 30,
      totalTime: 180,
      ingredients: [
        line("2 cups all-purpose flour"),
        line("1/2 cup granulated sugar"),
        line("1 cup butter"),
        line("1 can (14 oz) sweetened condensed milk"),
        line("1/2 cup butter"),
        line("1/2 cup light brown sugar"),
        line("3 tablespoons light corn syrup"),
        line("1/2 teaspoon salt"),
        line("8 oz milk chocolate"),
      ],
    },
    [
      "Preheat the oven to 350°F. Press the flour, sugar and butter into a 9x13 inch pan and bake for 25 minutes.",
      "Bring the condensed milk, butter, brown sugar and corn syrup to a boil and stir for 5 minutes. Stir in the salt.",
      "Pour over the base and leave to set for 1 hour. Top with the melted milk chocolate.",
    ],
  ),
  "caramel-slice": recipe(
    "Caramel Slice",
    {
      recipeYield: "16 pieces",
      prepTime: 25,
      cookTime: 35,
      totalTime: 180,
      ingredients: [
        line("1 cup self-rising flour"),
        line("1/2 cup light brown sugar"),
        line("1 cup desiccated coconut"),
        line("1/2 cup butter, melted"),
        line("1 can (14 oz) sweetened condensed milk"),
        line("2 tablespoons golden syrup"),
        line("4 tablespoons butter"),
        line("6 oz dark chocolate"),
        line("1 tablespoon vegetable oil"),
      ],
    },
    [
      "Heat the oven to 350°F. Mix the flour, brown sugar, coconut and melted butter, press into an 8x8 inch pan and bake for 15 minutes.",
      "Warm the condensed milk, golden syrup and butter until smooth. Pour over the base and bake for 12 minutes more. Cool.",
      "Melt the chocolate with the oil and pour it over. Chill for 2 hours before cutting.",
    ],
  ),
};

/** Easily taken for one, and none of them is. */
export const NOT_SHORTBREADS: Readonly<Record<string, Recipe>> = {
  "caramel-chocolate-cheesecake-bars": recipe(
    "Caramel Chocolate Cheesecake Bars",
    {
      recipeYield: "16 bars",
      ingredients: [
        line("2 cups all-purpose flour"),
        line("1/2 cup granulated sugar"),
        line("1 cup butter"),
        line("16 oz cream cheese"),
        line("2 eggs"),
        line("1 can (14 oz) sweetened condensed milk"),
        line("1/2 cup light brown sugar"),
        line("8 oz semisweet chocolate"),
      ],
    },
    ["Bake the base, then the cheesecake.", "Top with caramel and chocolate."],
  ),
  "lemon-shortbread-cookies": recipe(
    "Lemon Shortbread Cookies",
    {
      recipeYield: "30 cookies",
      ingredients: [
        line("2 cups all-purpose flour"),
        line("1/2 cup granulated sugar"),
        line("1 cup butter"),
        line("1 tablespoon lemon zest"),
      ],
    },
    ["Mix, roll and cut.", "Bake at 325°F for 14 minutes."],
  ),
  "chicken-soup": recipe(
    "Chicken Soup",
    {
      recipeYield: "6 servings",
      ingredients: [
        line("1 whole chicken"),
        line("3 carrots"),
        line("2 onions"),
        line("8 cups water"),
      ],
    },
    ["Simmer for 2 hours."],
  ),
};
