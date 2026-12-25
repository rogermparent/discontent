/**
 * Two to four recipes side by side (`/compare`): their ingredients lined up,
 * brought to one size, and what differs said in a line.
 *
 * `compareSide.ts` reads a recipe into a `CompareSide`; everything here is
 * arithmetic over those, so the page can change size in the browser. The
 * first recipe is the one the others are measured against.
 */
import { fold } from "./fold";
import {
  addAmounts,
  formatAmount,
  isAsNeeded,
  millilitres,
  scaleAmount,
  unitSize,
  type Amount,
} from "./ingredientAmount";
import { nameWords } from "./closeRecipeName";
import { formatMinutes } from "./planTimes";
import { wordDice } from "./wordDice";

export const COMPARE_MAX = 4;

/** `/compare`'s own params: the recipes, and the size when it was changed. */
export const COMPARE_PARAM = "r";
export const COMPARE_SIZE_PARAM = "size";

/** One ingredient line, as a comparison needs it. */
export interface CompareItem {
  /** What it is, as the recipe says it: "unsalted butter". */
  name: string;
  /** The row it belongs in, whatever the variety: "butter" (`kindOf`). */
  kind: string;
  /** The line in plain words, for an amount that can't be read. */
  text: string;
  amount: Amount | null;
  /** The whole line's weight, when it can be worked out. */
  grams?: number;
  optional?: true;
}

export interface CompareSide {
  slug: string;
  name: string;
  image?: string;
  drink: boolean;
  /** What it makes, as written. */
  makes: string;
  /** How many servings, pieces or drinks that is. */
  servings?: { count: number; estimate: boolean };
  /** Flour in it, in grams, and its share of everything weighed. */
  flour?: { grams: number; share: number };
  /** What a drink pours, in ounces, before ice. */
  ounces?: number;
  times: { prep: number; cook: number; total: number };
  oven?: { degrees: number; unit: "F" | "C" };
  /** The other facts from its steps and its drink spec, ready to read. */
  facts: Partial<Record<CompareFactName, string>>;
  items: CompareItem[];
  steps: number;
  /** It has alternatives, and is counted with the first of each. */
  firstOptions?: true;
}

export type CompareFactName =
  "bake" | "chill" | "rest" | "keeps" | "method" | "glass" | "ice" | "garnish";

// --- the recipes in the link -----------------------------------------------

/** The recipes a link names: `?r=a,b`. At most four, each once. */
export function compareSlugs(
  value: string | readonly string[] | null | undefined,
): string[] {
  const text = typeof value === "string" ? value : (value ?? []).join(",");
  const slugs = text
    .split(",")
    .map((slug) => slug.trim())
    .filter((slug) => slug && !/^\.|[/\\\0]/.test(slug));
  return [...new Set(slugs)].slice(0, COMPARE_MAX);
}

export function compareHref(
  slugs: readonly string[],
  size?: CompareSize,
): string {
  const params = [
    ...(slugs.length > 0
      ? [`${COMPARE_PARAM}=${slugs.map(encodeURIComponent).join(",")}`]
      : []),
    ...(size ? [`${COMPARE_SIZE_PARAM}=${size}`] : []),
  ];
  return `/compare${params.length > 0 ? `?${params.join("&")}` : ""}`;
}

// --- one row for one ingredient --------------------------------------------

/**
 * Varieties that belong in one row, each cell saying which it is: a cake on
 * bread flour and one on cake flour differ in their flour, not in having it.
 * A name key (`nameKey`, singular and folded) and its row.
 */
const KINDS: readonly (readonly [RegExp, string])[] = [
  [
    /^(?:(?:all purpose|bread|cake|pastry|self rising|self raising|strong|white|wheat|spelt|unbleached|bleached|plain|00) )*flour$/,
    "flour",
  ],
  [/^(?:(?:unsalted|salted|european style|sweet cream) )+butter$/, "butter"],
  [
    /^(?:(?:kosher|coarse|fine|flaky|sea|table|iodized|diamond crystal|morton|maldon) )+salt$/,
    "salt",
  ],
  [
    /^(?:(?:granulated|superfine|cane|white|organic|coarse) )+sugar$|^sugar$/,
    "sugar",
  ],
  [/^(?:(?:light|dark|golden|soft) )*brown sugar$/, "brown sugar"],
  [/^(?:(?:skim|nonfat|low fat|reduced fat|2|1) )+milk$/, "milk"],
  [
    /^(?:(?:semisweet|semi sweet|bittersweet|dark|milk|white|mini) )*chocolate (?:chip|chunk|morsel)$/,
    "chocolate chip",
  ],
  [
    /^(?:(?:semisweet|semi sweet|bittersweet|unsweetened|dark|baking) )*chocolate(?: bar)?$/,
    "chocolate",
  ],
  [
    /^(?:(?:unsweetened|natural|dutch process|dutch processed|dutched|black) )*cocoa(?: powder)?$/,
    "cocoa powder",
  ],
  [/^(?:vanilla|vanilla extract|vanilla bean paste)$/, "vanilla extract"],
  [/^(?:(?:solid|pack|canned|libby) )*pumpkin(?: puree)?$/, "pumpkin puree"],
  [
    /^(?:(?:instant|active|dry|rapid rise|fast acting|quick rise) )*yeast$/,
    "yeast",
  ],
  [/^(?:(?:white|red|sweet|vidalia|spanish) )+onion$/, "onion"],
  [/^(?:(?:red|green|yellow|orange) )+bell pepper$/, "bell pepper"],
  [/^extra virgin olive oil$/, "olive oil"],
  [
    /^(?:vegetable|canola|neutral|sunflower|safflower|grapeseed|cooking) oil$/,
    "neutral oil",
  ],
  [/^(chicken|beef|vegetable|turkey) (?:stock|broth)$/, "$1 broth"],
  [/^(?:(?:quick|quick cooking|rolled|old fashioned) )*oats?$/, "oats"],
  [/^ground clove$/, "clove"],
  [/^(?:garlic|garlic clove)$/, "garlic"],
  [/^(?:large|extra|extra large|jumbo) egg$/, "egg"],
  [/^(?:london dry|dry|plymouth) gin$/, "gin"],
  [/^(?:(?:white|light|dark|gold|aged|anejo|jamaican|cuban) )+rum$/, "rum"],
  [/^(?:(?:blanco|silver|plata|reposado|joven) )+(tequila|mezcal)$/, "$1"],
  [/^bourbon whiske?y$/, "bourbon"],
  [/^sweet red vermouth$|^red vermouth$/, "sweet vermouth"],
];

/** The row an ingredient's name key belongs in. */
export function kindOf(key: string): string {
  for (const [pattern, kind] of KINDS) {
    if (pattern.test(key)) return key.replace(pattern, kind);
  }
  return key;
}

/** Said one way by one recipe and shorter by another: one thing all the same. */
const SAME_WHEN_ALONE: readonly (readonly [string, string])[] = [
  ["ginger", "ground ginger"],
  ["mustard", "dijon mustard"],
];

/**
 * "chicken breast" and "boneless skinless chicken breast": the shorter name,
 * of two words or more, ends the longer. One word is too little to go by:
 * "milk" ends "coconut milk".
 */
function saysTheSame(a: string, b: string): boolean {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (short.includes(" ") && long.endsWith(` ${short}`)) return true;
  if (long === `${short} cheese`) return true;
  return SAME_WHEN_ALONE.some(
    ([one, other]) => short === one && long === other,
  );
}

// --- sizes -----------------------------------------------------------------

export type CompareSize = "written" | "servings" | "flour" | "pour";

const SIZES: readonly CompareSize[] = ["pour", "flour", "servings", "written"];

/** A cake, a cookie, a bread: at least this much of it is flour. */
const BAKING_FLOUR = 0.2;
/** Less flour than this is a thickener or a dusting. */
const LEAST_FLOUR = 30;

function measureFor(size: CompareSize, side: CompareSide): number | undefined {
  switch (size) {
    case "pour":
      return side.drink ? side.ounces : undefined;
    case "flour":
      return side.flour && side.flour.grams >= LEAST_FLOUR
        ? side.flour.grams
        : undefined;
    case "servings":
      return side.servings?.count;
    default:
      return 1;
  }
}

/** The sizes these recipes can all be brought to, the best one first. */
export function compareSizes(sides: readonly CompareSide[]): CompareSize[] {
  const possible = SIZES.filter((size) =>
    sides.every((side) => (measureFor(size, side) ?? 0) > 0),
  );
  const baked = sides.every((side) => (side.flour?.share ?? 0) >= BAKING_FLOUR);
  return baked
    ? possible
    : [
        ...possible.filter((size) => size !== "flour" && size !== "written"),
        ...possible.filter((size) => size === "flour"),
        "written",
      ];
}

/** What each recipe's amounts are multiplied by; the first is never changed. */
export function compareScales(
  sides: readonly CompareSide[],
  size: CompareSize,
): number[] {
  const base = sides[0] && measureFor(size, sides[0]);
  return sides.map((side) => {
    const own = measureFor(size, side);
    return base && own ? base / own : 1;
  });
}

const about = (value: number) =>
  String(Number(value.toFixed(value < 10 ? 1 : 0)));

/** "Amounts are for 8 servings, as Pumpkin Pie makes." */
export function compareSizeNote(
  sides: readonly CompareSide[],
  size: CompareSize,
): string {
  const [base] = sides;
  if (!base) return "";
  if (size === "pour" && base.ounces) {
    return `Each is brought to the ${about(base.ounces)} oz that ${base.name} pours, before ice.`;
  }
  if (size === "flour" && base.flour) {
    return `Each is brought to the ${Math.round(base.flour.grams)} g of flour in ${base.name}.`;
  }
  if (size === "servings" && base.servings) {
    const { count } = base.servings;
    const noun = sides.every(({ drink }) => drink) ? "drink" : "serving";
    const guessed = sides.some(({ servings }) => servings?.estimate);
    return `Each is brought to ${guessed ? "about " : ""}${about(count)} ${count === 1 ? noun : `${noun}s`}, as many as ${base.name}.`;
  }
  return "Amounts are as each recipe has them.";
}

// --- the table -------------------------------------------------------------

export interface CompareCell {
  /** "1½ cups", "as needed", or the line itself. */
  amount: string;
  /** Which kind it is, when the recipes don't use the same: "bread flour". */
  name?: string;
  /** Against the first recipe: "20% more", "half as much". */
  note?: string;
  /** Worth noticing: another recipe has none, or enough more or less. */
  differs: boolean;
  /** How many of the recipe's lines are added up here. */
  lines: number;
}

export interface CompareRow {
  key: string;
  label: string;
  /** One a recipe, null where it has none. */
  cells: (CompareCell | null)[];
  /** Every recipe has it. */
  shared: boolean;
  /** Nothing to notice: all have it, much the same. */
  same: boolean;
}

interface Row {
  kind: string;
  /** Each recipe's lines of it. */
  items: CompareItem[][];
}

/** Closer than this is the same amount: cups are not that exact. */
const SAME = 0.14;

const has = (row: Row, side: number) => row.items[side].length > 0;

function lineUp(sides: readonly CompareSide[]): Row[] {
  const rows = new Map<string, Row>();
  sides.forEach((side, index) => {
    for (const item of side.items) {
      let row = rows.get(item.kind);
      if (!row) {
        row = { kind: item.kind, items: sides.map(() => []) };
        rows.set(item.kind, row);
      }
      row.items[index].push(item);
    }
  });
  /* Two rows no recipe has both of, and whose names say the same. */
  const out: Row[] = [];
  for (const row of rows.values()) {
    const into = out.find(
      (each) =>
        saysTheSame(each.kind, row.kind) &&
        !sides.some((_, index) => has(each, index) && has(row, index)),
    );
    if (into) {
      into.items = into.items.map((items, index) => [
        ...items,
        ...row.items[index],
      ]);
      if (row.kind.length < into.kind.length) into.kind = row.kind;
    } else {
      out.push(row);
    }
  }
  return out;
}

const unique = (names: readonly string[]) => [...new Set(names)];

/** One amount for a recipe's lines of an ingredient, or none it can add. */
function amountOf(items: readonly CompareItem[]): Amount | null {
  const amounts = items.map(({ amount }) => amount);
  return amounts.some((amount) => amount === null)
    ? null
    : addAmounts(...(amounts as Amount[]));
}

function gramsOf(items: readonly CompareItem[]): number | undefined {
  /* "Butter for the pan" beside a cup of it weighs nothing to speak of. */
  const measured = items.filter(
    ({ amount, grams }) =>
      grams !== undefined || !(amount && isAsNeeded(amount)),
  );
  if (measured.length === 0) return undefined;
  let total = 0;
  for (const { grams } of measured) {
    if (grams === undefined) return undefined;
    total += grams;
  }
  return total;
}

/** An amount in one number, and what may be set beside it. */
function plainMeasure(
  items: readonly CompareItem[],
): { basis: string; value: number } | undefined {
  const amount = amountOf(items);
  if (!amount || amount.parts.length !== 1) return undefined;
  const [part] = amount.parts;
  const ml = millilitres(part);
  if (ml !== undefined) return { basis: "ml", value: ml };
  if (part.size) return undefined;
  return part.family === "count" || part.family === "container"
    ? { basis: `${part.family}:${part.unit}`, value: part.qty }
    : {
        basis: "g",
        value:
          part.qty *
          unitSize(part.unit) *
          (part.family === "us-weight" ? 28.35 : 1),
      };
}

/** Each recipe's amount as a number the others' can be set beside. */
function measures(row: Row, scales: readonly number[]): (number | undefined)[] {
  const scaled = (values: (number | undefined)[]) =>
    values.map((value, index) =>
      value === undefined ? undefined : value * scales[index],
    );
  const plain = row.items.map(plainMeasure);
  const first = plain.find((measure) => measure !== undefined);
  const present = row.items.map((items) => items.length > 0);
  const agree = (values: readonly unknown[]) =>
    values.every((value, index) => value !== undefined || !present[index]);
  /* As written beats worked out: 2 eggs and 3 eggs, not 100 g and 150 g. */
  if (
    agree(plain) &&
    plain.every((measure) => !measure || measure.basis === first?.basis)
  ) {
    return scaled(plain.map((measure) => measure?.value));
  }
  return scaled(row.items.map(gramsOf));
}

/** "twice as much", "20% more", "half as much"; none when much the same. */
export function ratioNote(ratio: number): string | undefined {
  if (!Number.isFinite(ratio) || ratio <= 0) return undefined;
  if (Math.max(ratio, 1 / ratio) < 1 + SAME) return undefined;
  if (ratio > 2.2) return `${about(ratio)}× as much`;
  if (ratio > 1.85) return "twice as much";
  if (ratio > 1) return `${Math.round((ratio - 1) * 20) * 5}% more`;
  if (ratio >= 0.45 && ratio <= 0.55) return "half as much";
  return `${Math.max(5, Math.min(95, Math.round((1 - ratio) * 20) * 5))}% less`;
}

function cellOf(
  items: readonly CompareItem[],
  scale: number,
  drink: boolean,
): Pick<CompareCell, "amount"> {
  const amount = amountOf(items);
  if (!amount) return { amount: items.map(({ text }) => text).join("; ") };
  if (isAsNeeded(amount)) return { amount: "as needed" };
  const text = formatAmount(scaleAmount(amount, scale));
  /* A bar says ounces. */
  return { amount: drink ? text.replaceAll(" fl oz", " oz") : text };
}

export function compareRows(
  sides: readonly CompareSide[],
  scales: readonly number[],
): CompareRow[] {
  const rows = lineUp(sides).map((row): CompareRow => {
    const names = row.items.map((items) =>
      unique(items.map(({ name }) => name)),
    );
    const every = unique(names.flat());
    /* "egg" beside "eggs" is one name; a cell says its own only when the
     * recipes really use different ones. */
    const kinds = unique(every.map((name) => fold(name).replace(/s$/, "")));
    const values = measures(row, scales);
    const cells = row.items.map((items, index): CompareCell | null => {
      if (items.length === 0) return null;
      const value = values[index];
      const base = values[0];
      const note =
        index > 0 && value !== undefined && base !== undefined
          ? ratioNote(value / base)
          : undefined;
      return {
        ...cellOf(items, scales[index], sides[index].drink),
        ...(kinds.length > 1 ? { name: names[index].join(" and ") } : {}),
        ...(note ? { note } : {}),
        differs: false,
        lines: items.length,
      };
    });
    const shared = cells.every(Boolean);
    const known = values.filter((value) => value !== undefined);
    const spread =
      known.length > 1 ? Math.max(...known) / Math.min(...known) : 1;
    const differs = Number.isFinite(spread) && spread >= 1 + SAME;
    cells.forEach((cell, index) => {
      if (cell && (!shared || (differs && values[index] !== undefined))) {
        cell.differs = true;
      }
    });
    return {
      key: row.kind,
      label: kinds.length === 1 ? every[0] : row.kind,
      cells,
      shared,
      same: shared && !differs && kinds.length === 1,
    };
  });
  /* What every recipe has, then what most have, then the rest. */
  const having = ({ cells }: CompareRow) => cells.filter(Boolean).length;
  return rows.sort((a, b) => having(b) - having(a));
}

// --- facts -----------------------------------------------------------------

export interface CompareFact {
  label: string;
  values: string[];
  differs: boolean;
}

const FACTS: readonly [CompareFactName, string][] = [
  ["bake", "Bakes"],
  ["chill", "Chills"],
  ["rest", "Rests"],
  ["keeps", "Keeps"],
  ["method", "Method"],
  ["glass", "Glass"],
  ["ice", "Ice"],
  ["garnish", "Garnish"],
];

/** Times, the oven and what it makes; a line only when a recipe says it. */
export function compareFacts(sides: readonly CompareSide[]): CompareFact[] {
  const minutes = (value: number) => (value > 0 ? formatMinutes(value) : "");
  const rows: [string, string[]][] = [
    ["Makes", sides.map(({ makes }) => makes)],
    ["Total time", sides.map(({ times }) => minutes(times.total))],
    ["Prep", sides.map(({ times }) => minutes(times.prep))],
    ["Cook", sides.map(({ times }) => minutes(times.cook))],
    [
      "Oven",
      sides.map(({ oven }) => (oven ? `${oven.degrees}°${oven.unit}` : "")),
    ],
    ...FACTS.map(([name, label]): [string, string[]] => [
      label,
      sides.map(({ facts }) => facts[name] ?? ""),
    ]),
    ["Steps", sides.map(({ steps }) => (steps > 0 ? String(steps) : ""))],
  ];
  return rows
    .filter(([, values]) => values.some(Boolean))
    .map(([label, values]) => ({
      label,
      values,
      differs: new Set(values.map((value) => fold(value))).size > 1,
    }));
}

// --- in a sentence ---------------------------------------------------------

/** The most of one kind of difference a sentence names. */
const SAID = 3;

function inWords(words: readonly string[], joined = "and"): string {
  return words.length < 2
    ? words.join("")
    : `${words.slice(0, -1).join(", ")} ${joined} ${words[words.length - 1]}`;
}

const fahrenheit = ({ degrees, unit }: { degrees: number; unit: "F" | "C" }) =>
  unit === "F" ? degrees : Math.round((degrees * 1.8 + 32) / 5) * 5;

/**
 * What sets each recipe apart from the first, in a sentence: "Twice the heavy
 * cream and 20% less sugar. Adds maple syrup. No eggs. 25°F hotter, 15 min
 * shorter." The first recipe has none.
 */
export function compareSummary(
  sides: readonly CompareSide[],
  scales: readonly number[],
): string[] {
  const rows = lineUp(sides);
  const labels = new Map(
    compareRows(sides, scales).map(({ key, label }) => [key, label]),
  );
  return sides.map((side, index) => {
    if (index === 0) return "";
    const changes: { text: string; weight: number }[] = [];
    const adds: { text: string; weight: number }[] = [];
    const without: { text: string; weight: number }[] = [];
    for (const row of rows) {
      const label = labels.get(row.kind) ?? row.kind;
      const values = measures(row, scales);
      const weight = Math.abs(
        (gramsOf(row.items[index]) ?? 0) * scales[index] -
          (gramsOf(row.items[0]) ?? 0),
      );
      const counts = (items: readonly CompareItem[]) =>
        items.some(
          ({ amount, optional }) =>
            !optional && !(amount && isAsNeeded(amount)),
        );
      if (has(row, 0) && has(row, index)) {
        const note = ratioNote(values[index]! / values[0]!);
        if (!note) continue;
        const counted = plainMeasure(row.items[0])?.basis === "count:";
        changes.push({
          text: note
            .replace(/^twice as much$/, "twice the")
            .replace(/^half as much$/, "half the")
            .replace(/ as much$/, " the")
            .replace(/less$/, counted ? "fewer" : "less")
            .concat(` ${label}`),
          weight,
        });
      } else if (has(row, index) && counts(row.items[index])) {
        adds.push({ text: label, weight });
      } else if (has(row, 0) && counts(row.items[0])) {
        without.push({ text: label, weight });
      }
    }
    const top = (list: { text: string; weight: number }[]) =>
      [...list]
        .sort((a, b) => b.weight - a.weight)
        .slice(0, SAID)
        .map(({ text }) => text);
    const rest: string[] = [];
    const [base] = sides;
    if (base.oven && side.oven) {
      const hotter = fahrenheit(side.oven) - fahrenheit(base.oven);
      if (Math.abs(hotter) >= 10) {
        rest.push(`${Math.abs(hotter)}°F ${hotter > 0 ? "hotter" : "cooler"}`);
      }
    }
    if (base.times.total > 0 && side.times.total > 0) {
      const longer = side.times.total - base.times.total;
      if (Math.abs(longer) >= Math.max(5, base.times.total * SAME)) {
        rest.push(
          `${formatMinutes(Math.abs(longer))} ${longer > 0 ? "longer" : "shorter"}`,
        );
      }
    }
    const said = [
      inWords(top(changes)),
      adds.length > 0 ? `adds ${inWords(top(adds))}` : "",
      without.length > 0 ? `no ${inWords(top(without), "or")}` : "",
      rest.join(", "),
    ]
      .filter(Boolean)
      .map((text) => `${text[0].toUpperCase()}${text.slice(1)}.`)
      .join(" ");
    return said || "Much the same.";
  });
}

// --- finding another like it -----------------------------------------------

/** Names sharing this much with the first recipe's are worth offering. */
const LIKE = 0.4;

/** The recipes most like `name` by their own names, the closest first. */
export function likeNamed<T extends { name: string }>(
  choices: readonly T[],
  name: string,
  most = 6,
): T[] {
  const words = nameWords(name);
  return choices
    .map((choice) => ({
      choice,
      like: wordDice(words, nameWords(choice.name)),
    }))
    .filter(({ like }) => like >= LIKE)
    .sort((a, b) => b.like - a.like)
    .slice(0, most)
    .map(({ choice }) => choice);
}

/** The recipes whose names have every word typed, those starting so first. */
export function findNamed<T extends { name: string }>(
  choices: readonly T[],
  query: string,
): T[] {
  const typed = fold(query).trim();
  const words = typed.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const starts = (name: string) => (fold(name).startsWith(typed) ? 0 : 1);
  return choices
    .filter(({ name }) => words.every((word) => fold(name).includes(word)))
    .sort((a, b) => starts(a.name) - starts(b.name));
}
