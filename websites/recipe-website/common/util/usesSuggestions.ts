/**
 * A model's reading of what each step uses (47g), as data: the numbered
 * outline it is shown, the check its answer must pass, and what that answer
 * would change. Pure and browser-safe — the fill job runs it over the stored
 * recipe (`fillRecipe`, the CLI's patch) and the edit form over what it
 * holds, as `fillGaps` is run twice (45b, Fb2).
 *
 * The model never writes a name. It is shown the ingredient lines and the
 * steps, each numbered, and answers with numbers only: `{steps: [{step,
 * lines}]}`. `checkUsesAnswer` keeps a step's answer only when every number
 * in it is a whole number that names a numbered line — a heading has no
 * number, so it can never be answered — and the step is one of the recipe's;
 * the numbers then become names through 47f's own `usesName`, the names the
 * form's chips store. So the recipe's text, whatever it says, can put
 * nothing into a suggestion but the recipe's own ingredient lines.
 *
 * The one place it writes words is a prep group's name and the vessel it goes
 * into (`{step, lines, groups: [{name, vessel, lines}]}`). `checkGroups`
 * keeps those only when they are made of the recipe's own words.
 *
 * Nothing here applies a suggestion by itself: the form offers each, marked,
 * and stores it only when the person accepts it and saves.
 */
import type {
  Ingredient,
  Instruction,
  InstructionEntry,
  PrepGroup,
} from "../controller/types";
import { ingredientChipLabel } from "../components/Form/Instructions/stepChecks";
import { stripMarkup } from "./ingredientNames";
import {
  USES_MAX_NAMES,
  USES_MAX_NAME_LENGTH,
  lineNames,
  resolveStepUses,
  stepSection,
  usesLine,
  usesName,
  type LineNames,
} from "./stepIngredients";
import { cleanPrep } from "./prepGroups";
import { stepPlainText } from "./stepPlainText";
import { plainWords, vesselsIn } from "./vessels";

/** One step as the outline numbers it. */
export interface OutlineStep {
  /** Where it is: the entry, and the step inside a group (0 outside one). */
  entry: number;
  step: number;
  /** Its number in reading order, from 1 — the form's own step number. */
  number: number;
  /** Its text as stored (`stepKey` compares it). */
  text: string;
  /** Whether the step has a stored `uses` already. */
  stored: boolean;
}

/** The recipe as the model is shown it: what each number means. */
export interface UsesOutline {
  /** Line number − 1 → the index into `ingredients`. Headings have none. */
  lines: number[];
  /** Every step, in reading order; a blank one is numbered and not shown. */
  steps: OutlineStep[];
  /** The numbered lines and steps, as text. */
  text: string;
}

/** A step's answer that passed the check. */
export interface StepUsesAnswer {
  entry: number;
  step: number;
  number: number;
  /** The step's text when it was read: an answer is for that text only. */
  text: string;
  /** The ingredient lines (indices), in the list's order. */
  lines: number[];
  /** The same as names, as a step's `uses` stores them (47f). */
  uses: string[];
  /** The groups they are measured out in, when it suggests any. */
  prep?: PrepGroup[];
}

/** A step's text as two readings of it are compared: spaces single, trimmed. */
export function stepKey(text: string | undefined): string {
  return (text ?? "").replace(/\s+/g, " ").trim();
}

function plain(text: string | undefined): string {
  return stripMarkup(text ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

function stepsOf(entry: InstructionEntry): readonly Instruction[] {
  return "instructions" in entry ? (entry.instructions ?? []) : [entry];
}

/**
 * The numbered outline: every ingredient line that is not a heading or a
 * blank gets a number, and every step does. Headings and group names are
 * shown in brackets, unnumbered; an option of a set of alternatives (45e)
 * says so.
 */
export function usesOutline(
  ingredients: readonly Ingredient[] = [],
  instructions: readonly InstructionEntry[] = [],
  names: readonly LineNames[] = lineNames(ingredients),
): UsesOutline {
  const numbered = new Map(names.map((line, at) => [line.index, at + 1]));
  const out: string[] = ["Ingredient lines:"];
  ingredients.forEach((line, index) => {
    const text = plain(line.ingredient);
    if (!text) return;
    const number = numbered.get(index);
    out.push(
      number === undefined
        ? `[${text.replace(/:\s*$/, "")}]`
        : `${number}. ${text}`,
    );
  });
  out.push("", "Steps:");
  const steps: OutlineStep[] = [];
  instructions.forEach((entry, i) => {
    if ("instructions" in entry) {
      const name = plain(entry.name);
      const choice = plain(entry.choice);
      if (name || choice) {
        out.push(
          choice
            ? `[${name || "(no name)"} — one way to do “${choice}”; a cook follows only one of these ways]`
            : `[${name}]`,
        );
      }
    }
    stepsOf(entry).forEach((step, j) => {
      const number = steps.length + 1;
      const text = step?.text ?? "";
      steps.push({
        entry: i,
        step: j,
        number,
        text,
        stored: Array.isArray(step?.uses),
      });
      const shown = [
        plain(step?.name).replace(/[:.]\s*$/, ""),
        stepPlainText(text),
      ]
        .filter(Boolean)
        .join(": ");
      if (shown) out.push(`${number}. ${shown}`);
    });
  });
  return {
    lines: names.map((line) => line.index),
    steps,
    text: out.join("\n"),
  };
}

export interface CheckedUses {
  /** The steps whose answer passed, in reading order. */
  answers: StepUsesAnswer[];
  /** How many of the answer's entries were dropped for their numbers. */
  dropped: number;
  /**
   * The numbers of the steps left out because a line they use cannot be
   * named apart from another (two lines written the same, 47f Df12).
   */
  unnamed: number[];
  /** Why the whole answer was refused, when it was. */
  problem?: string;
}

function wholeNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value);
}

/** The longest name or vessel taken from a model, in characters. */
const SUGGESTED_WORDS_MAX = 40;

/** Words a group's name may have that the recipe does not. */
const GROUP_WORDS = new Set(
  plainWords(
    "dry wet mix mixture ingredients base liquid sauce filling topping dough batter spice seasoning glaze marinade dressing garnish aromatics vegetables for the and in into of to a an with",
  ),
);

/**
 * The prep groups of one step's answer that can be offered: `lines` are the
 * step's own, as `names` stores them. A group needs two of them, and no line
 * goes in two groups: otherwise the groups are left out and the lines stand.
 * A name is kept when its words are the recipe's or say no more than "dry
 * mix" does; a vessel, when the steps name it.
 */
function checkGroups(
  raw: unknown,
  outline: UsesOutline,
  lines: readonly number[],
  names: readonly string[],
): PrepGroup[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 6) {
    return undefined;
  }
  const said = new Set(plainWords(outline.text));
  const inSteps = new Set(
    plainWords(outline.steps.map(({ text }) => stepPlainText(text)).join(" ")),
  );
  const words = (value: unknown, known: (word: string) => boolean) => {
    if (typeof value !== "string") return undefined;
    const text = value.replace(/\s+/g, " ").trim();
    return text &&
      text.length <= SUGGESTED_WORDS_MAX &&
      /^[\p{L}\p{N} ,&'’×-]+$/u.test(text) &&
      plainWords(text).every(known)
      ? text
      : undefined;
  };
  const taken = new Set<number>();
  const groups: PrepGroup[] = [];
  for (const item of raw) {
    const {
      name,
      vessel,
      lines: numbers,
    } = (item && typeof item === "object" ? item : {}) as Record<
      string,
      unknown
    >;
    if (!Array.isArray(numbers) || !numbers.every(wholeNumber)) {
      return undefined;
    }
    const own = [...new Set(numbers.map((n) => outline.lines[n - 1]))];
    if (own.some((line) => !lines.includes(line) || taken.has(line))) {
      return undefined;
    }
    for (const line of own) taken.add(line);
    const called = words(
      name,
      (word) => said.has(word) || GROUP_WORDS.has(word),
    );
    const into = words(vessel, (word) => inSteps.has(word));
    if (own.length < 2 || (!called && !into)) continue;
    groups.push({
      ...(called ? { name: called } : {}),
      ...(into && vesselsIn(into).length > 0 ? { note: into } : {}),
      /* One group of all the step's lines follows them, as a person's does. */
      ...(own.length < lines.length
        ? { uses: own.map((line) => names[lines.indexOf(line)]) }
        : {}),
    });
  }
  return cleanPrep(groups);
}

/**
 * Check a model's answer against the outline it was shown. The whole answer
 * is refused when it is not `{steps: [...]}`. One entry is dropped — the
 * others stand — when: it is not `{step, lines}` with whole numbers; its
 * step is not one of the recipe's, is blank, or is answered twice (then
 * every answer for it goes); or any of its lines is not a numbered line.
 * A step is also left out (`unnamed`) when one of its lines cannot be named
 * so that the name finds it again — two lines written the same (47f Df12):
 * a list without that line would be a wrong one. A step the answer leaves
 * out has no suggestion — never an empty list.
 */
export function checkUsesAnswer(
  data: unknown,
  outline: UsesOutline,
  ingredients: readonly Ingredient[],
  instructions: readonly InstructionEntry[],
  names: readonly LineNames[] = lineNames(ingredients),
): CheckedUses {
  const raw =
    data && typeof data === "object" && !Array.isArray(data)
      ? (data as { steps?: unknown }).steps
      : undefined;
  if (!Array.isArray(raw)) {
    return {
      answers: [],
      dropped: 0,
      unnamed: [],
      problem: "the answer is not a list of steps",
    };
  }
  let dropped = 0;
  const seen = new Map<number, number[] | null>();
  const groups = new Map<number, unknown>();
  for (const item of raw) {
    const {
      step,
      lines,
      groups: grouped,
    } = (item && typeof item === "object" ? item : {}) as {
      step?: unknown;
      lines?: unknown;
      groups?: unknown;
    };
    if (!wholeNumber(step) || !Array.isArray(lines)) {
      dropped += 1;
      continue;
    }
    if (seen.has(step)) {
      /* Two answers for one step: neither is trusted. */
      if (seen.get(step) !== null) dropped += 1;
      seen.set(step, null);
      dropped += 1;
      continue;
    }
    const known = outline.steps[step - 1];
    if (
      !known ||
      !stepKey(known.text) ||
      lines.length > USES_MAX_NAMES ||
      !lines.every(
        (line) =>
          wholeNumber(line) && line >= 1 && line <= outline.lines.length,
      )
    ) {
      seen.set(step, null);
      dropped += 1;
      continue;
    }
    seen.set(step, lines as number[]);
    groups.set(step, grouped);
  }
  const labels = new Map<number, string>();
  const answers: StepUsesAnswer[] = [];
  const unnamed: number[] = [];
  for (const known of outline.steps) {
    const numbers = seen.get(known.number);
    if (!numbers) continue;
    const section = stepSection(instructions[known.entry]);
    const lines = [...new Set(numbers.map((n) => outline.lines[n - 1]))].sort(
      (a, b) => a - b,
    );
    const uses: string[] = [];
    for (const line of lines) {
      if (!labels.has(line)) {
        labels.set(line, ingredientChipLabel(ingredients[line]));
      }
      const name = usesName(
        ingredients,
        line,
        labels.get(line) ?? "",
        section,
        names,
      ).trim();
      if (
        !name ||
        name.length > USES_MAX_NAME_LENGTH ||
        usesLine(ingredients, name, section, names) !== line
      ) {
        break;
      }
      uses.push(name);
    }
    if (uses.length !== lines.length) {
      unnamed.push(known.number);
      continue;
    }
    const prep = checkGroups(groups.get(known.number), outline, lines, uses);
    answers.push({
      entry: known.entry,
      step: known.step,
      number: known.number,
      text: known.text,
      lines,
      uses,
      ...(prep ? { prep } : {}),
    });
  }
  return { answers, dropped, unnamed };
}

/** Two shapes of the same recipe: as read, and another the form may hold. */
interface RecipeLists {
  ingredients: readonly Ingredient[];
  instructions: readonly InstructionEntry[];
}

/**
 * Answers read over one shape of a recipe (65i: the lists "Get ready to
 * cook" grouped) given names that mean the same lines in another (the lists
 * as they were — the form goes back to them when the groups are Undone, and
 * an accepted list stays). A short name is resolved by its step's section:
 * "butter" under "Citrus curd" is the curd's 2 Tbsp, and with the groups
 * gone the dough's ¾ cup. So each name is kept only when it finds the same
 * line in both shapes; else the line is named written out whole, when that
 * does; else the step's answer is left out (`unnamed`), never stored wrong.
 *
 * The shapes differ only in structure (headings added, lines moved, steps
 * in sections): a line is the same object, or the same text in the same
 * turn, and the steps are in the same reading order.
 */
export function stableAnswers(
  answers: readonly StepUsesAnswer[],
  read: RecipeLists,
  other: RecipeLists,
): { answers: StepUsesAnswer[]; unnamed: number[] } {
  const readNames = lineNames(read.ingredients);
  const otherNames = lineNames(other.ingredients);
  /* A line of `read` → the same line of `other`. */
  const lineIn = (index: number): number | undefined => {
    const line = read.ingredients[index];
    if (!line) return undefined;
    const same = other.ingredients.indexOf(line);
    if (same >= 0) return same;
    const turn = read.ingredients
      .slice(0, index)
      .filter((one) => one.ingredient === line.ingredient).length;
    let seen = 0;
    for (const [at, one] of other.ingredients.entries()) {
      if (one.type === "heading" || one.ingredient !== line.ingredient)
        continue;
      if (seen === turn) return at;
      seen += 1;
    }
    return undefined;
  };
  /* A step's number (reading order, from 1) → its section in `other`. */
  const otherSections = other.instructions.flatMap((entry) =>
    stepsOf(entry).map(() => stepSection(entry)),
  );
  const out: StepUsesAnswer[] = [];
  const unnamed: number[] = [];
  for (const answer of answers) {
    const section = stepSection(read.instructions[answer.entry]);
    const otherSection = otherSections[answer.number - 1] ?? "";
    const uses: string[] = [];
    for (const [k, line] of answer.lines.entries()) {
      const there = lineIn(line);
      if (there === undefined) break;
      const fits = (name: string) =>
        !!name &&
        name.length <= USES_MAX_NAME_LENGTH &&
        usesLine(read.ingredients, name, section, readNames) === line &&
        usesLine(other.ingredients, name, otherSection, otherNames) === there;
      const short = answer.uses[k] ?? "";
      const whole = stripMarkup(read.ingredients[line].ingredient ?? "").trim();
      const name = fits(short) ? short : fits(whole) ? whole : undefined;
      if (!name) break;
      uses.push(name);
    }
    if (uses.length !== answer.lines.length) {
      unnamed.push(answer.number);
      continue;
    }
    /* A group's names are the step's: the same ones change. */
    const renamed = (name: string) => uses[answer.uses.indexOf(name)] ?? name;
    out.push({
      ...answer,
      uses,
      ...(answer.prep
        ? {
            prep: answer.prep.map((group) => ({
              ...group,
              ...(group.uses ? { uses: group.uses.map(renamed) } : {}),
            })),
          }
        : {}),
    });
  }
  return { answers: out, unnamed };
}

/** Whether two lists name the same lines, in any order. */
export function sameLines(
  a: readonly number[] | undefined,
  b: readonly number[] | undefined,
): boolean {
  const left = new Set(a ?? []);
  const right = new Set(b ?? []);
  return left.size === right.size && [...left].every((line) => right.has(line));
}

function stepAt(
  instructions: readonly InstructionEntry[],
  entry: number,
  step: number,
): Instruction | undefined {
  const at = instructions[entry];
  if (!at) return undefined;
  return "instructions" in at
    ? at.instructions?.[step]
    : step === 0
      ? at
      : undefined;
}

/** What one step takes from a suggestion: a list, groups, or both. */
export interface StepChange {
  uses?: string[];
  prep?: PrepGroup[];
}

/**
 * What `answer` would change on `step`, which now shows `shown`; nothing when
 * it is there already. A person's own words are never replaced: a stored list
 * stays (unless `all`), and takes groups only when the answer reads the same
 * lines; a step with a group of its own is given none.
 */
export function stepChange(
  step: Instruction | undefined,
  shown: readonly number[] | undefined,
  answer: Pick<StepUsesAnswer, "lines" | "uses" | "prep">,
  { all = false }: { all?: boolean } = {},
): StepChange | undefined {
  const same = sameLines(shown, answer.lines);
  if (!same && !all && Array.isArray(step?.uses)) return undefined;
  const prep = cleanPrep(step?.prep) ? undefined : cleanPrep(answer.prep);
  if (same && !prep) return undefined;
  return {
    ...(same ? {} : { uses: [...answer.uses] }),
    ...(prep ? { prep } : {}),
  };
}

/** `instructions` with what `changes` gives the steps it names. */
function withChanges(
  instructions: readonly InstructionEntry[],
  changes: ReadonlyMap<string, StepChange>,
): InstructionEntry[] {
  const changed = <T extends Instruction>(step: T, at: string): T => {
    const change = changes.get(at);
    return change ? { ...step, ...change } : step;
  };
  return instructions.map((entry, i) =>
    "instructions" in entry
      ? {
          ...entry,
          instructions: (entry.instructions ?? []).map((step, j) =>
            changed(step, `${i}:${j}`),
          ),
        }
      : changed(entry, `${i}:0`),
  );
}

/**
 * The answers that still fit `instructions` and `ingredients`: the step is
 * where it was with the text that was read, and each name finds a line. The
 * lines are read again from the names, and the step's number from its
 * place, since both lists may have changed. The form runs this over its own
 * values when a fill lands.
 */
export function fittingAnswers(
  ingredients: readonly Ingredient[],
  instructions: readonly InstructionEntry[],
  answers: readonly StepUsesAnswer[],
): StepUsesAnswer[] {
  const names = lineNames(ingredients);
  const starts: number[] = [];
  let count = 0;
  for (const entry of instructions) {
    starts.push(count);
    count += stepsOf(entry).length;
  }
  const out: StepUsesAnswer[] = [];
  /* A job's result is read back from its record: anything that is not an
   * answer's shape is skipped, never thrown on. */
  const list: readonly StepUsesAnswer[] = Array.isArray(answers) ? answers : [];
  for (const answer of list) {
    if (
      !answer ||
      typeof answer.text !== "string" ||
      !Array.isArray(answer.uses) ||
      !answer.uses.every((name) => typeof name === "string")
    ) {
      continue;
    }
    const step = stepAt(instructions, answer.entry, answer.step);
    if (!step || stepKey(step.text) !== stepKey(answer.text)) continue;
    const section = stepSection(instructions[answer.entry]);
    const lines = answer.uses.map((name) =>
      usesLine(ingredients, name, section, names),
    );
    if (lines.some((line) => line === undefined)) continue;
    out.push({
      ...answer,
      number: starts[answer.entry] + answer.step + 1,
      lines: lines as number[],
    });
  }
  return out;
}

export interface UsesChanges {
  /** `instructions`, with a `uses` on each changed step. */
  instructions: InstructionEntry[];
  /** The steps given a `uses` or groups, in reading order. */
  changed: StepUsesAnswer[];
  /** `entry:step` → what it was given. */
  changes: ReadonlyMap<string, StepChange>;
}

/**
 * What the answers change when all are taken: the fewest steps that need a
 * stored `uses` for every answered step to show the answer's lines.
 *
 * A step whose answer is what the page shows anyway is left alone (nothing
 * to approve). But a stored list changes the guess of the steps after it
 * (47f Df5: a line taken off step 2 is listed by the next step that names
 * it; a line step 3 stores is no longer step 4's first mention), so the
 * steps are settled in reading order: each answer is compared with what the
 * page shows once the lists before it are stored, and stored itself only
 * when that differs.
 *
 * A step that already has a stored `uses` keeps it, unless `all`; one with
 * prep groups keeps them always (`stepChange`).
 */
export function usesChanges(
  ingredients: readonly Ingredient[],
  instructions: readonly InstructionEntry[],
  answers: readonly StepUsesAnswer[],
  { all = false }: { all?: boolean } = {},
): UsesChanges {
  const changed: StepUsesAnswer[] = [];
  const changes = new Map<string, StepChange>();
  let applied = [...instructions];
  let shown = resolveStepUses(ingredients, applied).lines;
  for (const answer of fittingAnswers(ingredients, instructions, answers)) {
    const change = stepChange(
      stepAt(instructions, answer.entry, answer.step),
      shown[answer.entry]?.[answer.step],
      answer,
      { all },
    );
    if (!change) continue;
    const { prep: _prep, ...rest } = answer;
    void _prep;
    changed.push({ ...rest, ...(change.prep ? { prep: change.prep } : {}) });
    changes.set(`${answer.entry}:${answer.step}`, change);
    applied = withChanges(instructions, changes);
    shown = resolveStepUses(ingredients, applied).lines;
  }
  return { instructions: applied, changed, changes };
}

/** A step's suggestion as the form holds it. */
export interface SuggestedStepUses {
  entry: number;
  step: number;
  /** The text the model read: the suggestion is for that text only. */
  text: string;
  /** The names to store, when accepted. */
  uses: string[];
  /** The prep groups to store with them. */
  prep?: PrepGroup[];
}

/** What a fill suggests the steps use (47g): never applied by itself. */
export interface SuggestedUses {
  /** Who suggested: "local model qwen3:8b", "the Claude API (…)". */
  model: string;
  steps: SuggestedStepUses[];
}

/**
 * What the form is handed when a fill lands (45b's Fb2, for the steps): the
 * answers that fit what the form holds now, as suggestions, and the numbers
 * of the steps where one differs from what the step shows. A step that
 * stores a list when the fill lands is the person's (or a suggestion they
 * saved before): it can be offered groups for those very lines, and nothing
 * else, so nothing a person stored can be shown as the model's.
 */
export function usesOffers(
  ingredients: readonly Ingredient[],
  instructions: readonly InstructionEntry[],
  answers: readonly StepUsesAnswer[],
): { steps: SuggestedStepUses[]; offered: number[] } {
  const shown = resolveStepUses(ingredients, instructions);
  const fitting = fittingAnswers(ingredients, instructions, answers).map(
    (answer) => {
      const step = stepAt(instructions, answer.entry, answer.step);
      const change = stepChange(
        step,
        shown.lines[answer.entry]?.[answer.step],
        answer,
      );
      return { answer, change, stored: Array.isArray(step?.uses) };
    },
  );
  return {
    steps: fitting
      .filter(({ change, stored }) => change || !stored)
      .map(({ answer: { entry, step, text, uses, prep } }) => ({
        entry,
        step,
        text,
        uses,
        ...(prep ? { prep } : {}),
      })),
    offered: fitting
      .filter(({ change }) => change)
      .map(({ answer }) => answer.number),
  };
}

/** "2", "2 and 4", "2, 4 and 5". */
export function numberList(numbers: readonly number[]): string {
  if (numbers.length <= 1) return numbers.join("");
  return `${numbers.slice(0, -1).join(", ")} and ${numbers[numbers.length - 1]}`;
}
