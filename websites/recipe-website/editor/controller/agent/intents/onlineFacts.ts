/**
 * 63b: wishes read against a page's own facts, pure — its times and its
 * yield — as 58h reads a nutrient number against the page's own label
 * (`pageMeetsNutrient`). The judge's word stands wherever the page states
 * no such fact.
 *
 * **A weeknight is a time (F2).** Roger's runs of 2026-12-09 ("3 weeknight
 * salmon or white fish dinners", "2 ground turkey weeknight dinners"): the
 * judge looked for the word on the page, so a 15-minute Korean ground
 * turkey and a 20-minute pan-seared salmon each "missed" “weeknight”.
 * "Weeknight", "busy night", "school night" and "work night" are read as a
 * time — `WEEKNIGHT_MINUTES` or less, start to finish — and so are the
 * ask's own numbers ("under 30 minutes", "30-minute"). The page's total
 * time is compared, or its prep and cook times added up when it states no
 * total. "Quick", "fast" and "easy" stay the judge's (53g's
 * `UNCHECKED_WORDS`): they name no number, and the judge reads them well.
 *
 * **A side is no whole meal (F9).** "Green vegan salad" passed "works as a
 * whole meal" though its yield says "serves 4 as a side". A wish for a
 * whole meal or a main is read against the yield's own words: "as a side"
 * misses it, "as a main" meets it, anything else is the judge's.
 */
import { fold } from "recipe-website-common/util/fold";

/** What a page's own facts say of a wish: `stated` is the fact in words. */
export interface PageVerdict {
  meets: boolean;
  stated: string;
}

/** A page's time, start to finish, in minutes. */
export interface PageTime {
  minutes: number;
  /** Where it is from: the page's total, or its prep and cook added up. */
  from: "total" | "prep + cook";
  /**
   * Only one of prep and cook is stated: the whole is at least this, so it
   * can miss a limit and never meet one.
   */
  atLeast?: true;
}

/** A page's own facts a wish is read against. */
export interface PageFacts {
  time?: PageTime;
  /** Its yield, as the page says it ("serves 4 as a side"). */
  yielded?: string;
}

/** 63b (F2): a weeknight dinner is ready in this many minutes or less. */
export const WEEKNIGHT_MINUTES = 45;

/** "weeknight", "week night", "busy weeknight", "school night", "work night". */
const WEEKNIGHT =
  /\b(?:week[\s-]?nights?|(?:busy|school|work)[\s-]+(?:week[\s-]?)?nights?)\b/;

/** Words that turn a time into what is not wanted, or into a least. */
const NOT_A_LIMIT =
  /\b(?:no|not|never|isn'?t|aren'?t|doesn'?t|don'?t|without|at least|more than|over (?=\d|an? )|longer than|minimum|or (?:more|longer))\b/;

/** A step's own time is no limit on the whole: "marinate 30 minutes". */
const STEP_TIME =
  /\b(?:marinat\w*|rest(?:s|ed|ing)?|chill\w*|ris(?:e|es|ing)|proof\w*|soak\w*|brin(?:e|es|ed|ing)|simmer\w*|bak(?:e|es|ed|ing)|roast\w*|cook(?:s|ed|ing)? for|freez\w*|overnight)\b/;

/**
 * A part of the time is no limit on the whole (63b review): "under 15
 * minutes of prep", "cook time under 20", "hands-on time under 20", "under
 * 10 minutes active time". Such a number is the judge's.
 */
const PART_TIME =
  /\b(?:prep|prepping|preparation|cook(?:ing)? time|of cooking|active|hands[\s-]?on|hands[\s-]?off|chopping)\b/;

const TIME_NUMBER = String.raw`(\d+(?:\.\d+)?|half an|an?|one|two|three)`;
/**
 * A length of time: "30 minutes", "an hour", "1 hour 15 minutes", "an hour
 * and a half", "1.5 hours". Groups: the number, its unit, the minutes after
 * an hour, "a half".
 */
const DURATION = String.raw`${TIME_NUMBER}[\s-]*(minutes?|mins?|hours?|hrs?)\b(?:\s+(?:and\s+)?(?:(\d+)\s*(?:minutes?|mins?)\b|(a half)\b))?`;

/** "under 30 minutes", "in 30 min or less", "within an hour". */
const LIMIT_BEFORE = new RegExp(
  String.raw`\b(?:under|within|in|less than|at most|up to|max(?:imum)?(?: of)?|ready in|done in)\s+(?:about\s+|around\s+|just\s+)?${DURATION}`,
);
/** "30 minutes or less", "30 min max", "45 minutes tops". */
const LIMIT_AFTER = new RegExp(
  String.raw`\b${DURATION}\s+(?:or (?:less|under|fewer|quicker|faster)|max(?:imum)?|tops|total|start to finish)\b`,
);
/** "30-minute", "30 minute meals", "30-minute weeknight dinners": the wish opens with it. */
const LIMIT_WHOLE = new RegExp(
  String.raw`^${DURATION}(?:\s+(?:week[\s-]?night|busy|school|work|night|easy|quick|simple))*(?:\s+(?:meals?|dinners?|suppers?|lunch(?:es)?|recipes?|dish(?:es)?))?$`,
);

const NUMBER_WORDS: Readonly<Record<string, number>> = {
  a: 1,
  an: 1,
  one: 1,
  "half an": 0.5,
  two: 2,
  three: 3,
};

/** A `DURATION` match's minutes, or `undefined` when it is no limit. */
function minutesOf(match: RegExpExecArray): number | undefined {
  const [, amount, unit, extra, half] = match;
  const word = NUMBER_WORDS[amount];
  const number = word ?? Number(amount);
  if (!Number.isFinite(number) || number <= 0) return undefined;
  /* "a minute" is no limit anyone sets; "an hour" is. */
  const hours = /^h/.test(unit);
  if (!hours && word !== undefined) return undefined;
  /* "30 minutes 10 minutes" is no length of time. */
  if (!hours && (extra || half)) return undefined;
  const minutes = Math.round(
    (hours ? number * 60 : number) +
      (extra ? Number(extra) : 0) +
      (half ? 30 : 0),
  );
  return minutes >= 5 && minutes <= 24 * 60 ? minutes : undefined;
}

/** A wish that is a time limit on the whole recipe. */
export interface TimeWish {
  /** At most this many minutes, start to finish. */
  max: number;
  /**
   * The word the limit was read from ("weeknight"), when the ask gave no
   * number: the answer says how it was read.
   */
  word?: string;
}

/** Text as the time readings take it. */
function timeText(text: string): string {
  return fold(text)
    .replace(/[‘’]/g, "'")
    .replace(/[–—]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * 63b (F2): a wish's time limit, or `undefined` when it is none: the ask's
 * own number ("under 30 minutes", "30 minutes or less", "30-minute meals",
 * "ready in an hour", "under 1 hour 30 minutes"), else a weeknight's
 * (`WEEKNIGHT_MINUTES`) — and with both, the ask's number when it is the
 * lower ("30-minute weeknight dinners" is 30). Never a negation or a least
 * ("not a weeknight thing", "at least 8 hours", "2 hours or more"), a
 * step's time ("marinate 30 minutes") or a part's ("under 15 minutes of
 * prep", "hands-on time under 20").
 */
export function timeWish(constraint: string): TimeWish | undefined {
  const words = timeText(constraint);
  /* "no more than 30 minutes" is a limit, its "no" no negation. */
  const plain = words.replace(/\bno more than\b/g, "at most");
  if (!words || NOT_A_LIMIT.test(plain)) return undefined;
  let stated: number | undefined;
  if (!STEP_TIME.test(plain) && !PART_TIME.test(plain)) {
    const match =
      LIMIT_BEFORE.exec(plain) ??
      LIMIT_AFTER.exec(plain) ??
      LIMIT_WHOLE.exec(plain);
    stated = match ? minutesOf(match) : undefined;
  }
  const night = WEEKNIGHT.exec(words);
  if (night && (stated === undefined || stated > WEEKNIGHT_MINUTES)) {
    return { max: WEEKNIGHT_MINUTES, word: night[0].replace(/-/g, " ") };
  }
  return stated !== undefined ? { max: stated } : undefined;
}

/**
 * 63b review: a time an ask states that its read left in the subject or
 * dropped ("2 ground turkey weeknight dinners" read as the subject "ground
 * turkey weeknight dinners"), as a wish's words — "weeknight", "under 30
 * minutes" — or `undefined`. Read clause by clause, so "I don't already
 * have" negates nothing, and never from a clause that negates it ("not
 * just weeknight food").
 */
export function askTimeWish(ask: string): string | undefined {
  for (const clause of timeText(ask).split(/[.,;!?\n]|\bbut\b|\bthat\b/)) {
    const words = clause.trim();
    const night = WEEKNIGHT.exec(words);
    const before = night ? words.slice(0, night.index) : "";
    if (
      night &&
      !/\b(?:no|not|never|isn'?t|aren'?t)\s+(?:\S+\s+){0,2}$/.test(before)
    ) {
      return night[0].replace(/-/g, " ");
    }
    const plain = words.replace(/\bno more than\b/g, "at most");
    if (
      NOT_A_LIMIT.test(plain) ||
      STEP_TIME.test(plain) ||
      PART_TIME.test(plain)
    ) {
      continue;
    }
    const match = LIMIT_BEFORE.exec(plain) ?? LIMIT_AFTER.exec(plain);
    if (match && minutesOf(match) !== undefined) return match[0].trim();
  }
  return undefined;
}

/**
 * A subject without its weeknight words (63b review): "ground turkey
 * weeknight dinners" → "ground turkey dinners". Unchanged when nothing
 * else is left.
 */
export function withoutTimeWords(subject: string): string {
  const rest = subject
    .replace(
      /\b(?:(?:busy|school|work)[\s-]+)?week[\s-]?nights?\b|\b(?:busy|school|work)[\s-]+nights?\b/gi,
      " ",
    )
    .replace(/\s+/g, " ")
    .trim();
  return rest || subject;
}

const positive = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : undefined;

/**
 * A draft's time, start to finish (63b, F2): its total, else its prep and
 * cook times added up; with only one of those, a least (`atLeast`).
 * `undefined` when the page states no time.
 */
export function draftTime(
  draft: Record<string, unknown>,
): PageTime | undefined {
  const total = positive(draft.totalTime);
  if (total !== undefined) return { minutes: total, from: "total" };
  const prep = positive(draft.prepTime);
  const cook = positive(draft.cookTime);
  if (prep === undefined && cook === undefined) return undefined;
  return {
    minutes: (prep ?? 0) + (cook ?? 0),
    from: "prep + cook",
    ...(prep === undefined || cook === undefined
      ? { atLeast: true as const }
      : {}),
  };
}

/** "25 min", "1 h 10 min". */
function minutesWords(minutes: number): string {
  const whole = Math.round(minutes);
  if (whole < 90) return `${whole} min`;
  const rest = whole % 60;
  return `${Math.floor(whole / 60)} h${rest ? ` ${rest} min` : ""}`;
}

/** A page's time in words: "25 min", "50 min prep + cook". */
export function timeWords(time: PageTime): string {
  if (time.from === "total") return minutesWords(time.minutes);
  return time.atLeast
    ? `at least ${minutesWords(time.minutes)}`
    : `${minutesWords(time.minutes)} prep + cook`;
}

/**
 * 63b (F2): a page's own time against a time wish. `undefined` — the
 * judge's word — when the page states none, or only a part that is within
 * the limit (the rest is unknown).
 */
export function timeVerdict(
  wish: TimeWish,
  time: PageTime | undefined,
): PageVerdict | undefined {
  if (!time) return undefined;
  const meets = time.minutes <= wish.max;
  if (meets && time.atLeast) return undefined;
  return { meets, stated: `takes ${timeWords(time)}` };
}

/** A wish for a dish that is the meal: "works as a whole meal", "as a main". */
const WHOLE_MEAL =
  /\b(?:(?:whole|full|complete|entire|proper)\s+meals?|meals?[\s-](?:sized?|worthy)|meals? (?:on|in) (?:its|their) own|(?:as|is|are|be) (?:a|an|the) (?:main|mains|main course|main dish|entree|meal|dinner)(?! (?:party|parties|train|table|roll|rolls|plan|prep|kit))|for (?:a|an|the) (?:main|mains|main course|main dish|entree)|main[\s-](?:course|dish)(?:es)?)\b/;
const NOT_WANTED =
  /\b(?:no|not|never|isn'?t|aren'?t|doesn'?t|don'?t|without)\b/;

/** 63b (F9): whether a wish asks for a dish that is the whole meal. */
export function wholeMealWish(constraint: string): boolean {
  const words = fold(constraint).replace(/[‘’]/g, "'");
  return WHOLE_MEAL.test(words) && !NOT_WANTED.test(words);
}

/** A yield that says what the dish is served as. */
const YIELD_MAIN =
  /\bas (?:a |an |the )?(?:main|mains|main course|main dish|entree|meal|light meal|lunch|dinner)\b|\bmain[\s-](?:course|dish) (?:servings?|portions?)\b/;
const YIELD_SIDE =
  /\bas (?:a |an |the )?(?:side|sides|side dish|side salad|starter|appetizer|appetiser|accompaniment|snack|garnish|topping)\b|\bside[\s-]?(?:dish)? (?:servings?|portions?)\b|\bside[\s-]dish(?:es)?\b/;

/**
 * 63b (F9): a page's own yield against a whole-meal wish: "serves 4 as a
 * side" misses it, "serves 2 as a main (or 4 as a side)" meets it.
 * `undefined` — the judge's word — when the yield says neither.
 */
export function wholeMealVerdict(
  yielded: string | undefined,
): PageVerdict | undefined {
  const said = (yielded ?? "").replace(/\s+/g, " ").trim();
  const words = fold(said);
  if (!words) return undefined;
  const stated = `its yield says “${said.slice(0, 60)}”`;
  if (YIELD_MAIN.test(words)) return { meets: true, stated };
  if (YIELD_SIDE.test(words)) return { meets: false, stated };
  return undefined;
}

/** How a wish is read against a page's own facts. */
export type FactCheck = (page: PageFacts) => PageVerdict | undefined;

/**
 * 63b: the check of a wish read against a page's own facts — a time limit
 * (F2), a whole meal (F9) — or `undefined` when it is neither.
 */
export function factCheck(constraint: string): FactCheck | undefined {
  const time = timeWish(constraint);
  if (time) return (page) => timeVerdict(time, page.time);
  if (wholeMealWish(constraint)) {
    return (page) => wholeMealVerdict(page.yielded);
  }
  return undefined;
}

/**
 * A wish as the judge is shown it (63b, F2): a time read from a word says
 * its limit, so a page with no times is judged on the same reading. Any
 * other wish is its own words.
 */
export function judgeWords(constraint: string): string {
  const time = timeWish(constraint);
  return time?.word
    ? `${constraint} (a time: ready in about ${time.max} minutes or less, start to finish — judge it by the recipe's time, never by whether the page says “${time.word}”)`
    : constraint;
}

/**
 * The answer's line on how a word was read as a time (63b, F2), or
 * `undefined` with no such wish: "I read “weeknight” as ready in 45
 * minutes or less, by each page's own times."
 */
export function timeReadingNote(
  constraints: readonly string[],
): string | undefined {
  const read = constraints.flatMap((constraint) => {
    const time = timeWish(constraint);
    return time?.word ? [{ constraint, max: time.max }] : [];
  });
  if (read.length === 0) return undefined;
  return `I read ${read.map((item) => `“${item.constraint}”`).join(" and ")} as ready in ${read[0].max} minutes or less, by each page's own times.`;
}

/**
 * What a page states of a wish it misses, as the answer says it in
 * brackets: a nutrient's is a serving's ("12 g protein a serving", 58h); a
 * time's or a yield's is said as it is ("takes 1 h 10 min").
 */
export function statedNote(stated: string): string {
  return /^(?:takes |its yield says )/.test(stated)
    ? stated
    : `${stated} a serving`;
}
