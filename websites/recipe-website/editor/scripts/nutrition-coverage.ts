/*
 * How much of a collection the nutrition label can count (58a, D3).
 *
 *   pnpm exec tsx ./scripts/nutrition-coverage.ts --content-dir <dir> [--json] [--top 40]
 *
 * **Read-only, and it opens no index**: it reads
 * `recipes/data/<slug>/recipe.json` straight off disk, and the gram and
 * nutrition banks from `conversions/` through their readers (which only
 * read), so pointing it at the live content repository is safe — it
 * writes nothing anywhere.
 *
 * Over recipes that are not drinks (no `drink` spec, no `drink` tag):
 * - recipes by coverage by weight (`recipeNutrition`'s `byWeight`: the
 *   counted lines' share of the grams the lines are known to weigh): full,
 *   at least 80%, under 80%; and how many have every line counted (as
 *   needed and linked lines aside);
 * - lines by status, the counted ones by how their grams were found, and
 *   the lines with no grams by reason;
 * - the most-used keys not in the bank;
 * - how many servings counts are estimated (a whole item's, or worked out
 *   from calories).
 */
import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { Recipe } from "recipe-website-common/controller/types";
import { readGramsBankEntries } from "recipe-website-common/controller/data/readGramsBank";
import { readNutritionBankData } from "recipe-website-common/controller/data/readNutritionBank";
import { isDrinkRecipe } from "recipe-website-common/util/drinkCount";
import { gramsKeyOf, gramsTableOf } from "recipe-website-common/util/gramsBank";
import { nutritionTableOfBank } from "recipe-website-common/util/nutritionBank";
import { recipeNutrition } from "recipe-website-common/util/nutrition";

const percent = (part: number, whole: number): string =>
  whole === 0 ? "—" : `${((100 * part) / whole).toFixed(1)}%`;

function bump(map: Map<string, number>, key: string, by = 1) {
  map.set(key, (map.get(key) ?? 0) + by);
}

const sorted = (map: Map<string, number>) =>
  [...map].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

async function main() {
  const args = process.argv.slice(2);
  const at = args.indexOf("--content-dir");
  const dir = at >= 0 ? args[at + 1] : undefined;
  if (!dir) {
    console.error(
      "usage: nutrition-coverage.ts --content-dir <dir> [--json] [--top 40]",
    );
    process.exit(2);
  }
  const json = args.includes("--json");
  const topAt = args.indexOf("--top");
  const top = topAt >= 0 ? Number(args[topAt + 1]) || 40 : 40;
  const contentDirectory = resolve(dir);
  const tables = {
    grams: gramsTableOf(await readGramsBankEntries(contentDirectory)),
    nutrition: nutritionTableOfBank(
      await readNutritionBankData(contentDirectory),
    ),
  };

  const dataDir = join(contentDirectory, "recipes", "data");
  let recipes = 0;
  let drinks = 0;
  const buckets = { full: 0, atLeast80: 0, under80: 0, noGrams: 0 };
  let everyLine = 0;
  const statuses = new Map<string, number>();
  const hows = new Map<string, number>();
  const reasons = new Map<string, number>();
  const missing = new Map<string, number>();
  /* The grams those lines weigh, where known: what costs coverage by weight. */
  const missingGrams = new Map<string, number>();
  const servings = { read: 0, wholeItem: 0, fromKcal: 0 };
  const kcalPerServing: number[] = [];

  for (const slug of (await readdir(dataDir)).sort()) {
    let recipe: Recipe;
    try {
      recipe = JSON.parse(
        await readFile(join(dataDir, slug, "recipe.json"), "utf8"),
      ) as Recipe;
    } catch {
      continue;
    }
    if (isDrinkRecipe(recipe)) {
      drinks++;
      continue;
    }
    recipes++;
    const label = recipeNutrition(recipe, tables);
    const { byWeight, counted } = label.coverage;
    if (counted === 0) buckets.noGrams++;
    else if (byWeight >= 0.9995) buckets.full++;
    else if (byWeight >= 0.8) buckets.atLeast80++;
    else buckets.under80++;
    if (
      label.lines.every((line) =>
        [
          "counted",
          "as-needed",
          "linked",
          "heading",
          "choice-skipped",
        ].includes(line.status),
      )
    ) {
      everyLine++;
    }
    for (const line of label.lines) {
      bump(statuses, line.status);
      if (line.status === "counted" && line.how) {
        bump(
          hows,
          line.how === "volume" && line.why?.endsWith("(USDA)")
            ? "volume (USDA cup)"
            : line.how,
        );
      }
      if (line.status === "no-grams" && line.reason) bump(reasons, line.reason);
      if (
        !line.key &&
        (line.status === "no-grams" || line.status === "not-in-bank")
      ) {
        const key = gramsKeyOf(
          recipe.ingredients?.[line.index]?.ingredient ?? "",
        );
        if (key) {
          bump(missing, key);
          if (line.grams) bump(missingGrams, key, line.grams);
        }
      }
    }
    if (!label.servings.estimate) servings.read++;
    else if (label.servings.how.startsWith("≈")) servings.fromKcal++;
    else servings.wholeItem++;
    if (counted > 0) kcalPerServing.push(label.exact.perServing.kcal);
  }

  kcalPerServing.sort((a, b) => a - b);
  const median = kcalPerServing.length
    ? Math.round(kcalPerServing[Math.floor(kcalPerServing.length / 2)])
    : 0;
  const lines = [...statuses.values()].reduce((sum, n) => sum + n, 0);
  const report = {
    recipes,
    drinks,
    byWeight: buckets,
    everyLineCounted: everyLine,
    lines,
    statuses: Object.fromEntries(sorted(statuses)),
    countedBy: Object.fromEntries(sorted(hows)),
    noGramsBy: Object.fromEntries(sorted(reasons)),
    notInBank: sorted(missing)
      .slice(0, top)
      .map(([key, count]) => ({ key, count })),
    notInBankByGrams: sorted(missingGrams)
      .slice(0, top)
      .map(([key, grams]) => ({ key, grams: Math.round(grams) })),
    servings,
    medianKcalPerServing: median,
  };
  if (json) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }
  console.log(`${recipes} recipes (not drinks; ${drinks} drinks left out)`);
  console.log("By weight (counted lines' share of the grams known):");
  console.log(
    `  full        ${buckets.full}  ${percent(buckets.full, recipes)}`,
  );
  console.log(
    `  ≥ 80%       ${buckets.atLeast80}  ${percent(buckets.atLeast80, recipes)}`,
  );
  console.log(
    `  < 80%       ${buckets.under80}  ${percent(buckets.under80, recipes)}`,
  );
  console.log(
    `  none counted ${buckets.noGrams}  ${percent(buckets.noGrams, recipes)}`,
  );
  console.log(
    `Every line counted (as needed and linked aside): ${everyLine}  ${percent(everyLine, recipes)}`,
  );
  console.log(`\n${lines} lines:`);
  for (const [status, count] of sorted(statuses)) {
    console.log(`  ${status.padEnd(15)} ${count}  ${percent(count, lines)}`);
  }
  console.log("Counted, by how the grams were found:");
  for (const [how, count] of sorted(hows)) {
    console.log(`  ${how.padEnd(18)} ${count}`);
  }
  console.log("No grams, by reason:");
  for (const [reason, count] of sorted(reasons)) {
    console.log(`  ${reason.padEnd(15)} ${count}`);
  }
  console.log(`\nTop ${top} keys not in the bank:`);
  for (const { key, count } of report.notInBank) {
    console.log(`  ${String(count).padStart(4)}  ${key}`);
  }
  console.log(
    `\nTop ${top} keys not in the bank, by the grams their lines weigh:`,
  );
  for (const { key, grams } of report.notInBankByGrams) {
    console.log(`  ${String(grams).padStart(6)} g  ${key}`);
  }
  console.log(
    `\nServings: ${servings.read} read from the yield, ${servings.wholeItem} a whole item's estimate, ${servings.fromKcal} worked out from calories`,
  );
  console.log(
    `Median kcal a serving (recipes with any line counted): ${median}`,
  );
}

void main();
