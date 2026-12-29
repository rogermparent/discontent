/**
 * Chop once for several dishes (docs/plan-changes.md): what a plan's recipes
 * ask to be cut the same way, added up. "Chop 4 onions: 1 for Monday, 3 for
 * Wednesday".
 *
 * - **Only plain cuts are added**, and only like with like: minced, sliced and
 *   finely chopped each stay apart. Chopped and diced are one job. A line that
 *   gives a size ("into 1-inch pieces"), a choice of cuts, or something bought
 *   ready ("1 can diced tomatoes") is left out.
 * - **Amounts are never guessed.** A line whose amount can't be read is listed
 *   on its day and not in the sum; "2 onions" and "1 cup onion" stay side by
 *   side.
 * - **Only what keeps is cut ahead** (`KEEPS`), and only for as many days as
 *   its source says. Anything else is one job only for dishes of the same day.
 * - Read from the ingredient lines. A recipe that says "1 onion" there and
 *   "dice the onion" in a step is not seen.
 *
 * Pure, and safe in the browser.
 */
import type { GroupItem, Recipe } from "../controller/types";
import type { Fills } from "./fills";
import type { Picks } from "./alternatives";
import {
  addAmounts,
  formatAmount,
  parseAmount,
  scaleAmount,
  type Amount,
  type AmountPart,
} from "./ingredientAmount";
import { fold } from "./fold";
import { planStart, rowDays, type PlanWhen } from "./planCalendar";
import { isLeftoverRow } from "./planDayItems";
import { planSlots } from "./planMove";
import { scaleNumber, tickKeys } from "./planPage";
import { recipeLines } from "./shoppingLines";
import { isNamed, lineFor, shoppingNameOf } from "./shoppingView";

// --- how long it keeps -------------------------------------------------------------

/** Where the days come from. Read 25 December 2026. */
export const KEEPS_SOURCES = {
  prep: {
    name: "Maricopa County Public Health, Meal Prep Vegetables",
    href: "https://www.maricopa.gov/6881/Meal-Prep-Vegetables",
  },
  storage: {
    name: "Ohio State University Extension, HYG-5403",
    href: "https://ohioline.osu.edu/factsheet/HYG-5403",
  },
} as const;

type KeepsSource = keyof typeof KEEPS_SOURCES;

interface Keeps {
  days: number;
  source: KeepsSource;
}

/**
 * Days in the fridge once cut, in a closed container. "Up to a week" is
 * counted as 5 and "2 to 4 days" as 2, the careful end; grated hard cheese's
 * two weeks as 7, which is as long as a plan looks ahead; shredded cabbage's
 * "1 to 2 days" as 1. Potatoes are in the
 * source but brown unless kept under water, so they are not here. Nor is
 * garlic: only garlic in oil has a stated time.
 */
const KEEPS: readonly [names: RegExp, keeps: Keeps, cuts?: RegExp][] = [
  [
    /^(?!green ).*\bonion$|\b(?:carrot|celery|celery (?:stalk|rib)|broccoli|cauliflower|asparagus|beet|brussels? sprout|green bean|(?:butternut|acorn|winter|kabocha) squash)$/,
    { days: 5, source: "prep" },
  ],
  [
    /\b(?:bell pepper|mushroom|zucchini|eggplant|cucumber|(?:yellow|summer) squash)$/,
    { days: 2, source: "prep" },
  ],
  [
    /\b(?:cheddar|gouda|swiss|gruyere|parmesan|pecorino|pecorino romano|romano|asiago)(?: cheese)?$/,
    { days: 7, source: "storage" },
    /^(?:finely grate|grate|shred)$/,
  ],
  [/\bcabbage$/, { days: 1, source: "storage" }, /^shred$/],
];

function keepsOf(name: string, cut: Cut): Keeps | undefined {
  return KEEPS.find(
    ([names, , cuts]) => names.test(name) && (!cuts || cuts.test(cut)),
  )?.[1];
}

// --- the cut -----------------------------------------------------------------------

export type Cut =
  | "chop"
  | "finely chop"
  | "roughly chop"
  | "mince"
  | "slice"
  | "thinly slice"
  | "grate"
  | "finely grate"
  | "shred"
  | "julienne";

const CUTS: Record<string, Cut> = {
  chopped: "chop",
  diced: "chop",
  minced: "mince",
  sliced: "slice",
  grated: "grate",
  shredded: "shred",
  julienned: "julienne",
};
const CUT_WORD =
  /(?:\b(finely|fine|roughly|rough|coarsely|thinly|thin)[ -])?\b(chopped|diced|minced|sliced|grated|shredded|julienned)\b(?: (finely|coarsely|roughly|thinly|thin)\b)?/g;
/** Said with another cut, a size or a shape: not one plain job. */
const NOT_PLAIN =
  /\b(?:cut|cubed|cubes?|slivered|slivers|halved|quartered|wedges|crushed|mashed|torn|thickly|thick|inch|inches|cm|mm|into|strips|pieces|matchsticks|rings|rounds|half-rounds|lengthwise|crosswise|diagonally)\b|\d\s*["”″]/;
/** Bought that way, or cut after it is cooked. */
const NOT_BY_HAND =
  /\b(?:can|cans|canned|tins?|tinned|jars?|jarred|frozen|bags?|bagged|packages?|packaged|pkg|store[ -]bought|pre[ -]?\w+ed|cooked|roasted|pickled|dried|sun-dried|leftover|caramelized|fried|crispy|smoked|melted|drained|deli|pinch|dash)\b/;

/** The plain cut a line asks for, or `undefined`. */
export function readCut(line: string): Cut | undefined {
  const text = fold(line);
  if (NOT_PLAIN.test(text) || NOT_BY_HAND.test(text)) return undefined;
  const cuts = new Set<Cut>();
  for (const [, before, word, after] of text.matchAll(CUT_WORD)) {
    const cut = CUTS[word];
    const how = before ?? after ?? "";
    if (/^fine/.test(how) && (cut === "chop" || cut === "grate")) {
      cuts.add(`finely ${cut}`);
    } else if (/^(?:rough|coarse)/.test(how) && cut === "chop") {
      cuts.add("roughly chop");
    } else if (/^(?:thin|fine)/.test(how) && cut === "slice") {
      cuts.add("thinly slice");
    } else cuts.add(cut);
  }
  return cuts.size === 1 ? [...cuts][0] : undefined;
}

/** One line of a recipe to be cut. */
export interface CutLine {
  cut: Cut;
  /** What it is, as the shopping list keys and names it. */
  key: string;
  name: string;
  /** The line, and its index in the recipe's ingredients: the cook view's tick. */
  text: string;
  line: number;
  /** For one batch; absent where the line gives none that can be read. */
  amount?: Amount;
  /** The line says "diced". */
  diced?: true;
}

const IN_UNITS = / (clove|stalk|rib)$/;

/**
 * "3 garlic cloves" and "3 cloves garlic" are one thing said two ways, and so
 * are "2 celery ribs" and "2 stalks celery".
 */
function sameThing(
  key: string,
  name: string,
  amount: Amount | null,
): Pick<CutLine, "key" | "name" | "amount"> {
  const unit = IN_UNITS.exec(name)?.[1];
  const parts = (amount?.parts ?? []).map((part): AmountPart => {
    const counted = part.unit || unit;
    return counted === part.unit && counted !== "rib"
      ? part
      : {
          ...part,
          unit: counted === "rib" ? "stalk" : (counted ?? ""),
          ...(counted ? { family: "container" as const } : {}),
        };
  });
  return {
    key: key.replace(IN_UNITS, ""),
    name: name.replace(IN_UNITS, ""),
    ...(parts.length > 0 ? { amount: { parts } } : {}),
  };
}

/**
 * What a recipe's lines ask to be cut, on the path a plan's row cooks.
 * Garnishes and other optional lines are left out.
 */
export function readCuts(
  recipe: Pick<Recipe, "ingredients" | "instructions">,
  { picks, fills }: { picks?: Picks; fills?: Fills } = {},
): CutLine[] {
  return recipeLines(recipe, picks, fills).flatMap(
    ({ text, line, optional }): CutLine[] => {
      const cut = optional ? undefined : readCut(text);
      if (!cut) return [];
      const { key, label } = shoppingNameOf(text);
      if (!isNamed(key)) return [];
      return [
        {
          cut,
          ...sameThing(key, label, parseAmount(text)),
          text,
          line,
          ...(/\bdiced\b/i.test(text) ? { diced: true as const } : {}),
        },
      ];
    },
  );
}

// --- the plan ----------------------------------------------------------------------

/** A plan's row as this reads it. */
export interface CutRow {
  item: GroupItem;
  recipe?: { slug: string; name: string; cuts?: readonly CutLine[] };
}

/** One dish's share of a job. */
export interface CutUse {
  /** The plan's row, and its tick key (`tickKeys`). */
  row: number;
  rowKey: string;
  recipe: { slug: string; name: string };
  /** The plan's day, and its name; absent where the plan says none. */
  day?: number;
  dayName?: string;
  text: string;
  line: number;
  /** At the row's scale. */
  amount?: Amount;
}

/** One thing to cut in one go. */
export interface CutJob {
  /** Its tick: the same while the plan's days and dishes are. */
  key: string;
  cut: Cut;
  name: string;
  /** "Chop 4 onions". */
  title: string;
  /** The day to do it: the first that needs it. */
  day?: number;
  dayName?: string;
  /** Together, without the shares that have no amount. */
  total: Amount;
  uses: CutUse[];
  /** Days it keeps in the fridge; absent when it is all for one day. */
  keeps?: Keeps;
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function jobOf(
  lines: ReadonlyArray<CutLine & { use: CutUse }>,
  keeps: Keeps | undefined,
): CutJob {
  const [first] = lines;
  const uses = lines.map(({ use }) => use);
  const known = uses.flatMap(({ amount }) => (amount ? [amount] : []));
  const total = addAmounts(...known);
  const verb =
    first.cut === "chop" && lines.every(({ diced }) => diced)
      ? "dice"
      : first.cut;
  const what =
    known.length > 0
      ? lineFor(
          first.name,
          total,
          lines.map(({ text }) => text),
        )
      : first.name;
  const { day, dayName } = first.use;
  return {
    key: `${first.cut}|${first.key}|${uses.map(({ rowKey, day: on, line }) => `${rowKey}:${on ?? ""}:${line}`).join(",")}`,
    cut: first.cut,
    name: first.name,
    title: `${capital(verb)} ${what}`,
    ...(day !== undefined ? { day, dayName } : {}),
    total,
    uses,
    ...(keeps && uses.some((use) => use.day !== day || day === undefined)
      ? { keeps }
      : {}),
  };
}

/**
 * What a plan's dishes can have cut in one go, the earliest first: each cut of
 * each thing that two or more rows share, within the days it keeps, counted
 * from the first day that needs it. A leftover row was cooked already.
 */
export function prepOnce(
  when: PlanWhen,
  rows: readonly CutRow[],
  now?: number,
): CutJob[] {
  const items = rows.map(({ item }) => item);
  const keys = tickKeys(items);
  const dates = rowDays(when, items, now);
  let slots: Array<{ day: number; name?: string } | undefined> = planSlots(
    items,
    planStart(when, items, now),
  );
  /* One dinner, on a day the plan states: all of it is that day's. */
  if (slots.every((slot) => !slot) && dates.every(Boolean)) {
    slots = items.map(() => ({ day: 1 }));
  }
  const dated = slots.some(Boolean);

  const groups = new Map<string, Array<CutLine & { use: CutUse }>>();
  rows.forEach(({ item, recipe }, row) => {
    if (!recipe?.cuts?.length || isLeftoverRow(item, items)) return;
    const slot = slots[row];
    /* A row that says no day, in a plan that has them, can't be placed. */
    if (dated && !slot) return;
    for (const cut of recipe.cuts) {
      const key = `${cut.cut}|${cut.key}`;
      const amount =
        cut.amount && scaleAmount(cut.amount, scaleNumber(item.scale));
      groups.set(key, [
        ...(groups.get(key) ?? []),
        {
          ...cut,
          use: {
            row,
            rowKey: keys[row],
            recipe: { slug: recipe.slug, name: recipe.name },
            ...(slot
              ? { day: slot.day, ...(slot.name ? { dayName: slot.name } : {}) }
              : {}),
            text: cut.text,
            line: cut.line,
            ...(amount ? { amount } : {}),
          },
        },
      ]);
    }
  });

  const jobs: CutJob[] = [];
  for (const lines of groups.values()) {
    const keeps = keepsOf(lines[0].name, lines[0].cut);
    /* No days and no telling how long it keeps: nothing to say. */
    if (!dated && !keeps) continue;
    const left = [...lines].sort((a, b) => (a.use.day ?? 0) - (b.use.day ?? 0));
    while (left.length > 0) {
      const until = (left[0].use.day ?? 0) + (keeps?.days ?? 0);
      const reach = left.findIndex(({ use }) => (use.day ?? 0) > until);
      const batch = left.splice(0, reach < 0 ? left.length : reach);
      if (new Set(batch.map(({ use }) => use.row)).size > 1) {
        jobs.push(jobOf(batch, keeps));
      }
    }
  }
  return jobs.sort(
    (a, b) =>
      (a.day ?? 0) - (b.day ?? 0) ||
      a.name.localeCompare(b.name) ||
      a.cut.localeCompare(b.cut),
  );
}

/**
 * Whose it is: "1 for Monday, 3 for Wednesday", by day; by dish where it is
 * all for one day or the plan has none. "some for" where a line gave no amount.
 */
export function sharesLine({ uses }: Pick<CutJob, "uses">): string {
  const byDay =
    uses.every(({ dayName }) => dayName) &&
    new Set(uses.map(({ day }) => day)).size > 1;
  const shares = new Map<string | number, CutUse[]>();
  for (const use of uses) {
    const whose = byDay ? use.day! : use.recipe.slug;
    shares.set(whose, [...(shares.get(whose) ?? []), use]);
  }
  return [...shares.values()]
    .map((theirs) => {
      const who = byDay ? theirs[0].dayName : theirs[0].recipe.name;
      const known = theirs.flatMap(({ amount }) => (amount ? [amount] : []));
      const some = known.length < theirs.length;
      const amount =
        known.length === 0
          ? "some"
          : `${formatAmount(addAmounts(...known))}${some ? " and some" : ""}`;
      return `${amount} for ${who}`;
    })
    .join(", ");
}

/** "Keeps 5 days in the fridge". */
export function keepsLine({
  keeps,
}: Pick<CutJob, "keeps">): string | undefined {
  return keeps && `Keeps ${keeps.days} days in the fridge`;
}

// --- for the page ---------------------------------------------------------------------

/** A job as the plan page shows it: worked out where the recipes are. */
export interface ChopView {
  key: string;
  /** "Chop 4 onions". */
  title: string;
  /** "1 for Monday, 3 for Wednesday". */
  shares: string;
  /** The day to do it, where the plan names its days. */
  dayName?: string;
  /** "Keeps 5 days in the fridge", and where that is from. */
  keeps?: string;
  source?: { name: string; href: string };
}

export function chopViews(jobs: readonly CutJob[]): ChopView[] {
  return jobs.map((job) => {
    const keeps = keepsLine(job);
    return {
      key: job.key,
      title: job.title,
      shares: sharesLine(job),
      ...(job.dayName ? { dayName: job.dayName } : {}),
      ...(keeps ? { keeps, source: KEEPS_SOURCES[job.keeps!.source] } : {}),
    };
  });
}
