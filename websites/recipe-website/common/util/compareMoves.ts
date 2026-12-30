/**
 * What a recipe does that another may not: browning the butter, chilling the
 * dough, cooking a caramel to a temperature. Read from its steps for
 * `compareSet.ts`, each with the step that says it.
 *
 * Words only, and only ones that mean one thing: a move missed is a difference
 * left unsaid, while one read wrongly is a difference that isn't there.
 */
import type { Recipe } from "../controller/types";
import { sentences } from "./headsUp";
import { KITCHEN_TOOLS, toolWords } from "./kitchenTools";
import { recipeTools } from "./recipeTools";

export interface CompareMove {
  key: string;
  /** Under "Browns the butter", in a list; said of one: "browns the butter". */
  label: string;
  /** The recipe page's step number. */
  step: number;
  /** The sentence that says it. */
  text: string;
}

/** "Don't brown the butter", "no need to chill": it isn't done. */
const NOT =
  /\b(?:don'?t|do not|never|without|no need to|not necessary|instead of|optional(?:ly)?)\b/i;

const MOVES: readonly (readonly [string, string, RegExp])[] = [
  [
    "brown-butter",
    "browns the butter",
    /\bbrown(?:s|ed|ing)?\b[^.;]{0,20}\bbutter\b|\bbutter\b[^.;]{0,80}\b(?:nutty|brown(?:ed)? (?:bits|specks|flecks)|golden[- ]brown and)\b/i,
  ],
  [
    "melt-butter",
    "melts the butter",
    /\bmelt(?:ed|ing)?\b(?! (?:the )?(?:chocolate|caramel))[^.;]{0,20}\bbutter\b/i,
  ],
  [
    "cream-butter",
    "creams the butter and sugar",
    /\bcream(?:ed)?\b (?:together )?(?:the |your )?(?:(?:softened|room[- ]temperature|cold|unsalted) )*(?:butter|sugar)\b|\bbeat\b[^.;]{0,30}\bbutter\b[^.;]{0,40}\b(?:creamy|fluffy)\b/i,
  ],
  [
    "cut-in-butter",
    "cuts in cold butter",
    /\b(?:cut|rub|work|pulse)\b[^.;]{0,25}\bbutter\b[^.;]{0,60}\b(?:into|crumb|crumbs|pea|peas|sand|coarse)\b/i,
  ],
  [
    "to-temperature",
    "cooks to a temperature",
    /\b(?:candy|sugar|instant[- ]read|digital|meat) thermometer\b|\b(?:reach(?:es)?|registers?|reads?)\b[^.;]{0,30}\d{2,3}\s*(?:°|degrees)/i,
  ],
  [
    "boil-caramel",
    "boils the caramel",
    /\b(?:caramel|condensed milk|sugar)\b[^.]{0,120}\b(?:boil|bubbl)(?:s|es|ing|ed)?\b|\b(?:boil|bubbl)(?:ing|s)?\b[^.]{0,80}\b(?:caramel|condensed milk|toffee)\b/i,
  ],
  [
    "bake-blind",
    "bakes the crust first",
    /\b(?:blind[- ]bak|par[- ]?bak|pre[- ]?bak)\w*\b|\bpie weights\b/i,
  ],
  [
    "prick",
    "pricks the dough",
    /\b(?:prick|dock)(?:ed|ing)?\b[^.;]{0,40}\b(?:fork|dough|base|crust|shortbread|all over)\b/i,
  ],
  [
    "double-boiler",
    "melts over simmering water",
    /\b(?:double boiler|bain[- ]marie|over (?:a (?:pan|pot|saucepan) of )?(?:barely |gently )?simmering water)\b/i,
  ],
  [
    "temper",
    "tempers the chocolate",
    /\btemper(?:ed|ing)?\b[^.;]{0,30}\bchocolate\b/i,
  ],
  [
    "whip-whites",
    "whips the egg whites",
    /\b(?:whip|beat|whisk)\b[^.;]{0,30}\b(?:egg )?whites\b/i,
  ],
  ["water-bath", "bakes in a water bath", /\bwater bath\b/i],
  ["knead", "kneads the dough", /\bknead(?:ed|ing)?\b/i],
  [
    "rise",
    "lets the dough rise",
    /\b(?:let|leave|allow)\b[^.;]{0,40}\b(?:rise|proof|prove)\b|\bdoubled? in (?:size|bulk)\b/i,
  ],
  [
    "laminate",
    "folds the dough in layers",
    /\b(?:laminat\w+|letter fold|fold (?:it |the dough )?in thirds)\b/i,
  ],
  ["marinate", "marinates", /\bmarinat(?:e|ed|ing)\b/i],
  ["brine", "brines", /\bbrin(?:e|ed|ing)\b/i],
  [
    "sear",
    "sears or browns first",
    /\bsear(?:ed|ing)?\b|\bbrown\b[^.;]{0,20}\b(?:meat|beef|pork|chicken|sausage|turkey|lamb|all sides|both sides)\b/i,
  ],
  [
    "deglaze",
    "deglazes the pan",
    /\bdeglaz\w+\b|\bscrap(?:e|ing) up\b[^.;]{0,30}\bbits\b/i,
  ],
  [
    "toast",
    "toasts something first",
    /\btoast(?:ed|ing)?\b[^.;]{0,30}\b(?:nuts|pecans|walnuts|almonds|coconut|spices|seeds|flour|oats|rice|cumin)\b/i,
  ],
  ["roux", "makes a roux", /\broux\b/i],
  ["deep-fry", "deep fries", /\bdeep[- ]fr(?:y|ied|ying)\b/i],
  ["broil", "broils", /\bbroil(?:s|ed|er|ing)?\b/i],
  ["muddle", "muddles", /\bmuddl(?:e|ed|ing)\b/i],
];

/** Named by its own fact ("Oven"), or in nearly every recipe. */
const TOOLS_UNSAID = new Set(["oven"]);

interface Step {
  step: number;
  text: string;
}

/** What `steps` do, each where it is first said, then the tools it needs. */
export function compareMoves(
  recipe: Recipe,
  steps: readonly Step[],
): CompareMove[] {
  const all = steps.flatMap(({ step, text }) =>
    sentences(text).map((sentence) => ({ step, text: sentence })),
  );
  const out: CompareMove[] = [];
  for (const [key, label, words] of MOVES) {
    const said = all.find(({ text }) => words.test(text) && !NOT.test(text));
    if (said) out.push({ key, label, ...said });
  }
  /* Browned butter is melted on the way: one move, not two. */
  const brown = out.some(({ key }) => key === "brown-butter");
  const moves = out.filter(({ key }) => !(brown && key === "melt-butter"));

  const needed = new Set(recipeTools(recipe));
  for (const { id, label, names, of } of KITCHEN_TOOLS) {
    if (!needed.has(id) || TOOLS_UNSAID.has(id)) continue;
    /* A mixer is said once, by the kind the recipe names. */
    if (KITCHEN_TOOLS.some((tool) => tool.of === id && needed.has(tool.id))) {
      continue;
    }
    const said = all.find(({ text }) => {
      const words = ` ${toolWords(text).replace(/[^a-z0-9]+/g, " ")} `;
      return names.some(
        (name) => words.includes(` ${name} `) || words.includes(` ${name}s `),
      );
    });
    if (!said) continue;
    moves.push({
      key: `tool:${of ?? id}`,
      label: `uses a ${label.toLowerCase()}`,
      ...said,
    });
  }
  return moves;
}
