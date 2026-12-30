/**
 * Any number of records of one kind, lined up field by field: what is usual,
 * and who differs from it and how. The first kind is recipes
 * (`recipe-website-common/util/compareSet.ts`).
 *
 * A kind brings its records as a `Sheet`: the fields it chose, and one cell a
 * record in each, already brought to one size where that matters. Everything
 * here is arithmetic over that, with no model and nothing of any kind's own,
 * so it runs in the browser and answers the same every time.
 *
 * Each cell carries the ids of the lines it was read from, so whatever is said
 * of it can be shown with them.
 */
import { SAME_RATIO, ratioNote } from "./words";

/** What one record has in a field. */
export interface SheetCell {
  /** As the reader sees it: "1½ cups", "350°F". */
  text: string;
  /** In the field's own measure, brought to the sheet's size. */
  value?: number;
  /** What this record calls it, when the records differ: "bread flour". */
  name?: string;
  /** It has this, and doesn't say how much. */
  unsaid?: true;
  /** How much of the record it is, 0 to 1: a share of its weight. */
  share?: number;
  /** The record's lines it was read from, by id. */
  lines: readonly string[];
}

/**
 * How a field's cells are told apart:
 *
 * - `amount`: by how many times more or less (`near` is a ratio over 1);
 * - `measure`: by the difference (`near` in the field's own unit);
 * - `words`: by what they say;
 * - `has`: by having it at all;
 * - `note`: not at all. Shown, never marked.
 */
export type SheetFieldKind = "amount" | "measure" | "words" | "has" | "note";

export interface SheetField {
  key: string;
  label: string;
  /** The section it is shown in. */
  group: string;
  kind: SheetFieldKind;
  /** One a record, null where it has none. */
  cells: readonly (SheetCell | null)[];
  /** An empty cell: the record has `none` of it, or doesn't say (`unsaid`). */
  empty: "none" | "unsaid";
  /** Closer to the usual than this is the same. */
  near?: number;
  /** How much a difference here matters, where no cell has a share. */
  matters?: number;
  /** A difference in words: "25°F hotter". By default, "20% more". */
  say?: (difference: { by: number; times: number }) => string | undefined;
  /** The usual value in words. By default, the nearest record's own. */
  usualText?: (value: number) => string;
}

export interface Sheet {
  records: readonly { id: string; name: string }[];
  fields: readonly SheetField[];
}

export type MarkKind =
  | "more"
  | "less"
  /** It says something else than most. */
  | "other"
  /** No other record has it. */
  | "only"
  /** Few have it. */
  | "few"
  /** Most have it, this one doesn't. */
  | "without"
  /** It has it, and doesn't say how much. */
  | "unsaid";

export interface Mark {
  kind: MarkKind;
  /** "25% more", "the only one with it", "none". */
  words: string;
  /** It is the furthest of all that way: "the most", "the longest". */
  furthest?: true;
  /** How much it sets the record apart, for the order things are said in. */
  score: number;
}

export interface ComparedField extends SheetField {
  /** How many records have it. */
  have: number;
  /** What most of them have, when that can be said. */
  usual?: { text: string; value?: number };
  marks: readonly (Mark | null)[];
  /** Every record has it, much the same. */
  same: boolean;
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** What more than half of those who say it say, or nothing. */
function mostSaid(texts: readonly string[]): string | undefined {
  const counts = new Map<string, number>();
  for (const text of texts) counts.set(text, (counts.get(text) ?? 0) + 1);
  const [top] = [...counts].sort((a, b) => b[1] - a[1]);
  return top && top[1] > 1 && top[1] * 2 > texts.length ? top[0] : undefined;
}

/** A field a record has none of is worth this much more than its amount. */
const ALL_OR_NOTHING = 2;

function compareField(field: SheetField): ComparedField {
  const { cells, kind } = field;
  const total = cells.length;
  const present = cells.filter((cell) => cell !== null);
  const have = present.length;
  const plain = (extra: Partial<ComparedField>): ComparedField => ({
    ...field,
    have,
    marks: cells.map(() => null),
    same: have === total,
    ...extra,
  });
  if (kind === "note" || total < 2) return plain({});

  const shares = present.flatMap(({ share }) =>
    share === undefined ? [] : [share],
  );
  const usualShare = shares.length > 0 ? median(shares) : undefined;
  const matters = usualShare ?? field.matters ?? 1 / 20;

  const values = cells.map((cell) => cell?.value);
  const known = values.filter((value) => value !== undefined);
  const numeric = kind === "amount" || kind === "measure";
  const middle = numeric && known.length > 0 ? median(known) : undefined;
  const said =
    kind === "words" ? mostSaid(present.map(({ text }) => text)) : undefined;

  const usual = (): ComparedField["usual"] => {
    /* What few of them have is usual for none. */
    if (have * 2 <= total) return undefined;
    if (said !== undefined) return { text: said };
    if (middle === undefined || known.length < 2) return undefined;
    if (field.usualText)
      return { text: field.usualText(middle), value: middle };
    const [nearest] = present
      .filter(({ value }) => value !== undefined)
      .sort(
        (a, b) => Math.abs(a.value! - middle) - Math.abs(b.value! - middle),
      );
    return nearest && { text: nearest.text, value: middle };
  };

  const far = (value: number, from: number): string | undefined => {
    const by = value - from;
    const times = from > 0 ? value / from : Number.POSITIVE_INFINITY;
    if (kind === "measure") {
      if (Math.abs(by) < (field.near ?? 0)) return undefined;
    } else if (Math.max(times, 1 / times) < (field.near ?? 1 + SAME_RATIO)) {
      return undefined;
    }
    return field.say ? field.say({ by, times }) : ratioNote(times);
  };

  const highest = Math.max(...known);
  const lowest = Math.min(...known);
  const only = (value: number) =>
    known.filter((each) => each === value).length === 1;

  const marks = cells.map((cell, index): Mark | null => {
    if (!cell) {
      return field.empty === "none" && have * 2 > total
        ? {
            kind: "without",
            words: total - have === 1 ? "the only one without it" : "none",
            score: matters * ALL_OR_NOTHING,
          }
        : null;
    }
    const own = cell.share ?? matters;
    if (field.empty === "none" && have * 2 <= total && total > 2) {
      return have === 1
        ? {
            kind: "only",
            words: "the only one with it",
            score: own * ALL_OR_NOTHING,
          }
        : {
            kind: "few",
            words: `one of ${have} with it`,
            score: own,
          };
    }
    if (field.empty === "none" && have === 1) {
      return { kind: "only", words: "the only one with it", score: own * 2 };
    }
    if (kind === "words") {
      return said !== undefined && cell.text !== said
        ? { kind: "other", words: cell.text, score: matters }
        : null;
    }
    if (cell.unsaid) {
      return known.length * 2 >= total
        ? { kind: "unsaid", words: "no amount given", score: matters / 4 }
        : null;
    }
    if (cell.value === undefined || middle === undefined) return null;
    /* Two records have no middle: each is set beside the other. */
    const from =
      known.length === 2
        ? values.find((value, at) => at !== index && value !== undefined)!
        : middle;
    const words = known.length > 1 ? far(cell.value, from) : undefined;
    if (!words) return null;
    const more = cell.value > from;
    const times = Math.max(cell.value, 1e-9) / Math.max(from, 1e-9);
    return {
      kind: more ? "more" : "less",
      words,
      ...(known.length > 2 &&
      cell.value === (more ? highest : lowest) &&
      only(cell.value)
        ? { furthest: true as const }
        : {}),
      score:
        kind === "amount"
          ? Math.max(own, matters) * Math.min(2, Math.abs(Math.log2(times)))
          : matters,
    };
  });

  const read = usual();
  return {
    ...field,
    have,
    ...(read ? { usual: read } : {}),
    marks,
    same:
      have === total &&
      marks.every((mark) => mark === null) &&
      (kind !== "words" || new Set(present.map(({ text }) => text)).size === 1),
  };
}

export function compareSheet(sheet: Sheet): ComparedField[] {
  return sheet.fields.map(compareField);
}

export interface Difference {
  field: ComparedField;
  mark: Mark;
  cell: SheetCell | null;
}

/** What sets one record apart from the rest, the most telling first. */
export function setsApart(
  fields: readonly ComparedField[],
  record: number,
): Difference[] {
  return fields
    .flatMap((field) => {
      const mark = field.marks[record];
      return mark ? [{ field, mark, cell: field.cells[record] }] : [];
    })
    .sort((a, b) => b.mark.score - a.mark.score);
}

/** The fields made of shares: what a record is, by weight. */
const madeOf = (fields: readonly ComparedField[]) =>
  fields.filter(({ cells }) => cells.some((cell) => cell?.share !== undefined));

const shareIn = (field: ComparedField, record: number) =>
  field.cells[record]?.share ?? 0;

/**
 * How far each record is from what is usual, 0 (all as most have it) to 2
 * (nothing in common): the shares it has more of and less of, added up. All
 * zero when nothing here is a share of anything.
 */
export function distances(
  fields: readonly ComparedField[],
  records: number,
): number[] {
  const parts = madeOf(fields);
  const usual = parts.map((field) =>
    median(field.cells.map((_, record) => shareIn(field, record))),
  );
  return Array.from({ length: records }, (_, record) =>
    parts.reduce(
      (sum, field, at) => sum + Math.abs(shareIn(field, record) - usual[at]),
      0,
    ),
  );
}

/** Less than this from the usual is no odd one out. */
const ODD_AT_LEAST = 0.2;
/** And it must be this many times further than the next. */
const ODD_BY = 1.3;

/** The record least like the others, when one plainly is. */
export function oddOneOut(
  fields: readonly ComparedField[],
  records: number,
): number | undefined {
  if (records < 3) return undefined;
  const far = distances(fields, records);
  const order = far.map((_, record) => record).sort((a, b) => far[b] - far[a]);
  const [first, second] = order;
  return far[first] >= ODD_AT_LEAST && far[first] >= far[second] * ODD_BY
    ? first
    : undefined;
}

/** The record most like the rest: the one to describe them all by. */
export function mostUsual(
  fields: readonly ComparedField[],
  records: number,
): number {
  const far = distances(fields, records);
  const marks = (record: number) => setsApart(fields, record).length;
  return Array.from({ length: records }, (_, record) => record).sort(
    (a, b) => far[a] - far[b] || marks(a) - marks(b),
  )[0];
}

/** Nearer than this, two records are made of the same things. */
const ALIKE = 0.06;

/** Pairs made of nearly the same things in the same shares. */
export function nearlyTheSame(
  fields: readonly ComparedField[],
  records: number,
): [number, number][] {
  const parts = madeOf(fields);
  if (parts.length < 3) return [];
  const pairs: [number, number][] = [];
  for (let a = 0; a < records; a++) {
    for (let b = a + 1; b < records; b++) {
      const apart = parts.reduce(
        (sum, field) => sum + Math.abs(shareIn(field, a) - shareIn(field, b)),
        0,
      );
      if (apart < ALIKE) pairs.push([a, b]);
    }
  }
  return pairs;
}
