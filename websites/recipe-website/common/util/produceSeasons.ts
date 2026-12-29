import type { Requirement } from "./ingredientNames";

/**
 * What is in season, by month and by region, for `/in-season`
 * (docs/in-season.md).
 *
 * Every row was read off its region's own published chart, opened on 25
 * December 2026 and named in `source`. Nothing here is from memory: a row the
 * chart doesn't have is left out. What was read and how is in the doc.
 *
 * Pure, and safe in the browser.
 */

/** One fruit or vegetable, and how a recipe names it. */
interface ProduceEntry {
  /** As the page heads it: "Winter squash". */
  name: string;
  /** A line's parsed name (`ingredientNames.ts`: folded, singular), whole. */
  line: RegExp;
  /** The recipe's own name, folded. */
  title: RegExp;
  /** What "More with …" searches for. */
  search: string;
  /**
   * Counts only when the recipe is named for it: an onion or a squeeze of
   * lemon is in half the book, and French onion soup and lemon bars aren't.
   */
  named?: true;
  /** Usually bought in a can, and still the season's cooking. */
  canned?: true;
}

/** A line's last word or two, with what a cook does to it read past. */
const PART =
  "(?: (?:kernel|floret|leaf|heart|half|wedge|cube|chunk|slice|ear|head|bulb|root|stalk|spear|tip|seed|aril|ribbon|matchstick))?";
/** A variety, a color or a size in front is still the thing. */
const line = (words: string) => new RegExp(`^(?:.* )?(?:${words})${PART}$`);
const title = (words: string) => new RegExp(`\\b(?:${words})\\b`);

const CITRUS =
  "(?:juice|zest|peel|slice|wedge|wheel|twist|curd|segment|supreme)";
const citrus = (words: string) =>
  new RegExp(`^(?:.* )?(?:${words})(?: ${CITRUS})?$`);

export const PRODUCE = {
  apples: {
    name: "Apples",
    line: line("apple"),
    title: title("apples?"),
    search: "apple",
  },
  apricots: {
    name: "Apricots",
    line: line("apricot"),
    title: title("apricots?"),
    search: "apricot",
  },
  artichokes: {
    name: "Artichokes",
    line: line("artichoke"),
    title: title("artichokes?"),
    search: "artichoke",
  },
  arugula: {
    name: "Arugula",
    line: line("arugula"),
    title: title("arugula|rocket"),
    search: "arugula",
  },
  asparagus: {
    name: "Asparagus",
    line: line("asparagus"),
    title: title("asparagus"),
    search: "asparagus",
  },
  avocados: {
    name: "Avocados",
    line: line("avocado"),
    title: title("avocados?|guacamole"),
    search: "avocado",
  },
  bananas: {
    name: "Bananas",
    line: line("banana"),
    title: title("bananas?"),
    search: "banana",
    named: true,
  },
  beets: {
    name: "Beets",
    line: line("beet|beetroot"),
    title: title("beets?|beetroot|borscht"),
    search: "beet",
  },
  blackberries: {
    name: "Blackberries",
    line: line("blackberry"),
    title: title("blackberr(?:y|ies)"),
    search: "blackberries",
  },
  blueberries: {
    name: "Blueberries",
    line: line("blueberry"),
    title: title("blueberr(?:y|ies)"),
    search: "blueberries",
  },
  "bok-choy": {
    name: "Bok choy",
    line: line("bok choy|pak choi|bok choi"),
    title: title("bok cho[yi]|pak choi"),
    search: "bok choy",
  },
  broccoli: {
    name: "Broccoli",
    line: line("broccoli|broccolini"),
    title: title("broccoli|broccolini"),
    search: "broccoli",
  },
  "broccoli-rabe": {
    name: "Broccoli rabe",
    line: line("broccoli rabe|rapini"),
    title: title("broccoli rabe|rapini"),
    search: "broccoli rabe",
  },
  "brussels-sprouts": {
    name: "Brussels sprouts",
    line: line("brussels? sprout"),
    title: title("brussels? sprouts?"),
    search: "brussels sprouts",
  },
  cabbage: {
    name: "Cabbage",
    line: line("cabbage"),
    title: title("cabbage|slaw|coleslaw"),
    search: "cabbage",
  },
  cantaloupe: {
    name: "Cantaloupe",
    line: line("cantaloupe|muskmelon"),
    title: title("cantaloupe|melon"),
    search: "cantaloupe",
  },
  carrots: {
    name: "Carrots",
    line: line("carrot"),
    title: title("carrots?"),
    search: "carrot",
    named: true,
  },
  cauliflower: {
    name: "Cauliflower",
    line: line("cauliflower"),
    title: title("cauliflower"),
    search: "cauliflower",
  },
  celeriac: {
    name: "Celery root",
    line: /^(?:.* )?(?:celeriac|celery root)$/,
    title: title("celeriac|celery root"),
    search: "celery root",
  },
  celery: {
    name: "Celery",
    line: line("celery"),
    title: title("celery"),
    search: "celery",
    named: true,
  },
  chard: {
    name: "Swiss chard",
    line: line("chard"),
    title: title("chard"),
    search: "chard",
  },
  cherries: {
    name: "Cherries",
    line: /^(?:(?:sweet|sour|tart|bing|rainier|red|black|morello) )*cherry$/,
    title: title("cherry|cherries"),
    search: "cherries",
  },
  collards: {
    name: "Collard greens",
    line: line("collard(?: greens?)?"),
    title: title("collards?"),
    search: "collard",
  },
  corn: {
    name: "Sweet corn",
    line: /^(?:(?:sweet|yellow|white|grilled) )*corn(?: (?:kernel|ear|cob|on the cob))?$/,
    title: title("corn"),
    search: "corn",
  },
  cranberries: {
    name: "Cranberries",
    line: line("cranberry"),
    title: title("cranberr(?:y|ies)"),
    search: "cranberries",
  },
  cucumbers: {
    name: "Cucumbers",
    line: line("cucumber"),
    title: title("cucumbers?|tzatziki"),
    search: "cucumber",
  },
  eggplant: {
    name: "Eggplant",
    line: line("eggplant"),
    title: title("eggplants?|aubergines?|baba ghanoush|ratatouille"),
    search: "eggplant",
  },
  fennel: {
    name: "Fennel",
    /* The bulb; a teaspoon of fennel is the seed. */
    line: /^(?:(?:bulb|baby) )*fennel(?: (?:bulb|frond))?$/,
    title: title("fennel"),
    search: "fennel",
  },
  figs: {
    name: "Figs",
    line: line("fig"),
    title: title("figs?"),
    search: "fig",
  },
  garlic: {
    name: "Garlic",
    line: line("garlic(?: clove)?"),
    title: title("garlic"),
    search: "garlic",
    named: true,
  },
  ginger: {
    name: "Ginger",
    line: line("ginger"),
    /* Gingerbread and gingersnaps are the jar. */
    title: title("ginger(?! ?(?:ale|beer|snaps?|bread|cookies?|molasses))"),
    search: "ginger",
    named: true,
  },
  grapefruit: {
    name: "Grapefruit",
    line: citrus("grapefruit"),
    title: title("grapefruits?|palomas?"),
    search: "grapefruit",
    named: true,
  },
  grapes: {
    name: "Grapes",
    line: line("grape"),
    title: title("grapes?(?! tomato)"),
    search: "grapes",
  },
  "green-beans": {
    name: "Green beans",
    line: line("(?:green|string|runner|wax|snap|romano) bean|haricots? verts?"),
    title: title("green beans?|string beans?|haricots? verts?"),
    search: "green beans",
  },
  honeydew: {
    name: "Honeydew",
    line: line("honeydew(?: melon)?"),
    title: title("honeydew|melon"),
    search: "honeydew",
  },
  kale: {
    name: "Kale",
    line: line("kale"),
    title: title("kale"),
    search: "kale",
  },
  kiwis: {
    name: "Kiwis",
    line: line("kiwis?(?: ?fruit)?"),
    title: title("kiwis?"),
    search: "kiwi",
  },
  kohlrabi: {
    name: "Kohlrabi",
    line: line("kohlrabi"),
    title: title("kohlrabi"),
    search: "kohlrabi",
  },
  leeks: {
    name: "Leeks",
    line: line("leek"),
    title: title("leeks?"),
    search: "leek",
  },
  lemons: {
    name: "Lemons",
    line: citrus("lemon"),
    title: title("lemons?|lemonade"),
    search: "lemon",
    named: true,
  },
  lettuce: {
    name: "Lettuce and salad greens",
    line: line(
      "lettuce|romaine|(?:mixed|salad|baby|spring) greens?|spring mix|mesclun|little gem",
    ),
    /* Not the leaf on a burger. */
    title: title("salads?|lettuce|caesar|wedge|romaine"),
    search: "lettuce",
    named: true,
  },
  "lima-beans": {
    name: "Lima beans",
    line: line("lima bean|butter bean|butterbean"),
    title: title("lima beans?|butter ?beans?|succotash"),
    search: "lima beans",
  },
  limes: {
    name: "Limes",
    line: citrus("lime"),
    title: title("limes?|margaritas?|daiquiris?"),
    search: "lime",
    named: true,
  },
  mangos: {
    name: "Mangos",
    line: line("mango"),
    title: title("mango(?:e?s)?"),
    search: "mango",
  },
  mushrooms: {
    name: "Mushrooms",
    line: line("mushroom|portobello|portabella|shiitake|cremini"),
    title: title("mushrooms?|stroganoff"),
    search: "mushroom",
  },
  "mustard-greens": {
    name: "Mustard greens",
    line: line("mustard greens?"),
    title: title("mustard greens?"),
    search: "mustard greens",
  },
  "napa-cabbage": {
    name: "Napa cabbage",
    line: line("(?:napa|chinese) cabbage"),
    title: title("napa|kimchi"),
    search: "napa cabbage",
  },
  nectarines: {
    name: "Nectarines",
    line: line("nectarine"),
    title: title("nectarines?"),
    search: "nectarine",
  },
  okra: {
    name: "Okra",
    line: line("okra"),
    title: title("okra|gumbo"),
    search: "okra",
  },
  onions: {
    name: "Onions",
    line: line("onion|shallot"),
    title: title("(?<!green |spring )onions?|shallots?"),
    search: "onion",
    named: true,
  },
  oranges: {
    name: "Oranges",
    line: citrus("orange|clementine|tangerine|mandarin"),
    title: title("oranges?|clementines?|tangerines?|mandarins?"),
    search: "orange",
    named: true,
  },
  parsnips: {
    name: "Parsnips",
    line: line("parsnip"),
    title: title("parsnips?"),
    search: "parsnip",
  },
  peaches: {
    name: "Peaches",
    line: line("peach"),
    title: title("peach(?:es)?"),
    search: "peach",
  },
  pears: {
    name: "Pears",
    line: /^(?!.*prickly)(?:.* )?pear(?: (?:half|slice))?$/,
    title: title("pears?"),
    search: "pear",
  },
  peas: {
    name: "Peas",
    line: /^(?:(?:sugar|snap|snow|english|green|garden|spring|shelled|shelling) )*pea$/,
    title: title("peas?|petits? pois"),
    search: "peas",
  },
  peppers: {
    name: "Bell peppers",
    line: line("bell pepper|(?:red|green|yellow|orange) pepper|poblano pepper"),
    title: title("(?:stuffed|bell|roasted|red) peppers?|peppers|fajitas?"),
    search: "bell pepper",
  },
  persimmons: {
    name: "Persimmons",
    line: line("persimmon"),
    title: title("persimmons?"),
    search: "persimmon",
  },
  pineapples: {
    name: "Pineapple",
    line: line("pineapple"),
    title: title("pineapple"),
    search: "pineapple",
  },
  plantains: {
    name: "Plantains",
    line: line("plantain"),
    title: title("plantains?|tostones|maduros"),
    search: "plantain",
  },
  plums: {
    name: "Plums",
    line: line("plum|pluot"),
    title: title("plums?"),
    search: "plum",
  },
  pomegranates: {
    name: "Pomegranates",
    line: line("pomegranate"),
    title: title("pomegranates?"),
    search: "pomegranate",
  },
  potatoes: {
    name: "Potatoes",
    line: /^(?!.*sweet)(?:.* )?potato$/,
    title: title("(?<!sweet )potato(?:es)?|latkes?|gnocchi|colcannon"),
    search: "potato",
  },
  pumpkins: {
    name: "Pumpkin",
    line: line("pumpkin(?: puree)?"),
    title: title("pumpkins?"),
    search: "pumpkin",
    canned: true,
  },
  quinces: {
    name: "Quinces",
    line: line("quince"),
    title: title("quinces?"),
    search: "quince",
  },
  radicchio: {
    name: "Radicchio",
    line: line("radicchio"),
    title: title("radicchio"),
    search: "radicchio",
  },
  radishes: {
    name: "Radishes",
    line: /^(?!.*horse)(?:.* )?(?:radish|daikon)$/,
    title: title("radish(?:es)?|daikon"),
    search: "radish",
  },
  raspberries: {
    name: "Raspberries",
    line: line("raspberry"),
    title: title("raspberr(?:y|ies)"),
    search: "raspberries",
  },
  rhubarb: {
    name: "Rhubarb",
    line: line("rhubarb"),
    title: title("rhubarb"),
    search: "rhubarb",
  },
  rutabagas: {
    name: "Rutabagas",
    line: line("rutabaga|swede"),
    title: title("rutabagas?"),
    search: "rutabaga",
  },
  scallions: {
    name: "Scallions",
    line: line("green onion"),
    title: title("scallions?|(?:green|spring) onions?"),
    search: "scallion",
    named: true,
  },
  spinach: {
    name: "Spinach",
    line: line("spinach"),
    title: title("spinach|florentine"),
    search: "spinach",
  },
  strawberries: {
    name: "Strawberries",
    line: line("strawberry"),
    title: title("strawberr(?:y|ies)"),
    search: "strawberries",
  },
  "summer-squash": {
    name: "Zucchini and summer squash",
    line: line("zucchini|(?:summer|yellow|pattypan|crookneck) squash"),
    title: title("zucchini|summer squash|yellow squash|ratatouille"),
    search: "zucchini",
  },
  "sweet-potatoes": {
    name: "Sweet potatoes",
    line: line("sweet potato|yam"),
    title: title("sweet potato(?:es)?|yams?"),
    search: "sweet potato",
  },
  tomatillos: {
    name: "Tomatillos",
    line: line("tomatillo"),
    title: title("tomatillos?|salsa verde"),
    search: "tomatillo",
  },
  tomatoes: {
    name: "Tomatoes",
    line: line("tomato"),
    title: title("tomato(?:es)?|caprese|blts?|gazpacho|bruschetta"),
    search: "tomato",
  },
  turnips: {
    name: "Turnips",
    line: line("turnip"),
    title: title("turnips?"),
    search: "turnip",
  },
  watermelon: {
    name: "Watermelon",
    line: line("watermelon"),
    title: title("watermelon"),
    search: "watermelon",
  },
  "winter-squash": {
    name: "Winter squash",
    line: line(
      "(?:winter|butternut|acorn|delicata|kabocha|hubbard|spaghetti|honeynut|buttercup) squash|kabocha",
    ),
    title: title(
      "(?:winter|butternut|acorn|delicata|kabocha|spaghetti|honeynut) squash|(?<!summer |yellow )squash|butternut",
    ),
    search: "squash",
  },
} as const satisfies Record<string, ProduceEntry>;

export type ProduceKey = keyof typeof PRODUCE;

export const produce = (key: ProduceKey): ProduceEntry => PRODUCE[key];

export interface SeasonSource {
  /** Who publishes it: "Massachusetts Department of Agricultural Resources". */
  publisher: string;
  /** What it is called there. */
  title: string;
  url: string;
}

/** Months as a chart gives them: "Jul-Apr", "Jun, Aug-Oct", "all". */
type Months = string;

export interface SeasonRegion {
  /** "Midwest". */
  name: string;
  /** The same in a sentence: "the Midwest". */
  place: string;
  /** Where its chart is for, when that is less than the region's name says. */
  chart: string;
  sources: SeasonSource[];
  seasons: Partial<Record<ProduceKey, Months>>;
}

/** The whole country, by season: what the shops have from farther away. */
export const COUNTRY_KEY = "united-states";

const COUNTRY_SEASONS: Record<
  "Dec-Feb" | "Mar-May" | "Jun-Aug" | "Sep-Nov",
  ProduceKey[]
> = {
  "Dec-Feb": [
    "apples",
    "avocados",
    "bananas",
    "beets",
    "brussels-sprouts",
    "cabbage",
    "carrots",
    "celery",
    "collards",
    "grapefruit",
    "grapes",
    "kale",
    "kiwis",
    "leeks",
    "lemons",
    "limes",
    "onions",
    "oranges",
    "parsnips",
    "pears",
    "plantains",
    "pomegranates",
    "potatoes",
    "pumpkins",
    "rutabagas",
    "sweet-potatoes",
    "chard",
    "turnips",
    "winter-squash",
  ],
  "Mar-May": [
    "apples",
    "apricots",
    "asparagus",
    "avocados",
    "bananas",
    "blackberries",
    "broccoli",
    "cabbage",
    "carrots",
    "celery",
    "collards",
    "garlic",
    "kale",
    "kiwis",
    "lemons",
    "lettuce",
    "limes",
    "mushrooms",
    "onions",
    "peas",
    "pineapples",
    "plantains",
    "radishes",
    "rhubarb",
    "spinach",
    "strawberries",
    "chard",
    "turnips",
  ],
  "Jun-Aug": [
    "apples",
    "apricots",
    "avocados",
    "bananas",
    "beets",
    "peppers",
    "blackberries",
    "blueberries",
    "cantaloupe",
    "carrots",
    "celery",
    "cherries",
    "corn",
    "cucumbers",
    "eggplant",
    "garlic",
    "grapes",
    "green-beans",
    "honeydew",
    "lemons",
    "lima-beans",
    "limes",
    "mangos",
    "okra",
    "onions",
    "peaches",
    "pears",
    "peas",
    "pineapples",
    "plantains",
    "plums",
    "raspberries",
    "strawberries",
    "summer-squash",
    "tomatillos",
    "tomatoes",
    "watermelon",
  ],
  "Sep-Nov": [
    "apples",
    "bananas",
    "beets",
    "peppers",
    "broccoli",
    "brussels-sprouts",
    "cabbage",
    "carrots",
    "cauliflower",
    "celery",
    "collards",
    "cranberries",
    "garlic",
    "ginger",
    "grapes",
    "green-beans",
    "kale",
    "kiwis",
    "lemons",
    "lettuce",
    "limes",
    "mangos",
    "mushrooms",
    "okra",
    "onions",
    "parsnips",
    "pears",
    "peas",
    "plantains",
    "pomegranates",
    "potatoes",
    "pumpkins",
    "radishes",
    "raspberries",
    "rutabagas",
    "spinach",
    "sweet-potatoes",
    "chard",
    "turnips",
    "winter-squash",
  ],
};

function countrySeasons(): SeasonRegion["seasons"] {
  const seasons: SeasonRegion["seasons"] = {};
  for (const [months, keys] of Object.entries(COUNTRY_SEASONS)) {
    for (const key of keys) {
      seasons[key] = seasons[key] ? `${seasons[key]}, ${months}` : months;
    }
  }
  return seasons;
}

export const REGIONS = {
  "new-england": {
    name: "New England",
    place: "New England",
    chart: "Massachusetts",
    sources: [
      {
        publisher: "Massachusetts Department of Agricultural Resources",
        title: "Massachusetts-Grown Produce Availability Calendar",
        url: "https://www.mass.gov/doc/produce-availability-chart/download",
      },
    ],
    seasons: {
      apples: "Jul-Apr",
      arugula: "Jun-Oct",
      asparagus: "May",
      beets: "Jun-Sep",
      blueberries: "Jul-Aug",
      "bok-choy": "Jun-Oct",
      broccoli: "Jul-Nov",
      cabbage: "Jun-Nov",
      cantaloupe: "Aug",
      carrots: "Jul-Nov",
      cauliflower: "Jun-Sep",
      celery: "Aug-Oct",
      chard: "Jul-Oct",
      corn: "Jul-Oct",
      cranberries: "Sep-Dec",
      cucumbers: "Jun-Aug",
      eggplant: "Jul-Sep",
      garlic: "Jul-Nov",
      "green-beans": "Jul-Aug",
      leeks: "Aug-Nov",
      lettuce: "May-Nov",
      mushrooms: "all",
      onions: "Jul-Nov",
      peaches: "Jul-Sep",
      pears: "Sep-Nov",
      peas: "Jun-Sep",
      peppers: "Jul-Oct",
      potatoes: "all",
      pumpkins: "Sep-Nov",
      radishes: "Jun-Sep",
      raspberries: "Jul-Sep",
      scallions: "May-Sep",
      spinach: "May-Oct",
      strawberries: "Jun, Aug-Oct",
      "summer-squash": "Jul-Sep",
      tomatoes: "Sep-Oct",
      turnips: "Aug-Oct",
      watermelon: "Aug-Oct",
      "winter-squash": "Sep-Oct",
    },
  },
  "mid-atlantic": {
    name: "Mid-Atlantic",
    place: "the Mid-Atlantic",
    chart: "Pennsylvania",
    sources: [
      {
        publisher: "Penn State Extension",
        title: "Harvest Calendar",
        url: "https://extension.psu.edu/harvest-calendar",
      },
    ],
    seasons: {
      apples: "Aug-Oct",
      asparagus: "May",
      beets: "Jul-Nov",
      blueberries: "Aug-Sep",
      broccoli: "Jul-Nov",
      cabbage: "Jul-Nov",
      cantaloupe: "Aug-Sep",
      carrots: "Aug-Nov",
      cauliflower: "Jul-Aug, Oct-Nov",
      cherries: "Jun-Jul",
      corn: "Jul-Oct",
      cucumbers: "Jul-Sep",
      eggplant: "Jul-Oct",
      grapes: "Aug-Oct",
      "green-beans": "Jul-Sep",
      honeydew: "Aug-Sep",
      lettuce: "Jun-Oct",
      onions: "Jul-Oct",
      peaches: "Jul-Sep",
      pears: "Aug-Oct",
      peas: "Jun-Jul",
      peppers: "Jul-Oct",
      plums: "Aug-Sep",
      potatoes: "Jul-Oct",
      pumpkins: "Sep-Oct",
      radishes: "May-Oct",
      raspberries: "Jul, Sep-Oct",
      spinach: "May-Jun, Aug-Oct",
      strawberries: "Jun",
      "summer-squash": "Jul-Sep",
      tomatoes: "Jul-Oct",
      watermelon: "Aug-Sep",
      "winter-squash": "Sep-Oct",
    },
  },
  southeast: {
    name: "Southeast",
    place: "the Southeast",
    chart: "North Carolina",
    sources: [
      {
        publisher:
          "North Carolina Department of Agriculture & Consumer Services",
        title: "North Carolina Fruit and Vegetable Availability",
        url: "https://www.ncagr.gov/marketing/produce-availability-chart",
      },
    ],
    seasons: {
      apples: "Aug-Feb",
      asparagus: "Mar-Apr",
      beets: "May-Jun, Oct-Dec",
      blackberries: "Jun-Jul, Sep",
      blueberries: "May-Jul",
      "bok-choy": "May-Jun, Oct-Dec",
      broccoli: "Apr-May",
      cabbage: "May-Dec",
      cantaloupe: "Jul-Aug",
      carrots: "Dec-Jan, Jun-Jul",
      collards: "all",
      corn: "Jun-Sep",
      cucumbers: "Jun-Nov",
      eggplant: "Jun-Aug",
      figs: "Jul-Sep",
      garlic: "Jul-Aug",
      grapes: "Aug-Oct",
      "green-beans": "Jun-Sep",
      honeydew: "Jul-Aug",
      kale: "May-Jun, Oct-Dec",
      lettuce: "Apr-May, Oct-Nov",
      "lima-beans": "Jul-Aug",
      mushrooms: "Mar-Jun, Sep-Nov",
      "mustard-greens": "Apr-Jun, Sep-Dec",
      "napa-cabbage": "May-Jun, Oct-Dec",
      nectarines: "Jul-Aug",
      okra: "Jul-Aug",
      onions: "Jun-Jul",
      peaches: "Jun-Sep",
      pears: "Aug-Oct",
      peas: "May-Jun, Oct-Nov",
      peppers: "Jun-Aug",
      persimmons: "Sep-Oct",
      plums: "Jun-Aug",
      potatoes: "Jun-Jul",
      pumpkins: "Sep-Oct",
      radishes: "Apr-Jun, Oct-Nov",
      raspberries: "Jun, Sep-Oct",
      scallions: "Jun-Sep",
      spinach: "Oct-May",
      strawberries: "Apr-Jun",
      "summer-squash": "Jun-Sep",
      "sweet-potatoes": "all",
      tomatillos: "Jun-Oct",
      tomatoes: "Jun-Oct",
      turnips: "Apr-Jun, Oct-Dec",
      watermelon: "Jul-Aug",
    },
  },
  midwest: {
    name: "Midwest",
    place: "the Midwest",
    chart: "Illinois",
    sources: [
      {
        publisher: "University of Illinois Extension",
        title: "Illinois: What’s in Season",
        url: "https://extension.illinois.edu/sites/default/files/cjmmwhatsinseason.pdf",
      },
    ],
    seasons: {
      apples: "Jun-Nov",
      artichokes: "Jul-Aug",
      asparagus: "Apr-Jun",
      blackberries: "Jun-Sep",
      blueberries: "Jun-Sep",
      cabbage: "May-Jul, Sep-Nov",
      cantaloupe: "Jun-Sep",
      carrots: "Jun-Sep",
      cauliflower: "Aug-Oct",
      cherries: "May-Jul",
      corn: "Jul-Oct",
      cucumbers: "Aug-Oct",
      eggplant: "Jun-Oct",
      garlic: "Jun-Nov",
      grapes: "Jul-Oct",
      "green-beans": "Jun-Aug",
      honeydew: "Jun-Sep",
      leeks: "May-Aug",
      lettuce: "Apr-Jun, Aug-Oct",
      nectarines: "Jun-Sep",
      okra: "Jun-Oct",
      onions: "Apr-Nov",
      peaches: "Jun-Sep",
      peas: "Apr-Nov",
      peppers: "Jul-Nov",
      plums: "Jun-Oct",
      potatoes: "Jun-Nov",
      pumpkins: "Aug-Nov",
      radishes: "May-Oct",
      raspberries: "Jun-Sep",
      rhubarb: "May-Oct",
      spinach: "Apr-Jun, Sep-Nov",
      strawberries: "May-Jun",
      "summer-squash": "May-Sep",
      "sweet-potatoes": "Aug-Nov",
      tomatoes: "Jun-Oct",
      turnips: "Jun-Oct",
      watermelon: "Jun-Sep",
      "winter-squash": "Sep-Nov",
    },
  },
  "pacific-northwest": {
    name: "Pacific Northwest",
    place: "the Pacific Northwest",
    chart: "Washington",
    sources: [
      {
        publisher: "Washington State Department of Agriculture",
        title: "Seasonality Chart: Vegetables and Legumes",
        url: "https://cms.agr.wa.gov/WSDAKentico/Documents/FSCS/FoodAssistance/WSDA-Seasonality_Vegetables.pdf",
      },
      {
        publisher: "Washington State Department of Agriculture",
        title: "Seasonality Chart: Fruits and Herbs",
        url: "https://cms.agr.wa.gov/WSDAKentico/Documents/Pubs/339-SeasonalityChart-FruitsHerbs.pdf",
      },
    ],
    seasons: {
      apples: "all",
      apricots: "Jun-Aug",
      artichokes: "Jun-Oct",
      arugula: "May-Oct",
      asparagus: "Apr-Jun",
      beets: "all",
      blackberries: "Jun-Aug",
      blueberries: "Jul-Sep",
      "bok-choy": "Apr-Dec",
      broccoli: "Jun-Nov",
      "broccoli-rabe": "Mar-May, Sep-Nov",
      "brussels-sprouts": "Oct-Mar",
      cabbage: "Jul-Dec",
      cantaloupe: "Aug-Sep",
      carrots: "all",
      cauliflower: "Jun-Nov",
      celeriac: "Oct-Mar",
      celery: "Sep-Oct",
      chard: "May-Jan",
      cherries: "Jun-Aug",
      collards: "May-Dec",
      corn: "Jul-Oct",
      cucumbers: "Jun-Oct",
      fennel: "May-Nov",
      garlic: "all",
      grapes: "Aug-Nov",
      "green-beans": "Jul-Oct",
      honeydew: "Aug-Sep",
      kale: "Jul-Apr",
      kohlrabi: "Jun-Nov",
      leeks: "Sep-Apr",
      lettuce: "May-Nov",
      mushrooms: "all",
      "mustard-greens": "Apr-Dec",
      "napa-cabbage": "Jun-Oct",
      nectarines: "Jun-Sep",
      onions: "Jun-Mar",
      parsnips: "Oct-Apr",
      peaches: "Jul-Sep",
      pears: "all",
      peas: "May-Oct",
      peppers: "Jul-Oct",
      plums: "Jun-Sep",
      potatoes: "Aug-May",
      pumpkins: "Sep-Jan",
      quinces: "Sep-Dec",
      radicchio: "Jun-Nov",
      radishes: "Apr-Nov",
      raspberries: "Jun-Aug",
      rhubarb: "Apr-Aug",
      rutabagas: "Sep-Mar",
      spinach: "Apr-Dec",
      strawberries: "May-Sep",
      "summer-squash": "Jun-Oct",
      "sweet-potatoes": "Sep-Mar",
      tomatillos: "Jul-Nov",
      tomatoes: "Jul-Nov",
      turnips: "all",
      watermelon: "Aug-Oct",
      "winter-squash": "Sep-Mar",
    },
  },
  [COUNTRY_KEY]: {
    name: "The whole United States",
    place: "the United States",
    chart: "the United States",
    sources: [
      {
        publisher: "U.S. Department of Agriculture, SNAP-Ed Connection",
        title: "Seasonal Produce Guide",
        url: "https://snaped.fna.usda.gov/resources/nutrition-education-materials/seasonal-produce-guide",
      },
    ],
    seasons: countrySeasons(),
  },
} as const satisfies Record<string, SeasonRegion>;

export type RegionKey = keyof typeof REGIONS;

/** Until the owner picks one (Settings › Site details). */
export const DEFAULT_REGION: RegionKey = "new-england";

export const regionOf = (key: RegionKey): SeasonRegion => REGIONS[key];

/** A region's key, or `undefined` for anything else. */
export function parseRegion(value: unknown): RegionKey | undefined {
  return typeof value === "string" && Object.hasOwn(REGIONS, value)
    ? (value as RegionKey)
    : undefined;
}

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/**
 * "Jun, Aug-Oct" → [5, 7, 8, 9], 0 being January. A range may run through
 * New Year ("Jul-Apr"). Anything unreadable throws: these are written by hand.
 */
export function readMonths(text: Months): number[] {
  if (text === "all") return MONTHS.map((_, index) => index);
  const months = new Set<number>();
  for (const part of text.split(", ")) {
    const [from, to = from] = part.split("-").map((m) => MONTHS.indexOf(m));
    if (from < 0 || to < 0) throw new Error(`Not months: ${text}`);
    for (let month = from; ; month = (month + 1) % 12) {
      months.add(month);
      if (month === to) break;
    }
  }
  return [...months].sort((a, b) => a - b);
}

/** Preserved, so in season in any month. "Fresh or frozen" is fresh. */
const PRESERVED =
  /\b(?:canned|cans?|tins?|tinned|jars?|jarred|frozen|dried|freeze|pickled|candied|crystallized|powder(?:ed)?)\b/i;

/** Whether a line of a recipe buys this fresh, and not as an extra. */
export function lineHas(
  key: ProduceKey,
  {
    text,
    alternatives,
    optional,
  }: Pick<Requirement, "text" | "alternatives" | "optional">,
): boolean {
  if (optional) return false;
  const { line: pattern, canned } = produce(key);
  if (!canned && PRESERVED.test(text) && !/\bfresh\b/i.test(text)) {
    return false;
  }
  return alternatives.some(({ words }) => pattern.test(words.join(" ")));
}
