/**
 * `recipes nutrition-backfill [--apply] [--limit N] [--resume] [--seed S]`
 * (59b, Roger's c04): the source pages' own nutrition labels for the
 * recipes with none.
 *
 * - Without `--apply`, 58c's dry run: a seeded sample of `--limit` pages
 *   (40), each label compared with the worked-out one; nothing written.
 * - With `--apply`: every food recipe with a source page, no label and no
 *   video source, its page read on the site's polite queue (15 s apart)
 *   and the label it publishes stored — `nutrition` only, one commit per
 *   25. `--limit` caps the pages read this run; `--resume` carries on from
 *   the last apply's record (a failed page is asked again).
 *
 * Point it at the running editor (`RECIPE_API_URL` and a write token, or
 * `--remote`): the editor runs it as a job, so it takes the editor's own
 * write lock and never fights it (epic 33's trap). `recipes jobs log <job>
 * --follow` shows each page as it is read; `recipes jobs cancel <job>`
 * stops it, after committing what was read.
 */
import { UsageError } from "../../controller/curation/errors";
import type { NutritionBackfillResult } from "../../controller/curation/nutritionBackfill";
import { warn } from "../output";
import {
  booleanOption,
  stringOption,
  type CommandDef,
  type CommandRunContext,
} from "./types";

function wholeOption(
  options: CommandRunContext["options"],
  name: string,
  min: number,
): number | undefined {
  const raw = stringOption(options, name);
  if (raw === undefined) return undefined;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min) {
    throw new UsageError(
      `--${name} takes a whole number${min > 0 ? ` ≥ ${min}` : ""}, not "${raw}".`,
    );
  }
  return value;
}

/** The apply's answer as lines: counts, commits, then a line per recipe. */
export function applyLines(result: NutritionBackfillResult): string[] {
  const apply = result.apply!;
  const counts = new Map<string, number>();
  for (const recipe of apply.recipes) {
    counts.set(recipe.outcome, (counts.get(recipe.outcome) ?? 0) + 1);
  }
  return [
    `Page labels: read ${result.read} page${result.read === 1 ? "" : "s"} of ${result.candidates} candidates; wrote ${apply.written}.`,
    `  ${[...counts].map(([outcome, n]) => `${outcome} ${n}`).join(", ") || "nothing read"}`,
    ...(apply.resumed
      ? [`  skipped ${apply.resumed} an earlier apply decided (--resume)`]
      : []),
    ...(apply.left
      ? [`  ${apply.left} left for another run (--limit): add --resume`]
      : []),
    ...apply.commits.map((message) => `  commit: ${message}`),
    `  record: ${apply.state}`,
    "",
    ...apply.recipes.map((recipe) =>
      [
        recipe.slug,
        recipe.outcome,
        recipe.kcal !== undefined ? `${recipe.kcal} kcal` : "",
        recipe.why ?? "",
      ]
        .filter(Boolean)
        .join(" · "),
    ),
  ];
}

export const nutritionBackfillCommand: CommandDef<NutritionBackfillResult> = {
  name: "nutrition-backfill",
  usage:
    "recipes nutrition-backfill [--apply] [--limit N] [--resume] [--seed S]",
  options: {
    apply: { type: "boolean" },
    limit: { type: "string" },
    resume: { type: "boolean" },
    seed: { type: "string" },
  },
  write: true,
  async run({ backend, options, positionals }) {
    if (positionals.length > 0) {
      throw new UsageError(
        `nutrition-backfill takes no positional arguments (got ${positionals.join(" ")}).`,
      );
    }
    const apply = booleanOption(options, "apply");
    const resume = booleanOption(options, "resume");
    if (resume && !apply) {
      throw new UsageError("--resume carries on an apply: add --apply.");
    }
    const limit = wholeOption(options, "limit", 1);
    const seed = wholeOption(options, "seed", 0);
    return backend.nutritionBackfill(
      {
        ...(apply ? { apply: true } : {}),
        ...(limit !== undefined ? { limit } : {}),
        ...(resume ? { resume: true } : {}),
        ...(seed !== undefined ? { seed } : {}),
      },
      {
        onStarted: (job) =>
          warn(
            `Started job ${job} in the editor; following it (recipes jobs log ${job} --follow shows each page).`,
          ),
      },
    );
  },
  exitCode(result) {
    return result.apply?.recipes.some((recipe) => recipe.outcome === "failed")
      ? 1
      : 0;
  },
  format(result) {
    const lines = result.report
      ? [result.report.text.trimEnd()]
      : applyLines(result);
    return [...lines, ...(result.job ? ["", `job: ${result.job}`] : [])].join(
      "\n",
    );
  },
};

export default nutritionBackfillCommand;
