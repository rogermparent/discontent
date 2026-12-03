/**
 * Which USDA food each nutrition key is (58a, D5): the curated map
 * `editor/scripts/build-nutrition-seed.ts` reads to write
 * `nutritionSeed.json` from FoodData Central's SR Legacy CSV (public
 * domain, April 2018). Nothing reads this at runtime but the seed's build
 * and its tests.
 *
 * **Keys** are the grams keys (`gramsKeyOf`, `gramsBank.ts`): every key of
 * the grams chart (`gramsChart.ts`), plus the most-used ingredient keys of
 * Roger's collection, counted once read-only on 2026-12-02 (only the keys
 * are kept here; no recipe text). A key the map leaves out is "not in the
 * bank" until a person (or the model, ≈ until kept) adds it.
 *
 * **Choices**, where one isn't obvious, carry a note: raw over cooked
 * unless the line names a cooked thing (a recipe weighs what goes in the
 * pot); canned beans "solids and liquids", since a can's printed weight is
 * what a line says; a generic name is the one sold most ("butter" is
 * salted, "milk" is whole, "ground beef" is 80/20). SR Legacy has no
 * tequila, gin or liqueur of its own, so an 80-proof spirit and a sweet
 * liqueur stand in, said in the note.
 *
 * **Mixes** are a few house things USDA has no row for, worked out from
 * rows it has, by weight: simple syrup is sugar and water 1:1 by volume
 * (200 g + 237 g), honey syrup honey and water 1:1 by volume, a 100%
 * starter flour and water 1:1 by weight.
 *
 * Left out on purpose: dashes and drops (bitters), things too vague to be
 * one food ("spice", "chopped fruit", "optional"), and what SR Legacy has
 * nothing close to (gochujang, sumac, dashi, mascarpone, garam masala…).
 */

export interface SeedFood {
  /** FoodData Central's id for the SR Legacy row. */
  fdcId: number;
  keys: readonly string[];
  /** Why this row, when it isn't the obvious one. */
  note?: string;
  /**
   * Per-piece weights USDA's portions lack, the house's estimates, laid
   * over and before USDA's own: a bay leaf, a cinnamon stick, a lime
   * wedge, the zest of one lemon.
   */
  each?: Readonly<Record<string, number>>;
  /** The size a count without one means, when not medium: eggs are large. */
  usual?: string;
}

export interface SeedMix {
  /** What the seed calls it. */
  name: string;
  /** Rows and their share of the weight; the shares add up to 1. */
  mix: readonly (readonly [fdcId: number, share: number])[];
  keys: readonly string[];
  note?: string;
}

export type SeedRow = SeedFood | SeedMix;

const food = (
  fdcId: number,
  keys: readonly string[],
  note?: string,
  each?: Readonly<Record<string, number>>,
  usual?: string,
): SeedFood => ({
  fdcId,
  keys,
  ...(note ? { note } : {}),
  ...(each ? { each } : {}),
  ...(usual ? { usual } : {}),
});

const mix = (
  name: string,
  parts: readonly (readonly [number, number])[],
  keys: readonly string[],
  note?: string,
): SeedMix => ({ name, mix: parts, keys, ...(note ? { note } : {}) });

/* Rows several groups point at. */
const SUGAR = 169655;
const WATER = 174158;
const HONEY = 169640;
const AP_FLOUR = 168894;
const SPIRIT_80 = 174818;
const WHISKEY = 174819;
const SWEET_LIQUEUR = 173168;
const WHOLE_WHEAT = 168893;

export const NUTRITION_SEED_ROWS: readonly SeedRow[] = [
  // --- salt, leaveners, baking ----------------------------------------------
  food(
    173468,
    [
      "salt",
      "kosher salt",
      "table salt",
      "sea salt",
      "fine sea salt",
      "diamond crystal kosher salt",
      "ground salt",
      "ground kosher salt",
      "flaky sea salt",
      "flaky salt",
      "fine salt",
      "cooking salt",
      "coarse salt",
      "coarse kosher salt",
      "celery salt",
    ],
    "celery salt is mostly salt",
  ),
  food(
    172803,
    ["baking powder"],
    "double-acting, sodium aluminum sulfate: the common US kind",
  ),
  food(175040, ["baking soda"]),
  food(175041, ["cream of tartar"]),
  food(
    169698,
    ["cornstarch", "potato starch"],
    "potato starch as cornstarch: both pure starch",
  ),
  food(169599, ["gelatin"]),
  food(
    175043,
    [
      "instant yeast",
      "active dry yeast",
      "active dry",
      "yeast",
      "dried instant yeast",
      "platinum yeast from red star instant yeast",
    ],
    "instant yeast is active dry's near twin per gram",
  ),
  food(
    173471,
    [
      "vanilla extract",
      "vanilla",
      "king arthur vanilla extract",
      "vanilla bean paste",
      "almond extract",
      "maple extract",
    ],
    "other extracts are taken as vanilla's: alcohol and a little sugar",
  ),

  // --- sugars and syrups ----------------------------------------------------
  food(
    SUGAR,
    [
      "granulated sugar",
      "superfine sugar",
      "cane sugar",
      "coarse sugar",
      "sparkling sugar",
      "pearl sugar",
      "coconut sugar",
    ],
    "coarse, sparkling, pearl and coconut sugar as granulated",
  ),
  food(168833, ["brown sugar", "light brown sugar", "dark brown sugar"]),
  food(169656, ["powdered sugar"]),
  food(170674, ["turbinado sugar", "demerara sugar"]),
  food(169658, ["maple sugar"]),
  food(HONEY, ["honey"]),
  food(169661, ["maple syrup"]),
  food(168820, ["molasses"]),
  food(168837, ["light corn syrup", "corn syrup"]),
  food(170277, ["agave nectar", "agave syrup"]),
  food(169660, ["barley malt syrup"]),
  food(168088, ["grenadine"]),
  food(169641, ["jam", "preserve", "raspberry preserve"]),
  mix(
    "Simple syrup (sugar and water, 1:1 by volume)",
    [
      [SUGAR, 0.46],
      [WATER, 0.54],
    ],
    ["simple syrup", "elderflower syrup", "ginger syrup", "cucumber syrup"],
    "a flavored syrup as simple syrup",
  ),
  mix(
    "Honey syrup (honey and water, 1:1 by volume)",
    [
      [HONEY, 0.59],
      [WATER, 0.41],
    ],
    ["honey syrup"],
  ),
  mix(
    "Cinnamon sugar (¼ cup sugar to 1 tbsp cinnamon)",
    [
      [SUGAR, 0.86],
      [171320, 0.14],
    ],
    ["cinnamon sugar"],
  ),

  // --- flours, grains, starches ----------------------------------------------
  food(
    AP_FLOUR,
    ["all purpose flour", "flour", "pastry flour"],
    "enriched, bleached; pastry flour as all-purpose",
  ),
  food(168896, [
    "bread flour",
    "king arthur unbleached bread flour",
    "high gluten flour",
  ]),
  food(169723, ["cake flour"]),
  food(168895, ["self rising flour"]),
  food(
    WHOLE_WHEAT,
    [
      "wheat flour",
      "white wheat flour",
      "king arthur wheat flour",
      "king arthur golden wheat flour",
      "graham flour",
    ],
    "the chart's “wheat flour” is whole wheat; white whole wheat is the same grain",
  ),
  food(168944, ["wheat pastry flour"]),
  food(168933, ["semolina", "semolina flour"]),
  food(169721, ["durum flour"]),
  food(168885, ["rye flour", "pumpernickel flour"]),
  food(168884, ["rye flake"]),
  food(169739, ["barley flour"]),
  food(170284, ["pearl barley"]),
  food(170687, ["buckwheat flour"]),
  food(170688, ["bulgur"]),
  food(168898, ["brown rice flour"]),
  food(169714, ["rice flour", "glutinous rice flour"]),
  food(174288, ["chickpea flour"]),
  food(169741, ["oat flour"]),
  food(168872, ["oat bran"]),
  food(
    173904,
    [
      "rolled oats",
      "old fashioned rolled oats",
      "old fashioned oats",
      "quick oats",
      "quick cooking oats",
      "steel cut oats",
    ],
    "dry oats, rolled or cut alike",
  ),
  food(169702, ["millet"]),
  food(168874, ["quinoa", "quinoa flour"]),
  food(168917, ["cooked quinoa"]),
  food(168446, ["potato flour"]),
  food(
    169717,
    ["minute tapioca", "tapioca starch", "tapioca flour"],
    "SR Legacy's pearl tapioca stands in for the starch",
  ),
  food(169745, ["spelt flour"]),
  food(169747, ["teff flour"]),
  food(168943, ["sorghum flour"]),
  food(174273, ["soy flour"], "full-fat"),
  food(173912, ["rice krispy", "rice cereal"], "puffed rice cereal"),
  food(174974, ["cookie crumb"], "vanilla wafers"),
  food(168892, ["wheat germ"]),
  food(169722, ["wheat bran"]),
  food(168147, ["vital wheat gluten"]),
  food(
    168867,
    ["cornmeal", "yellow cornmeal", "polenta"],
    "dry polenta is coarse cornmeal",
  ),
  food(169694, ["masa harina"]),
  food(168877, ["rice", "long grain rice"], "uncooked"),
  food(168878, ["cooked rice", "steamed rice"]),
  food(168882, ["serving cooked japanese short grain rice"]),
  food(169704, ["cooked brown rice"]),
  food(169736, ["elbow macaroni", "dry macaroni"], "dry pasta"),
  food(170445, ["instant potato", "mashed instant potato"], "dry flakes"),
  food(
    174928,
    [
      "breadcrumb",
      "bread crumb",
      "dried breadcrumb",
      "panko",
      "panko breadcrumb",
      "panko bread crumb",
    ],
    "panko as plain dry crumbs",
  ),
  food(174924, ["bread"], "white sandwich bread"),
  food(175063, ["english muffin"]),
  food(175036, ["corn tortilla"]),
  food(175037, ["flour tortilla"]),
  food(173143, ["tortilla chip"]),
  food(172802, ["wonton wrapper"]),
  food(
    167932,
    ["pie crust", "unbaked pie crust", "unbaked flaky pie crust"],
    "refrigerated, unbaked",
  ),
  food(172790, ["rough puff pastry"]),
  food(174957, ["graham cracker crumb", "crushed graham cracker"]),
  food(171646, ["granola"]),
  food(167959, ["popped popcorn"]),
  mix(
    "Sourdough starter (flour and water, 1:1 by weight)",
    [
      [AP_FLOUR, 0.5],
      [WATER, 0.5],
    ],
    ["sourdough starter", "sourdough discard"],
    "a 100% starter",
  ),

  // --- fats and oils ---------------------------------------------------------
  food(173430, ["unsalted butter"]),
  food(
    173410,
    ["butter", "salted butter", "grassfed salted butter"],
    "“butter” is salted, as US butter is sold unless it says",
  ),
  food(171314, ["ghee"]),
  food(171413, ["olive oil", "extra virgin olive oil"]),
  food(
    172336,
    [
      "canola oil",
      "canola",
      "neutral oil",
      "oil",
      "cooking oil",
      "high smoke point oil",
    ],
    "a neutral oil is canola's 884 kcal like any other",
  ),
  food(171411, ["vegetable oil"], "soybean, the usual “vegetable oil”"),
  food(171016, ["sesame oil", "toasted sesame oil"]),
  food(173573, ["avocado oil"]),
  food(171412, ["coconut oil"]),
  food(171401, ["lard"]),
  food(171011, ["vegetable shortening", "shortening"]),

  // --- dairy and eggs ---------------------------------------------------------
  food(
    171287,
    ["egg", "egg wash"],
    "whole, raw; sizes from USDA's portions, and a count without one is large, as US recipes mean",
    undefined,
    "large",
  ),
  food(172184, ["egg yolk"], undefined, undefined, "large"),
  food(172183, ["egg white"], undefined, undefined, "large"),
  food(
    172204,
    ["dried egg white", "meringue powder"],
    "meringue powder as dried egg white",
  ),
  food(173424, ["hard boiled egg"]),
  food(171265, ["milk", "whole milk", "milk preferred"], "“milk” is whole"),
  food(170877, [
    "nonfat dry milk",
    "dried milk",
    "king arthur baker special dry milk",
  ]),
  food(170874, ["buttermilk"], "cultured, lowfat: what is sold as buttermilk"),
  food(171274, ["buttermilk powder"]),
  food(
    170859,
    ["heavy cream", "whipping cream", "cream", "creme fraiche"],
    "crème fraîche and plain “cream” as heavy cream",
  ),
  food(170857, ["light cream"]),
  food(171255, ["half and half"]),
  food(170860, ["whipped cream"], "pressurized topping"),
  food(171257, ["sour cream"]),
  food(173418, ["cream cheese"]),
  food(171304, ["greek yogurt"], "plain, whole milk"),
  food(171284, ["yogurt"], "plain, whole milk"),
  food(171276, ["evaporated milk"]),
  food(171275, ["sweetened condensed milk", "canned sweetened condensed milk"]),
  food(171258, ["eggnog"]),
  food(174832, ["unsweetened almond milk"]),
  food(171247, ["grated parmesan cheese", "parmesan cheese", "grated cheese"]),
  food(173414, ["cheddar cheese", "grated cheddar cheese"]),
  food(170845, ["mozzarella cheese", "grated mozzarella cheese"]),
  food(170844, ["monterey jack cheese", "grated monterey jack cheese"]),
  food(171251, ["swiss cheese", "grated swiss cheese"]),
  food(173420, ["feta cheese"]),
  food(170851, ["ricotta cheese"]),
  food(172179, ["cottage cheese"]),
  food(172175, ["blue cheese"]),
  food(172177, ["brie cheese"]),
  food(170898, ["cotija cheese"]),
  food(172223, ["queso fresco"]),
  food(171290, ["american cheese"]),

  // --- meat and fish ------------------------------------------------------------
  food(
    174036,
    ["ground beef", "ground beef chuck"],
    "80% lean, raw: the most-sold blend",
  ),
  food(
    169491,
    ["chuck roast", "beef chuck roast"],
    "arm pot roast, lean and fat, raw",
  ),
  food(167902, ["ground pork"]),
  food(167843, ["pork shoulder", "pork shoulder roast"], "lean and fat, raw"),
  food(
    167849,
    ["pork butt", "pork butt roast with bone"],
    "Boston butt, lean and fat, raw; a bone-in weight counts the bone",
  ),
  food(168277, ["bacon", "chopped bacon"], "raw, as it goes in"),
  food(167869, ["canadian bacon"]),
  food(173864, ["ham", "chopped ham"]),
  food(168287, ["salt pork"]),
  food(171631, ["italian sausage"]),
  food(
    171077,
    ["chicken breast", "chicken breast half"],
    "boneless, skinless, raw: what most recipes buy; one breast is a half, ~174 g",
    { breast: 174 },
  ),
  food(
    173627,
    ["chicken thigh", "chicken thigh fillet"],
    "meat only, raw: boneless, skinless",
  ),
  food(171052, ["chicken"], "meat only, raw"),
  food(171116, ["ground chicken"], "raw"),
  food(171054, ["grated cooked chicken"], "roasted, meat only"),
  food(175179, ["shrimp", "deveined shrimp"]),

  // --- vegetables -----------------------------------------------------------------
  food(170000, [
    "onion",
    "chopped onion",
    "sliced onion",
    "minced onion",
    "grated onion",
    "red onion",
    "chopped red onion",
    "sliced red onion",
    "minced red onion",
    "white onion",
    "chopped white onion",
  ]),
  food(
    170005,
    ["green onion", "chopped green onion", "sliced green onion"],
    "scallions, tops and bulb",
  ),
  food(169994, ["chive", "chopped chive", "minced chive"]),
  food(
    170499,
    ["shallot", "chopped shallot", "minced shallot", "sliced shallot"],
    "a medium shallot is ~40 g",
    { medium: 40 },
  ),
  food(169246, ["leek", "chopped leek"]),
  food(
    169230,
    [
      "garlic",
      "minced garlic",
      "minced garlic clove",
      "garlic clove",
      "chopped garlic",
      "chopped garlic clove",
      "grated garlic",
      "grated garlic clove",
      "grated minced garlic",
      "sliced garlic",
      "crushed garlic",
    ],
    undefined,
    { head: 45 },
  ),
  food(
    169231,
    [
      "ginger",
      "grated ginger",
      "minced ginger",
      "sliced ginger",
      "chopped ginger",
      "grated minced ginger",
    ],
    "fresh root",
  ),
  food(170393, ["carrot", "chopped carrot", "grated carrot", "sliced carrot"]),
  food(
    169988,
    [
      "celery",
      "chopped celery",
      "sliced celery",
      "chopped celery rib",
      "chopped celery stalk",
    ],
    undefined,
    { rib: 40 },
  ),
  food(
    170026,
    [
      "potato",
      "yukon gold potato",
      "sliced yukon gold potato",
      "chopped yukon gold potato",
      "kennebec potato",
    ],
    "flesh and skin, raw",
  ),
  food(170027, ["russet potato"]),
  food(168555, ["mashed potato"], "home-prepared, whole milk and butter"),
  food(168482, ["sweet potato"]),
  food(168483, ["mashed sweet potato", "sweet potato puree"], "baked flesh"),
  food(169295, ["butternut squash"], "a medium squash is ~1 kg", {
    medium: 1000,
  }),
  food(169298, ["spaghetti squash"], "a medium squash is ~1.3 kg", {
    medium: 1300,
  }),
  food(168450, ["pumpkin puree"], "canned, without salt"),
  food(
    170457,
    [
      "tomato",
      "chopped tomato",
      "cherry tomato",
      "grape tomato",
      "roma tomato",
      "chopped roma tomato",
    ],
    "red, ripe, raw",
  ),
  food(
    170051,
    [
      "canned tomato",
      "chopped canned tomato",
      "chopped canned petite tomato",
      "chopped petite tomato",
      "canned fire roasted tomato",
    ],
    "diced or whole, in juice; fire-roasted as plain",
  ),
  food(170501, [
    "crushed canned tomato",
    "crushed tomato",
    "crushed canned fire roasted tomato",
  ]),
  food(170459, ["tomato paste"]),
  food(170054, ["tomato sauce", "canned tomato sauce"]),
  food(168567, ["sundried tomato"]),
  food(168566, ["tomatillo"]),
  food(
    170108,
    [
      "red bell pepper",
      "chopped red bell pepper",
      "sliced red bell pepper",
      "bell pepper",
      "chopped bell pepper",
    ],
    "a bell pepper is taken as red",
  ),
  food(
    170427,
    [
      "green bell pepper",
      "chopped green bell pepper",
      "chopped green pepper",
      "poblano pepper",
    ],
    "poblano as green bell: both ~20 kcal",
  ),
  food(168576, ["jalapeno pepper", "chopped jalapeno", "minced jalapeno"]),
  food(168577, ["chopped canned green chile"]),
  food(168409, ["cucumber", "chopped cucumber", "chopped english cucumber"]),
  food(168558, ["chopped dill pickle"]),
  food(169975, ["green cabbage", "grated cabbage", "sliced cabbage"]),
  food(168421, ["chopped kale"]),
  food(168462, ["spinach", "baby spinach", "baby spinach leaf"]),
  food(169387, ["arugula"]),
  food(170379, ["broccoli", "broccoli floret", "chopped broccoli"]),
  food(169986, ["cauliflower"]),
  food(169961, ["green bean"]),
  food(169145, ["beet"]),
  food(169276, ["sliced radish"]),
  food(169251, ["mushroom", "sliced mushroom"], "white button"),
  food(169242, ["shiitake mushroom"]),
  food(169957, ["bean sprout"], "mung bean sprouts"),
  food(169998, ["corn", "corn kernel"], "sweet, yellow, raw kernels"),
  food(168398, ["frozen corn"]),
  food(169214, ["canned corn"], "drained"),
  food(170016, ["frozen pea", "frozen green pea"]),
  food(171705, ["avocado", "chopped avocado", "sliced avocado"]),
  food(
    169094,
    ["olive", "sliced olive", "kalamata olive"],
    "ripe, canned; kalamata as ripe olives",
  ),
  food(169096, ["green olive"]),
  food(172238, ["caper"]),

  // --- fresh herbs ------------------------------------------------------------------
  food(169997, [
    "cilantro",
    "chopped cilantro",
    "minced cilantro",
    "cilantro leaf",
    "chopped cilantro leaf",
  ]),
  food(170416, ["parsley", "chopped parsley", "minced parsley"]),
  food(172233, ["dill", "chopped dill"]),
  food(172232, ["basil", "basil leaf", "chopped basil"]),
  food(173473, ["rosemary", "chopped rosemary"]),
  food(173470, ["thyme", "thyme leaf"], "fresh"),
  food(173475, ["mint leaf", "chopped mint", "chopped mint leaf"], "spearmint"),

  // --- spices and dried herbs ----------------------------------------------------------
  food(
    171320,
    ["ground cinnamon", "cinnamon", "cinnamon stick"],
    "a stick weighs ~2.6 g",
    {
      stick: 2.6,
    },
  ),
  food(170931, [
    "ground black pepper",
    "black pepper",
    "cracked black pepper",
    "cracked pepper",
    "peppercorn",
    "black peppercorn",
  ]),
  food(170933, ["white pepper"]),
  food(
    170932,
    [
      "cayenne pepper",
      "crushed red pepper flake",
      "red pepper flake",
      "chili flake",
      "chile flake",
    ],
    "red pepper flakes as cayenne",
  ),
  food(171325, ["garlic powder"]),
  food(171327, ["onion powder"]),
  food(170923, ["ground cumin", "cumin", "cumin seed"]),
  food(171326, ["ground nutmeg", "nutmeg", "grated nutmeg"]),
  food(170926, ["ground ginger"]),
  food(
    171321,
    ["ground clove", "clove"],
    "a whole clove is ground clove's weight",
  ),
  food(171315, ["ground allspice", "allspice", "allspice berry"]),
  food(170919, ["ground cardamom"]),
  food(171328, ["dried oregano", "oregano", "mexican oregano"], "dried"),
  food(171329, ["paprika", "smoked paprika"]),
  food(171319, ["chili powder", "chile powder"]),
  food(170924, ["curry powder"]),
  food(170938, ["dried thyme", "dried thyme leaf"]),
  food(171317, ["dried basil"]),
  food(170930, ["dried parsley", "chopped dried parsley"]),
  food(171322, ["dried dill"]),
  food(170917, ["bay leaf", "dried bay leaf"], "a dried leaf weighs ~0.2 g", {
    leaf: 0.2,
  }),
  food(170922, ["ground coriander", "coriander", "coriander seed"], "seed"),
  food(170929, ["ground mustard", "dry mustard", "dry mustard powder"]),
  food(170920, ["celery seed"]),
  food(170918, ["caraway seed"]),
  food(171316, ["star anise"], "anise seed stands in"),
  food(171332, ["pumpkin pie spice"]),
  food(171331, ["poultry seasoning"]),
  mix(
    "Italian seasoning (oregano, basil, thyme and rosemary, equal parts)",
    [
      [171328, 0.25],
      [171317, 0.25],
      [170938, 0.25],
      [171333, 0.25],
    ],
    ["italian seasoning"],
  ),
  food(
    171893,
    ["espresso powder", "instant espresso powder"],
    "instant coffee powder",
  ),

  // --- condiments and sauces ----------------------------------------------------------
  food(171009, ["mayonnaise"], "regular"),
  food(168556, ["ketchup"]),
  food(
    172234,
    ["dijon mustard", "yellow mustard", "mustard", "grainy mustard"],
    "SR Legacy's prepared mustard stands in for Dijon",
  ),
  food(174277, ["soy sauce", "light soy sauce", "dark soy sauce"], "shoyu"),
  food(171610, ["worcestershire sauce"]),
  food(174531, ["fish sauce"]),
  food(174529, ["oyster sauce"]),
  food(172886, ["hoisin sauce"]),
  food(174527, ["hot sauce"]),
  food(171186, ["sriracha"]),
  food(174524, ["salsa"]),
  food(171824, ["salsa verde"]),
  food(173472, ["prepared horseradish"]),
  food(172880, ["pizza sauce"]),
  food(171579, ["pesto", "basil pesto"]),
  food(172442, ["white miso"]),
  food(170189, ["tahini"], "from roasted kernels, the usual jar"),
  food(174266, ["peanut butter", "creamy peanut butter"], "smooth, salted"),
  food(172470, ["creamy unsweetened peanut butter"], "smooth, without salt"),
  food(168588, ["almond butter"]),
  food(168000, ["hazelnut spread", "nutella"]),
  food(173469, ["apple cider vinegar", "cider vinegar"]),
  food(
    172237,
    ["white vinegar", "rice vinegar", "seasoned rice vinegar"],
    "rice vinegar as distilled; seasoned rice vinegar's sugar is left out",
  ),
  food(
    172240,
    ["red wine vinegar", "white wine vinegar", "champagne vinegar"],
    "wine vinegars as red wine vinegar",
  ),
  food(172241, ["balsamic vinegar"]),
  food(
    167974,
    ["salted caramel", "salted caramel sauce", "caramel bit"],
    "caramels stand in for sauce and bits",
  ),

  // --- broths --------------------------------------------------------------------------
  food(174536, ["chicken broth", "canned chicken broth"], "ready-to-serve"),
  food(172884, ["stock"], "chicken stock, home-prepared"),
  food(171538, ["beef broth"], "ready-to-serve"),
  food(172883, ["beef stock"]),
  food(171180, ["vegetable broth"], "SR Legacy's only one is Swanson's"),

  // --- beans and legumes -----------------------------------------------------------------
  food(
    175188,
    ["canned black bean", "canned no salt added black bean", "black bean"],
    "canned, solids and liquids; an unqualified “black beans” is canned more often than dry",
  ),
  food(173741, ["canned kidney bean", "canned red kidney bean"]),
  food(175201, ["canned pinto bean"]),
  food(175206, ["canned chickpea"]),
  food(173757, ["cooked chickpea"]),
  food(175204, ["canned white bean", "canned cannellini bean"]),
  food(174254, ["canned butter bean"], "large lima beans"),
  food(173760, ["canned black eyed pea"]),
  food(172428, ["dried split pea"]),
  food(173734, ["dry black bean"], "dry"),
  food(175199, ["dry pinto bean"], "dry"),
  food(173745, ["dried navy bean"], "dry"),

  // --- fruit -------------------------------------------------------------------------------
  food(167747, ["lemon juice"]),
  food(168156, ["lime juice", "key lime juice"]),
  food(169098, ["orange juice"]),
  food(173039, ["grapefruit juice"]),
  food(169947, ["pineapple juice"]),
  food(168117, ["cranberry juice", "unsweetened cranberry juice"]),
  food(171903, ["cranberry juice cocktail"]),
  food(167787, ["pomegranate juice"]),
  food(173933, ["apple cider", "sparkling apple cider"], "apple juice"),
  food(170458, ["tomato juice"]),
  food(
    167746,
    ["lemon", "lemon wedge", "sliced lemon"],
    "the fruit without peel",
  ),
  food(167749, ["lemon zest"], "lemon peel; one lemon's zest is ~1 tbsp, 6 g", {
    lemon: 6,
  }),
  food(
    168155,
    ["lime", "lime wedge", "sliced lime"],
    "a wedge is ~1/8 lime, 8 g",
    {
      wedge: 8,
    },
  ),
  food(169097, ["orange", "sliced orange"]),
  food(
    169103,
    ["orange zest"],
    "orange peel; one orange's zest is ~2 tbsp, 12 g",
    {
      orange: 12,
    },
  ),
  food(
    171688,
    ["apple", "red apple", "chopped apple", "grated apple"],
    "with skin",
  ),
  food(171689, ["sliced apple"], "peeled, as the chart's row is"),
  food(171695, ["applesauce", "unsweetened applesauce"]),
  food(173944, ["banana", "mashed banana"]),
  food(169118, ["pear", "chopped pear"]),
  food(169928, ["peach", "chopped peach"]),
  food(169124, ["pineapple", "chopped pineapple"]),
  food(169126, ["crushed pineapple"], "canned in juice"),
  food(167762, ["strawberry", "sliced strawberry", "chopped strawberry"]),
  food(171711, ["blueberry"]),
  food(
    173950,
    ["frozen blueberry", "frozen berry", "frozen mixed berry"],
    "frozen berries as blueberries",
  ),
  food(167755, ["raspberry"]),
  food(173946, ["blackberry"]),
  food(171722, ["cranberry", "frozen cranberry"]),
  food(167766, ["candied cherry"], "maraschino cherries, drained"),
  food(
    173934,
    ["boiled cider"],
    "apple juice concentrate: boiled cider is reduced further, so this reads low",
  ),
  food(171723, ["dried cranberry"]),
  food(168165, ["raisin"]),
  food(168164, ["golden raisin"]),
  food(171724, ["currant"], "dried zante currants, as baking uses them"),
  food(171726, ["date", "chopped date"]),
  food(173941, ["dried apricot", "chopped dried apricot"]),
  food(174665, ["dried fig", "chopped dried fig"]),
  food(171708, ["dried cherry"]),
  food(171718, ["frozen cherry"]),
  food(168158, ["dried blueberry"]),
  food(169108, ["passion fruit puree"], "the fruit"),

  // --- nuts, seeds, chocolate, coconut ---------------------------------------------------
  food(170567, ["almond", "sliced almond", "slivered almond", "almond meal"]),
  food(170568, ["almond flour"], "blanched almonds, ground"),
  food(170160, ["almond paste", "marzipan"]),
  food(170182, [
    "pecan",
    "chopped pecan",
    "pecan half",
    "shelled pecan",
    "chopped toasted pecan",
    "pecan meal",
  ]),
  food(170187, ["walnut", "chopped walnut", "walnut half"]),
  food(170581, ["hazelnut", "hazelnut flour"]),
  food(170162, ["cashew", "chopped cashew"]),
  food(173806, ["peanut"], "dry-roasted, unsalted"),
  food(170184, ["pistachio", "shelled pistachio"]),
  food(170591, ["pine nut"]),
  food(170178, ["macadamia nut"]),
  food(170150, ["sesame seed", "toasted sesame seed"]),
  food(170554, ["chia seed"]),
  food(169414, ["flaxseed", "ground flaxseed", "flax meal"]),
  food(171330, ["poppy seed"]),
  food(170562, ["sunflower seed"]),
  food(170556, ["pumpkin seed", "pepita"]),
  food(
    167976,
    [
      "semisweet chocolate chip",
      "semi sweet chocolate chip",
      "chocolate chip",
      "mini chocolate chip",
      "chocolate chunk",
      "chopped semi sweet chocolate",
      "chopped semi sweet",
      "semi sweet chocolate",
      "chopped chocolate",
      "chocolate",
    ],
    "semisweet unless the line says otherwise",
  ),
  food(167568, ["cacao nib"], "unsweetened chocolate: nibs ground"),
  food(167571, ["white chocolate chip", "chopped white chocolate"]),
  food(169593, ["cocoa powder", "cocoa"]),
  food(169594, [
    "dutch process cocoa powder",
    "unsweetened process cocoa powder",
  ]),
  food(168586, ["sweetened coconut", "grated sweetened coconut"]),
  food(170170, [
    "unsweetened coconut",
    "grated unsweetened coconut",
    "grated coconut",
    "toasted coconut",
  ]),
  food(170173, ["coconut milk", "canned coconut milk"]),
  food(170580, ["coconut cream"]),
  food(170171, ["cream of coconut"]),
  food(169671, ["toffee bit"]),
  food(167995, ["mini marshmallow"]),
  food(169664, ["marshmallow fluff"]),
  food(173220, ["malted milk powder"]),

  // --- the heaviest gaps of the first coverage run (2026-12-02): mains ------
  food(172390, ["chicken wing"], "meat and skin, raw"),
  food(171098, ["turkey breast"], "meat only, raw"),
  food(171480, ["turkey"], "whole, meat only, raw"),
  food(169529, ["beef top round steak"], "lean and fat, raw"),
  food(172850, ["ground turkey", "lean ground turkey"], "93% lean, raw"),
  food(171481, ["cooked turkey"], "roasted, meat only"),
  food(169498, ["beef prime rib"], "rib roast, lean and fat, raw"),
  food(169439, ["short rib"], "lean and fat, raw"),
  food(168664, ["beef brisket"], "whole, lean and fat, raw"),
  food(170199, ["corned beef", "corned beef brisket"], "raw"),
  food(170810, ["beef stew meat", "stewing beef"], "chuck for stew, raw"),
  food(169563, ["flank steak"], "raw"),
  food(
    169545,
    ["beef tenderloin", "center cut beef tenderloin"],
    "steak, lean and fat, raw",
  ),
  food(168701, ["eye of round for beef"], "roast, lean and fat, raw"),
  food(167812, ["pork belly"], "raw"),
  food(167853, ["pork spare rib"], "lean and fat, raw"),
  food(168249, ["pork tenderloin"], "raw"),
  food(174370, ["ground lamb"], "raw"),
  food(171955, ["cod", "atlantic cod"], "raw"),
  food(171964, ["haddock", "skinned haddock", "icelandic haddock"], "raw"),
  food(
    175167,
    ["salmon", "salmon fillet"],
    "Atlantic, farmed, raw: what most stores sell",
  ),
  food(172475, ["tofu", "firm tofu", "extra firm tofu"], "firm, raw"),
  food(172449, ["silken tofu"], "soft"),

  // --- …and sides and the pantry ---------------------------------------------
  food(168442, ["frozen tater tot"], "frozen fried potatoes, unprepared"),
  food(169701, ["canned white hominy"]),
  food(169143, ["canned green bean"], "drained"),
  food(169215, ["canned cream style corn"]),
  food(175192, ["canned great northern bean"]),
  food(
    168434,
    [
      "cremini mushroom",
      "chopped cremini mushroom",
      "sliced baby bella mushroom",
      "assorted mushroom",
    ],
    "cremini; mixed mushrooms as cremini",
  ),
  food(170392, ["kimchi"]),
  food(170383, ["brussel sprout"]),
  food(169291, [
    "zucchini",
    "chopped zucchini",
    "grated zucchini",
    "sliced zucchini",
  ]),
  food(169289, ["patty pan squash"]),
  food(169247, ["romaine lettuce"]),
  food(169248, ["iceberg lettuce"]),
  food(168429, ["butter lettuce"]),
  food(169699, ["couscous"], "dry"),
  food(169940, ["pear juice"], "pear nectar"),
  food(167763, ["tamarind"]),
  food(170846, ["aged mozzarella cheese"], "low moisture"),

  // --- drinks ------------------------------------------------------------------------------
  food(WATER, ["water", "ice water", "ice"]),
  food(174842, ["soda water"], "club soda"),
  food(171869, ["tonic water"]),
  food(174846, ["ginger ale", "ginger beer"], "ginger beer as ginger ale"),
  food(174852, ["cola"]),
  food(171890, ["coffee"], "brewed"),
  food(171891, ["espresso"]),
  food(
    SPIRIT_80,
    ["vodka", "gin", "blanco tequila", "reposado tequila", "tequila", "pisco"],
    "SR Legacy has vodka alone; any 80-proof spirit is ~231 kcal a 100 g",
  ),
  food(174817, ["dark rum", "white rum", "aged rum"]),
  food(
    WHISKEY,
    [
      "bourbon",
      "bourbon whiskey",
      "rye whiskey",
      "whiskey",
      "irish whiskey",
      "blended scotch whisky",
      "cognac",
    ],
    "86 proof; cognac as whiskey",
  ),
  food(
    SWEET_LIQUEUR,
    ["orange liqueur", "elderflower liqueur", "maraschino liqueur", "amaretto"],
    "SR Legacy's crème de menthe stands in for a sweet liqueur",
  ),
  food(173665, ["coffee liqueur"]),
  food(173176, ["sweet vermouth"], "sweet dessert wine"),
  food(
    175112,
    ["dry vermouth", "extra dry vermouth", "dry white vermouth"],
    "dry dessert wine",
  ),
  food(
    174837,
    [
      "white wine",
      "dried white wine",
      "sparkling wine",
      "prosecco",
      "champagne",
    ],
    "“dry white wine” keys as dried; sparkling as white table wine",
  ),
  food(173190, ["red wine", "dried red wine"]),
  food(168746, ["beer"]),
  food(167723, ["sake"]),

  // --- 59a: the other kinds a plain name may mean (`nutritionPlainNames.ts`) --
  // Each is a choice in Settings › Conversions › Nutrition, and the row a
  // line naming it counts by. Keys only where a typed line reaches one;
  // "2% milk" and "85/15 ground beef" key as the plain name, and their
  // words pick the row (`namedOption`).
  food(171267, ["reduced fat milk"], "2% milkfat"),
  food(170872, ["low fat milk", "lowfat milk"], "1% milkfat"),
  food(171269, ["skim milk", "nonfat milk", "fat free milk"]),
  food(171796, [], "85% lean, raw"),
  food(174030, [], "90% lean, raw"),
  food(173110, [], "93% lean, raw"),
  food(
    169383,
    ["yellow bell pepper", "orange bell pepper"],
    "an orange bell pepper as yellow: SR Legacy has no orange row",
  ),
  food(
    170272,
    ["bittersweet chocolate", "bittersweet chocolate chip"],
    "dark, 60–69% cacao: what bittersweet is sold as",
  ),
  food(170273, ["dark chocolate", "dark chocolate chip"], "dark, 70–85% cacao"),
  food(167587, ["milk chocolate", "milk chocolate chip"]),
  food(171474, [], "breast, meat and skin, raw"),
  food(172385, [], "thigh, meat and skin, raw"),
  food(170886, ["low fat yogurt"], "plain"),
  food(170887, ["nonfat yogurt"], "plain, skim milk"),
  food(170903, ["low fat greek yogurt"], "plain"),
  food(170894, ["nonfat greek yogurt"], "plain"),
  food(173443, ["light sour cream"]),
  food(173444, ["fat free sour cream"]),
  food(169079, ["low fat cream cheese", "light cream cheese"]),
  food(172207, ["fat free cream cheese"]),
  food(174493, [], "85% lean, raw"),
  food(172847, [], "fat free, raw"),
];

/** Every key the seed answers, to its USDA row or mix (`NUTRITION_SEED_ROWS`). */
export function seedKeyMap(
  rows: readonly SeedRow[] = NUTRITION_SEED_ROWS,
): Map<string, SeedRow> {
  const out = new Map<string, SeedRow>();
  for (const row of rows) {
    for (const key of row.keys) {
      if (out.has(key)) throw new Error(`nutrition seed key twice: ${key}`);
      out.set(key, row);
    }
  }
  return out;
}

/** Keys the counted list held that are not one food: never mapped. */
export const NUTRITION_SEED_SKIPPED: readonly string[] = [
  "optional",
  "chopped optional",
  "spice",
  "spice powder",
  "chopped fruit",
  "piping bag",
  "egg egg yolk",
  "inch thick apple slice",
];
