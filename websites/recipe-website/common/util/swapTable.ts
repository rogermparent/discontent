/**
 * What to use instead of an ingredient you are out of ("Out of it?" on its page).
 *
 * A written list: every amount was looked up on 2026-12-24 in the source its
 * row names, and put in our own words. The app asks no model for one, and
 * nothing reads a source at run time. `docs/ingredient-swaps.md` is this table for a person
 * to read; `test/swaps.test.ts` writes it (`-u`) and keeps the two the same.
 *
 * **A row's rules**
 *
 * - `names` are what a recipe line calls it, read as Make reads a line
 *   (`toName`), and matched whole: "coconut milk" is never "milk".
 * - `per` is the amount the row's numbers are for. A second one is the same
 *   amount measured another way ("1 cup" and "1" of onion).
 * - In `use`, `{1 tbsp}` is an amount that follows the line's, and `{=}` is
 *   the line's own amount. A number outside braces never changes.
 * - `baking` says what it does to something baked: `works`; `changes`, with
 *   `note` saying how; or `no`. Left out where the food isn't baked with.
 * - `has` and `brings` are the nine allergens on US food labels
 *   (`ALLERGENS`). What a swap brings that the food didn't have is said on
 *   the page, and `mayBring` is what its label should be checked for. Nothing
 *   here ever says that a swap is safe for an allergy.
 */

/** The nine a US label must name (FDA). Coconut left the list in January 2025. */
export const ALLERGENS = [
  "milk",
  "egg",
  "fish",
  "shellfish",
  "tree nuts",
  "peanuts",
  "wheat",
  "soy",
  "sesame",
] as const;

export type Allergen = (typeof ALLERGENS)[number];

export const SWAP_SOURCES = {
  atkSubstitutions: {
    name: "America's Test Kitchen, 24 substitutions",
    url: "https://www.americastestkitchen.com/articles/2264-24-substitution",
  },
  atkOnTheFly: {
    name: "America's Test Kitchen, substitutions for 35 ingredients",
    url: "https://www.americastestkitchen.com/articles/2319-on-the-fly-substitutions-for-35-common-ingredients",
  },
  atkEveryday: {
    name: "America's Test Kitchen, everyday substitutions",
    url: "https://www.americastestkitchen.com/lessons/articles/100134-smart-everyday-substitutions",
  },
  bakeItWithLove: {
    name: "Bake It With Love, maple syrup",
    url: "https://bakeitwithlove.com/maple-syrup-substitute",
  },
  bobs: {
    name: "Bob's Red Mill, oil for butter",
    url: "https://bobsredmill.com/articles/can-i-substitute-oil-for-butter",
  },
  colorado: {
    name: "Colorado State University Extension",
    url: "https://extension.colostate.edu/resource/ingredient-substitutions",
  },
  food52Molasses: {
    name: "Food52, molasses",
    url: "https://food52.com/blog/24815",
  },
  foodNetwork: {
    name: "Food Network, substitution guide",
    url: "https://www.foodnetwork.com/recipes/ingredient-substitution-guide",
  },
  kaBakingSoda: {
    name: "King Arthur Baking, baking soda and powder",
    url: "https://www.kingarthurbaking.com/blog/2021/09/10/baking-soda-vs-baking-powder-substitutions",
  },
  kaBrownSugar: {
    name: "King Arthur Baking, brown sugar",
    url: "https://www.kingarthurbaking.com/blog/2020/03/04/substitute-for-brown-sugar",
  },
  kaButtermilk: {
    name: "King Arthur Baking, buttermilk",
    url: "https://www.kingarthurbaking.com/blog/2019/01/28/how-to-substitute-for-buttermilk",
  },
  kaEggs: {
    name: "King Arthur Baking, eggs",
    url: "https://www.kingarthurbaking.com/blog/2021/01/21/guide-for-substituting-eggs-best-egg-replacers",
  },
  kaSelfRising: {
    name: "King Arthur Baking, self-rising flour",
    url: "https://www.kingarthurbaking.com/blog/2026/03/30/substitute-self-rising-flour",
  },
  kaSyrups: {
    name: "King Arthur Baking, liquid sweeteners",
    url: "https://www.kingarthurbaking.com/blog/2017/08/18/baking-with-liquid-sweeteners",
  },
  kaYeast: {
    name: "King Arthur Baking, yeast",
    url: "https://www.kingarthurbaking.com/blog/2022/08/15/active-dry-versus-instant-yeast",
  },
  missouri: {
    name: "University of Missouri Extension",
    url: "https://extension.missouri.edu/publications/mp564",
  },
  ndsu: {
    name: "North Dakota State University Extension",
    url: "https://www.ndsu.edu/agriculture/extension/publications/ingredient-substitutions",
  },
  pennStateCanning: {
    name: "Penn State Extension, acid in canning",
    url: "https://extension.psu.edu/acidifying-canned-products-for-safety",
  },
  californiaHoney: {
    name: "California Department of Public Health, honey",
    url: "https://www.cdph.ca.gov/Programs/cls/idld/ibtpp/Pages/When-to-Avoid-Honey.aspx",
  },
  sallys: {
    name: "Sally's Baking, salted butter",
    url: "https://sallysbakingaddiction.com/salted-butter-vs-unsalted-butter-baking",
  },
} as const;

export type SwapSourceId = keyof typeof SWAP_SOURCES;

export type BakingEffect = "works" | "changes" | "no";

export interface SwapRow {
  /** Its name in what a reader has chosen: never reused for another swap. */
  id: string;
  use: string;
  baking?: BakingEffect;
  /** What to know before using it, in a sentence or two. */
  note?: string;
  brings?: readonly Allergen[];
  mayBring?: readonly Allergen[];
  /** What it takes, to say which of it is on your shelf. */
  needs: readonly string[];
  from: readonly SwapSourceId[];
}

export interface SwapFood {
  /** As the page says it: "Instead of 1 cup buttermilk". */
  name: string;
  names: readonly string[];
  /** For a food that is counted: "2 eggs". */
  plural?: string;
  /** Fresh or dried only, for a name that is both. */
  form?: "fresh" | "dried";
  per: readonly string[];
  /** Past this many the dish is made of it, and nothing stands in: a frittata. */
  most?: number;
  /** Lines it is another thing in: "6 hard-boiled eggs". */
  not?: RegExp;
  /** What most kitchens keep: its button is the sign alone, no words. */
  everyday?: true;
  has?: readonly Allergen[];
  swaps: readonly SwapRow[];
}

export interface SwapGroup {
  title: string;
  foods: readonly SwapFood[];
}

const NOT_CANNING = "Not for canning, where the acid is what keeps it safe.";
const NO_BABIES = "Never for a baby under one.";

const HERBS = ["thyme", "rosemary", "oregano", "sage"] as const;

export const SWAP_TABLE: readonly SwapGroup[] = [
  {
    title: "Milk, butter, cheese and eggs",
    foods: [
      {
        name: "buttermilk",
        names: ["buttermilk", "low fat buttermilk", "cultured buttermilk"],
        per: ["1 cup"],
        has: ["milk"],
        swaps: [
          {
            id: "lemon-milk",
            use: "{1 tbsp} lemon juice, topped up with milk to {1 cup}. Let it stand 5 minutes.",
            baking: "works",
            note: "It rises as well. Plain biscuits taste a little flatter. White vinegar does the same job.",
            brings: ["milk"],
            needs: ["lemon juice", "milk"],
            from: ["colorado", "kaButtermilk"],
          },
          {
            id: "greek-yogurt",
            use: "{1/3 cup} plain Greek yogurt thinned with {2/3 cup} milk",
            baking: "works",
            note: "The closest in taste, so the one for biscuits and pancakes.",
            brings: ["milk"],
            needs: ["greek yogurt", "milk"],
            from: ["kaButtermilk"],
          },
          {
            id: "yogurt",
            use: "{1/2 cup} plain yogurt thinned with {1/2 cup} water",
            baking: "works",
            brings: ["milk"],
            needs: ["yogurt"],
            from: ["atkSubstitutions"],
          },
        ],
      },
      {
        name: "sour cream",
        names: ["sour cream"],
        per: ["1 cup"],
        has: ["milk"],
        swaps: [
          {
            id: "greek-yogurt",
            use: "{=} plain full-fat Greek yogurt",
            baking: "works",
            note: "Low-fat yogurt is too lean. In a hot dish, first stir in 1 Tbsp cornstarch for each cup so it doesn't separate.",
            brings: ["milk"],
            needs: ["greek yogurt"],
            from: ["atkOnTheFly", "atkSubstitutions", "ndsu"],
          },
        ],
      },
      {
        name: "plain yogurt",
        names: ["yogurt", "whole milk yogurt"],
        per: ["1 cup"],
        has: ["milk"],
        swaps: [
          {
            id: "greek-yogurt",
            use: "{2/3 cup} Greek yogurt thinned with {1/3 cup} milk or water",
            baking: "works",
            brings: ["milk"],
            needs: ["greek yogurt"],
            from: ["atkEveryday"],
          },
          {
            id: "sour-cream",
            use: "{=} sour cream",
            baking: "works",
            note: "Richer.",
            brings: ["milk"],
            needs: ["sour cream"],
            from: ["atkSubstitutions", "ndsu"],
          },
        ],
      },
      {
        name: "Greek yogurt",
        names: ["greek yogurt"],
        per: ["1 cup"],
        has: ["milk"],
        swaps: [
          {
            id: "sour-cream",
            use: "{=} sour cream",
            baking: "works",
            note: "Richer.",
            brings: ["milk"],
            needs: ["sour cream"],
            from: ["foodNetwork"],
          },
        ],
      },
      {
        name: "heavy cream",
        names: ["heavy cream"],
        per: ["1 cup"],
        has: ["milk"],
        swaps: [
          {
            id: "milk-butter",
            use: "{3/4 cup} milk with {1/3 cup} melted butter whisked in",
            baking: "works",
            note: "It won't whip.",
            brings: ["milk"],
            needs: ["milk", "butter"],
            from: ["ndsu", "colorado", "missouri"],
          },
          {
            id: "evaporated-milk",
            use: "{=} evaporated milk",
            baking: "no",
            note: "For soups and sauces only. It won't whip.",
            brings: ["milk"],
            needs: ["evaporated milk"],
            from: ["atkSubstitutions"],
          },
          {
            id: "coconut-milk",
            use: "{=} full-fat coconut milk",
            note: "Tastes of coconut, so it suits curries and soups. It won't whip.",
            needs: ["coconut milk"],
            from: ["foodNetwork"],
          },
        ],
      },
      {
        name: "half-and-half",
        names: ["half and half"],
        per: ["1 cup"],
        has: ["milk"],
        swaps: [
          {
            id: "milk-cream",
            use: "{3/4 cup} whole milk with {1/4 cup} heavy cream",
            baking: "works",
            brings: ["milk"],
            needs: ["milk", "heavy cream"],
            from: ["atkSubstitutions"],
          },
          {
            id: "milk-butter",
            use: "{1 tbsp} melted butter, topped up with whole milk to {1 cup}",
            baking: "works",
            brings: ["milk"],
            needs: ["milk", "butter"],
            from: ["foodNetwork"],
          },
        ],
      },
      {
        name: "milk",
        names: ["milk", "low fat milk"],
        per: ["1 cup"],
        everyday: true,
        has: ["milk"],
        swaps: [
          {
            id: "evaporated-milk",
            use: "{1/2 cup} evaporated milk with {1/2 cup} water",
            baking: "works",
            brings: ["milk"],
            needs: ["evaporated milk"],
            from: ["ndsu", "missouri"],
          },
        ],
      },
      {
        name: "unsalted butter",
        names: ["unsalted butter"],
        per: ["1/2 cup", "1 stick"],
        everyday: true,
        has: ["milk"],
        swaps: [
          {
            id: "salted-butter",
            use: "{=} salted butter, and leave {1/4 tsp} of the salt out of the recipe",
            baking: "works",
            brings: ["milk"],
            needs: ["salted butter"],
            from: ["sallys"],
          },
          {
            id: "oil",
            use: "{6 tbsp} neutral oil, such as canola",
            baking: "changes",
            note: "Fine in muffins, quick breads and wherever the butter is melted. Not for pie crust, biscuits, or butter beaten with sugar.",
            needs: ["neutral oil"],
            from: ["bobs"],
          },
        ],
      },
      {
        name: "butter",
        names: ["butter", "salted butter"],
        per: ["1/2 cup", "1 stick"],
        everyday: true,
        has: ["milk"],
        swaps: [
          {
            id: "oil",
            use: "{6 tbsp} neutral oil, such as canola",
            baking: "changes",
            note: "Fine in muffins, quick breads and wherever the butter is melted. Not for pie crust, biscuits, or butter beaten with sugar.",
            needs: ["neutral oil"],
            from: ["bobs"],
          },
        ],
      },
      {
        name: "shortening",
        names: ["shortening", "vegetable shortening"],
        per: ["1 cup"],
        swaps: [
          {
            id: "butter",
            use: "{1 1/8 cups} butter, and leave {1/2 tsp} of the salt out of the recipe",
            baking: "changes",
            note: "Tastes of butter, and cookies and crusts come out a little different in texture.",
            brings: ["milk"],
            needs: ["butter"],
            from: ["ndsu"],
          },
        ],
      },
      {
        name: "egg",
        plural: "eggs",
        names: ["egg"],
        per: ["1"],
        most: 3,
        not: /\b(?:boiled|poached|fried|scrambled|wash)\b/i,
        everyday: true,
        has: ["egg"],
        swaps: [
          {
            id: "flax",
            use: "{1 tbsp} ground flaxseed stirred into {3 tbsp} water. Let it stand 5 to 10 minutes.",
            baking: "changes",
            note: "For cookies, brownies, muffins and quick breads. They come out heavier, and more so with each egg you replace. Not for custard, quiche, meringue or sponge cake.",
            needs: ["ground flaxseed"],
            from: ["kaEggs", "missouri"],
          },
          {
            id: "applesauce",
            use: "{1/4 cup} unsweetened applesauce",
            baking: "changes",
            note: "For muffins, quick breads and snack cakes, which come out denser. Cookies turn cakey.",
            needs: ["applesauce"],
            from: ["kaEggs"],
          },
          {
            id: "greek-yogurt",
            use: "{1/4 cup} plain Greek yogurt",
            baking: "changes",
            note: "For muffins, quick breads and pancakes. Heavy if it replaces several eggs.",
            brings: ["milk"],
            needs: ["greek yogurt"],
            from: ["kaEggs"],
          },
        ],
      },
      {
        name: "egg white",
        plural: "egg whites",
        names: ["egg white"],
        per: ["1"],
        has: ["egg"],
        swaps: [
          {
            id: "aquafaba",
            use: "{2 tbsp} aquafaba, the liquid from a can of chickpeas",
            baking: "changes",
            note: "It whips for meringue. Not for Swiss, Italian or French buttercream.",
            needs: ["canned chickpeas"],
            from: ["foodNetwork"],
          },
        ],
      },
      {
        name: "Parmesan",
        names: ["parmesan cheese", "parmesan"],
        per: ["1 cup"],
        has: ["milk"],
        swaps: [
          {
            id: "pecorino",
            use: "{=} Pecorino Romano",
            note: "Saltier and sharper, so salt the dish at the end.",
            brings: ["milk"],
            needs: ["pecorino romano"],
            from: ["foodNetwork", "atkOnTheFly"],
          },
          {
            id: "asiago",
            use: "{=} Asiago or grana padano",
            brings: ["milk"],
            needs: ["asiago"],
            from: ["atkOnTheFly"],
          },
        ],
      },
    ],
  },
  {
    title: "Flour, leavening and chocolate",
    foods: [
      {
        name: "cake flour",
        names: ["cake flour"],
        per: ["1 cup"],
        has: ["wheat"],
        swaps: [
          {
            id: "flour-cornstarch",
            use: "{7/8 cup} all-purpose flour with {2 tbsp} cornstarch, sifted together",
            baking: "works",
            brings: ["wheat"],
            needs: ["all-purpose flour", "cornstarch"],
            from: ["atkSubstitutions", "foodNetwork"],
          },
        ],
      },
      {
        name: "bread flour",
        names: ["bread flour"],
        per: ["1 cup"],
        has: ["wheat"],
        swaps: [
          {
            id: "all-purpose",
            use: "{=} all-purpose flour",
            baking: "changes",
            note: "Bread and pizza crust are a little less chewy.",
            brings: ["wheat"],
            needs: ["all-purpose flour"],
            from: ["atkSubstitutions"],
          },
        ],
      },
      {
        name: "self-rising flour",
        names: ["self rising flour"],
        per: ["1 cup"],
        has: ["wheat"],
        swaps: [
          {
            id: "all-purpose",
            use: "{1 cup} all-purpose flour with {1 1/2 tsp} baking powder and {1/4 tsp} salt",
            baking: "works",
            note: "A little less tender. The dough may want a spoonful more liquid.",
            brings: ["wheat"],
            needs: ["all-purpose flour", "baking powder"],
            from: ["kaSelfRising"],
          },
        ],
      },
      {
        name: "cornstarch",
        names: ["cornstarch"],
        per: ["1 tbsp"],
        everyday: true,
        swaps: [
          {
            id: "flour",
            use: "{2 tbsp} all-purpose flour",
            baking: "no",
            note: "For thickening a sauce, gravy or filling only.",
            brings: ["wheat"],
            needs: ["all-purpose flour"],
            from: ["ndsu", "missouri", "colorado"],
          },
          {
            id: "arrowroot",
            use: "{1 tbsp} arrowroot",
            baking: "no",
            note: "For thickening only.",
            needs: ["arrowroot"],
            from: ["colorado", "foodNetwork"],
          },
        ],
      },
      {
        name: "baking powder",
        names: ["baking powder"],
        per: ["1 tsp"],
        everyday: true,
        swaps: [
          {
            id: "soda-tartar",
            use: "{1/4 tsp} baking soda with {1/2 tsp} cream of tartar",
            baking: "works",
            note: "It starts working at once, so get the batter into the oven.",
            needs: ["baking soda", "cream of tartar"],
            from: ["atkSubstitutions", "foodNetwork"],
          },
        ],
      },
      {
        name: "baking soda",
        names: ["baking soda"],
        per: ["1 tsp"],
        everyday: true,
        swaps: [
          {
            id: "baking-powder",
            use: "{3 tsp} baking powder",
            baking: "changes",
            note: "A last resort. Cookies spread less, and it can taste a little bitter, or sharp if the recipe has something sour in it.",
            needs: ["baking powder"],
            from: ["kaBakingSoda", "foodNetwork"],
          },
        ],
      },
      {
        name: "cream of tartar",
        names: ["cream of tartar"],
        per: ["1/2 tsp"],
        swaps: [
          {
            id: "lemon-juice",
            use: "{1 1/2 tsp} lemon juice or white vinegar",
            baking: "changes",
            note: "It adds liquid and some sourness.",
            needs: ["lemon juice", "white vinegar"],
            from: ["ndsu", "colorado"],
          },
        ],
      },
      {
        name: "active dry yeast",
        names: ["active dry yeast"],
        per: ["1 tsp"],
        swaps: [
          {
            id: "instant",
            use: "{=} instant yeast",
            baking: "works",
            note: "The dough may rise sooner. It can go in with the flour.",
            needs: ["instant yeast"],
            from: ["kaYeast"],
          },
        ],
      },
      {
        name: "instant yeast",
        names: ["instant yeast", "rapid rise yeast", "quick rise yeast"],
        per: ["1 tsp"],
        swaps: [
          {
            id: "active-dry",
            use: "{=} active dry yeast",
            baking: "works",
            note: "If the first rise is about an hour, give it 15 to 20 minutes more.",
            needs: ["active dry yeast"],
            from: ["kaYeast"],
          },
        ],
      },
      {
        name: "unsweetened chocolate",
        names: ["unsweetened chocolate", "unsweetened baking chocolate"],
        per: ["1 oz"],
        swaps: [
          {
            id: "cocoa-oil",
            use: "{3 tbsp} unsweetened cocoa with {1 tbsp} vegetable oil",
            baking: "works",
            needs: ["cocoa powder", "vegetable oil"],
            from: ["atkSubstitutions"],
          },
        ],
      },
      {
        name: "breadcrumbs",
        names: [
          "breadcrumb",
          "bread crumb",
          "dry breadcrumb",
          "plain breadcrumb",
          "panko breadcrumb",
          "panko",
        ],
        per: ["1 cup"],
        has: ["wheat"],
        swaps: [
          {
            id: "crackers",
            use: "{=} crushed crackers",
            note: "Often salty, so hold back some salt.",
            brings: ["wheat"],
            mayBring: ["milk", "soy"],
            needs: ["crackers"],
            from: ["foodNetwork"],
          },
        ],
      },
    ],
  },
  {
    title: "Sugar and syrup",
    foods: [
      {
        name: "brown sugar",
        names: ["brown sugar", "light brown sugar"],
        per: ["1 cup"],
        everyday: true,
        swaps: [
          {
            id: "sugar-molasses",
            use: "{1 cup} white sugar with {1 tbsp} molasses",
            baking: "works",
            note: "No need to mix them first.",
            needs: ["granulated sugar", "molasses"],
            from: ["atkSubstitutions", "kaBrownSugar"],
          },
          {
            id: "white-sugar",
            use: "{=} white sugar",
            baking: "changes",
            note: "Paler and plainer, and cookies may spread or rise differently. Fine in a sauce or a rub.",
            needs: ["granulated sugar"],
            from: ["missouri", "kaBrownSugar"],
          },
        ],
      },
      {
        name: "dark brown sugar",
        names: ["dark brown sugar"],
        per: ["1 cup"],
        swaps: [
          {
            id: "sugar-molasses",
            use: "{1 cup} white sugar with {2 tbsp} molasses",
            baking: "works",
            note: "No need to mix them first. Light brown sugar works too, with a milder taste.",
            needs: ["granulated sugar", "molasses"],
            from: ["atkSubstitutions"],
          },
        ],
      },
      {
        name: "powdered sugar",
        names: ["powdered sugar"],
        per: ["1 cup"],
        swaps: [
          {
            id: "blended",
            use: "{1 cup} white sugar with {1 tsp} cornstarch, blended to a powder",
            baking: "changes",
            note: "Good for dusting. Gritty in a frosting or glaze.",
            needs: ["granulated sugar", "cornstarch"],
            from: ["atkSubstitutions"],
          },
        ],
      },
      {
        name: "honey",
        names: ["honey"],
        per: ["1 cup"],
        swaps: [
          {
            id: "maple-syrup",
            use: "{=} maple syrup",
            baking: "works",
            note: "Thinner, and it browns more slowly.",
            needs: ["maple syrup"],
            from: ["foodNetwork", "kaSyrups"],
          },
          {
            id: "sugar",
            use: "{1 1/4 cups} white sugar with {1/4 cup} more of the recipe's liquid",
            baking: "changes",
            note: "Drier and paler.",
            needs: ["granulated sugar"],
            from: ["ndsu", "missouri", "colorado"],
          },
        ],
      },
      {
        name: "maple syrup",
        names: ["maple syrup"],
        per: ["1 cup"],
        swaps: [
          {
            id: "honey",
            use: "{=} honey",
            baking: "changes",
            note: `Sweeter, and it browns fast: keep the oven at 350°F or lower. ${NO_BABIES}`,
            needs: ["honey"],
            from: ["bakeItWithLove", "kaSyrups", "californiaHoney"],
          },
        ],
      },
      {
        name: "corn syrup",
        names: ["corn syrup", "light corn syrup"],
        per: ["1 cup"],
        swaps: [
          {
            id: "sugar-water",
            use: "{1 cup} white sugar dissolved in {1/4 cup} hot water",
            baking: "changes",
            note: "Not for candy, where it can turn grainy.",
            needs: ["granulated sugar"],
            from: ["foodNetwork", "ndsu"],
          },
          {
            id: "honey",
            use: "{=} honey",
            baking: "changes",
            note: `Tastes of honey and browns faster. Not for candy. ${NO_BABIES}`,
            needs: ["honey"],
            from: ["ndsu", "missouri", "kaSyrups", "californiaHoney"],
          },
        ],
      },
      {
        name: "molasses",
        names: ["molasses"],
        per: ["1 cup"],
        swaps: [
          {
            id: "maple-syrup",
            use: "{=} dark maple syrup or dark corn syrup",
            baking: "changes",
            note: "Paler and much milder, so gingerbread won't taste the same. Thinner too: hold back a little of the other liquid.",
            needs: ["maple syrup", "dark corn syrup"],
            from: ["food52Molasses", "foodNetwork"],
          },
          {
            id: "brown-sugar",
            use: "{3/4 cup} dark brown sugar dissolved in {1/4 cup} hot water",
            baking: "changes",
            note: "Milder.",
            needs: ["brown sugar"],
            from: ["foodNetwork", "food52Molasses"],
          },
        ],
      },
      {
        name: "vanilla extract",
        names: ["vanilla extract", "vanilla"],
        per: ["1 tsp"],
        everyday: true,
        swaps: [
          {
            id: "maple-syrup",
            use: "{=} maple syrup",
            baking: "works",
            note: "Tastes of maple instead. Bourbon, brandy or rum works the same way.",
            needs: ["maple syrup", "bourbon", "brandy", "rum"],
            from: ["foodNetwork"],
          },
        ],
      },
    ],
  },
  {
    title: "Herbs, spices and salt",
    foods: [
      ...HERBS.map((herb): SwapFood => ({
        name: `fresh ${herb}`,
        names: [herb, `${herb} leaf`],
        form: "fresh",
        per: ["1 tbsp"],
        swaps: [
          {
            id: "dried",
            use: `{1 tsp} dried ${herb}`,
            note: "Add it early, so it has time to soften.",
            needs: [`dried ${herb}`],
            from: ["atkEveryday", "ndsu", "missouri"],
          },
        ],
      })),
      ...HERBS.map((herb): SwapFood => ({
        name: `dried ${herb}`,
        names: [herb, `${herb} leaf`],
        form: "dried",
        per: ["1 tsp"],
        swaps: [
          {
            id: "fresh",
            use: `{1 tbsp} chopped fresh ${herb}`,
            note: "Add it near the end.",
            needs: [`fresh ${herb}`],
            from: ["atkEveryday", "ndsu", "missouri"],
          },
        ],
      })),
      {
        name: "pumpkin pie spice",
        names: ["pumpkin pie spice", "pumpkin spice"],
        per: ["1 tsp"],
        swaps: [
          {
            id: "blend",
            use: "{1/2 tsp} cinnamon, {1/4 tsp} ground ginger, {1/8 tsp} allspice and {1/8 tsp} nutmeg",
            baking: "works",
            needs: ["cinnamon", "ground ginger", "allspice", "nutmeg"],
            from: ["ndsu", "missouri"],
          },
        ],
      },
      {
        name: "kosher salt",
        names: ["kosher salt", "coarse kosher salt"],
        per: ["1 tsp"],
        everyday: true,
        swaps: [
          {
            id: "table-salt",
            use: "{1/2 tsp} table salt",
            baking: "works",
            note: "That is for Diamond Crystal. If the recipe says Morton, use a little more.",
            needs: ["table salt", "salt"],
            from: ["atkSubstitutions", "foodNetwork"],
          },
        ],
      },
    ],
  },
  {
    title: "Onion, garlic, ginger and lemon",
    foods: [
      {
        name: "garlic",
        names: ["garlic", "garlic clove"],
        per: ["1 clove", "1"],
        everyday: true,
        swaps: [
          {
            id: "powder",
            use: "{1/8 tsp} garlic powder, or {1/4 tsp} granulated garlic",
            note: "Stir it in with the liquid, because it burns in hot oil.",
            needs: ["garlic powder", "granulated garlic"],
            from: ["ndsu", "missouri", "atkOnTheFly"],
          },
        ],
      },
      {
        name: "fresh ginger",
        names: ["ginger", "ginger root", "gingerroot"],
        form: "fresh",
        per: ["1 tbsp"],
        swaps: [
          {
            id: "ground",
            use: "{1/4 tsp} ground ginger",
            note: "Warmer and less sharp. Add more to taste.",
            needs: ["ground ginger"],
            from: ["atkEveryday"],
          },
        ],
      },
      {
        name: "onion",
        plural: "onions",
        names: ["onion", "white onion", "red onion"],
        per: ["1 cup", "1"],
        everyday: true,
        swaps: [
          {
            id: "leek-shallot",
            use: "{1 cup} chopped leek, shallot or scallion whites",
            needs: ["leek", "shallot", "green onion"],
            from: ["atkOnTheFly"],
          },
        ],
      },
      {
        name: "shallot",
        plural: "shallots",
        names: ["shallot"],
        per: ["1 tbsp"],
        swaps: [
          {
            id: "red-onion",
            use: "{=} finely chopped red onion or scallion whites",
            note: "Stronger when it's raw, so start with less.",
            needs: ["red onion", "green onion"],
            from: ["foodNetwork"],
          },
        ],
      },
      {
        name: "lemon juice",
        names: ["lemon juice"],
        per: ["1 tbsp"],
        swaps: [
          {
            id: "lime-juice",
            use: "{=} lime juice",
            baking: "works",
            note: NOT_CANNING,
            needs: ["lime juice"],
            from: ["foodNetwork", "pennStateCanning"],
          },
          {
            id: "white-wine-vinegar",
            use: "{2 tsp} white wine vinegar",
            note: `Sour with no lemon taste. ${NOT_CANNING}`,
            needs: ["white wine vinegar"],
            from: ["atkEveryday", "pennStateCanning"],
          },
        ],
      },
      {
        name: "lime juice",
        names: ["lime juice"],
        per: ["1 tbsp"],
        swaps: [
          {
            id: "lemon-juice",
            use: "{=} lemon juice",
            baking: "works",
            note: NOT_CANNING,
            needs: ["lemon juice"],
            from: ["atkOnTheFly", "pennStateCanning"],
          },
        ],
      },
    ],
  },
  {
    title: "Tomato, broth and wine",
    foods: [
      {
        name: "tomato paste",
        names: ["tomato paste"],
        per: ["1 tbsp"],
        swaps: [
          {
            id: "tomato-sauce",
            use: "{3 tbsp} tomato sauce, simmered until very thick",
            needs: ["tomato sauce"],
            from: ["foodNetwork"],
          },
        ],
      },
      {
        name: "tomato sauce",
        names: ["tomato sauce"],
        per: ["2 cups"],
        swaps: [
          {
            id: "tomato-paste",
            use: "{3/4 cup} tomato paste stirred into {1 cup} water",
            needs: ["tomato paste"],
            from: ["colorado"],
          },
        ],
      },
      {
        name: "broth",
        names: [
          "chicken broth",
          "chicken stock",
          "beef broth",
          "beef stock",
          "vegetable broth",
          "vegetable stock",
        ],
        per: ["1 cup"],
        swaps: [
          {
            id: "bouillon",
            use: "{1 cup} boiling water with {1 tsp} bouillon powder stirred in",
            note: "Or a cube for each cup. Salty, so salt the dish at the end.",
            mayBring: ["wheat", "soy", "milk"],
            needs: ["bouillon"],
            from: ["ndsu", "missouri"],
          },
        ],
      },
      {
        name: "white wine",
        names: ["white wine"],
        per: ["1/2 cup"],
        swaps: [
          {
            id: "vermouth",
            use: "{=} dry vermouth",
            needs: ["dry vermouth"],
            from: ["atkEveryday"],
          },
          {
            id: "broth-vinegar",
            use: "{1/2 cup} broth, with {1 tsp} white wine vinegar or lemon juice added at the end",
            note: "Leaves out the alcohol.",
            mayBring: ["wheat", "soy", "milk"],
            needs: ["chicken broth", "white wine vinegar", "lemon juice"],
            from: ["atkEveryday", "atkSubstitutions"],
          },
        ],
      },
      {
        name: "red wine",
        names: ["red wine"],
        per: ["1/2 cup"],
        swaps: [
          {
            id: "broth-vinegar",
            use: "{1/2 cup} broth, with {1 tsp} red wine vinegar added at the end",
            note: "Leaves out the alcohol. Paler and lighter.",
            mayBring: ["wheat", "soy", "milk"],
            needs: ["beef broth", "chicken broth", "red wine vinegar"],
            from: ["atkEveryday", "atkSubstitutions"],
          },
        ],
      },
    ],
  },
  {
    title: "Vinegar, sauces and pastes",
    foods: [
      {
        name: "Shaoxing wine",
        names: ["shaoxing wine", "chinese cooking wine", "chinese rice wine"],
        per: ["1 tbsp"],
        swaps: [
          {
            id: "dry-sherry",
            use: "{=} dry sherry",
            needs: ["dry sherry"],
            from: ["atkEveryday"],
          },
        ],
      },
      {
        name: "mirin",
        names: ["mirin"],
        per: ["2 tbsp"],
        swaps: [
          {
            id: "wine-sugar",
            use: "{2 tbsp} white wine or sake with {1 tsp} sugar",
            needs: ["white wine", "sake"],
            from: ["atkEveryday"],
          },
          {
            id: "sweet-sherry",
            use: "{=} sweet sherry",
            needs: ["sweet sherry"],
            from: ["atkSubstitutions", "atkEveryday"],
          },
        ],
      },
      {
        name: "rice vinegar",
        names: ["rice vinegar", "rice wine vinegar", "unseasoned rice vinegar"],
        per: ["1 tbsp"],
        swaps: [
          {
            id: "cider-sugar",
            use: "{1 tbsp} cider vinegar or white wine vinegar with {1 tsp} sugar",
            note: NOT_CANNING,
            needs: ["apple cider vinegar", "white wine vinegar"],
            from: ["foodNetwork", "pennStateCanning"],
          },
        ],
      },
      {
        name: "soy sauce",
        names: ["soy sauce"],
        per: ["1 tbsp"],
        has: ["soy", "wheat"],
        swaps: [
          {
            id: "tamari",
            use: "{=} tamari",
            brings: ["soy"],
            mayBring: ["wheat"],
            needs: ["tamari"],
            from: ["atkSubstitutions", "foodNetwork"],
          },
          {
            id: "coconut-aminos",
            use: "{=} coconut aminos",
            note: "Taste for salt before serving.",
            needs: ["coconut aminos"],
            from: ["foodNetwork"],
          },
        ],
      },
      {
        name: "fish sauce",
        names: ["fish sauce"],
        per: ["1 tbsp"],
        has: ["fish"],
        swaps: [
          {
            id: "soy-sauce",
            use: "{=} soy sauce",
            note: "Salty and savory, with none of the fish.",
            brings: ["soy", "wheat"],
            needs: ["soy sauce"],
            from: ["foodNetwork"],
          },
        ],
      },
      {
        name: "Worcestershire sauce",
        names: ["worcestershire sauce"],
        per: ["1 tbsp"],
        has: ["fish"],
        swaps: [
          {
            id: "soy-lemon",
            use: "{2 tsp} soy sauce with {1/4 tsp} lemon juice, {1/4 tsp} sugar and a dash of hot sauce",
            brings: ["soy", "wheat"],
            needs: ["soy sauce", "lemon juice", "hot sauce"],
            from: ["foodNetwork"],
          },
        ],
      },
      {
        name: "mayonnaise",
        names: ["mayonnaise"],
        per: ["1 cup"],
        has: ["egg"],
        swaps: [
          {
            id: "sour-cream-yogurt",
            use: "{=} sour cream or plain yogurt",
            baking: "no",
            note: "For salads, dressings and dips. Tangier.",
            brings: ["milk"],
            needs: ["sour cream", "yogurt"],
            from: ["colorado", "ndsu"],
          },
        ],
      },
      {
        name: "tahini",
        names: ["tahini"],
        per: ["1 cup"],
        has: ["sesame"],
        swaps: [
          {
            id: "peanut-butter",
            use: "{6 tbsp} peanut butter with {2 tbsp} toasted sesame oil",
            note: "That is half as much as the tahini, on purpose.",
            brings: ["peanuts", "sesame"],
            needs: ["peanut butter", "toasted sesame oil"],
            from: ["atkEveryday"],
          },
        ],
      },
    ],
  },
];
