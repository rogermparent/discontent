/**
 * Prep groups: what a step brings in, measured out together before cooking
 * starts, by the name and note a person gave it (`Instruction.prep`). This
 * file has what the browser needs; which line a stored name means is worked
 * out on the server (`stepPrep` in `stepIngredients.ts`).
 */
import type {
  Ingredient,
  Instruction,
  InstructionEntry,
  PrepGroup,
} from "../controller/types";
import type { ShownPath } from "./alternatives";
import type { BowlWeights } from "./bowlWeight";

export const PREP_NAME_MAX = 80;
export const PREP_NOTE_MAX = 200;
/** The most groups one step may have. */
export const PREP_GROUPS_MAX = 20;

/** A step's group as the pages read it: indices into `ingredients`. */
export interface StepPrepGroup {
  name?: string;
  note?: string;
  lines: number[];
}

/** Entry → step → its groups; none for a step nobody grouped. */
export type StepPrep = StepPrepGroup[][][];

/**
 * Groups as they are stored: words trimmed, blanks dropped. One group with
 * nothing said about it is the step as it was, so nothing is stored.
 */
export function cleanPrep(
  groups: readonly PrepGroup[] | undefined,
): PrepGroup[] | undefined {
  if (!Array.isArray(groups)) return undefined;
  const words = (value: unknown) =>
    typeof value === "string" ? value.trim() : "";
  const kept = groups.flatMap((one): PrepGroup[] => {
    const { uses } = one ?? {};
    const [name, note] = [words(one?.name), words(one?.note)];
    const group: PrepGroup = {
      ...(name ? { name } : {}),
      ...(note ? { note } : {}),
      ...(Array.isArray(uses) ? { uses: [...uses] } : {}),
    };
    return group.name || group.note || group.uses?.length ? [group] : [];
  });
  return kept.some((group) => group.name || group.note) ? kept : undefined;
}

/**
 * What a step stores beside its words: its `uses` and its groups, copied. For
 * the places that write a step out field by field.
 */
export function stepStored({
  uses,
  prep,
}: Pick<Instruction, "uses" | "prep">): Pick<Instruction, "uses" | "prep"> {
  const groups = cleanPrep(prep);
  return {
    ...(Array.isArray(uses) ? { uses: [...uses] } : {}),
    ...(groups ? { prep: groups } : {}),
  };
}

/** A group in words: "Dry mix (large bowl): flour, salt", without the lines when it has them all. */
export function prepWords({ name, note, uses }: PrepGroup): string {
  const said = name
    ? `${name}${note ? ` (${note})` : ""}`
    : (note ?? "no name");
  return uses ? `${said}: ${uses.join(", ")}` : said;
}

/** What follows a suggested step in a list of them: "; group Dry mix (large bowl)". */
export const prepSuffix = (prep: readonly PrepGroup[] | undefined): string =>
  (prep ?? []).map((group) => `; group ${prepWords(group)}`).join("");

/** A recipe's groups, with what it takes to lay them out. */
export interface RecipePrep {
  instructions: readonly InstructionEntry[];
  /** `stepUses`' answer. */
  uses: readonly (readonly (readonly number[])[])[];
  groups: StepPrep;
  /** What each line weighs, for a group's running weight. None on a drink. */
  weights?: BowlWeights;
}

/**
 * `lines` shared out among `groups`, none twice: a group that names lines has
 * those (`resolve`), the first that names none has whatever is left. `over`
 * is what no group has.
 */
export function shareLines(
  groups: readonly Pick<PrepGroup, "uses">[],
  lines: readonly number[],
  resolve: (names: string[]) => number[],
): { groups: number[][]; over: number[] } {
  const free = new Set(lines);
  const named = groups.map(({ uses }) =>
    uses ? resolve(uses).filter((line) => free.delete(line)) : undefined,
  );
  const shared = named.map((own) => {
    if (own) return own;
    const rest = [...free];
    free.clear();
    return rest;
  });
  return { groups: shared, over: [...free] };
}

/** One group of the list up front. */
export interface PrepListGroup {
  /** The same for a step's group and for the one it is part of here. */
  key: string;
  name?: string;
  notes: string[];
  /** The numbers of the steps it is for, on the reader's path. */
  steps: number[];
  lines: number[];
}

export interface PrepList {
  groups: PrepListGroup[];
  /** The lines no step brings in: listed last, so nothing is missed. */
  rest: number[];
  /** Line → the groups it goes in, for a line used more than once. */
  shared: ReadonlyMap<number, PrepListGroup[]>;
}

/** What step `j` of entry `i` measures out: its groups on the path, keyed. */
export function stepGroupsShown(
  ingredients: readonly Ingredient[],
  { instructions, uses, groups }: RecipePrep,
  path: Pick<ShownPath, "lines">,
  i: number,
  j: number,
): (StepPrepGroup & { key: string })[] {
  const entry = instructions[i];
  /* Two options of a choice may both have a "Filling". */
  const option = entry && "instructions" in entry && entry.choice ? i : "";
  const own = groups[i]?.[j] ?? [];
  const all: StepPrepGroup[] =
    own.length > 0 ? own : [{ lines: [...(uses[i]?.[j] ?? [])] }];
  return all.flatMap((group, g) => {
    const lines = group.lines.filter(
      (line) =>
        path.lines[line] !== false &&
        ingredients[line]?.type !== "heading" &&
        Boolean(ingredients[line]?.ingredient?.trim()),
    );
    const key = group.name
      ? `${option}:${group.name.toLowerCase()}`
      : `${i}.${j}.${g}`;
    return lines.length > 0 ? [{ ...group, key, lines }] : [];
  });
}

/**
 * Every group of the recipe in cooking order, on the reader's path. Groups of
 * the same name are one, whichever steps they are on. A step nobody grouped
 * is a group without a name.
 */
export function prepList(
  ingredients: readonly Ingredient[],
  prep: RecipePrep,
  path: Pick<ShownPath, "entries" | "lines" | "steps">,
): PrepList {
  const groups = new Map<string, PrepListGroup>();
  prep.uses.forEach((steps, i) => {
    if (path.entries[i] === false) return;
    steps.forEach((_, j) => {
      const number = path.steps[i]?.[j]?.number ?? 0;
      for (const group of stepGroupsShown(ingredients, prep, path, i, j)) {
        const same = groups.get(group.key);
        if (!same) {
          groups.set(group.key, {
            key: group.key,
            ...(group.name ? { name: group.name } : {}),
            notes: group.note ? [group.note] : [],
            steps: [number],
            lines: group.lines,
          });
          continue;
        }
        if (group.note && !same.notes.includes(group.note)) {
          same.notes.push(group.note);
        }
        if (!same.steps.includes(number)) same.steps.push(number);
        same.lines = [...new Set([...same.lines, ...group.lines])];
      }
    });
  });
  const listed = [...groups.values()];
  const holds = new Map<number, PrepListGroup[]>();
  for (const group of listed) {
    for (const line of group.lines) {
      holds.set(line, [...(holds.get(line) ?? []), group]);
    }
  }
  return {
    groups: listed,
    rest: ingredients.flatMap(({ ingredient, type }, line) =>
      path.lines[line] !== false &&
      type !== "heading" &&
      ingredient?.trim() &&
      !holds.has(line)
        ? [line]
        : [],
    ),
    shared: new Map([...holds].filter(([, among]) => among.length > 1)),
  };
}

/**
 * The tick of a line in a group. A line in one group has the ingredient
 * list's own, so measuring it here ticks it there; one that goes in several
 * has its own in each.
 */
export const prepTick = (
  list: PrepList,
  lineTicks: readonly string[],
  line: number,
  key: string,
): string =>
  list.shared.has(line) ? `${lineTicks[line]}\n@${key}` : lineTicks[line];

/** Every tick of the list laid out by group. */
export const prepTicks = (
  list: PrepList,
  lineTicks: readonly string[],
): string[] => [
  ...list.groups.flatMap(({ key, lines }) =>
    lines.map((line) => prepTick(list, lineTicks, line, key)),
  ),
  ...list.rest.map((line) => lineTicks[line]),
];

/** "some goes in Dough": where else a line is used; none when nowhere. */
export function prepElsewhere(
  list: PrepList,
  line: number,
  key: string,
): string | undefined {
  const others = list.shared.get(line)?.filter((group) => group.key !== key);
  if (!others?.length) return undefined;
  return `some is ${others
    .map((group) =>
      group.name ? `in ${group.name}` : prepTitle(group).toLowerCase(),
    )
    .join(" and ")}`;
}

/** Whether anybody named a group: only then is the list offered. */
export const hasPrep = (prep: StepPrep | undefined): boolean =>
  Boolean(
    prep?.some((steps) =>
      steps.some((groups) => groups.some(({ name, note }) => name || note)),
    ),
  );

/** "Step 3", "Steps 3 and 5", "Steps 2, 3 and 5". */
export function stepsLabel(steps: readonly number[]): string {
  if (steps.length < 2) return `Step ${steps[0] ?? ""}`.trim();
  return `Steps ${steps.slice(0, -1).join(", ")} and ${steps[steps.length - 1]}`;
}

/** What a group is called: its own name, or the steps it is for. */
export const prepTitle = ({
  name,
  steps,
}: Pick<PrepListGroup, "name" | "steps">): string =>
  name ?? `For ${stepsLabel(steps).toLowerCase()}`;
