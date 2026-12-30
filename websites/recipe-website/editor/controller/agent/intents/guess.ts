/**
 * The curator's intents (epic 51, 51b, D1): what an ask is for, and a guess
 * from its words.
 *
 * - **online** — find new recipes on the web, "already have" decided in
 *   code (D2), imports held (D3): `online.ts`.
 * - **mine** — which of my recipes fit: a deep search, then the judge
 *   (D8, D9): `mine.ts`.
 * - **plan** — a meal plan from a holiday's menu and named dishes, the
 *   group held: `plan.ts`.
 * - **organize** — tags and collections: today's loop with its own short
 *   note (`ORGANIZE_NOTE`).
 * - **homepage**, **pantry**, **shopping** (54c, a03) — the homepage strip,
 *   what's on hand and the shopping list: the thing named is found in code,
 *   then one held write per change (`homepage.ts`, `pantry.ts`,
 *   `shopping.ts`, sharing `lists.ts`).
 * - **ready** (65i2, Roger: "Build the curator ask too") — "get the pernil
 *   ready to cook": the recipe found in code, 65i's `readyToCook` run, and
 *   one held `recipe_update` per recipe, Before/After (`ready.ts`).
 * - **compare** — "compare my millionaire shortbreads": every version of a
 *   dish found, shown to be checked, then what sets each apart
 *   (`compare.ts`). Reads only.
 * - **any** — today's open loop, unchanged.
 *
 * An ask may name its intent, or ask for a guess (`auto`). The guess is
 * these rules first (`guessIntent`, the plan page's mock-up's, tightened
 * to whole words); only when they don't decide does one small model call
 * classify it (`classify.ts`). Unset — or `any` — is today's loop, exactly.
 *
 * Pure and browser-safe: 51d's intent row reads the labels and the guess.
 */
import { asksUseUp } from "./useUpAsk";
import { listFollowAsk, listRefTail, saysReplaceList } from "./listRef";
import { readyAsk } from "./readyAsk";
import { readAskLines, type AskLine } from "./lines";

/** The intents a run can take (D1). */
export const AGENT_INTENTS = [
  "online",
  "mine",
  "plan",
  "organize",
  "homepage",
  "pantry",
  "shopping",
  "ready",
  "compare",
  "any",
] as const;
export type AgentIntent = (typeof AGENT_INTENTS)[number];

/** What a request may say: an intent, or `auto` for a guess. */
export const AGENT_INTENT_CHOICES = [...AGENT_INTENTS, "auto"] as const;
export type AgentIntentChoice = (typeof AGENT_INTENT_CHOICES)[number];

/** The intents a plan in code runs; `organize` and `any` are the loop. */
export const PLANNED_INTENTS: ReadonlySet<AgentIntent> = new Set([
  "online",
  "mine",
  "plan",
  "homepage",
  "pantry",
  "shopping",
  "ready",
  "compare",
]);

/** Each intent as the page names it (the mock-up's labels). */
export const INTENT_LABELS: Readonly<Record<AgentIntent, string>> = {
  online: "Find new recipes online",
  mine: "Search my recipes",
  plan: "Plan meals",
  organize: "Organize and tag",
  homepage: "Feature on the homepage",
  pantry: "What's on hand",
  shopping: "Shopping list",
  ready: "Get ready to cook",
  compare: "Compare recipes",
  any: "Anything",
};

/**
 * How a run's intent was settled: named by the ask (`asked`), guessed by
 * the rules (`rules`) or the model (`model`), `default` — nothing decided
 * it, so the open loop — or `follow-up` (57d, Dd1): a follow-up to an
 * online run, which searches again.
 */
export interface IntentChoice {
  id: AgentIntent;
  by: "asked" | "rules" | "model" | "default" | "follow-up";
  /** Why, in a few words ("you said “don't already have”"). */
  why?: string;
  /**
   * The plan could not run here and the open loop ran instead (online
   * with no web search): why.
   */
  fellBack?: string;
  /**
   * 57a: an ask of several lines, one ask per line — how many. `id` is
   * then the first line's intent that a plan runs (each line runs by its
   * own words, `compound.ts`).
   */
  asks?: number;
}

export function isAgentIntentChoice(
  value: unknown,
): value is AgentIntentChoice {
  return (
    typeof value === "string" &&
    (AGENT_INTENT_CHOICES as readonly string[]).includes(value)
  );
}

export function isAgentIntent(value: unknown): value is AgentIntent {
  return (
    typeof value === "string" &&
    (AGENT_INTENTS as readonly string[]).includes(value)
  );
}

/** One rule: the words that decide it, the intent, and the reason shown. */
interface IntentRule {
  /** A pattern, or a test of the ask's words when a pattern can't say it. */
  test: RegExp | ((words: string) => boolean);
  id: AgentIntent;
  why: string;
}

/**
 * The rules, in order; the first that matches decides. The mock-up's
 * (`curator-plan.html`'s `guessIntent`), with word boundaries so "plantain"
 * is not a plan and "New England" is not "new", and an ask that names a
 * page is the loop's (it knows what to import).
 *
 * 54c (Dc2): the homepage, the shopping list and what's on hand come before
 * plan, so "put this week's plan on the shopping list" is the list's (not a
 * plan), "take the chili off" the list's, and "I'm out of eggs" the
 * pantry's. "Bought" is the pantry's: its plan ticks what is on the shopping
 * list and adds the rest to what's on hand (Dc4), as the shopping plan does.
 * "What can I make" is the pantry's too now (the site's "What can I make?"
 * page judges what's on hand), not mine's. "Feature" decides only as the
 * ask's first word ("feature the Christmas cookies"), so "recipes that
 * feature lime" stays mine's.
 *
 * 54c review 3 (Dc2-1): a misroute to one of those three is worse than a
 * miss — each holds a write — so when in doubt they don't decide. Online's
 * words come before them ("I picked up a new air fryer, find recipes for it
 * online" is online's, not an air fryer on hand); "take … off" is the list's
 * only when nothing else is what it comes off ("take the pernil off my
 * Christmas plan" is a plan's, "take 10 minutes off the cook time" no list's);
 * "what could we cook for Thanksgiving" is a plan; "bought" and "what can I
 * make" are not the pantry's when the ask is finding recipes ("find", "new",
 * "recipes"); "feature recipes with lime" is mine's; and "my list of
 * favorites" is no shopping list.
 */

/** A holiday the ask names (the `holidays` term's children, and their kin). */
const HOLIDAY_WORDS =
  /\b(?:thanksgiving|christmas|xmas|easter|halloween|hanukkah|chanukah|passover|new year'?s?|valentine'?s?|(?:st\.?|saint) patrick'?s?|fourth of july|july 4(?:th)?|independence day|memorial day|labor day|super bowl|diwali|eid|ramadan|rosh hashanah|cinco de mayo|holidays?)\b/;

/** What a "take … off" may come off that is not the list: a plan, a time. */
const OFF_SOMETHING_ELSE =
  /\b(?:plan|menu|minutes?|mins?|hours?|time|degrees|temperature|recipe'?s|homepage|tags?|collection)\b/;

/** An ask finding recipes, which is no change to what's on hand. */
const FINDING_RECIPES =
  /\b(?:find|search|look(?:ing)? (?:for|up)|suggest|ideas?|recipes?|cookbooks?|new)\b/;

const ONLINE_WORDS =
  /\b(?:don'?t|do not|doesn'?t) (?:already )?have\b|\bnew (?:recipes?|ones?|ideas?|dishes)\b|\b(?:online|on the web|from the web|on the internet)\b|\bimport\b|\banother (?:recipe|version)\b|\bnot (?:already )?in my\b/;

/**
 * 65i2: an ask to ready a recipe for the cook view — "get the pernil ready
 * to cook", "ready my lasagna for cook mode", "group the ingredients in the
 * linzer cookies" — is exactly what `readyAsk` reads (review: never an ask
 * that only says "ready" or "group", which is another intent's). Before the
 * homepage, the lists, plan and organize; after the online words, so
 * "import X and get it ready to cook" stays online's.
 */
const isReadyAsk = (words: string) => readyAsk(words) !== undefined;

/**
 * R15: meals planned round what's on hand ("5 dinners this week that use up
 * what's on hand", "a week of dinners from what I have") — a plan, though its
 * words are the pantry's. "What can I make tonight" stays the pantry's.
 */
const plansRoundShelf = (words: string): boolean =>
  /\bplan\b|\bmeal ?plans?\b|\b(?:this|next|my|the|a) week\b|\b(?:dinners|lunches|breakfasts|suppers|meals)\b/.test(
    words,
  ) &&
  !/\bwhat (?:can|could) (?:i|we)\b/.test(words) &&
  asksUseUp(words) !== undefined;

/**
 * "Compare my brownies", "what's the difference between the two pernils", "how
 * do my pie crusts differ": recipes, not plans or lists, and yours, not the
 * web's.
 */
const comparesRecipes = (words: string): boolean =>
  (/^\s*(?:(?:please|can you|could you|i(?:'d| would) like (?:you )?to|i want (?:you )?to|help me|let'?s)\s+)*compar(?:e|ing)\b/.test(
    words,
  ) ||
    /* Yours, or named as one is: not "baking soda and baking powder". */
    /\bdifferences? (?:between|among) (?:.*\b)?(?:my|our|the|these|those|recipes?|versions?)\b/.test(
      words,
    ) ||
    /^\s*how (?:do|are) (?:.*\b)?(?:my|our|the|these|those|recipes?|versions?)\b.*\bdiffer(?:ent)?\b/.test(
      words,
    )) &&
  !/\bhttps?:\/\/|\b(?:online|on the (?:web|internet)|import|plans?|menus?|prices?|shopping|lists?|tags?|collections?)\b/.test(
    words,
  );

const RULES: readonly IntentRule[] = [
  {
    test: comparesRecipes,
    id: "compare",
    why: "it asks to compare recipes",
  },
  {
    /* "Replace my shopping list with the Christmas menu": the whole list is
     * the ask, whatever goes on it says ("new", "menu", "homepage"). */
    test: (words) => !/\bhttps?:\/\//.test(words) && saysReplaceList(words),
    id: "shopping",
    why: "it replaces the shopping list",
  },
  {
    /* 51d review 5: the scheme alone, so the example "… https://" with its
     * address still to type is the loop's too, not online's. */
    test: /\bhttps?:\/\//,
    id: "any",
    why: "it names a page",
  },
  {
    /* Dc2-1: "what could we cook for Thanksgiving" is a holiday's plan, not
     * what's on hand. */
    test: (words) =>
      /\bwhat (?:can|could|should|shall) (?:i|we) (?:make|mix|cook|bake|serve)\b/.test(
        words,
      ) && HOLIDAY_WORDS.test(words),
    id: "plan",
    why: "it sounds like a holiday's plan",
  },
  {
    /* Dc2-1: before the three that write. */
    test: ONLINE_WORDS,
    id: "online",
    why: "you asked for recipes you don't have",
  },
  {
    test: isReadyAsk,
    id: "ready",
    why: "it asks to get a recipe ready to cook",
  },
  {
    test: /\bhome ?page\b|\bfront page\b|\bunfeature\b/,
    id: "homepage",
    why: "it's about the homepage",
  },
  {
    test: (words) =>
      /\bshopping\b|\bgrocer(?:y|ies)\b|\b(?:on|onto|to|off|from) (?:the|my|our)(?: [\w'-]+)? list\b(?! of\b)/.test(
        words,
      ) ||
      ((/\btake off\b/.test(words) ||
        /\btake (?:[\w'-]+ ){1,5}off[\s.!?]*$/.test(words)) &&
        !OFF_SOMETHING_ELSE.test(words)),
    id: "shopping",
    why: "it's about the shopping list",
  },
  {
    test: (words) =>
      /\bbought\b|\bpicked up\b|\bon hand\b|\bpantry\b|\bin stock\b|\b(?:ran|run|running|i'?m|we'?re|i am|we are|all) out of\b|\bused up\b|\bwhat (?:can|could) (?:i|we) (?:make|mix|cook|bake)\b/.test(
        words,
      ) &&
      !FINDING_RECIPES.test(words) &&
      !plansRoundShelf(words),
    id: "pantry",
    why: "it's about what's on hand",
  },
  {
    test: (words) =>
      /^\s*(?:please |can you |could you )?(?:re-?)?feature\b/.test(words) &&
      !/\b(?:recipes?|dishes|drinks|meals|ones|things) (?:that|which|for|with|using|containing)\b/.test(
        words,
      ),
    id: "homepage",
    why: "it's about the homepage",
  },
  {
    test: (words) =>
      /\bplan\b|\bmeal ?plans?\b|\bmenu\b|\b(?:this|next) week\b|\b(?:dinners?|lunches|meals) for\b|\bweek of\b/.test(
        words,
      ) ||
      (!FINDING_RECIPES.test(words) && plansRoundShelf(words)),
    id: "plan",
    why: "it sounds like a plan",
  },
  {
    test: /\btag(?:s|ged|ging)?\b|\bcollections?\b|\bgroups?\b|\borgani[sz]e\b|\bterms?\b|\bcategori[sz]e\b/,
    id: "organize",
    why: "it's about tags or collections",
  },
  {
    test: /\brecipes? (?:that|which|for|with)\b|\bworks? well\b|\bdo i have\b|\bmy recipes\b|\bof mine\b|\bwhich of my\b|\bany of my\b/,
    id: "mine",
    why: "it asks which of your recipes fit",
  },
];

/**
 * The rules' guess, or `undefined` when none decides (then the classifier
 * is asked). Deterministic: the same words always guess the same.
 */
export function guessIntent(
  text: string,
): { id: AgentIntent; why: string } | undefined {
  const words = text.toLowerCase().replace(/[’‘]/g, "'");
  for (const rule of RULES) {
    const hit =
      typeof rule.test === "function"
        ? rule.test(words)
        : rule.test.test(words);
    if (hit) return { id: rule.id, why: rule.why };
  }
  return undefined;
}

/**
 * The intents the open loop runs (Da10 b): a line that guesses one of them
 * (a page's address, tagging) sends the whole ask down the loop's path.
 */
const LOOP_INTENTS: ReadonlySet<AgentIntent> = new Set(["any", "organize"]);

/**
 * The asks of an ask that runs one per line (57a), or `undefined` when it
 * runs as one ask, as before 57a: a single line, a heading and its list
 * (Da10 a, `askLines`), or (Da10 b) lines one of which the rules guess as
 * the open loop's — parts can't hold the loop's work, and the loop read
 * such asks whole before.
 */
export function lineAsks(text: string): AskLine[] | undefined {
  const lines = readAskLines(text);
  if (lines.length < 2) return undefined;
  const loop = lines.some((line) => {
    const guess = guessIntent(line.text);
    return guess !== undefined && LOOP_INTENTS.has(guess.id);
  });
  return loop ? undefined : lines;
}

/** The intents whose answer a later part may point back at ("them"). */
export const GIVES_THINGS: ReadonlySet<AgentIntent> = new Set([
  "plan",
  "mine",
  "online",
  "ready",
]);

/**
 * The guess for a whole ask (57a): `guessIntent`'s for one ask (a single
 * line, or what `lineAsks` reads whole); for an ask of several lines (one
 * ask per line), the rules decide in code with no model call (D3) — the
 * first line's intent that a plan runs, else `plan` — so the run reaches
 * the split, which reads each line by its own words and holds nothing when
 * one can't be read (D4). `asks` says how many lines.
 */
export function guessAsk(
  text: string,
): { id: AgentIntent; why: string; asks?: number } | undefined {
  const lines = lineAsks(text);
  if (!lines) {
    /* "Plan three dinners and put them on my list" is the plan's ask: the
     * list's part points back at it (`splitAsk` reads both). */
    const tail = listRefTail(text);
    const head = tail && guessIntent(tail.head);
    if (head && GIVES_THINGS.has(head.id)) return head;
    return guessIntent(text);
  }
  const id =
    lines
      .map((line) => guessIntent(line.text)?.id)
      .find(
        (each): each is AgentIntent =>
          each !== undefined && PLANNED_INTENTS.has(each),
      ) ?? "plan";
  return { id, why: linesWhy(lines.length), asks: lines.length };
}

/**
 * How many asks a picked intent's run splits into (57a, Da11): a plan's
 * intent still splits by lines (`runAsked`), so its choice carries `asks`
 * as the rules' guess does; the loop's never splits.
 */
export function pickedAsks(
  picked: AgentIntent,
  text: string,
): { asks?: number } {
  const asks = PLANNED_INTENTS.has(picked) ? lineAsks(text)?.length : undefined;
  return asks ? { asks } : {};
}

/** "3 asks, one per line" (57a). */
export const linesWhy = (asks: number) => `${asks} asks, one per line`;

/**
 * Dc2-1 (54c review 3): the words an ask for one of the three that write says
 * — one at least, or the model's guess of it is not taken (the open loop
 * runs instead, its writes held as ever). The classifier sees only asks the
 * rules could not place, so "take 10 minutes off the pernil's cook time" or
 * "move the pernil to my list of favorites" may come back "shopping" from
 * it: neither says a word of the list's.
 */
const CHANGE_WORDS: Readonly<
  Partial<Record<AgentIntent, RegExp | ((words: string) => boolean)>>
> = {
  homepage: /\bhome ?page\b|\bfront page\b|\bfeatur(?:e|ed|ing)\b|\bstrip\b/,
  pantry:
    /\bbought\b|\bgot\b|\bpicked up\b|\bgrabbed\b|\bon hand\b|\bpantry\b|\bfridge\b|\bbar\b|\bshelf\b|\bstock\b|\binventory\b|\bout of\b|\bused up\b|\bwhat (?:can|could) (?:i|we) (?:make|mix|cook|bake)\b/,
  shopping:
    /\bshopping\b|\bgrocer(?:y|ies)\b|\blist\b(?! of\b)|\btick\b|\bcheck (?:off|it)\b|\bcross (?:\S+ ){0,4}off\b|\bbuy\b|\bbought\b/,
  /* 65i2: it holds a recipe's update — only an ask `readyAsk` reads. */
  ready: isReadyAsk,
};

/** Whether the model's guess `intent` may stand for `prompt` (Dc2-1). */
export function modelMayGuess(intent: AgentIntent, prompt: string): boolean {
  const words = CHANGE_WORDS[intent];
  const said = prompt.toLowerCase().replace(/[’‘]/g, "'");
  return (
    !words || (typeof words === "function" ? words(said) : words.test(said))
  );
}

/** Why online runs the open loop here: no web search for the plan (Db5). */
export const ONLINE_NO_SEARCH =
  "there is no web search for the plan here (RECIPE_SEARCH_URL): the open loop runs instead";

/** 57d (Dd1): why a follow-up to an online run searches again. */
export const FOLLOW_UP_ONLINE_WHY =
  "a follow-up to a search online: a new selection";

/**
 * 57d (Dd1): the intent a follow-up takes before 51b's Db2 — online when
 * it asks for it, or when the conversation it continues searched online
 * (`followsOnline`) and it named no intent (or `auto`); else `undefined`,
 * and Db2 stands: the loop (`any` asks for it by name).
 */
export function followUpIntent(
  asked: AgentIntentChoice | undefined,
  followsOnline: boolean,
  followsPlan = false,
  /** The follow-up's words: "put them on my list" is the shopping list's. */
  prompt?: string,
): IntentChoice | undefined {
  if (asked === "online") return { id: "online", by: "asked" };
  /* "Put them on my list": about what the conversation gave last. */
  if (
    prompt !== undefined &&
    (asked === undefined || asked === "auto" || asked === "shopping") &&
    listFollowAsk(prompt)
  ) {
    return { id: "shopping", by: "follow-up", why: FOLLOW_UP_LIST_WHY };
  }
  if (followsOnline && (asked === undefined || asked === "auto")) {
    return { id: "online", by: "follow-up", why: FOLLOW_UP_ONLINE_WHY };
  }
  /* 58e2: a follow-up to a whole-day plan plans it again. */
  if (
    followsPlan &&
    (asked === undefined || asked === "auto" || asked === "plan")
  ) {
    return { id: "plan", by: "follow-up", why: FOLLOW_UP_PLAN_WHY };
  }
  return undefined;
}

/** Why "put them on my list" is the shopping list's, whatever came before. */
export const FOLLOW_UP_LIST_WHY =
  "it puts what came before on the shopping list";

/** 58e2: why a follow-up to a whole-day plan plans it again. */
export const FOLLOW_UP_PLAN_WHY =
  "a follow-up to a whole-day plan: the plan again, with your changes";

/**
 * The intent as the start answer says it (51b), before the job runs: the
 * asked one, the rules' guess for `auto` (or `pending` when the model will
 * decide), the loop on a follow-up (Db2) — online again on a follow-up to
 * an online run (57d, Dd1) — and, for online with no web search here, the
 * same `fellBack` the job's result will carry (51b review 5), so the page
 * never names a plan the run won't take.
 */
export function intentAtStart(
  asked: AgentIntentChoice | undefined,
  prompt: string,
  {
    followUp,
    search,
    followsOnline = false,
    followsPlan = false,
  }: {
    followUp: boolean;
    search: boolean;
    followsOnline?: boolean;
    /** 58e2: the conversation made a whole-day plan (`planChain`). */
    followsPlan?: boolean;
  },
): { intent?: IntentChoice; intentPending?: true } {
  const again = followUp
    ? followUpIntent(asked, followsOnline, followsPlan, prompt)
    : undefined;
  if (again) {
    return {
      intent:
        search || again.id !== "online"
          ? again
          : { ...again, fellBack: ONLINE_NO_SEARCH },
    };
  }
  if (asked === undefined) return {};
  if (followUp) {
    return {
      intent:
        asked === "any"
          ? { id: "any", by: "asked" }
          : {
              id: "any",
              by: "default",
              why: "a follow-up continues the conversation",
            },
    };
  }
  const choice: IntentChoice | undefined =
    asked !== "auto"
      ? { id: asked, by: "asked", ...pickedAsks(asked, prompt) }
      : (() => {
          /* 57a: an ask of several lines is settled here, in code. */
          const ruled = guessAsk(prompt);
          return ruled
            ? {
                id: ruled.id,
                by: "rules" as const,
                why: ruled.why,
                ...(ruled.asks ? { asks: ruled.asks } : {}),
              }
            : undefined;
        })();
  if (!choice) return { intentPending: true };
  return {
    intent:
      /* 57a: an ask of several lines runs its parts; an online line with
       * no web search holds nothing and says so (56b), never the loop. */
      choice.id === "online" && !search && !choice.asks
        ? { ...choice, fellBack: ONLINE_NO_SEARCH }
        : choice,
  };
}
