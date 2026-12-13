/**
 * `recipes scaling-check [--slug s …]` (scale tags): the stored lines whose tags
 * read wrong — a size, temperature, time or count that scales ("cut into
 * {2} inch pieces"), or a yield whose number does not scale
 * (`scalingDoubts`). Read only: nothing is rewritten. Each one is fixed by
 * hand on the edit page (a row's menu, "Scales with the recipe"), or asked
 * of the model: `revise <slug> "Fix which numbers scale"`.
 */
import {
  scalingDoubts,
  type ScalingDoubt,
} from "recipe-website-common/util/scalingMarks";
import type { CuratorBackend } from "../backend/types";
import { stringListOption, type CommandDef } from "./types";

export interface ScalingCheckResult {
  /** Recipes read. */
  scanned: number;
  recipes: { slug: string; name: string; doubts: ScalingDoubt[] }[];
}

async function allSlugs(backend: CuratorBackend): Promise<string[]> {
  const slugs: string[] = [];
  for (let offset = 0; ; offset += 200) {
    const page = await backend.listRecipes({ limit: 200, offset });
    slugs.push(...page.recipes.map((row) => row.slug));
    if (!page.more || page.recipes.length === 0) break;
  }
  return slugs;
}

export async function scalingCheck(
  backend: CuratorBackend,
  slugs?: readonly string[],
): Promise<ScalingCheckResult> {
  const read = slugs?.length ? [...slugs] : await allSlugs(backend);
  const recipes: ScalingCheckResult["recipes"] = [];
  for (const slug of read) {
    const { recipe } = await backend.getRecipe(slug);
    const doubts = scalingDoubts(recipe);
    if (doubts.length) recipes.push({ slug, name: recipe.name, doubts });
  }
  return { scanned: read.length, recipes };
}

export const scalingCheckCommand: CommandDef<ScalingCheckResult> = {
  name: "scaling-check",
  usage:
    "recipes scaling-check [--slug s …]\n" +
    "  List the stored lines whose scaling tags read wrong: a size, temperature,\n" +
    "  time or count that scales (“cut into {2} inch pieces”), or a yield whose\n" +
    "  number does not scale. Writes nothing; fix one on the edit page or with\n" +
    '  `revise <slug> "Fix which numbers scale"`. --json: {scanned, recipes:\n' +
    "  [{slug, name, doubts: [{field, index, line, why}]}]}.",
  options: {
    slug: { type: "string", multiple: true },
  },
  async run({ backend, options }) {
    return scalingCheck(backend, stringListOption(options, "slug"));
  },
  format(result) {
    const lines = [
      `${result.recipes.length} of ${result.scanned} recipes have lines to look at (a number in braces scales).`,
    ];
    for (const recipe of result.recipes) {
      lines.push(`${recipe.slug} (${recipe.name})`);
      for (const doubt of recipe.doubts) {
        const where =
          doubt.field === "recipeYield"
            ? "yield"
            : `ingredient ${doubt.index + 1}`;
        lines.push(`  ${where}: ${doubt.line}`);
        lines.push(`    ${doubt.why}`);
      }
    }
    return lines.join("\n");
  },
};
