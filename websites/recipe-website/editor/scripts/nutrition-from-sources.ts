/*
 * How many of a collection's source pages carry their own nutrition label,
 * and how far it is from the worked-out one (58c). **A dry run only: it
 * never writes** — not a recipe, not an index, not a file. Since 59b the
 * same dry run, and its apply, is `recipes nutrition-backfill`
 * (`controller/curation/nutritionBackfill.ts`), which picks the page's
 * node by the recipe's name as a label write does.
 *
 *   pnpm --filter recipe-editor exec tsx scripts/nutrition-from-sources.ts \
 *     --content-dir <dir> [--limit 40] [--seed 58] [--json]
 *
 * - Reads `recipes/data/<slug>/recipe.json` straight off disk, and the gram
 *   and nutrition banks through their readers (which only read): it opens
 *   no index, so pointing it at the live content repository is safe.
 * - Asks at most `--limit` pages (default 40), drawn at random with a seed
 *   (`sampleCandidates`) from the food recipes with a source page and no
 *   page label yet, one at a time, through the importer's own path: the
 *   per-site polite queue (`pacedRequest`, 15 s between requests to a site,
 *   across every process on the machine; a site that refuses twice is
 *   dropped), the SSRF guard (`importerFetch`) and the import's mapper
 *   (`mapRecipePage`), so a label here is the one an import would keep.
 * - Prints the counts, the spread of the worked-out calories a serving
 *   against the page's, and a line per page (`--json`: all of it as JSON).
 */
import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { Recipe } from "recipe-website-common/controller/types";
import { readGramsBankEntries } from "recipe-website-common/controller/data/readGramsBank";
import { readNutritionBankData } from "recipe-website-common/controller/data/readNutritionBank";
import { gramsTableOf } from "recipe-website-common/util/gramsBank";
import { nutritionTableOfBank } from "recipe-website-common/util/nutritionBank";
import {
  mapRecipePage,
  parseRecipePage,
} from "recipe-website-common/util/importRecipeData";
import { fetchPageStep } from "../controller/jobs/steps";
import { pacedRequest } from "../controller/curation/sitePacing";
import {
  DEFAULT_LIMIT,
  DEFAULT_SEED,
  candidatesOf,
  compareRow,
  reportText,
  sampleCandidates,
  summarize,
  type PageReading,
  type Row,
} from "./nutritionFromSources";

function fail(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(2);
}

async function main() {
  const args = process.argv.slice(2);
  const flag = (name: string) => {
    const at = args.indexOf(`--${name}`);
    return at >= 0 ? args[at + 1] : undefined;
  };
  const dir = flag("content-dir");
  if (!dir) {
    fail(
      "usage: nutrition-from-sources.ts --content-dir <dir> [--limit 40] [--seed 58] [--json]",
    );
  }
  const limit = flag("limit") ? Number(flag("limit")) : DEFAULT_LIMIT;
  if (!Number.isInteger(limit) || limit < 0)
    fail("--limit takes a whole number");
  const seed = flag("seed") ? Number(flag("seed")) : DEFAULT_SEED;
  if (!Number.isInteger(seed)) fail("--seed takes a whole number");
  const json = args.includes("--json");
  const contentDirectory = resolve(dir);

  const tables = {
    grams: gramsTableOf(await readGramsBankEntries(contentDirectory)),
    nutrition: nutritionTableOfBank(
      await readNutritionBankData(contentDirectory),
    ),
  };
  const dataDir = join(contentDirectory, "recipes", "data");
  const recipes: { slug: string; recipe: Recipe }[] = [];
  for (const slug of (await readdir(dataDir)).sort()) {
    try {
      recipes.push({
        slug,
        recipe: JSON.parse(
          await readFile(join(dataDir, slug, "recipe.json"), "utf8"),
        ) as Recipe,
      });
    } catch {
      /* Not a recipe directory. */
    }
  }
  const { candidates, skipped } = candidatesOf(recipes);
  const sample = sampleCandidates(candidates, limit, seed);

  const rows: Row[] = [];
  for (const [index, candidate] of sample.entries()) {
    if (!json) {
      process.stderr.write(
        `[${index + 1}/${sample.length}] ${candidate.host} ${candidate.slug}\n`,
      );
    }
    let reading: PageReading;
    try {
      /* One request at a time, on the site's polite queue (30-D5). */
      const page = await pacedRequest(
        candidate.url,
        (retry) => fetchPageStep(candidate.url, retry),
        (fetched) => fetched.finalUrl,
      );
      if (!page.ok) {
        reading = { status: "failed", why: `HTTP ${page.status}` };
      } else {
        const parsed = parseRecipePage(page.html, page.finalUrl);
        const mapped =
          parsed.recipeNodes.length > 0
            ? mapRecipePage(candidate.url, parsed, { ok: page.ok })
            : undefined;
        reading = !mapped
          ? { status: "no-recipe" }
          : mapped.nutrition
            ? { status: "label", nutrition: mapped.nutrition }
            : { status: "no-label" };
      }
    } catch (error) {
      reading = {
        status: "failed",
        why: error instanceof Error ? error.message : String(error),
      };
    }
    rows.push(compareRow(candidate, reading, tables));
  }

  const summary = summarize(rows);
  if (json) {
    process.stdout.write(
      `${JSON.stringify(
        { candidates: candidates.length, skipped, seed, limit, summary, rows },
        null,
        2,
      )}\n`,
    );
  } else {
    process.stdout.write(reportText(summary, rows, skipped, candidates.length));
  }
}

main().catch((error) => {
  process.stderr.write(
    `${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
  );
  process.exit(1);
});
