import { UsageError } from "../../controller/curation/errors";
import { readJsonInput } from "../input";
import type { RecipeDryRunResult, RecipeWriteResult } from "../backend/types";
import { formatWarnings } from "../output";
import { formatDryRun } from "./create";
import { booleanOption, stringOption, type CommandDef } from "./types";

export const updateCommand: CommandDef<RecipeWriteResult | RecipeDryRunResult> =
  {
    name: "update",
    usage:
      "recipes update <slug> (--file patch.json | --stdin) [--reuse-former-slug] [--dry-run]",
    options: {
      file: { type: "string" },
      stdin: { type: "boolean" },
      /* A rename onto another recipe's former slug (its old links follow). */
      "reuse-former-slug": { type: "boolean" },
      "dry-run": { type: "boolean" },
    },
    write: true,
    async run({ backend, positionals, options }) {
      const slug = positionals[0];
      if (!slug) throw new UsageError("update needs a slug.");
      const raw = await readJsonInput({
        file: stringOption(options, "file"),
        stdin: booleanOption(options, "stdin"),
      });
      return backend.updateRecipe(slug, raw, {
        dryRun: booleanOption(options, "dry-run"),
        reuseFormerSlug: booleanOption(options, "reuse-former-slug"),
      });
    },
    format(result) {
      if ("dryRun" in result) return formatDryRun(result);
      return [
        result.previousSlug
          ? `Renamed ${result.previousSlug} → ${result.slug}`
          : `Updated ${result.slug}`,
        `  ${result.url}`,
        `  ${result.path}`,
        ...formatRelinked(result.relinked),
        ...formatWarnings(result.warnings),
      ].join("\n");
    },
  };

/** 52b: what followed a rename, a line per kind that moved. */
function formatRelinked(relinked: RecipeWriteResult["relinked"]): string[] {
  if (!relinked) return [];
  const lines: string[] = [];
  const list = (label: string, slugs: string[] | undefined) => {
    if (slugs && slugs.length > 0)
      lines.push(`  ${label}: ${slugs.join(", ")}`);
  };
  list("links rewritten in", relinked.recipes);
  list("groups", relinked.groups);
  list("terms", relinked.terms);
  list("features", relinked.featured);
  if (relinked.shoppingItems) {
    lines.push(`  shopping-list items repointed: ${relinked.shoppingItems}`);
  }
  return lines;
}

export default updateCommand;
