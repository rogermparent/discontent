/**
 * Where a recipe and its source's page differ, for "Re-read the page" on the
 * edit page: each field that both have and that say different things, with the
 * value the page's would put there. Pure and browser-safe.
 *
 * A field either side leaves empty is no difference: an empty one of the
 * recipe's is a gap (`fillGaps` fills it), and a page that says nothing about
 * a field takes nothing away. The name, the tags and the picture are never
 * compared: those are the person's to choose, and a site dresses its names.
 */
import type { ImportedRecipe } from "recipe-website-common/util/importRecipeData";
import type {
  Instruction,
  InstructionEntry,
} from "recipe-website-common/controller/types";
import {
  fieldLines,
  type EditValues,
} from "recipe-website-common/util/editRequest";
import { cleanNotes } from "recipe-website-common/util/recipeNotes";

/** The fields a page is compared on, in the form's order. */
export const COMPARED_FIELDS = [
  "description",
  "recipeYield",
  "ingredients",
  "instructions",
  "prepTime",
  "cookTime",
  "totalTime",
  "notes",
] as const;

export type ComparedField = (typeof COMPARED_FIELDS)[number];

export interface SourceDifference {
  field: ComparedField;
  /** The page's value, as the form would hold it. */
  value: EditValues[ComparedField];
}

type Values = Pick<EditValues, ComparedField>;

/** Steps with nothing but their words: what a step uses is the recipe's own. */
function wordsOnly(entries: readonly InstructionEntry[]): InstructionEntry[] {
  const words = ({ name, text }: Instruction) => ({
    ...(name ? { name } : {}),
    text,
  });
  return entries.map((entry) =>
    "instructions" in entry
      ? { name: entry.name, instructions: entry.instructions.map(words) }
      : words(entry),
  );
}

/** A field as one text to compare: spacing and quote marks make no difference. */
function said(field: ComparedField, value: unknown): string {
  const plain =
    field === "instructions" ? wordsOnly(value as InstructionEntry[]) : value;
  return fieldLines(field, plain)
    .map((line) =>
      line
        .normalize("NFKC")
        .replace(/[‘’]/g, "'")
        .replace(/[“”]/g, '"')
        .replace(/\s+/g, " ")
        .trim(),
    )
    .filter(Boolean)
    .join("\n");
}

const isEmpty = (field: ComparedField, value: unknown) =>
  field.endsWith("Time") ? !(Number(value) > 0) : said(field, value) === "";

/** The page's steps, each that the recipe has word for word kept as it is. */
function keepOwnSteps(
  page: readonly InstructionEntry[],
  own: readonly InstructionEntry[],
): InstructionEntry[] {
  const mine = new Map(
    own
      .flatMap((entry) =>
        "instructions" in entry ? entry.instructions : [entry],
      )
      .map((step) => [step.text.trim(), step] as const),
  );
  const keep = (step: Instruction) => mine.get(step.text.trim()) ?? step;
  return page.map((entry) =>
    "instructions" in entry
      ? { ...entry, instructions: entry.instructions.map(keep) }
      : keep(entry),
  );
}

/** What the source says otherwise than `values`, field by field. */
export function sourceDifferences(
  values: Values,
  source: Partial<ImportedRecipe>,
): SourceDifference[] {
  const page: Values = {
    description: source.description?.trim() ?? "",
    recipeYield: source.recipeYield?.trim() ?? "",
    ingredients: source.ingredients ?? [],
    instructions: keepOwnSteps(source.instructions ?? [], values.instructions),
    prepTime: Math.round(source.prepTime ?? 0),
    cookTime: Math.round(source.cookTime ?? 0),
    totalTime: Math.round(source.totalTime ?? 0),
    notes: cleanNotes(source.notes),
  };
  return COMPARED_FIELDS.filter(
    (field) =>
      !isEmpty(field, page[field]) &&
      !isEmpty(field, values[field]) &&
      said(field, page[field]) !== said(field, values[field]),
  ).map((field) => ({ field, value: page[field] }));
}
