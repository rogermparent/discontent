/**
 * The Suggestions page's ask (66b, Roger 2026-12-18: "all suggestions
 * features should just be on their own page maybe along with the week plan
 * sharing a UI to construct a suggestion request prompt"). One set of
 * choices composes one plain-text ask the curator already reads, and the
 * intent it runs as — handed to `/curator?prompt=…&intent=…` (66a's
 * hand-off), filled in, never started.
 *
 * **Every phrase is one the curator's code reads**, and nothing else: no
 * new intent, no change to `controller/agent/intents/*`. Each line below
 * names the reader; `test/suggestAsk66b.test.ts` runs the composed asks
 * through those readers.
 *
 * - **Tonight** — with what's on hand: "What can I make for dinner
 *   tonight?" (the pantry intent's "what can I make", 54c: it judges
 *   what's on hand); else "Which of my recipes would work for dinner
 *   tonight?" (mine's "which of my", 51c: a search and the judge).
 * - **A few new dishes** — "Find 3 new weeknight recipes I don't already
 *   have" (online: "don't already have", 51b; the count before
 *   "recipes", `askedCount`; "weeknight" is 45 minutes, 63b), then the
 *   wishes: "made with A and B" are musts and "maybe with C" nice (60b's
 *   bound and hedged wishes).
 * - **A week of dinners** — "Plan 5 dinners this week for 2" (plan, and a
 *   one-meal days plan: 58e1's span, 60a; "for 2" the people, 53a), then
 *   the kinds ("fish twice", "a bean or lentil dinner", 63f).
 * - **Whole days** — "Plan 5 days for 2" (58e1: every meal of My days),
 *   then the kinds.
 *
 * Dropped, because nothing reads them where they'd go (Db2): people for
 * Tonight and a few dishes (neither scales), time for plans (63b's
 * weeknight is the online search's), "use what I have" for anything but
 * Tonight (only the pantry intent reads what's on hand, and its words take
 * a plan's ask away from the plan), and a Must for a plan's kinds (a count
 * is a must and a weight nice, by the words: 63f).
 *
 * Browser-safe and pure.
 */

/** What the person wants suggested. */
export const SUGGEST_WHATS = ["tonight", "dishes", "week", "days"] as const;
export type SuggestWhat = (typeof SUGGEST_WHATS)[number];

/** The curator intent each choice runs as (a subset of `AgentIntent`). */
export type SuggestIntent = "pantry" | "mine" | "online" | "plan";

/** A wish for a few new dishes: its words, and whether every pick meets it. */
export interface SuggestWish {
  text: string;
  must: boolean;
}

export interface AskSpec {
  what: SuggestWhat;
  /** Dishes: how many recipes; a week: how many dinners; days: how many days. */
  count: number;
  /** A week or whole days: how many people (My days' by default). */
  people: number;
  /** Tonight: from what's on hand ("What can I make"). */
  onHand: boolean;
  /** A few dishes: 45 minutes or less (63b's "weeknight"). */
  weeknight: boolean;
  /** A few dishes: ingredients or styles, must or nice. */
  wishes: readonly SuggestWish[];
  /** A week or whole days: kinds of dinner (`SUGGEST_KINDS`' words). */
  kinds: readonly string[];
}

/** Each choice's bounds and starting count. */
export const COUNT_BOUNDS: Readonly<
  Record<
    Exclude<SuggestWhat, "tonight">,
    { min: number; max: number; start: number }
  >
> = {
  /* `askedCount` reads up to 10. */
  dishes: { min: 1, max: 10, start: 3 },
  /* A week's dinners. */
  week: { min: 1, max: 7, start: 5 },
  /* `NUMBER_RE` reads 1–14 days. */
  days: { min: 1, max: 14, start: 5 },
};

/** People, as My days bounds them (`MY_DAYS_PEOPLE_MAX`). */
export const PEOPLE_BOUNDS = { min: 1, max: 12 } as const;

/**
 * The kinds offered for a week or whole days: phrasings 63f's
 * `readPlanKind` reads and its tests pin (`curatorPlanKinds.test.ts`). A
 * count makes a must, a weight ("lots of") a nice-to-have.
 */
export const SUGGEST_KINDS = [
  "fish twice",
  "a bean or lentil dinner",
  "a couple of meatless nights",
  "lots of greens",
] as const;

/** Words a wish may not carry: the ask's own punctuation and joins. */
const WISH_JUNK = /[,;:.!?\n]+/g;

/** A wish's words, tidy: one line, no clause breaks, ≤ 60 characters. */
export function wishWords(text: string): string {
  return text.replace(WISH_JUNK, " ").replace(/\s+/g, " ").trim().slice(0, 60);
}

/** "A", "A and B", "A, B and C". */
function andList(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.round(value)));
}

/** The intent each choice runs as. */
export function intentFor(
  spec: Pick<AskSpec, "what" | "onHand">,
): SuggestIntent {
  switch (spec.what) {
    case "tonight":
      return spec.onHand ? "pantry" : "mine";
    case "dishes":
      return "online";
    default:
      return "plan";
  }
}

/** The ask the choices compose, and the intent it runs as. */
export function composeAsk(spec: AskSpec): {
  prompt: string;
  intent: SuggestIntent;
} {
  const intent = intentFor(spec);
  if (spec.what === "tonight") {
    return {
      intent,
      prompt: spec.onHand
        ? "What can I make for dinner tonight?"
        : "Which of my recipes would work for dinner tonight?",
    };
  }
  const { min, max } = COUNT_BOUNDS[spec.what];
  const count = clamp(spec.count, min, max);
  if (spec.what === "dishes") {
    const wishes = spec.wishes
      .map((wish) => ({ ...wish, text: wishWords(wish.text) }))
      .filter((wish) => wish.text !== "");
    const musts = wishes.filter((wish) => wish.must).map((wish) => wish.text);
    const nices = wishes.filter((wish) => !wish.must).map((wish) => wish.text);
    const parts = [
      `Find ${count} new ${spec.weeknight ? "weeknight " : ""}${count === 1 ? "recipe" : "recipes"} I don't already have`,
      ...(musts.length > 0 ? [`made with ${andList(musts)}`] : []),
      ...(nices.length > 0 ? [`maybe with ${andList(nices)}`] : []),
    ];
    return { intent, prompt: parts.join(", ") };
  }
  const people = clamp(spec.people, PEOPLE_BOUNDS.min, PEOPLE_BOUNDS.max);
  const kinds = spec.kinds.filter((kind) =>
    (SUGGEST_KINDS as readonly string[]).includes(kind),
  );
  const head =
    spec.what === "week"
      ? `Plan ${count} ${count === 1 ? "dinner" : "dinners"} this week for ${people}`
      : `Plan ${count} ${count === 1 ? "day" : "days"} for ${people}`;
  return { intent, prompt: [head, ...kinds].join(", ") };
}

/** The choices a page opens with: `people` from My days. */
export function startingSpec(people: number): AskSpec {
  return {
    what: "week",
    count: COUNT_BOUNDS.week.start,
    people: clamp(people, PEOPLE_BOUNDS.min, PEOPLE_BOUNDS.max),
    onHand: true,
    weeknight: false,
    wishes: [],
    kinds: [],
  };
}

/** `/curator` with the ask filled in and its intent picked (66a's hand-off). */
export function suggestHref(prompt: string, intent?: string): string {
  const text = prompt.trim();
  if (!text) return "/curator";
  return `/curator?prompt=${encodeURIComponent(text)}${intent ? `&intent=${intent}` : ""}`;
}
