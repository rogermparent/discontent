/**
 * "Put them on my list": an ask for the shopping list that names nothing of
 * its own, but points at what came just before it (a plan, the recipes a
 * search of yours found) — read in code, no model call — and "replace my
 * shopping list with …", which sets a whole list. Kept light: `guess.ts`, the
 * page and `runs.ts` read it before any run starts. What "them" is, is
 * `before.ts`; what is held, `shopping.ts` and `listReplace.ts`.
 */
import { plainAsk } from "./askWords";

/** Words that may lead an ask and are no part of it. */
const LEAD =
  "(?:(?:please|pls|ok|okay|hey|great|perfect|so|now|then|and|also|can you|could you|would you|will you|i want to|i'?d like to|let'?s)[\\s,]+)*";

/** What closes an ask: "please", "thanks", "now", "too", punctuation. */
const CLOSE =
  /(?:[\s,]+(?:please|pls|thanks|thank you|now|too|as well))*[\s.!?]*$/;

/** What an ask may call what came before: "them", "that plan", "all of it". */
const THEM =
  "(?:(?:all\\s+(?:of\\s+)?|both\\s+(?:of\\s+)?)?(?:it|them|those|these|that|this)(?:\\s+all)?" +
  "|(?:all\\s+(?:of\\s+)?)?(?:the|that|this|those|these|my)\\s+(?:(?:new|whole|meal|same|two|three|four|five|six|seven)\\s+)*" +
  "(?:plan|menu|week|dinners?|lunches|breakfasts?|meals?|recipes?|dishes|ones|lot))";

const THEM_ONLY = new RegExp(`^${THEM}$`);

/** "the ingredients for", "everything I need for", said before "them". */
const FOR_THEM =
  "(?:(?:the\\s+)?(?:ingredients|shopping|stuff|things|groceries)\\s+(?:for|from|of|in)\\s+" +
  "|(?:everything|all|what|whatever)\\s+(?:that\\s+)?(?:i|we)(?:'ll)?\\s+need\\s+for\\s+)?";

/**
 * The list: "my list", "the shopping list", "my Thanksgiving list" — never
 * "the eggs on my list", which is a thing on it.
 */
const LIST =
  "(?:the|my|our)\\s+((?:(?!(?:on|in|from|off|of|with|for|to)\\s)[a-z0-9'&-]+\\s+){0,4}?)list";

/** What a list phrase calls the list, without "shopping" or "grocery". */
function listCalled(words: string | undefined): { list?: string } {
  const called = (words ?? "")
    .replace(/\b(?:shopping|grocery|main)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return called ? { list: called } : {};
}

/** "Put them on my list", as read. */
export interface ListRefAsk {
  /** What it calls them ("them", "that plan"). */
  them: string;
  /** The list it names, when not the main one ("thanksgiving"). */
  list?: string;
}

const REFS: readonly { shape: RegExp; list?: number }[] = [
  {
    shape: new RegExp(
      `^${LEAD}(?:put|add|get|stick|throw|send|move)\\s+${FOR_THEM}(${THEM})\\s+(?:on|onto|to|in)\\s+${LIST}$`,
    ),
    list: 2,
  },
  {
    shape: new RegExp(
      `^${LEAD}(?:shop|buy\\s+(?:the\\s+)?(?:ingredients|stuff|things|groceries|everything|what\\s+(?:i|we)\\s+need))\\s+for\\s+(${THEM})$`,
    ),
  },
  {
    shape: new RegExp(
      `^${LEAD}(?:make|write|give)\\s+(?:me\\s+)?(?:a|the)\\s+(?:shopping|grocery)\\s+list\\s+(?:for|from|of|out of)\\s+(${THEM})$`,
    ),
  },
];

/** The list and the "them" of an ask that names nothing of its own. */
export function listRefAsk(prompt: string): ListRefAsk | undefined {
  const words = plainAsk(prompt).replace(CLOSE, "");
  for (const { shape, list } of REFS) {
    const match = shape.exec(words);
    if (match) {
      return {
        them: match[1],
        ...(list ? listCalled(match[list]) : {}),
      };
    }
  }
  return undefined;
}

/** Whether these words only point back ("them", "that plan"). */
export function pointsBack(words: string): boolean {
  return THEM_ONLY.test(plainAsk(words).replace(CLOSE, ""));
}

/** What parts an ask from one that goes on to the list. */
const TAIL_CUT =
  /(?:\s*[,;.]\s*(?:and\s+then|and|then)?|\s+and\s+then|\s+and|\s+then)\s+/g;

/**
 * An ask that ends by putting what it made on the list: "plan three dinners
 * and put them on my shopping list" — the ask itself, and the part that
 * points back at it.
 */
export function listRefTail(
  prompt: string,
): { head: string; tail: string } | undefined {
  const text = prompt.replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
  for (const cut of text.matchAll(TAIL_CUT)) {
    const head = text.slice(0, cut.index).trim();
    const tail = text.slice(cut.index + cut[0].length).trim();
    if (head && listRefAsk(tail)) return { head, tail };
  }
  return undefined;
}

/** "Replace my shopping list with …", as read. */
export interface ReplaceListAsk {
  /** The list it names, when not the main one. */
  list?: string;
  /** What goes on it, in the ask's words. */
  what: string;
}

const EVERYTHING =
  "(?:(?:everything|all(?:\\s+of\\s+it)?|what'?s|what\\s+is)\\s+on\\s+)?";

/** The whole-list shapes: the list's own words, then what goes on it. */
const REPLACES: readonly RegExp[] = [
  new RegExp(
    `^${LEAD}(?:replace|swap(?:\\s+out)?|trade)\\s+${EVERYTHING}${LIST}\\s+(?:out\\s+)?(?:with|for)\\s+(.+)$`,
  ),
  new RegExp(
    `^${LEAD}(?:start|redo|rebuild)\\s+${LIST}\\s+(?:over|again|from\\s+scratch)\\s+(?:with|as|from)\\s+(.+)$`,
  ),
  new RegExp(
    `^${LEAD}start\\s+over\\s+(?:on\\s+|with\\s+)?${LIST}\\s*(?:,|:|with|as)\\s*(.+)$`,
  ),
  new RegExp(
    `^${LEAD}(?:clear|empty|wipe|scrap)\\s+(?:out\\s+|off\\s+)?${LIST}\\s*(?:,\\s*(?:and\\s+)?(?:then\\s+)?|\\s+and\\s+(?:then\\s+)?|\\s+then\\s+)(?:put|add)\\s+(.+?)(?:\\s+(?:on|onto|to|in)\\s+(?:it|there|(?:the|my|our)\\s+(?:shopping\\s+)?list))?$`,
  ),
  new RegExp(`^${LEAD}make\\s+${LIST}\\s+(?:just|only)\\s+(.+)$`),
];

/**
 * The list and its new contents, when the whole ask is a replacement:
 * "replace the eggs on my list with tofu" swaps one thing, and is not one.
 */
export function replaceListAsk(prompt: string): ReplaceListAsk | undefined {
  const words = plainAsk(prompt).replace(CLOSE, "");
  for (const shape of REPLACES) {
    const match = shape.exec(words);
    if (!match) continue;
    const what = match[2].replace(/[\s,]+instead$/, "").trim();
    if (!what) return undefined;
    return { what, ...listCalled(match[1]) };
  }
  return undefined;
}

/**
 * A replace ask the rules may place without being told it is the list's:
 * "my shopping list", "the list" — never "my guest list", which may be no
 * shopping list at all.
 */
export function saysReplaceList(prompt: string): boolean {
  const ask = replaceListAsk(prompt);
  return (
    ask !== undefined &&
    (ask.list === undefined ||
      /\b(?:shopping|grocery)\b/.test(plainAsk(prompt)))
  );
}

/** Whether a follow-up is the shopping list's, about what came before it. */
export function listFollowAsk(prompt: string): boolean {
  if (listRefAsk(prompt)) return true;
  const replace = replaceListAsk(prompt);
  return replace !== undefined && pointsBack(replace.what);
}
