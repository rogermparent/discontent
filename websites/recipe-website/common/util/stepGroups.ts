/**
 * "Get ready to cook" (65i): a recipe's groups read from its OWN steps,
 * when its source page has no card that groups it. Pure and browser-safe:
 * the `ready` job runs it (`readyToCook`), and the forms count what the cook
 * view will show with `cookViewSummary`.
 *
 * Roger, 2026-12-16: "Is there an ability to have AI read the recipe and
 * infer groups from the instructions and put together everything for cook
 * mode?" The steps say "Make the crust: whisk the flour, butter…" and then
 * "For the filling…": the ingredients and the steps are grouped by those
 * parts.
 *
 * - **Code first, where it is sure** (`inferGroupsByCode`): steps that open
 *   with "For the X:", "Make the X:", "To make the X," or a short "X:"
 *   label, and step groups the recipe already has. Two named parts at
 *   least, or code is not sure.
 * - **Otherwise a model** reads the numbered lines and steps and answers
 *   headings and numbers, never text (`inferOutline`, checked by
 *   `checkInferredAnswer`): every ingredient line once, every step once and
 *   in order (steps never move), each heading's words found in the steps,
 *   two named groups at least. One group, or none, is "one part, no
 *   groups" — not a failure.
 * - **Each ingredient line goes under the first part that uses it** (by
 *   the recipe page's own matcher, `resolveStepUses`), so salt used in the
 *   crust and the filling stays one line, in the crust. A line no step names
 *   goes with the line before it (else the one after).
 * - Groups are laid with 62n's `applySourceGroups` as structure only, with
 *   `order: "source"`: when the lines must move to sit under their groups
 *   (the recipe listed them in another order), a group's lines follow first
 *   use in the steps. `linesKept` checks no line was changed, added or
 *   dropped.
 */
import type {
  Ingredient,
  Instruction,
  InstructionEntry,
} from "../controller/types";
import { fold } from "./fold";
import {
  hasHeadings,
  hasStepGroups,
  headingName,
  lineWords,
  plainText,
  type SourceGroups,
  type SourceSection,
} from "./lineGroups";
import { lineNames, resolveStepUses } from "./stepIngredients";
import { stepPlainText } from "./stepPlainText";
import { findStepTimes } from "./timeText";

/** One part of a recipe: its name ("" for steps before the first part), its steps. */
export interface StepPart {
  name: string;
  /** Flat step indices, in order. */
  steps: number[];
}

/** The flat steps, in reading order: where each sits. */
export interface FlatStep {
  entry: number;
  /** Inside a group; 0 outside one. */
  step: number;
  text: string;
  name?: string;
}

export function flatSteps(
  instructions: readonly InstructionEntry[],
): FlatStep[] {
  return instructions.flatMap((entry, i) =>
    "instructions" in entry
      ? (entry.instructions ?? []).map((one, j) => ({
          entry: i,
          step: j,
          text: one.text ?? "",
          ...(one.name ? { name: one.name } : {}),
        }))
      : [
          {
            entry: i,
            step: 0,
            text: (entry as Instruction).text ?? "",
            ...((entry as Instruction).name
              ? { name: (entry as Instruction).name }
              : {}),
          },
        ],
  );
}

/** The ingredient lines that are lines: not a heading, not blank. */
export function ingredientLineIndices(
  ingredients: readonly Ingredient[],
): number[] {
  return ingredients.flatMap((line, index) =>
    line.type !== "heading" && plainText(line.ingredient ?? "") ? [index] : [],
  );
}

/** Labels that open a step and are no part of the recipe. */
const NOT_A_PART =
  /^(?:notes?|tips?|optional|important|nb|n\.b|step \d+|note \d+|cook'?s note|make ahead|storage|to store|variations?|substitutions?)$/i;

/** "the citrus curd" → "Citrus curd". */
function partName(words: string): string {
  const clean = words
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(?:the|your)\s+/i, "");
  return clean ? clean[0].toUpperCase() + clean.slice(1) : "";
}

/** Words that make "For the best results," no part. */
const NOT_A_PART_WORD =
  /\b(?:best|results?|sure|easiest|easier|quickest|perfect|flavou?r|texture|record|way|time|moment|meantime|now)\b/i;

/** A part's name: letters, 1–4 words, no digits. */
function partWords(words: string): boolean {
  const clean = words.trim();
  return (
    !!clean &&
    !/\d/.test(clean) &&
    clean.split(/\s+/).length <= 4 &&
    !NOT_A_PART.test(clean) &&
    !NOT_A_PART_WORD.test(clean)
  );
}

const LEAD_IN =
  /^\s*(?:for|to make|make|making|prepare|preparing|to prepare)\s+(?:the|your)\s+([\p{L}][\p{L}'’ -]{0,48}?)\s*[:,—–]\s*\S/iu;
const LABEL = /^\s*([\p{L}][\p{L}'’ &-]{0,40}?)\s*:\s+\S/u;

/**
 * The part a step opens, if it says so: "For the crust: …", "Make the
 * filling: …", "To make the glaze, …", "Crust: …" — read from the step's
 * own name first, then its text. `undefined`: the step opens no part.
 */
export function stepOpener(
  step: Pick<FlatStep, "text" | "name">,
): string | undefined {
  const name = stepPlainText(step.name ?? "").replace(/[:.]\s*$/, "");
  if (name) {
    const lead =
      /^(?:for|to make|make|making|prepare|to prepare)\s+(?:the\s+|your\s+)(.+)$/i.exec(
        name,
      );
    const words = lead ? lead[1] : "";
    if (words && partWords(words)) return partName(words);
  }
  const text = stepPlainText(step.text);
  const lead = LEAD_IN.exec(text);
  if (lead && partWords(lead[1])) return partName(lead[1]);
  const label = LABEL.exec(text);
  if (label && partWords(label[1])) return partName(label[1]);
  return undefined;
}

/**
 * The parts the steps open by code (`stepOpener`), or the step groups the
 * recipe already has. Steps before the first part make an unnamed part.
 */
export function partsByCode(
  instructions: readonly InstructionEntry[],
): StepPart[] {
  const steps = flatSteps(instructions);
  if (hasStepGroups(instructions)) {
    /* Groups the recipe has: each is a part; steps outside one join the
     * part before (or lead, unnamed). */
    const parts: StepPart[] = [];
    let at = 0;
    for (const entry of instructions) {
      const count = "instructions" in entry ? entry.instructions.length : 1;
      const indices = Array.from({ length: count }, (_, k) => at + k);
      at += count;
      if ("instructions" in entry && headingName(entry.name ?? "")) {
        parts.push({ name: headingName(entry.name), steps: indices });
      } else if (parts.length > 0) {
        parts[parts.length - 1].steps.push(...indices);
      } else {
        parts.push({ name: "", steps: indices });
      }
    }
    return parts.filter((part) => part.steps.length > 0);
  }
  const parts: StepPart[] = [];
  steps.forEach((step, index) => {
    const opens = stepOpener(step);
    const current = parts[parts.length - 1];
    if (opens && (!current || fold(current.name) !== fold(opens))) {
      parts.push({ name: opens, steps: [index] });
    } else if (current) {
      current.steps.push(index);
    } else {
      parts.push({ name: "", steps: [index] });
    }
  });
  return parts;
}

/** How many parts have a name. */
function named(parts: readonly StepPart[]): number {
  return parts.filter((part) => part.name).length;
}

/**
 * The flat step each ingredient line is first brought in by (the recipe
 * page's matcher, a step's stored `uses` included), or `undefined`.
 */
export function firstUses(
  ingredients: readonly Ingredient[],
  instructions: readonly InstructionEntry[],
): Map<number, number> {
  const { lines } = resolveStepUses(ingredients, instructions);
  const first = new Map<number, number>();
  let flat = 0;
  lines.forEach((steps) =>
    steps.forEach((used) => {
      for (const line of used) if (!first.has(line)) first.set(line, flat);
      flat += 1;
    }),
  );
  return first;
}

/** A line's name words, as `lineWords` spells them (3 letters or more). */
function nameWords(names: readonly string[][]): string[] {
  return [
    ...new Set(
      names.flatMap((words) =>
        lineWords(words.join(" ")).filter((word) => word.length >= 3),
      ),
    ),
  ];
}

/**
 * Each ingredient line's part (an index into `parts`) and its order key
 * (the flat step it is first used in). `given` (a model's answer) decides
 * where it says. Else, from what each line tells:
 *
 * - **used**: the recipe page's matcher is sure a step brings it in (it is
 *   conservative: "butter" with two butter lines is nobody's) — its first
 *   use's part;
 * - **named**: a word of its name is in some parts' steps ("citrus zest"
 *   for "lime zest", "sugar" twice) — one of those parts;
 * - nothing — any part.
 *
 * Ingredient lists run part by part, so the lines are first given parts in
 * the list's order (a run per part, the fewest misses, by dynamic
 * programming): every used line at its first use, a named line in a part
 * that names it where it can be. When no such run can put every used line
 * at its first use — salt listed last, used first in the crust — each line
 * goes to its own part (used: first use; named: the named part nearest the
 * line before; else the line before's, then the one after's), and the lines
 * move under their groups in first-use order.
 */
function placeIngredients(
  ingredients: readonly Ingredient[],
  instructions: readonly InstructionEntry[],
  parts: readonly StepPart[],
  given?: ReadonlyMap<number, number>,
): { part: Map<number, number>; order: Map<number, number> } {
  const partOf = new Map<number, number>();
  parts.forEach((part, p) => part.steps.forEach((step) => partOf.set(step, p)));
  const first = firstUses(ingredients, instructions);
  const lines = ingredientLineIndices(ingredients);
  const steps = flatSteps(instructions);
  const stepWords = steps.map(
    (step) => new Set(lineWords(`${step.name ?? ""} ${step.text}`)),
  );
  const names = new Map(
    lineNames(ingredients).map((line) => [line.index, nameWords(line.names)]),
  );
  /* The first step of each part whose text has one of the line's words. */
  const namedIn = (line: number): Map<number, number> => {
    const out = new Map<number, number>();
    const words = names.get(line) ?? [];
    steps.forEach((_, flat) => {
      const p = partOf.get(flat);
      if (p === undefined || out.has(p)) return;
      if (words.some((word) => stepWords[flat].has(word))) out.set(p, flat);
    });
    return out;
  };
  const used = (line: number) =>
    first.has(line) ? partOf.get(first.get(line)!) : undefined;
  const named = new Map(lines.map((line) => [line, namedIn(line)]));

  const part = new Map<number, number>();
  if (given) {
    for (const line of lines) part.set(line, given.get(line) ?? 0);
  } else {
    /* Runs in the list's order: cost[k][p], the fewest misses with line k
     * in part p and the lines before in parts ≤ p. A used line elsewhere
     * than its first use is a hard miss. */
    const HARD = 1_000;
    const cost = (line: number, p: number) => {
      const u = used(line);
      if (u !== undefined) return u === p ? 0 : HARD;
      const n = named.get(line)!;
      if (n.has(p)) return 0;
      if (n.size > 0) return 2;
      /* A line nothing places is no part of the steps before the first
       * part (preheat the oven) when a named part can have it. */
      return parts[p].name ? 0 : 1;
    };
    const P = parts.length;
    const best: number[][] = [];
    const from: number[][] = [];
    lines.forEach((line, k) => {
      best.push([]);
      from.push([]);
      for (let p = 0; p < P; p++) {
        let prev = 0;
        let at = p;
        if (k > 0) {
          /* Staying in the same part wins a tie: a line nothing places
           * stays with the line before. */
          prev = best[k - 1][p];
          for (let q = p - 1; q >= 0; q--) {
            if (best[k - 1][q] < prev) {
              prev = best[k - 1][q];
              at = q;
            }
          }
        }
        best[k][p] = prev + cost(line, p);
        from[k][p] = at;
      }
    });
    let end = 0;
    if (lines.length > 0) {
      const last = best[lines.length - 1];
      end = last.indexOf(Math.min(...last));
    }
    const runs: number[] = [];
    for (let k = lines.length - 1, p = end; k >= 0; k--) {
      runs[k] = p;
      p = from[k][p];
    }
    const total = lines.length > 0 ? best[lines.length - 1][end] : 0;
    if (total < HARD) {
      lines.forEach((line, k) => part.set(line, runs[k]));
    } else {
      /* Not a list in parts: each line to its own. */
      for (const line of lines) {
        const u = used(line);
        if (u !== undefined) part.set(line, u);
      }
      lines.forEach((line, k) => {
        if (part.has(line)) return;
        const before = lines
          .slice(0, k)
          .reverse()
          .find((other) => part.has(other));
        const near = before !== undefined ? part.get(before)! : undefined;
        const n = [...named.get(line)!.keys()];
        if (n.length > 0) {
          part.set(
            line,
            near !== undefined && n.includes(near)
              ? near
              : near !== undefined
                ? n.reduce((a, b) =>
                    Math.abs(b - near) < Math.abs(a - near) ? b : a,
                  )
                : n[0],
          );
          return;
        }
        if (near !== undefined) {
          part.set(line, near);
          return;
        }
        const after = lines
          .slice(k + 1)
          .find((other) => used(other) !== undefined);
        part.set(line, after !== undefined ? used(after)! : 0);
      });
    }
  }
  /* Order inside a part: first use, a step naming it, else after the line
   * before — then the recipe's order. */
  const order = new Map<number, number>();
  lines.forEach((line, k) => {
    const p = part.get(line)!;
    const own =
      first.has(line) && partOf.get(first.get(line)!) === p
        ? first.get(line)
        : named.get(line)!.get(p);
    if (own !== undefined) {
      order.set(line, own);
      return;
    }
    const before = lines
      .slice(0, k)
      .reverse()
      .find((other) => part.get(other) === p && order.has(other));
    order.set(
      line,
      before !== undefined ? order.get(before)! : (parts[p]?.steps[0] ?? 0),
    );
  });
  return { part, order };
}

/**
 * The groups as 62n's laying takes them: the recipe's own lines under each
 * part's name, ingredients in first-use order (`order: "source"`).
 */
export function groupsFromParts(
  ingredients: readonly Ingredient[],
  instructions: readonly InstructionEntry[],
  parts: readonly StepPart[],
  how: "steps" | "steps-model",
  by: string,
  given?: ReadonlyMap<number, number>,
): SourceGroups {
  const steps = flatSteps(instructions);
  const { part, order } = placeIngredients(
    ingredients,
    instructions,
    parts,
    given,
  );
  const ingredientSections: SourceSection[] = parts.map((one, p) => {
    const mine = [...part.entries()]
      .filter(([, at]) => at === p)
      .map(([line]) => line)
      .sort((a, b) => order.get(a)! - order.get(b)! || a - b);
    return {
      ...(one.name ? { name: one.name } : {}),
      lines: mine.map((line) => ingredients[line].ingredient),
    };
  });
  const stepSections: SourceSection[] = parts.map((one) => ({
    ...(one.name ? { name: one.name } : {}),
    lines: one.steps.map((step) => steps[step].text),
  }));
  return {
    how,
    by,
    ingredients: ingredientSections.filter((section) => section.lines.length),
    steps: stepSections.filter((section) =>
      section.lines.some((line) => plainText(line)),
    ),
    order: "source",
  };
}

/** What reading the steps for groups found. */
export type InferStatus =
  /** Groups: `groups` is set. */
  | "grouped"
  /** Both lists are already grouped. */
  | "already"
  /** The recipe is one part: no groups, and that is no failure. */
  | "one-part"
  /** Code is not sure: a model may read the steps. */
  | "unsure"
  /** Too few lines or steps to group. */
  | "empty";

export interface InferResult {
  status: InferStatus;
  groups?: SourceGroups;
  /** The parts found (named and the unnamed lead), when grouped. */
  parts?: StepPart[];
}

/** "the recipe's steps", as `SourceGroups.by` for code's reading. */
export const STEPS_BY_CODE = "the recipe's steps";

/**
 * Groups by code from the recipe's own steps (see the module note), or why
 * there are none. Ingredients already grouped stay as they are; steps
 * already grouped are the parts.
 */
export function inferGroupsByCode(
  ingredients: readonly Ingredient[],
  instructions: readonly InstructionEntry[],
): InferResult {
  const ingredientsGrouped = hasHeadings(ingredients);
  const stepsGrouped = hasStepGroups(instructions);
  if (ingredientsGrouped && stepsGrouped) return { status: "already" };
  const steps = flatSteps(instructions).filter((step) => plainText(step.text));
  if (steps.length < 2) return { status: "empty" };
  /* Alternatives (45e) are no parts to group ingredients by. */
  if (instructions.some((entry) => "instructions" in entry && !!entry.choice)) {
    return { status: "already" };
  }
  const parts = partsByCode(instructions);
  if (named(parts) < 2) {
    return { status: stepsGrouped ? "one-part" : "unsure" };
  }
  return {
    status: "grouped",
    parts,
    groups: groupsFromParts(
      ingredients,
      instructions,
      parts,
      "steps",
      STEPS_BY_CODE,
    ),
  };
}

/** The recipe as a model is shown it: numbered lines and steps. */
export interface InferOutline {
  /** Line number − 1 → index into `ingredients`. */
  lines: number[];
  /** Step number − 1 → flat step index (every step is numbered). */
  steps: number;
  text: string;
}

export function inferOutline(
  ingredients: readonly Ingredient[],
  instructions: readonly InstructionEntry[],
): InferOutline {
  const lines = ingredientLineIndices(ingredients);
  const steps = flatSteps(instructions);
  return {
    lines,
    steps: steps.length,
    text: [
      "Ingredient lines:",
      ...lines.map(
        (index, k) => `${k + 1}. ${plainText(ingredients[index].ingredient)}`,
      ),
      "",
      "Steps:",
      ...steps.map(
        (step, k) =>
          `${k + 1}. ${[stepPlainText(step.name ?? "").replace(/[:.]\s*$/, ""), stepPlainText(step.text)].filter(Boolean).join(": ")}`,
      ),
    ].join("\n"),
  };
}

/** Words a heading may have that a step need not say. */
const HEADING_FILLER = new Set([
  "for",
  "the",
  "a",
  "an",
  "of",
  "and",
  "to",
  "make",
  "making",
  "prepare",
  "your",
  "with",
]);

/**
 * The headings that name a step's role, not a food, so need not be in the
 * steps' words: a last part that only puts the others together or serves
 * them (65i: Claude named the linzer cookies' last step "Assembly"). One
 * only ever names the last group, and counts toward the two parts only
 * beside a food's (`checkInferredAnswer`).
 */
const ROLE_HEADINGS = new Set([
  "assembly",
  "assemble",
  "assembling",
  "finish",
  "finishing",
  "serve",
  "serving",
  "to serve",
  "to finish",
  "to assemble",
]);

/** Whether a heading names a role ("Assembly", "To serve"), not a food. */
export function isRoleHeading(heading: string): boolean {
  return ROLE_HEADINGS.has(
    heading
      .trim()
      .toLowerCase()
      .replace(/[:.]+$/, "")
      .replace(/\s+/g, " "),
  );
}

/** The endings a word may take and still be the same word. */
const INFLECTIONS = ["ing", "ies", "es", "ed", "er", "ly", "s", "d", "e", "y"];

/**
 * A word's stems: itself, and itself less one inflection when what is left
 * is a word of four letters or more ("assembly" → "assembl", "cookies" →
 * "cooki", "cookie"; "ies" → "y" too).
 */
function stems(word: string): Set<string> {
  const out = new Set([word]);
  for (const ending of INFLECTIONS) {
    if (!word.endsWith(ending)) continue;
    const stem = word.slice(0, -ending.length);
    if (stem.length < 4) continue;
    out.add(stem);
    if (ending === "ies") out.add(`${stem}y`);
  }
  return out;
}

/**
 * The same word, give or take an inflection ("assemble" and "assembly",
 * "fill" and "filling") — a whole word's stem, never a prefix: "butternut"
 * is not "butter".
 */
function sameStem(a: string, b: string): boolean {
  if (a === b) return true;
  const left = stems(a);
  for (const stem of stems(b)) if (left.has(stem)) return true;
  return false;
}

/**
 * Whether each of a heading's words is in the steps (folded, plurals off,
 * an inflection either way), or the heading names a role ("Assembly").
 */
export function headingInSteps(heading: string, stepsText: string): boolean {
  if (isRoleHeading(heading)) return true;
  const words = [...new Set(lineWords(stepsText))];
  const own = lineWords(heading).filter((word) => !HEADING_FILLER.has(word));
  return (
    own.length > 0 &&
    own.every((word) => words.some((step) => sameStem(word, step)))
  );
}

/** A model's heading at most this long: a part's name, not a sentence. */
export const HEADING_MAX_WORDS = 5;
export const HEADING_MAX_LENGTH = 60;

/**
 * Why a model's heading can't be one, or `undefined`: it must be plain text
 * (no markup, link or HTML: it is shown and stored as written) and short.
 */
export function headingProblem(heading: string): string | undefined {
  if (/[<>[\]{}*_`#|\\\n]|:\/\/|\bwww\./i.test(heading)) {
    return `the heading "${heading.replace(/\s+/g, " ").slice(0, 60)}" is not plain text`;
  }
  const words = heading.trim().split(/\s+/).filter(Boolean);
  if (
    words.length > HEADING_MAX_WORDS ||
    heading.trim().length > HEADING_MAX_LENGTH
  ) {
    return `the heading "${heading.trim().slice(0, 60)}" is too long for a part's name`;
  }
  return undefined;
}

/** A heading as two are compared: folded, plurals off, filler out. */
function headingKey(heading: string): string {
  return lineWords(heading)
    .filter((word) => !HEADING_FILLER.has(word))
    .join(" ");
}

/** A model's answer, checked: the groups, one part, or why it was refused. */
export interface CheckedInference {
  groups?: SourceGroups;
  parts?: StepPart[];
  /** The model said the recipe is one part. */
  onePart?: true;
  /** Why the answer was refused. */
  refused?: string;
}

interface AnswerGroup {
  heading: string;
  ingredients: number[];
  steps: number[];
}

function answerGroups(data: unknown): AnswerGroup[] | undefined {
  if (!data || typeof data !== "object") return undefined;
  const groups = (data as { groups?: unknown }).groups;
  if (!Array.isArray(groups)) return undefined;
  const out: AnswerGroup[] = [];
  for (const group of groups) {
    if (!group || typeof group !== "object") return undefined;
    const { heading, ingredients, steps } = group as Record<string, unknown>;
    const numbers = (value: unknown) =>
      Array.isArray(value) && value.every((n) => typeof n === "number")
        ? (value as number[])
        : undefined;
    const lines = ingredients === undefined ? [] : numbers(ingredients);
    const stepList = numbers(steps);
    if (typeof heading !== "string" || !lines || !stepList) return undefined;
    out.push({ heading, ingredients: lines, steps: stepList });
  }
  return out;
}

/**
 * Check a model's grouping of the recipe's own lines (see the module note).
 * Numbers are 1-based, as `inferOutline` shows them. Anything off refuses
 * the whole answer, with the reason.
 */
export function checkInferredAnswer(
  data: unknown,
  ingredients: readonly Ingredient[],
  instructions: readonly InstructionEntry[],
  by: string,
): CheckedInference {
  const groups = answerGroups(data);
  if (!groups) return { refused: "its answer was not a list of groups" };
  if (groups.length <= 1) return { onePart: true };
  const outline = inferOutline(ingredients, instructions);
  const stepOrder = groups.flatMap((group) => group.steps);
  if (groups.some((group) => group.steps.length === 0)) {
    return { refused: "it gave a group no steps" };
  }
  if (
    stepOrder.length !== outline.steps ||
    stepOrder.some((step, k) => step !== k + 1)
  ) {
    const outside = stepOrder.find(
      (step) => !Number.isInteger(step) || step < 1 || step > outline.steps,
    );
    return {
      refused:
        outside !== undefined
          ? `it named step ${outside}, which is not one of the ${outline.steps}`
          : stepOrder.length < outline.steps
            ? `it left out ${outline.steps - stepOrder.length} of the ${outline.steps} steps`
            : "its steps were repeated or out of order",
    };
  }
  const lineOrder = groups.flatMap((group) => group.ingredients);
  const seen = new Set<number>();
  for (const line of lineOrder) {
    if (!Number.isInteger(line) || line < 1 || line > outline.lines.length) {
      return {
        refused: `it named ingredient line ${line}, which is not one of the ${outline.lines.length}`,
      };
    }
    if (seen.has(line))
      return { refused: `it put ingredient line ${line} in twice` };
    seen.add(line);
  }
  if (seen.size < outline.lines.length) {
    return {
      refused: `it left out ${outline.lines.length - seen.size} of the ${outline.lines.length} ingredient lines`,
    };
  }
  const steps = flatSteps(instructions);
  const stepsText = steps
    .map((step) => `${step.name ?? ""} ${stepPlainText(step.text)}`)
    .join(" ");
  const parts: StepPart[] = [];
  const keys = new Set<string>();
  let foods = 0;
  for (const [index, group] of groups.entries()) {
    const problem = headingProblem(group.heading);
    if (problem) return { refused: problem };
    const name = headingName(group.heading);
    if (!name) {
      if (index > 0)
        return { refused: "it left a group after the first unnamed" };
    } else if (!headingInSteps(name, stepsText)) {
      return { refused: `the heading "${name}" is not in the steps` };
    } else if (isRoleHeading(name)) {
      if (index !== groups.length - 1) {
        return {
          refused: `the heading "${name}" names a role, which only the last part may`,
        };
      }
    } else {
      foods += 1;
    }
    if (name) {
      const key = headingKey(name) || name.toLowerCase();
      if (keys.has(key)) {
        return { refused: `it named two parts "${name}"` };
      }
      keys.add(key);
    }
    parts.push({ name, steps: group.steps.map((step) => step - 1) });
  }
  /* Two parts at least, one of them a food's: "Assembly" alone beside an
   * unnamed lead is one part. */
  if (named(parts) < 2 || foods < 1) return { onePart: true };
  const given = new Map<number, number>();
  groups.forEach((group, p) =>
    group.ingredients.forEach((line) => given.set(outline.lines[line - 1], p)),
  );
  return {
    parts,
    groups: groupsFromParts(
      ingredients,
      instructions,
      parts,
      "steps-model",
      by,
      given,
    ),
  };
}

/**
 * Whether a grouping kept every line as it was: the same line objects (or
 * equal ones), each once, and the steps' texts in the same order — only
 * headings added. A guard on the laying, never expected to fail.
 */
export function linesKept(
  before: {
    ingredients: readonly Ingredient[];
    instructions: readonly InstructionEntry[];
  },
  after: {
    ingredients: readonly Ingredient[];
    instructions: readonly InstructionEntry[];
  },
): boolean {
  const key = (line: Ingredient) => JSON.stringify(line);
  const count = (lines: readonly Ingredient[]) => {
    const out = new Map<string, number>();
    for (const line of lines) {
      if (line.type === "heading") continue;
      out.set(key(line), (out.get(key(line)) ?? 0) + 1);
    }
    return out;
  };
  const a = count(before.ingredients);
  const b = count(after.ingredients);
  if (a.size !== b.size) return false;
  for (const [line, n] of a) if (b.get(line) !== n) return false;
  const texts = (entries: readonly InstructionEntry[]) =>
    flatSteps(entries).map((step) => JSON.stringify([step.text, step.name]));
  return (
    JSON.stringify(texts(before.instructions)) ===
    JSON.stringify(texts(after.instructions))
  );
}

/**
 * Whether every step's stored `uses` (47f) still brings in the same lines
 * after a grouping — compared as the lines' text, step by step in reading
 * order. A stored name may be resolved by its step's section, so a new
 * section, or lines moved, can point it at another line written the same
 * way ("butter" under "Citrus curd" is the curd's butter): such a grouping
 * is refused, never laid.
 */
export function storedUsesKept(
  before: {
    ingredients: readonly Ingredient[];
    instructions: readonly InstructionEntry[];
  },
  after: {
    ingredients: readonly Ingredient[];
    instructions: readonly InstructionEntry[];
  },
): boolean {
  const stored = (lists: typeof before) => {
    const resolved = resolveStepUses(lists.ingredients, lists.instructions);
    return flatSteps(lists.instructions).map((step) =>
      resolved.stored[step.entry]?.[step.step]
        ? (resolved.lines[step.entry]?.[step.step] ?? []).map(
            (line) => lists.ingredients[line]?.ingredient ?? "",
          )
        : null,
    );
  };
  return JSON.stringify(stored(before)) === JSON.stringify(stored(after));
}

/**
 * The timer buttons the cook view puts in a step (42c2): every duration
 * `findStepTimes` reads in a run of plain text — the view reads each text
 * node on its own, so a link's words, markup and a scaled number split the
 * runs as they split the nodes.
 */
export function stepTimerCount(text: string | undefined): number {
  return (text ?? "")
    .split(/!?\[[^\]]*\]\([^)]*\)|<[^>]*>|[*_`]+/)
    .reduce((sum, run) => sum + findStepTimes(run).length, 0);
}

/** What the cook view will show: its numbers. */
export interface CookViewSummary {
  /** Step groups ("parts"); 0 for a flat list. */
  groups: number;
  steps: number;
  /** Steps that know what they bring in: a stored list, a model's answer, or the matcher's guess. */
  stepsKnown: number;
  timers: number;
}

/**
 * The cook view's numbers for a recipe: its step groups, how many steps
 * know their ingredients (a stored `uses`, a step `answered` lists by its
 * flat index, or lines the matcher finds), and its timer buttons.
 */
export function cookViewSummary(
  ingredients: readonly Ingredient[],
  instructions: readonly InstructionEntry[],
  { answered }: { answered?: ReadonlySet<number> } = {},
): CookViewSummary {
  const resolved = resolveStepUses(ingredients, instructions);
  const steps = flatSteps(instructions);
  let flat = 0;
  let known = 0;
  resolved.lines.forEach((entry, i) =>
    entry.forEach((lines, j) => {
      if (resolved.stored[i]?.[j] || lines.length > 0 || answered?.has(flat)) {
        known += 1;
      }
      flat += 1;
    }),
  );
  return {
    groups: instructions.filter((entry) => "instructions" in entry).length,
    steps: steps.length,
    stepsKnown: known,
    timers: steps.reduce((sum, step) => sum + stepTimerCount(step.text), 0),
  };
}

/** "3 groups, 9 of 9 steps know their ingredients, 4 timers". */
export function cookViewWords(summary: CookViewSummary): string {
  const plural = (n: number, one: string, many = `${one}s`) =>
    `${n} ${n === 1 ? one : many}`;
  return [
    summary.groups > 0 ? plural(summary.groups, "group") : "no groups",
    `${summary.stepsKnown} of ${plural(summary.steps, "step")} ${summary.stepsKnown === 1 ? "knows its" : "know their"} ingredients`,
    plural(summary.timers, "timer"),
  ].join(", ");
}
