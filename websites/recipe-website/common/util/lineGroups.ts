/**
 * "Add groups from the source" (62n): the groups a recipe's source gives its
 * ingredient lines and steps ("For the crust", "For the filling"), laid on
 * the lines the recipe holds — as structure only. Pure and browser-safe:
 * the job reads the groups (the page's recipe card by code,
 * `cardGroups.ts`, else the model's grouping of the recipe's own lines), and
 * the forms and `recipes fill --groups` lay them with `applySourceGroups`.
 *
 * The rules (Roger, 2026-12-07; the brief):
 *
 * - **Never reword, add or drop a line.** Headings go in around the lines;
 *   each line object is kept as it is (its `uses`, a heading's `choice`).
 * - A line is **placed** when it matches a source line by its words
 *   (`matchScore`: markup undone, folded, units spelled one way, at least
 *   60% of its words in the source line). Each source line places one line.
 * - **The order the recipe has is kept** when the placed lines already run
 *   group by group: a heading goes in before each group's first line, and a
 *   line that matched nothing stays where it is. Otherwise (the recipe's
 *   lines were reordered since) the placed lines move under their groups,
 *   in the recipe's order within each; the unmatched ones before the first
 *   placed line stay first, the others follow the last group — said
 *   (`moved`, `unmatched`, `leading`).
 * - **Already grouped is left alone**: a list with a heading (steps: with a
 *   group) answers `already`.
 * - Too little matched (under half the lines, or fewer than two parts with
 *   lines) is `no-match`: the source's groups are not this recipe's.
 */
import type {
  Ingredient,
  Instruction,
  InstructionEntry,
  InstructionGroup,
} from "../controller/types";
import { detectHeading } from "./detectHeading";
import { fold } from "./fold";
import { readableLine } from "./ingredientNames";

/** One group as a source has it: its name (none: lines before the first). */
export interface SourceSection {
  name?: string;
  lines: string[];
}

/** The groups a source gives, and who read them. */
export interface SourceGroups {
  /**
   * `card`: the page's own recipe card, read by code; `model`: a model,
   * from the page's text. 65i: `steps`, the recipe's own steps read by
   * code ("For the crust: …"), and `steps-model`, a model reading them.
   */
  how: "card" | "model" | "steps" | "steps-model";
  /** "WP Recipe Maker", "the recipe card"; for a model, its label. */
  by: string;
  ingredients?: SourceSection[];
  steps?: SourceSection[];
  /**
   * 65i: when the lines must move under their groups, each group's lines
   * follow the sections' order (first use in the steps) rather than the
   * recipe's. Groups read from a recipe's own steps set it.
   */
  order?: "source";
}

/**
 * - `grouped`: headings went in (`list`).
 * - `already`: the list has its own headings (or step groups).
 * - `none`: the source has no groups for this list.
 * - `no-match`: it has, but too few of the lines match it.
 * - `empty`: the list has no lines.
 */
export type GroupsStatus =
  "grouped" | "already" | "none" | "no-match" | "empty";

export interface GroupedPart<T> {
  status: GroupsStatus;
  /** The list with its headings, when `grouped`. */
  list?: T[];
  /** The headings that went in, in order. */
  headings: string[];
  /** Lines placed under the source's groups, of `total`. */
  placed: number;
  total: number;
  /** The lines that matched no source line, as text. */
  unmatched: string[];
  /**
   * How many of `unmatched` (its first ones) came before the first placed
   * line: when `moved`, they stay ahead of the first heading, the rest
   * follow the last group.
   */
  leading: number;
  /** The placed lines were moved into their groups (see the module note). */
  moved: boolean;
}

/** The lines that matched no part of the source's groups: enough to say so. */
const MIN_PLACED_SHARE = 0.5;

/** A line matches a source line with at least this much of its words there. */
const MIN_OWN_SHARE = 0.6;
/** …and the source line has at least this much of its words in the line. */
const MIN_SOURCE_SHARE = 0.34;

/** Units spelled one way, so "1 c. flour" meets "1 cup flour". */
const UNIT_WORDS: Readonly<Record<string, string>> = {
  c: "cup",
  cups: "cup",
  t: "tbsp",
  tb: "tbsp",
  tbs: "tbsp",
  tbl: "tbsp",
  tbsps: "tbsp",
  tablespoon: "tbsp",
  tablespoons: "tbsp",
  tsp: "tsp",
  tsps: "tsp",
  teaspoon: "tsp",
  teaspoons: "tsp",
  oz: "oz",
  ounce: "oz",
  ounces: "oz",
  lb: "lb",
  lbs: "lb",
  pound: "lb",
  pounds: "lb",
  g: "g",
  gram: "g",
  grams: "g",
  kg: "kg",
  kilogram: "kg",
  kilograms: "kg",
  ml: "ml",
  milliliter: "ml",
  milliliters: "ml",
  millilitre: "ml",
  millilitres: "ml",
  l: "l",
  liter: "l",
  liters: "l",
  litre: "l",
  litres: "l",
  pinches: "pinch",
  cloves: "clove",
  large: "large",
};

/** The units as `lineWords` spells them. */
export const UNITS: ReadonlySet<string> = new Set(Object.values(UNIT_WORDS));

/** A stored line or step as plain text: markup undone, spaces collapsed. */
export function plainText(text: string): string {
  return readableLine(text).replace(/\s+/g, " ").trim();
}

/** A line's words as lines are compared: folded, units one way, plurals off. */
export function lineWords(text: string): string[] {
  return fold(plainText(text))
    .replace(/(\d)(\p{L})/gu, "$1 $2")
    .split(/[^\p{L}\p{N}/]+/u)
    .filter(Boolean)
    .map((word) => {
      const unit = UNIT_WORDS[word];
      if (unit) return unit;
      return word.length > 3 && word.endsWith("s") && !word.endsWith("ss")
        ? word.slice(0, -1)
        : word;
    });
}

/** A key two spellings of one line share. */
export function lineKey(text: string): string {
  return lineWords(text).join(" ");
}

/**
 * How well `line` (the recipe's) matches `source` (the source's): 0 for no
 * match, else above 1 — 3 for the same words, else the shares of each
 * side's words found in the other.
 */
export function matchScore(line: string, source: string): number {
  const own = lineWords(line);
  const theirs = lineWords(source);
  if (own.length === 0 || theirs.length === 0) return 0;
  if (own.join(" ") === theirs.join(" ")) return 3;
  const there = new Set(theirs);
  const here = new Set(own);
  const ownShare = own.filter((word) => there.has(word)).length / own.length;
  const sourceShare =
    theirs.filter((word) => here.has(word)).length / theirs.length;
  if (ownShare < MIN_OWN_SHARE || sourceShare < MIN_SOURCE_SHARE) return 0;
  return ownShare + sourceShare;
}

/** Each text's count among the earlier texts with its key (0, 1, …). */
function occurrences(texts: readonly string[]): number[] {
  const seen = new Map<string, number>();
  return texts.map((text) => {
    const key = lineKey(text);
    const rank = seen.get(key) ?? 0;
    seen.set(key, rank + 1);
    return rank;
  });
}

/** Which source group each line falls under (`undefined`: none matched). */
function placeLines(
  lines: readonly string[],
  sections: readonly SourceSection[],
): { groups: (number | undefined)[]; at: (number | undefined)[] } {
  const source = sections.flatMap((section, group) =>
    section.lines.map((text) => ({ text, group })),
  );
  /* Each text's place among the texts that read the same: the k-th
   * "1 egg" in the recipe pairs with the k-th on the page. */
  const lineRank = occurrences(lines);
  const sourceRank = occurrences(source.map((entry) => entry.text));
  const pairs: {
    line: number;
    at: number;
    score: number;
    rank: number;
  }[] = [];
  lines.forEach((line, index) => {
    source.forEach((entry, at) => {
      const score = matchScore(line, entry.text);
      if (score > 0) {
        pairs.push({
          line: index,
          at,
          score,
          rank: Math.abs(lineRank[index] - sourceRank[at]),
        });
      }
    });
  });
  /* Best first; between equals, by occurrence (a line twice — "1 egg" in
   * the crust and the filling — pairs first with first, second with
   * second), then in order on both sides. Never by distance in the lists:
   * lines the page doesn't have would shift it (62n review 1). */
  pairs.sort(
    (a, b) =>
      b.score - a.score || a.rank - b.rank || a.line - b.line || a.at - b.at,
  );
  const groups: (number | undefined)[] = lines.map(() => undefined);
  const at: (number | undefined)[] = lines.map(() => undefined);
  const taken = new Set<number>();
  for (const pair of pairs) {
    if (groups[pair.line] !== undefined || taken.has(pair.at)) continue;
    groups[pair.line] = source[pair.at].group;
    at[pair.line] = pair.at;
    taken.add(pair.at);
  }
  return { groups, at };
}

/**
 * The order the lines go in, with a heading before each group: `heading`
 * is a group's index, `line` a line's. See the module note for the two
 * ways (kept, or moved).
 */
function layout(
  groups: readonly (number | undefined)[],
  /** 65i: each placed line's place in the source, to order a group by. */
  sourceAt?: readonly (number | undefined)[],
): {
  order: ({ heading: number } | { line: number })[];
  moved: boolean;
} {
  const placed = groups.filter((group): group is number => group !== undefined);
  const inOrder = placed.every(
    (group, index) => index === 0 || group >= placed[index - 1],
  );
  const order: ({ heading: number } | { line: number })[] = [];
  if (inOrder) {
    let current: number | undefined;
    groups.forEach((group, line) => {
      if (group !== undefined && group !== current) {
        order.push({ heading: group });
        current = group;
      }
      order.push({ line });
    });
    return { order, moved: false };
  }
  /* The lines that matched nothing and came before the first placed one
   * stay ahead of the first heading (62n review 1); the rest follow the
   * last group. */
  const first = groups.findIndex((group) => group !== undefined);
  for (let line = 0; line < first; line++) order.push({ line });
  const used = [...new Set(placed)].sort((a, b) => a - b);
  for (const group of used) {
    order.push({ heading: group });
    const members = groups.flatMap((each, line) =>
      each === group ? [line] : [],
    );
    /* 65i: a group read from the recipe's own steps orders its lines by
     * first use (the sections' order); else the recipe's order stays. */
    if (sourceAt) {
      members.sort((a, b) => (sourceAt[a] ?? 0) - (sourceAt[b] ?? 0) || a - b);
    }
    for (const line of members) order.push({ line });
  }
  groups.forEach((group, line) => {
    if (group === undefined && line > first) order.push({ line });
  });
  return { order, moved: true };
}

/** A heading's name as a list shows it, without the page's trailing colon. */
export function headingName(name: string): string {
  return name
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\s*:+$/, "");
}

/**
 * The part a grouping of `lines` makes — or why it makes none. `build`
 * turns the layout into the list (ingredients and steps differ there).
 */
function groupPart<T>(
  lines: readonly string[],
  sections: readonly SourceSection[] | undefined,
  build: (
    order: ({ heading: number } | { line: number })[],
    names: string[],
  ) => T[],
  sourceOrder = false,
): GroupedPart<T> {
  /* A blank row (the form's empty one) is neither matched nor counted —
   * and never dropped: it stays where it is. */
  const real = lines.filter((line) => plainText(line)).length;
  const base = {
    headings: [],
    placed: 0,
    total: real,
    unmatched: [],
    leading: 0,
    moved: false,
  };
  if (real === 0) return { status: "empty", ...base };
  const named = (sections ?? []).filter((section) => section.lines.length > 0);
  if (!named.some((section) => section.name && headingName(section.name))) {
    return { status: "none", ...base };
  }
  const { groups, at } = placeLines(lines, named);
  const placed = groups.filter((group) => group !== undefined).length;
  const withLines = new Set(
    groups.filter((group): group is number => group !== undefined),
  );
  const unmatched = lines.flatMap((line, index) =>
    groups[index] === undefined && plainText(line) ? [plainText(line)] : [],
  );
  const firstPlaced = groups.findIndex((group) => group !== undefined);
  const leading = lines
    .slice(0, Math.max(firstPlaced, 0))
    .filter((line) => plainText(line)).length;
  /* Two groups with lines at least (two named ones, or the lines before
   * the page's first heading and a named one), and half the lines placed. */
  if (
    placed < real * MIN_PLACED_SHARE ||
    withLines.size < 2 ||
    ![...withLines].some((group) => headingName(named[group].name ?? ""))
  ) {
    return { status: "no-match", ...base, placed, unmatched, leading };
  }
  const names = named.map((section) => headingName(section.name ?? ""));
  const { order, moved } = layout(groups, sourceOrder ? at : undefined);
  /* An unnamed group (the lines before the page's first heading) gets no
   * heading: its lines simply come first. */
  const kept = order.filter(
    (entry) => !("heading" in entry) || names[entry.heading],
  );
  const headings = kept.flatMap((entry) =>
    "heading" in entry ? [names[entry.heading]] : [],
  );
  return {
    status: "grouped",
    list: build(kept, names),
    headings,
    placed,
    total: real,
    unmatched,
    leading,
    moved,
  };
}

/**
 * Whether an ingredient list has a heading of its own: a heading row, or a
 * line the form counts as one ("For the crust:" typed as a line).
 */
export function hasHeadings(ingredients: readonly Ingredient[]): boolean {
  return ingredients.some(
    (line) =>
      line.type === "heading" ||
      (!!plainText(line.ingredient) &&
        detectHeading(plainText(line.ingredient))),
  );
}

/** Whether a step list has groups of its own. */
export function hasStepGroups(
  instructions: readonly InstructionEntry[],
): boolean {
  return instructions.some((entry) => "instructions" in entry);
}

/** The ingredient list with the source's groups as headings (`Name:`). */
export function groupIngredients(
  ingredients: readonly Ingredient[],
  sections: readonly SourceSection[] | undefined,
  { sourceOrder = false }: { sourceOrder?: boolean } = {},
): GroupedPart<Ingredient> {
  const lines = [...ingredients];
  if (hasHeadings(ingredients)) {
    return {
      status: "already",
      headings: [],
      placed: 0,
      total: lines.length,
      unmatched: [],
      leading: 0,
      moved: false,
    };
  }
  return groupPart(
    lines.map((line) => line.ingredient),
    sections,
    (order, names) =>
      order.map((entry) =>
        "heading" in entry
          ? { ingredient: `${names[entry.heading]}:`, type: "heading" as const }
          : lines[entry.line],
      ),
    sourceOrder,
  );
}

/** The steps with the source's groups as step groups. */
export function groupSteps(
  instructions: readonly InstructionEntry[],
  sections: readonly SourceSection[] | undefined,
): GroupedPart<InstructionEntry> {
  const steps = instructions.filter(
    (entry): entry is Instruction => !("instructions" in entry),
  );
  if (hasStepGroups(instructions)) {
    return {
      status: "already",
      headings: [],
      placed: 0,
      total: instructions.length,
      unmatched: [],
      leading: 0,
      moved: false,
    };
  }
  const lines = steps;
  return groupPart(
    lines.map((step) => step.text),
    sections,
    (order, names) => {
      const out: InstructionEntry[] = [];
      let group: InstructionGroup | undefined;
      for (const entry of order) {
        if ("heading" in entry) {
          group = { name: names[entry.heading], instructions: [] };
          out.push(group);
        } else if (group) {
          group.instructions.push(lines[entry.line]);
        } else {
          out.push(lines[entry.line]);
        }
      }
      return out;
    },
  );
}

export interface AppliedGroups {
  ingredients: GroupedPart<Ingredient>;
  steps: GroupedPart<InstructionEntry>;
  /** Either list got headings. */
  changed: boolean;
}

/** Both lists grouped as the source groups them (see the module note). */
export function applySourceGroups(
  recipe: {
    ingredients?: readonly Ingredient[];
    instructions?: readonly InstructionEntry[];
  },
  groups: Pick<SourceGroups, "ingredients" | "steps" | "order">,
): AppliedGroups {
  const ingredients = groupIngredients(
    recipe.ingredients ?? [],
    groups.ingredients,
    { sourceOrder: groups.order === "source" },
  );
  const steps = groupSteps(recipe.instructions ?? [], groups.steps);
  return {
    ingredients,
    steps,
    changed: ingredients.status === "grouped" || steps.status === "grouped",
  };
}

/**
 * Where the lines that matched nothing went, in a sentence's tail:
 * "left where they were: a; b", or — moved — "kept ahead of the first
 * group: a; after the last group: b".
 */
export function unmatchedWords(
  part: Pick<GroupedPart<unknown>, "unmatched" | "leading" | "moved">,
): string | undefined {
  if (part.unmatched.length === 0) return undefined;
  if (!part.moved) return `left where they were: ${part.unmatched.join("; ")}`;
  const ahead = part.unmatched.slice(0, part.leading);
  const after = part.unmatched.slice(part.leading);
  return [
    ahead.length > 0
      ? `kept ahead of the first group: ${ahead.join("; ")}`
      : undefined,
    after.length > 0 ? `after the last group: ${after.join("; ")}` : undefined,
  ]
    .filter(Boolean)
    .join("; ");
}

/** What a part's status says, for a summary line ("ingredients: …"). */
export function groupsStatusWords(
  part: "ingredients" | "steps",
  grouped: GroupedPart<unknown>,
): string {
  switch (grouped.status) {
    case "grouped":
      return `${part}: ${grouped.headings.join(", ")}`;
    case "already":
      return `${part}: already grouped`;
    case "none":
      return `${part}: the source has no groups`;
    case "no-match":
      return `${part}: the source's groups don't match these lines (${grouped.placed} of ${grouped.total} matched)`;
    case "empty":
      return `${part}: none to group`;
  }
}
