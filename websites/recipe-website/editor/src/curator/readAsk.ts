import {
  guessAsk,
  type AgentIntent,
} from "recipe-editor/controller/agent/intents/guess";

/**
 * How `/curator` reads an ask typed without a job picked (2026-12-26, Roger:
 * "the assumed job from text being incorrect (assuming "find new recipes"
 * wanted it from the site and not online)").
 *
 * The curator's own rules (`guessAsk`) come first. They place an ask by the
 * first words that match, so "find new chicken recipes with rice" was a
 * search of your own recipes ("recipes with"), and "find new dinners for next
 * week" a plan. Three things are settled here, over them:
 *
 * - **"New" is online**: asking for something new is asking for what you
 *   don't have, unless the words plan ("plan a new menu").
 * - **Yours needs a word for yours**: "which of my recipes", "do I have".
 *   "Recipes with lime" may mean either, so it is `undefined`: ask, don't
 *   guess (`WhichPlace`).
 * - **"My new recipes"** are yours already, so not online, and "tag the new
 *   recipes" is tagging.
 *
 * Only the page reads this way. The rules themselves are under
 * `controller/agent`, and the CLI and HTTP still go by them.
 */
export interface AskReading {
  intent: AgentIntent;
  /** 57a: several asks, one per line, each read by its own words. */
  asks?: number;
}

/** "New" that is part of a name, or of a day: no wish for something new. */
const NEW_NAME =
  "(?!\\s+(?:year|england|york|orleans|mexico|zealand|jersey|delhi|haven|hampshire|potato))";

const DISH =
  "(?:recipes?|dish(?:es)?|dinners?|lunch(?:es)?|breakfasts?|suppers?|meals?|desserts?|cookies?|cakes?|breads?|soups?|salads?|sides?|snacks?|drinks?|cocktails?|ideas?|ones?|things?|something)";

/** "new weeknight recipes", "new soups", "a new one". */
const NEW_DISH = new RegExp(
  `\\bnew\\b${NEW_NAME}(?:\\s+[\\w'-]+){0,3}\\s+${DISH}\\b`,
);

/** "find me something new", "suggest a new way with beans", "try new things". */
const FIND_NEW = new RegExp(
  `\\b(?:find|get|show|give|suggest|search|look(?:ing)?|want|need|try|cook|make)\\b(?:\\s+[\\w'-]+){0,4}?\\s+new\\b${NEW_NAME}`,
);

const SOMETHING_NEW = new RegExp(`\\bsomething new\\b${NEW_NAME}`);

/** Yours already: "my new recipes", "our newest dinners". */
const MY_NEW = /\b(?:my|our)\s+(?:\w+\s+)?new(?:est|er)?\b/;

/** Says the web, or what isn't yours, whatever else it says. */
const SAYS_ONLINE =
  /\b(?:online|on the (?:web|internet)|from the (?:web|internet))\b|\bimport\b|\b(?:don'?t|do not|doesn'?t) (?:already )?have\b|\bnot (?:already )?in my\b/;

/** Says your own collection. */
const SAYS_YOURS =
  /\b(?:my|our|mine|ours)\b|\b(?:do|did) (?:i|we)\b|\b(?:i|we) (?:already )?(?:have|own|saved)\b|\b(?:i|we)'ve (?:got|saved|made)\b/;

/** An ask to look among them: not every "my" is one ("make my pernil"). */
const LOOKS = /\b(?:find|search|show|which|what|any|look)\b/;

/** Opens on the tagging itself: "tag my new recipes". */
const TAGS_FIRST =
  /^\s*(?:please |can you |could you )?(?:un|re-?)?(?:tag|group|organi[sz]e)\b/;

/** Says a plan outright, so "new" is only what kind of plan. */
const SAYS_PLAN = /\bplan(?:s|ned|ning)?\b|\bmenu\b/;

export function readAsk(text: string): AskReading | undefined {
  const guess = guessAsk(text);
  /* Several asks: each line is read by its own words, on the server. */
  if (guess?.asks) return { intent: guess.id, asks: guess.asks };
  const words = text.toLowerCase().replace(/[’‘]/g, "'");
  const myNew = MY_NEW.test(words);
  const asksNew =
    !myNew &&
    (NEW_DISH.test(words) || FIND_NEW.test(words) || SOMETHING_NEW.test(words));
  switch (guess?.id) {
    case "online":
      if (TAGS_FIRST.test(words) && !SAYS_ONLINE.test(words)) {
        return { intent: "organize" };
      }
      return myNew && !SAYS_ONLINE.test(words)
        ? undefined
        : { intent: "online" };
    case "plan":
      return asksNew && !SAYS_PLAN.test(words)
        ? { intent: "online" }
        : { intent: "plan" };
    case "mine":
      if (asksNew) return { intent: "online" };
      return SAYS_YOURS.test(words) ? { intent: "mine" } : undefined;
    case undefined:
      if (asksNew) return { intent: "online" };
      return SAYS_YOURS.test(words) && LOOKS.test(words)
        ? { intent: "mine" }
        : undefined;
    default:
      return guess && { intent: guess.id };
  }
}

/** The two that are easily taken for each other: where to look. */
export const OTHER_PLACE: Readonly<
  Partial<Record<AgentIntent, { intent: AgentIntent; words: string }>>
> = {
  online: { intent: "mine", words: "Pick from my recipes instead" },
  mine: { intent: "online", words: "Find new ones online instead" },
};

/** What Ask will do with the words, said before it is pressed. */
export function readingLine({ intent, asks }: AskReading): string {
  if (asks) return `I'll do these ${asks} asks one by one.`;
  return {
    online: "I'll look online for new recipes.",
    mine: "I'll look through your own recipes.",
    plan: "I'll make a meal plan.",
    organize: "I'll sort your tags and groups.",
    homepage: "I'll change your homepage.",
    pantry: "I'll go by what you have on hand.",
    shopping: "I'll change your shopping list.",
    ready: "I'll get it ready to cook.",
    compare: "I'll find the recipes to compare, for you to check first.",
    any: "I'll read the page you linked.",
  }[intent];
}
