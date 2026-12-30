/**
 * Any number of recipes for one dish, compared (`@discontent/cms/compare`'s
 * first kind): each brought to one size, their ingredients lined up as
 * `/compare` lines them up (`compareRecipes.ts`), then what they do, for how
 * long and how hot.
 *
 * `compareSetSide.ts` reads a recipe into a `SetSide`; everything here is
 * arithmetic over those, so a result can change size in the browser.
 *
 * Where `/compare` measures each recipe from the first, a set has no first:
 * each is set beside what is usual among them.
 */
import type {
  ComparedField,
  Difference,
  Sheet,
  SheetCell,
  SheetField,
} from "@discontent/cms/compare/sheet";
import { SAME_RATIO, ratioNote } from "@discontent/cms/compare/words";
import type { CompareMove } from "./compareMoves";
import {
  cellOf,
  compareRows,
  fahrenheit,
  gramsOf,
  lineUp,
  measured,
  type CompareLines,
  type CompareSide,
} from "./compareRecipes";
import { isAsNeeded } from "./ingredientAmount";
import { formatMinutes } from "./planTimes";

/** A fact, with the step that says it. */
export interface SetFact {
  value: number;
  text: string;
  step: number;
}

export interface SetSide extends CompareSide {
  /** What all its weighed lines come to, in grams. */
  weight?: number;
  /** Lines with an amount that couldn't be weighed. */
  unweighed: string[];
  pan?: { text: string; room: number; step?: number };
  bake?: SetFact;
  chill?: SetFact;
  rest?: SetFact;
  ovenStep?: number;
  moves: CompareMove[];
  /** Its lines in plain words, by id: `i3` an ingredient, `s4` a step. */
  lines: { id: string; text: string }[];
}

/** An ingredient line's id, and a step's (the recipe page's number). */
export const ingredientLineId = (line: number) => `i${line + 1}`;
export const stepLineId = (step: number) => `s${step}`;

/** What a line's id is on the recipe's page: `/recipe/<slug>#step-4`. */
export function lineAnchor(id: string): string {
  return id.startsWith("s")
    ? `step-${id.slice(1)}`
    : `ingredient-${id.slice(1)}`;
}

/** "ingredient", "step 4": where a quoted line is from. */
export const linePlace = (id: string) =>
  id.startsWith("s") ? `step ${id.slice(1)}` : "ingredient";

// --- sizes -------------------------------------------------------------------

export type SetSize =
  "weight" | "pour" | "flour" | "pan" | "servings" | "written";

/** Less flour than this is a thickener or a dusting. */
const LEAST_FLOUR = 30;
/** A batch is weighed when this share of its measured lines could be. */
const WEIGHED = 0.7;

function measureFor(size: SetSize, side: SetSide): number | undefined {
  switch (size) {
    case "weight":
      return side.weight;
    case "pour":
      return side.drink ? side.ounces : undefined;
    case "flour":
      return side.flour && side.flour.grams >= LEAST_FLOUR
        ? side.flour.grams
        : undefined;
    case "pan":
      return side.pan?.room;
    case "servings":
      return side.servings?.count;
    default:
      return 1;
  }
}

const SIZES: readonly SetSize[] = [
  "pour",
  "weight",
  "flour",
  "pan",
  "servings",
  "written",
];

/** The sizes these can all be brought to, the fairest first. */
export function setSizes(sides: readonly SetSide[]): SetSize[] {
  return SIZES.filter(
    (size) =>
      !(size === "weight" && sides.every(({ drink }) => drink)) &&
      sides.every((side) => (measureFor(size, side) ?? 0) > 0),
  );
}

/** The most of a batch's measured lines weighed: enough to go by. */
export const weighedEnough = (weighed: number, measuredLines: number) =>
  measuredLines > 0 && weighed / measuredLines >= WEIGHED;

function middleOf(sides: readonly SetSide[], size: SetSize): number {
  const sorted = sides
    .map((side) => measureFor(size, side) ?? 0)
    .sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[half]
    : (sorted[half - 1] + sorted[half]) / 2;
}

/**
 * What each recipe's amounts are multiplied by: to the middle one's size.
 */
export function setScales(sides: readonly SetSide[], size: SetSize): number[] {
  if (size === "written") return sides.map(() => 1);
  const middle = middleOf(sides, size);
  return sides.map((side) => {
    const own = measureFor(size, side);
    return own && middle ? middle / own : 1;
  });
}

export const SIZE_NAMES: Readonly<Record<SetSize, string>> = {
  weight: "Same weight",
  pour: "Same pour",
  flour: "Same flour",
  pan: "Same pan",
  servings: "Same servings",
  written: "As written",
};

const weightText = (grams: number) =>
  grams >= 1000
    ? `${Number((grams / 1000).toFixed(1))} kg`
    : `${Math.round(grams / 10) * 10} g`;

/** "Each is brought to the same batch weight, 1.4 kg, the middle of the 6." */
export function setSizeNote(sides: readonly SetSide[], size: SetSize): string {
  const middle = middleOf(sides, size);
  const the = `the middle of the ${sides.length}`;
  switch (size) {
    case "weight":
      return `Each is brought to the same batch weight, ${weightText(middle)}, ${the}.`;
    case "pour":
      return `Each is brought to the same pour, ${Number(middle.toFixed(1))} oz before ice, ${the}.`;
    case "flour":
      return `Each is brought to the same flour, ${Math.round(middle)} g, ${the}.`;
    case "pan":
      return "Each is brought to the same pan, so the layers are as deep.";
    case "servings": {
      const guessed = sides.some(({ servings }) => servings?.estimate);
      return `Each is brought to ${guessed ? "about " : ""}${Number(middle.toFixed(1))} servings, ${the}.`;
    }
    default:
      return "Amounts are as each recipe has them.";
  }
}

// --- the sheet ---------------------------------------------------------------

const GROUP = {
  ingredients: "Ingredients",
  ratios: "Ratios",
  method: "Oven, time and pan",
  steps: "What it does",
} as const;
export type SetGroup = (typeof GROUP)[keyof typeof GROUP];

const grams = (value: number) =>
  `${value < 20 ? Math.max(1, Math.round(value)) : Math.round(value / 5) * 5} g`;

/** "no amount" for a line that names none ("flaky salt"). */
const unsaid = (items: CompareLines["items"][number]) =>
  items.every(({ amount }) => !amount || isAsNeeded(amount));

/** Under this a line is a spoonful, and its spoons say it better. */
const SPOONFUL = 12;

/**
 * An ingredient's amounts in grams, when every recipe that measures it can be
 * weighed: brought to another size, cups come out as "7 tbsp + ¼ tsp".
 */
function inGrams(
  row: CompareLines,
  scales: readonly number[],
): (number | undefined)[] | undefined {
  const values = row.items.map((items, index) => {
    const weight =
      items.length > 0 && !unsaid(items) ? gramsOf(items) : undefined;
    return weight === undefined ? undefined : weight * scales[index];
  });
  const whole = row.items.every(
    (items, index) =>
      items.length === 0 || unsaid(items) || values[index] !== undefined,
  );
  const known = values.filter((value) => value !== undefined);
  return whole && known.length > 0 && Math.max(...known) >= SPOONFUL
    ? values
    : undefined;
}

function ingredientFields(
  sides: readonly SetSide[],
  scales: readonly number[],
  /** Amounts stay in the recipes' own units. */
  written: boolean,
): SheetField[] {
  const drinks = sides.every(({ drink }) => drink);
  /* `/compare`'s own rows name each ingredient, and say its variety. */
  const named = new Map(
    compareRows(sides, scales).map((row) => [row.key, row]),
  );
  const totals = sides.map(({ items }) =>
    items.reduce((sum, item) => sum + (item.grams ?? 0), 0),
  );
  return lineUp(sides).map((row): SheetField => {
    const own = measured(row, scales);
    const weights =
      written || own.basis.startsWith("count")
        ? undefined
        : inGrams(row, scales);
    const basis = weights ? "g" : own.basis;
    const values = weights ?? own.values;
    const shown = named.get(row.kind);
    const cells = row.items.map((items, index): SheetCell | null => {
      if (items.length === 0) return null;
      const side = sides[index];
      const lines = items.flatMap(({ line }) =>
        line === undefined || line < 0 ? [] : [ingredientLineId(line)],
      );
      const weighs = gramsOf(items);
      const share =
        weighs !== undefined && totals[index] > 0
          ? weighs / totals[index]
          : undefined;
      const name = shown?.cells[index]?.name;
      const common = {
        ...(name ? { name } : {}),
        ...(share !== undefined ? { share } : {}),
        lines,
      };
      if (unsaid(items)) {
        return {
          text: items.map(({ text }) => text).join("; "),
          unsaid: true,
          ...common,
        };
      }
      const value = values[index];
      if (weights && value !== undefined) {
        return { text: grams(value), value, ...common };
      }
      const { amount } = cellOf(items, scales[index], side.drink);
      /* Cups beside ounces: the weight is what they are set side by side by. */
      const weight = basis === "g" && value !== undefined ? grams(value) : "";
      return {
        text:
          weight && !/\bk?g\b/.test(amount) ? `${amount} (${weight})` : amount,
        ...(value !== undefined ? { value } : {}),
        ...common,
      };
    });
    return {
      key: row.kind,
      label: shown?.label ?? row.kind,
      group: GROUP.ingredients,
      kind: "amount",
      empty: "none",
      near: 1 + SAME_RATIO,
      /* What can't be weighed is a pinch of something. */
      matters: drinks ? 1 / 10 : 1 / 50,
      cells,
      ...(basis === "g"
        ? { usualText: (value) => `about ${grams(value)}` }
        : {}),
    };
  });
}

/** Set against flour, where all have it to speak of. */
const AGAINST_FLOUR: readonly (readonly [string, string, RegExp])[] = [
  ["butter", "Butter to flour", /^butter$/],
  [
    "sugar",
    "Sugar to flour",
    /\bsugar$|^(?:honey|maple syrup|corn syrup|golden syrup|molasses)$/,
  ],
  ["wet", "Water and milk to flour", /^(?:water|milk|buttermilk|whole milk)$/],
  ["egg", "Egg to flour", /^egg$/],
];

function ratioFields(sides: readonly SetSide[]): SheetField[] {
  const enough = sides.every(
    ({ flour }) => flour && flour.grams >= LEAST_FLOUR && flour.share >= 0.08,
  );
  if (!enough) return [];
  return AGAINST_FLOUR.flatMap(([key, label, kinds]) => {
    const cells = sides.map((side): SheetCell | null => {
      const items = side.items.filter(({ kind }) => kinds.test(kind));
      const weight = items.length > 0 ? gramsOf(items) : undefined;
      if (weight === undefined) return null;
      const value = weight / side.flour!.grams;
      return {
        text: `${Number(value.toFixed(value < 0.095 ? 2 : 1))} to 1`,
        value,
        lines: items.flatMap(({ line }) =>
          line === undefined || line < 0 ? [] : [ingredientLineId(line)],
        ),
      };
    });
    /* A ratio only some have is already said by the ingredient's own row. */
    return cells.filter(Boolean).length * 2 > sides.length
      ? [
          {
            key: `ratio:${key}`,
            label,
            group: GROUP.ratios,
            kind: "amount" as const,
            empty: "unsaid" as const,
            near: 1.25,
            matters: 1 / 25,
            cells,
          },
        ]
      : [];
  });
}

/** "45 min longer", "1 h shorter". */
const longer = ({ by }: { by: number }) => {
  const minutes = Math.abs(by);
  const round =
    minutes < 10
      ? Math.max(1, Math.round(minutes))
      : Math.round(minutes / 5) * 5;
  return `${formatMinutes(round)} ${by > 0 ? "longer" : "shorter"}`;
};

function methodFields(sides: readonly SetSide[]): SheetField[] {
  const field = (
    key: string,
    label: string,
    rest: Omit<SheetField, "key" | "label" | "group">,
  ): SheetField[] =>
    rest.cells.some(Boolean)
      ? [{ key, label, group: GROUP.method, ...rest }]
      : [];
  const time = (key: "prep" | "cook" | "total") =>
    sides.map((side): SheetCell | null =>
      side.times[key] > 0
        ? {
            text: formatMinutes(side.times[key]),
            value: side.times[key],
            lines: [],
          }
        : null,
    );
  const fact = (key: "bake" | "chill" | "rest") =>
    sides.map((side): SheetCell | null => {
      const read = side[key];
      return read
        ? {
            text: read.text,
            value: read.value,
            lines: [stepLineId(read.step)],
          }
        : null;
    });
  const minutes = (near: number, matters: number) =>
    ({ kind: "amount", near, matters, say: longer }) as const;
  return [
    ...field("makes", "Makes", {
      kind: "note",
      empty: "unsaid",
      cells: sides.map(({ makes }) =>
        makes ? { text: makes, lines: [] } : null,
      ),
    }),
    ...field("pan", "Pan", {
      kind: "words",
      empty: "unsaid",
      matters: 1 / 60,
      cells: sides.map(({ pan }) =>
        pan
          ? {
              text: pan.text,
              lines: pan.step === undefined ? [] : [stepLineId(pan.step)],
            }
          : null,
      ),
    }),
    ...field("oven", "Oven", {
      kind: "measure",
      empty: "unsaid",
      near: 10,
      matters: 1 / 25,
      say: ({ by }) =>
        `${Math.round(Math.abs(by))}°F ${by > 0 ? "hotter" : "cooler"}`,
      cells: sides.map(({ oven, ovenStep }) =>
        oven
          ? {
              text: `${oven.degrees}°${oven.unit}`,
              value: fahrenheit(oven),
              lines: ovenStep === undefined ? [] : [stepLineId(ovenStep)],
            }
          : null,
      ),
    }),
    ...field("bake", "Bakes", {
      ...minutes(1.3, 1 / 40),
      empty: "unsaid",
      cells: fact("bake"),
    }),
    ...field("total", "Total time", {
      ...minutes(1.25, 1 / 25),
      empty: "unsaid",
      cells: time("total"),
    }),
    ...field("prep", "Prep", {
      ...minutes(1.5, 1 / 80),
      empty: "unsaid",
      cells: time("prep"),
    }),
    ...field("chill", "Chills", {
      ...minutes(1.5, 1 / 30),
      empty: "none",
      cells: fact("chill"),
    }),
    ...field("rest", "Rests", {
      ...minutes(1.5, 1 / 60),
      empty: "none",
      cells: fact("rest"),
    }),
  ];
}

function moveFields(sides: readonly SetSide[]): SheetField[] {
  const moves = new Map<string, string>();
  for (const side of sides) {
    for (const { key, label } of side.moves) {
      if (!moves.has(key)) moves.set(key, label);
    }
  }
  return [...moves].map(([key, label]) => ({
    key: `move:${key}`,
    label: label[0].toUpperCase() + label.slice(1),
    group: GROUP.steps,
    kind: "has" as const,
    empty: "none" as const,
    matters: 1 / 50,
    cells: sides.map((side): SheetCell | null => {
      const move = side.moves.find((each) => each.key === key);
      return move ? { text: move.label, lines: [stepLineId(move.step)] } : null;
    }),
  }));
}

/** The set as a sheet, at a size (`setSizes`' first unless picked). */
export function setSheet(
  sides: readonly SetSide[],
  size: SetSize = setSizes(sides)[0],
): Sheet {
  const scales = setScales(sides, size);
  return {
    records: sides.map(({ slug, name }) => ({ id: slug, name })),
    fields: [
      ...ingredientFields(sides, scales, size === "written"),
      ...ratioFields(sides),
      ...methodFields(sides),
      ...moveFields(sides),
    ],
  };
}

// --- in words ----------------------------------------------------------------

const lower = (text: string) =>
  /^[A-Z][a-z]/.test(text) ? text[0].toLowerCase() + text.slice(1) : text;

/** A field's name in a sentence: "butter", "oven". */
const said = (field: ComparedField) => lower(field.label);

/**
 * One difference as a reader reads it: "25% more butter", "no condensed milk",
 * "the only one with coconut", "browns the butter".
 */
export function differenceWords({ field, mark, cell }: Difference): string {
  const name = said(field);
  if (field.group === GROUP.steps) {
    if (mark.kind === "without") return `never ${name}`;
    return mark.kind === "only" ? `the only one that ${name}` : name;
  }
  if (field.group === GROUP.method) {
    const text = cell?.text ?? "";
    switch (mark.kind) {
      case "without":
        return name === "chills" ? "no chilling" : "no resting";
      case "only":
        return name === "chills"
          ? `the only one that chills, ${text}`
          : `the only one that rests, ${text}`;
      case "few":
        return `${name} ${text}`;
      case "other":
        return `${text} pan`;
      default:
        return `${name === "bakes" ? "bakes" : name} ${mark.words} (${text})`;
    }
  }
  if (field.group === GROUP.ratios) {
    return `${name} ${cell?.text}, ${mark.words}`;
  }
  switch (mark.kind) {
    case "without":
      return `no ${name}`;
    case "only":
      return `the only one with ${name}`;
    case "few":
      return `has ${name}`;
    case "unsaid":
      return `doesn't say how much ${name}`;
    default:
      return mark.words
        .replace(/^twice as much$/, "twice the")
        .replace(/^half as much$/, "half the")
        .replace(/ as much$/, " the")
        .concat(` ${name}`);
  }
}

/** What is usual, for a reader or a model: "butter about 340 g". */
export function usualWords(fields: readonly ComparedField[]): string[] {
  return fields.flatMap((field) => {
    const total = field.cells.length;
    if (field.kind === "note" || field.have * 2 <= total) return [];
    const all = field.have === total ? "" : ` (${field.have} of ${total})`;
    if (field.group === GROUP.steps) return [`${said(field)}${all}`];
    if (!field.usual) {
      return field.group === GROUP.ingredients ? [`${said(field)}${all}`] : [];
    }
    return [`${said(field)} ${field.usual.text}${all}`];
  });
}

export { ratioNote };
