/**
 * The running weight of a prep group (`docs/prep-groups.md`): what a scale
 * reads after each line goes into the bowl, zeroed once. Pure, and light
 * enough for the browser; what a line weighs is worked out on the server
 * (`lineWeights.ts`).
 */

/** What one line weighs, unscaled. */
export interface LineWeight {
  /** "eggs", for "+ eggs" beside the totals that leave it out. */
  name?: string;
  /** None: nothing to weigh it by. */
  grams?: number;
  /** Not the recipe's own exact weight. */
  about?: true;
  /** How the recipe itself gives it; none for an estimate. */
  from?: "grams" | "ounces";
  /** Measured by the spoon. */
  spoon?: true;
  /** "divided": it goes in more than one place. */
  divided?: true;
}

/** By the line's words. */
export type BowlWeights = Readonly<Record<string, LineWeight>>;

export type WeightUnit = "g" | "oz";

/** Kitchen scales drift by a gram or two: under this, the spoon is better. */
export const LIGHT_GRAMS = 5;
const GRAMS_PER_OZ = 28.3495;

/** A line of a group: what it weighs, and whether all of it goes in here. */
export interface BowlLine {
  weight: LineWeight | undefined;
  /** Some of it goes in another group: how much goes in here isn't known. */
  part?: boolean;
  /** Its place among the ticks in the order they were made; none: not in yet. */
  ticked?: number;
}

/** What the scale reads. */
export interface Reading {
  text: string;
  about: boolean;
  /** What is in the bowl and not in the number: "eggs", "3 more". */
  without?: string;
}

export interface BowlRow {
  /** What this line adds; none when that isn't known. */
  adds?: { text: string; about: boolean; light?: "spoon" | "scale" };
  /** Why there is no number to add. */
  why?: "no-weight" | "part";
  /** None before anything with a weight is in. */
  reads?: Reading;
  /** The same in the list's own order, when the ticks changed it. */
  printed?: Reading;
}

const round = (value: number, places: number) =>
  Number(value.toFixed(places)).toString();

/** "248 g", "4.5 g"; "12 oz", "1 lb 8.5 oz": as a scale shows it. */
export function weightText(grams: number, unit: WeightUnit): string {
  if (unit === "g") return `${round(grams, grams < LIGHT_GRAMS ? 1 : 0)} g`;
  const ounces = Number((grams / GRAMS_PER_OZ).toFixed(1));
  const pounds = Math.floor(ounces / 16);
  const rest = round(ounces - pounds * 16, 1);
  if (pounds === 0) return `${rest} oz`;
  return rest === "0" ? `${pounds} lb` : `${pounds} lb ${rest} oz`;
}

const knownGrams = ({ weight, part }: BowlLine) =>
  part ? undefined : weight?.grams;

/**
 * The unit a group is weighed in, or none when a running weight would say
 * nothing: fewer than two lines to add up, or none a scale shows well.
 *
 * Grams when the reader has "Show grams" on or the recipe gives grams; ounces
 * when it gives this group's weights in those. A recipe in cups alone stays
 * as it is until "Show grams".
 */
export function bowlUnit(
  lines: readonly BowlLine[],
  { inGrams, scale }: { inGrams: boolean; scale: number },
): WeightUnit | undefined {
  const weighed = lines.flatMap((line) => knownGrams(line) ?? []);
  if (weighed.length < 2) return undefined;
  if (!weighed.some((grams) => grams * scale >= LIGHT_GRAMS)) return undefined;
  if (inGrams) return "g";
  const ounces = lines.filter(
    (line) => knownGrams(line) && line.weight?.from === "ounces",
  );
  return ounces.length >= 2 ? "oz" : undefined;
}

/** "eggs", "eggs and salt"; a number past two, or when one has no name. */
function leftOut(lines: readonly BowlLine[]): string | undefined {
  if (lines.length === 0) return undefined;
  const names = [...new Set(lines.map(({ weight }) => weight?.name))];
  return names.length <= 2 && names.every(Boolean)
    ? names.join(" and ")
    : `${lines.length} more`;
}

function readings(
  lines: readonly BowlLine[],
  order: readonly number[],
  scale: number,
  unit: WeightUnit,
): (Reading | undefined)[] {
  const out: (Reading | undefined)[] = lines.map(() => undefined);
  const without: BowlLine[] = [];
  let [sum, about, any] = [0, false, false];
  for (const at of order) {
    const grams = knownGrams(lines[at]);
    if (grams === undefined) without.push(lines[at]);
    else {
      sum += grams * scale;
      about ||= Boolean(lines[at].weight?.about);
      any = true;
    }
    const left = leftOut(without);
    if (any) {
      out[at] = {
        text: weightText(sum, unit),
        about,
        ...(left ? { without: left } : {}),
      };
    }
  }
  return out;
}

/**
 * Each line's row. What is ticked is in the bowl, in the order it was ticked;
 * the rest follow in the group's order. So a line taken out of turn changes
 * what the scale reads for those after it, and ticking in order changes
 * nothing. A group with every line in reads as listed again.
 */
export function bowlRows(
  lines: readonly BowlLine[],
  { scale, unit }: { scale: number; unit: WeightUnit },
): BowlRow[] {
  const listed = lines.map((_, i) => i);
  const isIn = (i: number) => lines[i].ticked !== undefined;
  const order = listed.every(isIn)
    ? listed
    : [
        ...listed
          .filter(isIn)
          .sort((a, b) => lines[a].ticked! - lines[b].ticked!),
        ...listed.filter((i) => !isIn(i)),
      ];
  const now = readings(lines, order, scale, unit);
  const printed = readings(lines, listed, scale, unit);
  return lines.map((line, i): BowlRow => {
    const grams = knownGrams(line);
    const row: BowlRow =
      grams === undefined
        ? { why: line.part ? "part" : "no-weight" }
        : {
            adds: {
              text: weightText(grams * scale, unit),
              about: Boolean(line.weight?.about),
              ...(grams * scale < LIGHT_GRAMS
                ? { light: line.weight?.spoon ? "spoon" : "scale" }
                : {}),
            },
          };
    const same = JSON.stringify(now[i]) === JSON.stringify(printed[i]);
    return {
      ...row,
      ...(now[i] ? { reads: now[i] } : {}),
      ...(!same && printed[i] ? { printed: printed[i] } : {}),
    };
  });
}
