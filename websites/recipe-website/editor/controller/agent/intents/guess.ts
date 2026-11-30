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
 * - **any** — today's open loop, unchanged.
 *
 * An ask may name its intent, or ask for a guess (`auto`). The guess is
 * these rules first (`guessIntent`, the plan page's mock-up's, tightened
 * to whole words); only when they don't decide does one small model call
 * classify it (`classify.ts`). Unset — or `any` — is today's loop, exactly.
 *
 * Pure and browser-safe: 51d's intent row reads the labels and the guess.
 */

/** The intents a run can take (D1). */
export const AGENT_INTENTS = [
  "online",
  "mine",
  "plan",
  "organize",
  "homepage",
  "pantry",
  "shopping",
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
  any: "Anything",
};

/**
 * How a run's intent was settled: named by the ask (`asked`), guessed by
 * the rules (`rules`) or the model (`model`), or `default` — nothing
 * decided it, so the open loop.
 */
export interface IntentChoice {
  id: AgentIntent;
  by: "asked" | "rules" | "model" | "default";
  /** Why, in a few words ("you said “don't already have”"). */
  why?: string;
  /**
   * The plan could not run here and the open loop ran instead (online
   * with no web search): why.
   */
  fellBack?: string;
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
  test: RegExp;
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
 * online and plan, so "put this week's plan on the shopping list" is the
 * list's (not a plan), "take the chili off" the list's, and "I'm out of
 * eggs" the pantry's. "Bought" is the pantry's: its plan ticks what is on
 * the shopping list and adds the rest to what's on hand (Dc4), as the
 * shopping plan does. "What can I make" is the pantry's too now (the
 * site's "What can I make?" page judges what's on hand), not mine's.
 * "Feature" decides only as the ask's first word ("feature the Christmas
 * cookies"), so "recipes that feature lime" stays mine's.
 */
const RULES: readonly IntentRule[] = [
  {
    /* 51d review 5: the scheme alone, so the example "… https://" with its
     * address still to type is the loop's too, not online's. */
    test: /\bhttps?:\/\//,
    id: "any",
    why: "it names a page",
  },
  {
    test: /\bhome ?page\b|\bfront page\b|\bunfeature\b/,
    id: "homepage",
    why: "it's about the homepage",
  },
  {
    test: /\bshopping\b|\bgrocer(?:y|ies)\b|\b(?:on|onto|to|off|from) (?:the|my|our)(?: [\w'-]+)? list\b|\btake (?:[\w'-]+ ){0,5}off\b/,
    id: "shopping",
    why: "it's about the shopping list",
  },
  {
    test: /\bbought\b|\bpicked up\b|\bon hand\b|\bpantry\b|\bin stock\b|\b(?:ran|run|running|i'?m|we'?re|i am|we are|all) out of\b|\bused up\b|\bwhat (?:can|could) (?:i|we) (?:make|mix|cook|bake)\b/,
    id: "pantry",
    why: "it's about what's on hand",
  },
  {
    test: /^\s*(?:please |can you |could you )?(?:re-?)?feature\b/,
    id: "homepage",
    why: "it's about the homepage",
  },
  {
    test: /\b(?:don'?t|do not|doesn'?t) (?:already )?have\b|\bnew (?:recipes?|ones?|ideas?|dishes)\b|\b(?:online|on the web|from the web|on the internet)\b|\bimport\b|\banother (?:recipe|version)\b|\bnot (?:already )?in my\b/,
    id: "online",
    why: "you asked for recipes you don't have",
  },
  {
    test: /\bplan\b|\bmeal ?plans?\b|\bmenu\b|\b(?:this|next) week\b|\b(?:dinners?|lunches|meals) for\b|\bweek of\b/,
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
    if (rule.test.test(words)) return { id: rule.id, why: rule.why };
  }
  return undefined;
}

/** Why online runs the open loop here: no web search for the plan (Db5). */
export const ONLINE_NO_SEARCH =
  "there is no web search for the plan here (RECIPE_SEARCH_URL): the open loop runs instead";

/**
 * The intent as the start answer says it (51b), before the job runs: the
 * asked one, the rules' guess for `auto` (or `pending` when the model will
 * decide), the loop on a follow-up (Db2) — and, for online with no web
 * search here, the same `fellBack` the job's result will carry (51b
 * review 5), so the page never names a plan the run won't take.
 */
export function intentAtStart(
  asked: AgentIntentChoice | undefined,
  prompt: string,
  { followUp, search }: { followUp: boolean; search: boolean },
): { intent?: IntentChoice; intentPending?: true } {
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
      ? { id: asked, by: "asked" }
      : (() => {
          const ruled = guessIntent(prompt);
          return ruled
            ? { id: ruled.id, by: "rules" as const, why: ruled.why }
            : undefined;
        })();
  if (!choice) return { intentPending: true };
  return {
    intent:
      choice.id === "online" && !search
        ? { ...choice, fellBack: ONLINE_NO_SEARCH }
        : choice,
  };
}
