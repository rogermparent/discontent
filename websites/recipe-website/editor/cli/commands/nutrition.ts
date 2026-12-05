/**
 * `recipes nutrition <slug> [--model]` — a recipe's nutrition label (58b):
 * per serving, as the recipe page's Nutrition panel works it out from the
 * grams bank and the nutrition bank (USDA's SR Legacy built in, yours over
 * it), with what it counted and what it couldn't.
 *
 * With `--model` the model is asked about what the bank lacks — an
 * ingredient's nutrients per 100 g, what one piece weighs — one ingredient
 * at a time, and its checked answers are **shown, never written**: keep
 * them on the edit page (Add nutrition: Keep, then Save to the bank).
 */
import { UsageError } from "../../controller/curation/errors";
import type { NutritionRecipeResult } from "../../controller/curation/nutritionRecipe";
import type { NutritionPanelData } from "recipe-website-common/util/nutritionLabel";
import { formatWarnings } from "../output";
import { modelUsedWords } from "recipe-website-common/util/modelUsed";
import {
  WITH_OPTION,
  WITH_USAGE,
  booleanOption,
  withOption,
  type CommandDef,
} from "./types";

/** The label as lines: "Calories  ≈ 420", indented as the panel indents. */
export function labelLines(label: NutritionPanelData): string[] {
  const approx = label.servings.estimate || label.modelEstimate ? "≈ " : "";
  const names = label.rows.map(
    (row) =>
      `${row.indent ? (row.key === "addedSugars" ? "    " : "  ") : ""}${row.label}`,
  );
  const width = Math.max(...names.map((name) => name.length)) + 2;
  return [
    `per ${label.noun} · ${label.servings.how}`,
    ...label.rows.map((row, index) => {
      const unit = row.unit === "kcal" ? " kcal" : ` ${row.unit}`;
      return `  ${names[index].padEnd(width)}${approx}${row.perServing}${unit}`;
    }),
    `  ${label.coverage.text}${
      label.coverage.notCounted.length
        ? ` Not counted: ${label.coverage.notCounted
            .map((each) =>
              each.why ? `${each.text} (${each.why})` : each.text,
            )
            .join(", ")}.`
        : ""
    }`,
    ...(label.addedFrom.length
      ? [`  Added sugars from the sweeteners: ${label.addedFrom.join(", ")}.`]
      : []),
  ];
}

const NEED_TEXT = {
  nutrients: "nutrients per 100 g",
  each: "a piece's weight",
  both: "nutrients and a piece's weight",
};

export const nutritionCommand: CommandDef<NutritionRecipeResult> = {
  name: "nutrition",
  usage: `recipes nutrition <slug> [--model] ${WITH_USAGE}`,
  options: {
    model: { type: "boolean" },
    ...WITH_OPTION,
  },
  async run({ backend, positionals, options }) {
    const slug = positionals[0];
    if (!slug) throw new UsageError("nutrition needs a slug.");
    return backend.nutritionForRecipe(slug, {
      /* 61b: `--with` names the model and asks it, as `--model` does. */
      ...(withOption(options)
        ? { model: withOption(options) }
        : booleanOption(options, "model")
          ? { model: true }
          : {}),
    });
  },
  format(result) {
    return [
      `${result.slug}: ${result.name}`,
      ...labelLines(result.label),
      result.missing.length
        ? `the bank lacks: ${result.missing
            .map(
              (ask) =>
                `${ask.key} (${NEED_TEXT[ask.need]}; line ${ask.lines.join(", ")})`,
            )
            .join("; ")}`
        : undefined,
      result.left.length
        ? `not counted here: ${result.left
            .map((line) => `${line.line}. ${line.text} (${line.why})`)
            .join("; ")}`
        : undefined,
      result.modelUsed ? modelUsedWords(result.modelUsed) : undefined,
      result.suggested.length
        ? "the model suggests (not written; keep them on the edit page, Add nutrition):"
        : undefined,
      ...result.suggested.map((answer) =>
        [
          `  ${answer.key}:`,
          answer.per100g
            ? ` ${answer.per100g.kcal} kcal, fat ${answer.per100g.fat} g, carbohydrate ${answer.per100g.carbs} g, protein ${answer.per100g.protein} g per 100 g`
            : "",
          answer.each
            ? ` ${Object.entries(answer.each)
                .map(([word, grams]) => `one ${word} ${grams} g`)
                .join(", ")}`
            : "",
          answer.why ? ` (${answer.why})` : "",
          answer.problem ? ` — ${answer.problem}` : "",
        ].join(""),
      ),
      ...(result.withSuggested
        ? [
            "with the model's values (≈, not saved):",
            ...labelLines(result.withSuggested),
          ]
        : []),
      result.model ? `model: ${result.model}` : undefined,
      ...formatWarnings(result.warnings),
      result.job ? `job: ${result.job}` : undefined,
    ]
      .filter(Boolean)
      .join("\n");
  },
};

export default nutritionCommand;
