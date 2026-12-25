/**
 * `recipes ready <slug> [--model auto|local|claude] [--out patch.json]` —
 * "Get ready to cook" (65i), written nowhere: the groups (the source page's
 * recipe card, else the recipe's own steps — by code where it is sure, else
 * the model), what each step uses where it stores no list, the empty prep
 * and cook times estimated, and what the cook view will show before and
 * after. Prints each part's result and the patch; the write stays
 * `recipes update <slug> --file patch.json` (`--out` writes the patch
 * there), as `recipes fill`'s does — so a model's change is read before it
 * is written.
 */
import { prepSuffix } from "recipe-website-common/util/prepGroups";
import { UsageError } from "../../controller/curation/errors";
import { cookViewWords } from "recipe-website-common/util/stepGroups";
import { modelUsedWords } from "recipe-website-common/util/modelUsed";
import type { ReadyProposal } from "../backend/types";
import { formatJsonBlock, formatWarnings } from "../output";
import { writeDraft } from "./inspect";
import {
  MODEL_OPTION,
  MODEL_USAGE,
  modelOption,
  stringOption,
  type CommandDef,
} from "./types";

/** The groups the proposal lays, one line a group: its steps and lines. */
function groupLines(result: ReadyProposal): string[] {
  const groups = result.groups.groups;
  if (result.groups.status !== "done" || !groups) return [];
  const steps = groups.steps ?? [];
  const lines = groups.ingredients ?? [];
  const names = [
    ...new Set(
      [...steps, ...lines].map(
        (section) => section.name ?? "(before the first)",
      ),
    ),
  ];
  return names.map((name) => {
    const own = (sections: typeof steps) =>
      sections.find(
        (section) => (section.name ?? "(before the first)") === name,
      )?.lines.length ?? 0;
    return `  ${name}: ${own(steps)} step${own(steps) === 1 ? "" : "s"}, ${own(lines)} ingredient line${own(lines) === 1 ? "" : "s"}`;
  });
}

export function formatReady(result: ReadyProposal): string {
  const hasPatch = Object.keys(result.patch).length > 0;
  const suggested = (result.uses.answers ?? []).filter((answer) =>
    result.uses.steps?.includes(answer.number),
  );
  return [
    `${result.slug ?? "(draft)"}: get ready to cook`,
    result.modelUsed ? modelUsedWords(result.modelUsed) : undefined,
    `groups (${result.groups.status}): ${result.groups.said}`,
    ...groupLines(result),
    `uses (${result.uses.status}): ${result.uses.said}`,
    ...suggested.map(
      (answer) =>
        `  step ${answer.number}: ${answer.uses.length > 0 ? answer.uses.join(", ") : "nothing"}${prepSuffix(answer.prep)}`,
    ),
    `times (${result.times.status}): ${result.times.said}`,
    `cook view now: ${cookViewWords(result.cookView.before)}`,
    `with these changes: ${cookViewWords(result.cookView.after)}`,
    ...formatWarnings(result.warnings),
    result.job ? `job: ${result.job}` : undefined,
    hasPatch
      ? "patch — not written; read it, then recipes update <slug> --file patch.json:"
      : "nothing to write",
    hasPatch ? formatJsonBlock(result.patch) : undefined,
  ]
    .filter(Boolean)
    .join("\n");
}

export const readyCommand: CommandDef<ReadyProposal> = {
  name: "ready",
  usage: `recipes ready <slug> ${MODEL_USAGE} [--out patch.json]`,
  options: {
    ...MODEL_OPTION,
    out: { type: "string" },
  },
  async run({ backend, positionals, options }) {
    const slug = positionals[0];
    if (!slug) throw new UsageError("ready needs a slug.");
    const model = modelOption(options);
    const result = await backend.readyRecipe(slug, model ? { model } : {});
    const out = stringOption(options, "out");
    if (out) await writeDraft(out, result.patch);
    return result;
  },
  format: formatReady,
};

export default readyCommand;
