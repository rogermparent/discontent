/**
 * `recipes fill <slug> [--no-estimate] [--uses | --no-uses] [--all-uses]
 * [--out patch.json]` — a recipe's gaps filled from its source, written
 * nowhere (45b).
 *
 * Reads the recipe's source link (or its video) as `import --dry-run` would,
 * fills only its empty fields (epic 45 F1/F3), and has the configured model
 * estimate the times and yield the source does not state (F4) unless
 * `--no-estimate`, and read what each step brings in (47g: a step's `uses`,
 * for the steps where that differs from what the page shows). That reading
 * is the Claude API's by default; `--uses` asks a local model too,
 * `--no-uses` asks none, and `--all-uses` reads the steps that already
 * store a list as well.
 * Prints the patch, what was filled, what estimated and which steps' `uses`
 * the model suggests; the write stays `recipes update <slug> --file
 * patch.json` (`--out` writes the patch there).
 *
 * `recipes fill <slug> --groups [--dry-run] [--yes]` (62n) is "Add groups
 * from the source": the ingredient and step groups the source page's
 * recipe card gives ("For the crust", "For the filling"), else the model's
 * grouping of the recipe's own lines from the page's text — laid on the
 * lines as structure only (never a line reworded, added or dropped). It
 * writes what code read from the card (one commit); a model-made grouping
 * is printed and written only with `--yes` (Dn3); `--dry-run` writes
 * nothing.
 */
import { prepSuffix } from "recipe-website-common/util/prepGroups";
import { UsageError } from "../../controller/curation/errors";
import { fieldList } from "recipe-website-common/components/Form/fillMarks";
import { numberList } from "recipe-website-common/util/usesSuggestions";
import {
  groupsStatusWords,
  unmatchedWords,
} from "recipe-website-common/util/lineGroups";
import type {
  CuratorBackend,
  FillGroupsResult,
  FillResult,
  RecipeDryRunResult,
  RecipeWriteResult,
} from "../backend/types";
import { formatJsonBlock, formatLlm, formatWarnings } from "../output";
import { writeDraft } from "./inspect";
import { modelUsedWords } from "recipe-website-common/util/modelUsed";
import {
  MODEL_OPTION,
  MODEL_USAGE,
  VERBOSE_OPTION,
  booleanOption,
  modelOption,
  stringOption,
  type CommandDef,
  type CommandRunContext,
} from "./types";

/** `fill --groups`'s answer: the reading, and what became of its patch. */
export interface FillGroupsCommandResult extends FillGroupsResult {
  groupsOnly: true;
  /** The patch was written (one commit). */
  written: boolean;
  /** Nothing was written (`--dry-run`, a model's grouping, nothing to write). */
  dryRun?: true;
  /** Why the patch was not written, when there was one. */
  held?: string;
  /** The write, when there was one. */
  write?: RecipeWriteResult | RecipeDryRunResult;
}

type FillCommandResult = FillResult | FillGroupsCommandResult;

function isGroupsResult(
  result: FillCommandResult,
): result is FillGroupsCommandResult {
  return (result as FillGroupsCommandResult).groupsOnly === true;
}

/** The fill options `--groups` does not take. */
const NOT_WITH_GROUPS = ["no-estimate", "uses", "no-uses", "all-uses"];

async function runGroups(
  backend: CuratorBackend,
  slug: string,
  options: CommandRunContext["options"],
): Promise<FillGroupsCommandResult> {
  const clash = NOT_WITH_GROUPS.find((name) => booleanOption(options, name));
  if (clash) {
    throw new UsageError(`fill --groups does not take --${clash}.`);
  }
  const model = modelOption(options);
  const answer = await backend.fillGroups(slug, model ? { model } : {});
  /* A card read by code names no model, from any editor (62n review 5). */
  const { modelUsed: _modelUsed, ...unnamed } = answer;
  void _modelUsed;
  const read: FillGroupsResult =
    answer.groups?.how === "card" ? unnamed : answer;
  const out = stringOption(options, "out");
  if (out) await writeDraft(out, read.patch);
  const base = { ...read, groupsOnly: true as const };
  if (Object.keys(read.patch).length === 0) {
    return { ...base, written: false, dryRun: true };
  }
  if (booleanOption(options, "dry-run")) {
    return { ...base, written: false, dryRun: true, held: "--dry-run" };
  }
  /* Dn3: code's reading of the card is written; a model's waits for --yes. */
  if (read.groups?.how === "model" && !booleanOption(options, "yes")) {
    return {
      ...base,
      written: false,
      dryRun: true,
      held: `the grouping is ${read.groups.by}'s, not the page's card — --yes writes it`,
    };
  }
  const write = await backend.updateRecipe(slug, read.patch);
  const warnings = [...(read.warnings ?? [])];
  const hint = await backend.afterWrite?.();
  if (hint) warnings.push(hint);
  return {
    ...base,
    written: true,
    write,
    ...(warnings.length > 0 ? { warnings } : {}),
  };
}

export function formatGroups(result: FillGroupsCommandResult): string {
  const { groups } = result;
  const moved = result.ingredients.moved || result.steps.moved;
  const hasPatch = Object.keys(result.patch).length > 0;
  const unmatched = (
    [
      ["ingredients", result.ingredients],
      ["steps", result.steps],
    ] as const
  ).flatMap(([part, laid]) => {
    const words = unmatchedWords(laid);
    return words ? [`${part} not matched to the source, ${words}`] : [];
  });
  return [
    `${result.slug ?? "(draft)"} from ${result.url}`,
    /* A card read by code named no model (62n review 5). */
    result.modelUsed && groups?.how !== "card"
      ? modelUsedWords(result.modelUsed)
      : undefined,
    groups
      ? groups.how === "card"
        ? `groups read from the page's card (${groups.by})`
        : `groups by ${groups.by}, from the page's text — check them before you write them`
      : undefined,
    groupsStatusWords("ingredients", result.ingredients),
    groupsStatusWords("steps", result.steps),
    ...unmatched,
    moved
      ? "the lines were moved under their groups: the recipe's order differed from the page's"
      : undefined,
    ...formatWarnings(result.warnings),
    result.job ? `job: ${result.job}` : undefined,
    result.written
      ? `written: ${result.slug}`
      : hasPatch && result.held
        ? `not written: ${result.held}`
        : hasPatch
          ? undefined
          : "nothing to write",
    hasPatch && !result.written
      ? "patch (recipes update <slug> --file patch.json):"
      : undefined,
    hasPatch && !result.written ? formatJsonBlock(result.patch) : undefined,
  ]
    .filter(Boolean)
    .join("\n");
}

export const fillCommand: CommandDef<FillCommandResult> = {
  name: "fill",
  usage: `recipes fill <slug> [--no-estimate] [--uses | --no-uses] [--all-uses] ${MODEL_USAGE} [--out patch.json] [--verbose]\n       recipes fill <slug> --groups [--dry-run] [--yes] ${MODEL_USAGE} [--out patch.json]`,
  options: {
    ...MODEL_OPTION,
    groups: { type: "boolean" },
    "dry-run": { type: "boolean" },
    yes: { type: "boolean", short: "y" },
    "no-estimate": { type: "boolean" },
    uses: { type: "boolean" },
    "no-uses": { type: "boolean" },
    "all-uses": { type: "boolean" },
    out: { type: "string" },
    ...VERBOSE_OPTION,
  },
  async run({ backend, positionals, options }) {
    const slug = positionals[0];
    if (!slug) throw new UsageError("fill needs a slug.");
    if (booleanOption(options, "groups")) {
      return runGroups(backend, slug, options);
    }
    if (booleanOption(options, "dry-run") || booleanOption(options, "yes")) {
      throw new UsageError(
        "fill writes nothing by itself; --dry-run and --yes go with --groups.",
      );
    }
    if (
      booleanOption(options, "no-uses") &&
      (booleanOption(options, "all-uses") || booleanOption(options, "uses"))
    ) {
      throw new UsageError(
        "fill takes --no-uses, or --uses / --all-uses, not both.",
      );
    }
    const model = modelOption(options);
    const result = await backend.fillRecipe(slug, {
      ...(model ? { model } : {}),
      ...(booleanOption(options, "no-estimate") ? { estimate: false } : {}),
      ...(booleanOption(options, "no-uses") ? { uses: false } : {}),
      ...(booleanOption(options, "uses") ? { uses: true } : {}),
      ...(booleanOption(options, "all-uses") ? { usesAll: true } : {}),
    });
    const out = stringOption(options, "out");
    if (out) await writeDraft(out, result.patch);
    return result;
  },
  format(result) {
    if (isGroupsResult(result)) return formatGroups(result);
    const { estimated, uses } = result;
    const suggested = (uses?.answers ?? []).filter((answer) =>
      uses?.steps.includes(answer.number),
    );
    const nothing =
      result.filled.length === 0 &&
      !estimated?.fields.length &&
      suggested.length === 0;
    return [
      `${result.slug} from ${result.url}`,
      /* 61b: which model the job chose, and why. */
      result.modelUsed ? modelUsedWords(result.modelUsed) : undefined,
      result.filled.length > 0
        ? `filled from the source: ${fieldList(result.filled)}`
        : undefined,
      estimated?.fields.length
        ? `estimated by ${estimated.model}: ${fieldList(estimated.fields)} — ${estimated.basis}`
        : undefined,
      suggested.length > 0
        ? `uses suggested by ${uses?.model} for step${suggested.length === 1 ? "" : "s"} ${numberList(suggested.map((answer) => answer.number))} (a suggestion: read it before you write it):`
        : undefined,
      ...suggested.map(
        (answer) =>
          `  step ${answer.number}: ${answer.uses.length > 0 ? answer.uses.join(", ") : "nothing"}${uses?.replaced?.includes(answer.number) ? " (replaces its stored list)" : ""}${prepSuffix(answer.prep)}`,
      ),
      uses && suggested.length === 0
        ? `uses: ${uses.model} read ${uses.answers.length} step${uses.answers.length === 1 ? "" : "s"} and suggests no change`
        : undefined,
      result.usesNotAsked
        ? `uses: ${result.usesNotAsked} was not asked what each step uses — only the Claude API is by default; --uses (or RECIPE_LLM_USES=1) asks a local model`
        : undefined,
      suggested.length > 0
        ? "the patch's instructions are the whole list of steps as they were read: write it before editing the steps, or the edits are undone"
        : undefined,
      nothing ? "nothing new: every field the source has is filled" : undefined,
      formatLlm(result.llm),
      ...formatWarnings(result.warnings),
      result.job ? `job: ${result.job}` : undefined,
      result.suggestedTags?.length
        ? `suggested tags: ${result.suggestedTags.join(", ")}`
        : undefined,
      nothing ? undefined : "patch (recipes update <slug> --file patch.json):",
      nothing ? undefined : formatJsonBlock(result.patch),
    ]
      .filter(Boolean)
      .join("\n");
  },
};

export default fillCommand;
