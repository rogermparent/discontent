/*
 * 53c: what `cutoffNames` proposes over a real corpus — every completion it
 * would offer, and how often each refusal comes up, for tuning its rules.
 *
 *   CONTENT_DIRECTORY=/path/to/content \
 *     pnpm exec tsx ./scripts/measure-cutoff-names.ts [--why ambiguous]
 *
 * **Read-only, and it opens no index**: it reads
 * `recipes/data/<slug>/recipe.json` straight off disk.
 *
 * Prints each completion (recipe, the line, what it would become, where the
 * word was read), then the count per reason nothing was proposed, then —
 * with `--why <reason>` — the lines of that reason.
 */
import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { Recipe } from "recipe-website-common/controller/types";
import {
  completeCutoffName,
  type CutoffWhy,
} from "recipe-website-common/util/cutoffNames";

async function main() {
  const root = process.env.CONTENT_DIRECTORY;
  if (!root) throw new Error("Set CONTENT_DIRECTORY to a content directory.");
  const args = process.argv.slice(2);
  const wanted = args.includes("--why")
    ? (args[args.indexOf("--why") + 1] as CutoffWhy)
    : undefined;
  const data = resolve(/*turbopackIgnore: true*/ root, "recipes", "data");
  const slugs = (await readdir(data)).sort();
  const counts = new Map<CutoffWhy, number>();
  const shown: string[] = [];
  let lines = 0;
  let completions = 0;
  for (const slug of slugs) {
    let recipe: Recipe;
    try {
      recipe = JSON.parse(
        await readFile(resolve(data, slug, "recipe.json"), "utf8"),
      ) as Recipe;
    } catch {
      continue;
    }
    for (const [index, line] of (recipe.ingredients ?? []).entries()) {
      lines += 1;
      const answer = completeCutoffName(line, recipe, { index });
      if (answer.status === "complete") {
        completions += 1;
        console.log(
          `${slug}: “${line.ingredient}” → “${answer.text}” (${answer.where})`,
        );
        continue;
      }
      counts.set(answer.why, (counts.get(answer.why) ?? 0) + 1);
      if (answer.why === wanted) {
        shown.push(`${slug}: “${line.ingredient}” — ${answer.reason}`);
      }
    }
  }
  console.log(
    `\n${slugs.length} recipes, ${lines} lines, ${completions} completions.`,
  );
  for (const [why, n] of [...counts].sort((a, b) => b[1] - a[1])) {
    console.log(`  ${why}: ${n}`);
  }
  if (wanted) console.log(`\n${shown.join("\n")}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
