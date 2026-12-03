/**
 * A page label written by anyone but the importer (59b, Roger's c01; D2):
 * `recipe_create` / `recipe_update` with `nutrition`, `/api/recipe*`, the
 * CLI's `create` / `update --file`, the edit form's posted label, and the
 * backfill (`nutritionBackfill.ts`).
 *
 * A page label reads as the source site's own numbers, so a value a client
 * or a model sent would look sourced while being invented. So the write
 * **reads the recipe's source page again** — on its site's polite queue
 * (`pacedRequest`, 30-D5), through the SSRF guard (`fetchPageStep`) and the
 * importer's mapper (`parsePage`, `pageNodeLabels`: the node an import
 * would map, 58c's Dc3) — and **stores what the page publishes**, with
 * `readAt` the time it was read. What the client sent is only checked
 * against it (`labelDifferences`: within the label's own rounding, ±5 kcal
 * and ±1 g or mg), and refused with the reason when:
 *
 * - the values differ beyond rounding, or name a nutrient the page doesn't;
 * - the recipe has no source page (none, not a web page, or a video);
 * - the page publishes no label (or no recipe);
 * - the page's recipe can't be told to be this one (`pickPageLabel`): a
 *   label is stored only for a node named as this recipe, or for a page's
 *   only node when no other recipe in the repo cites that page — so a
 *   component split off a one-recipe page (lemon-glaze beside lemon-cake)
 *   never takes the whole page's label;
 * - the page couldn't be read ("try again").
 *
 * A page read by this process in the last half hour is not asked again:
 * its reading stands (`pageLabelMemo.ts`).
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { Recipe } from "recipe-website-common/controller/types";
import { recipeContentConfig } from "recipe-website-common/controller/recipeContentConfig";
import { dishWords, sameDish } from "recipe-website-common/util/dishNames";
import { isVideoUrl } from "recipe-website-common/util/videoUrl";
import {
  PAGE_NUTRIENTS,
  PAGE_NUTRIENT_UNITS,
  checkPageNutrition,
  type PageNutrient,
  type PageNutrition,
} from "recipe-website-common/util/pageNutrition";
import { sourceUrlKey } from "recipe-website-common/util/sourceUrlKey";
import { jobContext, type JobRun } from "../jobs/context";
import { ImportError, UrlRefusedError, ValidationError } from "./errors";
import type { BatchPick } from "./importRecipe";
import {
  pageNodeLabels,
  recentPageLabels,
  rememberPageLabels,
  type PageNodeLabel,
} from "./pageLabelMemo";

/**
 * What a write may carry as `nutrition`: its values are what is checked;
 * the rest (`recipe_get`'s label sent back) is the page's to say.
 */
export interface PostedPageLabel {
  source?: "page";
  perServing: Partial<Record<PageNutrient, number | undefined>>;
  servingSize?: string;
  readAt?: number;
  lessThan?: unknown;
}

/** The label's own rounding: a sent value this close to the page's is it. */
export const LABEL_ROUNDING: Readonly<Record<"kcal" | "g" | "mg", number>> = {
  kcal: 5,
  g: 1,
  mg: 1,
};

const NUTRIENT_WORDS: Readonly<Record<PageNutrient, string>> = {
  kcal: "calories",
  fat: "fat",
  satFat: "saturated fat",
  transFat: "trans fat",
  unsatFat: "unsaturated fat",
  cholesterol: "cholesterol",
  sodium: "sodium",
  carbs: "carbohydrate",
  fiber: "fibre",
  sugars: "sugars",
  protein: "protein",
  potassium: "potassium",
  calcium: "calcium",
  iron: "iron",
};

function amountText(nutrient: PageNutrient, value: number): string {
  const unit = PAGE_NUTRIENT_UNITS[nutrient];
  return unit === "kcal" ? `${value} kcal` : `${value} ${unit}`;
}

/**
 * How a sent label differs from the page's, one phrase a difference: a
 * value further from the page's than its rounding, or a nutrient the page
 * doesn't state. None: it is the page's.
 */
export function labelDifferences(
  posted: Pick<PostedPageLabel, "perServing">,
  page: Pick<PageNutrition, "perServing">,
): string[] {
  const out: string[] = [];
  for (const nutrient of PAGE_NUTRIENTS) {
    const sent = posted.perServing[nutrient];
    if (typeof sent !== "number") continue;
    const theirs = page.perServing[nutrient];
    const words = NUTRIENT_WORDS[nutrient];
    if (theirs === undefined) {
      out.push(`${words} ${amountText(nutrient, sent)}: the page states none`);
      continue;
    }
    const rounding = LABEL_ROUNDING[PAGE_NUTRIENT_UNITS[nutrient]];
    if (Math.abs(sent - theirs) > rounding + 1e-9) {
      out.push(
        `${words} ${amountText(nutrient, sent)} against the page's ${amountText(nutrient, theirs)}`,
      );
    }
  }
  return out;
}

/**
 * How closely a recipe's name is a page node's (`dishNames.ts`, De17):
 * 2 the same words (noise words, a plural's "s" and parentheses aside), 1
 * the same dish (`sameDish`), 0 another dish or no name.
 */
function nameCloseness(
  recipe: string | undefined,
  node: string | undefined,
): 0 | 1 | 2 {
  if (!recipe?.trim() || !node?.trim()) return 0;
  const a = dishWords(recipe);
  const b = dishWords(node);
  if (a.size > 0 && a.size === b.size && [...a].every((word) => b.has(word))) {
    return 2;
  }
  return sameDish(recipe, node) ? 1 : 0;
}

/** What a source page said about a recipe's label. */
export type SourceLabelReading =
  | { status: "label"; nutrition: PageNutrition }
  | { status: "no-label" }
  | { status: "no-recipe" }
  /** Several recipes on the page, and none is this one by name. */
  | { status: "which"; names: string[] }
  /**
   * The page's recipe (`node`) can't be told to be this one: its name isn't
   * this recipe's and other recipes cite the page (or who cites it isn't
   * known), or another recipe citing the page is named as it too.
   */
  | { status: "ambiguous"; node?: string; others: string[]; why: string }
  | { status: "failed"; why: string };

/**
 * The page's recipe that is this one (59b review, D2). A node is this
 * recipe's when:
 *
 * - its name is this recipe's (`nameCloseness`: the same words, else the
 *   same dish) — the closest when several are; on a page of several named
 *   alike, the one whose label the sent values match — and no other recipe
 *   citing the page (`others`) is named as it as closely; or
 * - it is the page's only Recipe node and no other recipe cites the page
 *   (`others` known and empty).
 *
 * Else `which` (several nodes, none named as this one) or `ambiguous` (one
 * that can't be told to be this one's). A node with no label is `no-label`
 * either way: there is nothing to store. `others`: the names of the other
 * recipes in the repo citing the same page; `undefined` when not known,
 * which leaves only a name match.
 */
export function pickPageLabel(
  nodes: readonly PageNodeLabel[],
  {
    name,
    posted,
    others,
  }: {
    name?: string;
    posted?: Pick<PostedPageLabel, "perServing">;
    others?: readonly string[];
  },
): SourceLabelReading {
  if (nodes.length === 0) return { status: "no-recipe" };
  const allNames = () =>
    nodes.map((node, index) => node.name ?? `recipe ${index + 1}`);
  const scored = nodes.map((node) => ({
    node,
    closeness: nameCloseness(name, node.name),
  }));
  const best = Math.max(...scored.map((each) => each.closeness));
  let chosen: { node: PageNodeLabel; closeness: number } | undefined;
  if (best > 0) {
    let named = scored.filter((each) => each.closeness === best);
    if (named.length > 1 && posted) {
      named = named.filter(
        ({ node }) =>
          node.nutrition &&
          labelDifferences(posted, node.nutrition).length === 0,
      );
    }
    if (named.length !== 1) return { status: "which", names: allNames() };
    chosen = named[0];
  } else if (nodes.length > 1) {
    return { status: "which", names: allNames() };
  }

  const node = chosen?.node ?? nodes[0];
  if (!node.nutrition) return { status: "no-label" };
  if (chosen) {
    /* Named as this one: unless another recipe citing the page is named as
     * it as closely (lemon-cake and lemon-glaze against "Lemon Cake with
     * Lemon Glaze"). */
    const closeness = chosen.closeness;
    const rivals = (others ?? []).filter(
      (other) => nameCloseness(other, node.name) >= closeness,
    );
    if (rivals.length === 0) {
      return { status: "label", nutrition: node.nutrition };
    }
    return {
      status: "ambiguous",
      ...(node.name ? { node: node.name } : {}),
      others: rivals,
      why: `the page's recipe "${node.name ?? ""}" is named as ${rivals.length === 1 ? "another recipe" : "other recipes"} citing the page too (${rivals.join(", ")})`,
    };
  }
  /* The page's only node, not named as this one: this recipe's only when no
   * other recipe cites the page. */
  if (others !== undefined && others.length === 0) {
    return { status: "label", nutrition: node.nutrition };
  }
  return {
    status: "ambiguous",
    ...(node.name ? { node: node.name } : {}),
    others: [...(others ?? [])],
    why:
      others === undefined
        ? `the page's recipe "${node.name ?? ""}" isn't named as this one`
        : `the page's recipe "${node.name ?? ""}" isn't named as this one, and ${others.length === 1 ? "another recipe cites" : `${others.length} other recipes cite`} the page (${others.join(", ")})`,
  };
}

/** A recipe as read off disk (no index opened, F30). */
export interface RecipeFile {
  slug: string;
  recipe: Recipe;
}

/** Every recipe's data file, read off disk (no index opened, F30). */
export async function readRecipeFiles(
  contentDirectory: string,
): Promise<RecipeFile[]> {
  const dataDir = path.join(
    contentDirectory,
    recipeContentConfig.dataDirectory,
  );
  let slugs: string[];
  try {
    slugs = (await readdir(/*turbopackIgnore: true*/ dataDir)).sort();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  const recipes: RecipeFile[] = [];
  for (const slug of slugs) {
    try {
      recipes.push({
        slug,
        recipe: JSON.parse(
          await readFile(
            /*turbopackIgnore: true*/ path.join(
              dataDir,
              slug,
              recipeContentConfig.dataFilename,
            ),
            "utf8",
          ),
        ) as Recipe,
      });
    } catch {
      /* Not a recipe directory. */
    }
  }
  return recipes;
}

/**
 * The recipes citing each page (by `pageKey`): their slugs and names — who
 * else a label's page belongs to.
 */
export function citersByPage(
  recipes: readonly RecipeFile[],
): Map<string, { slug: string; name: string }[]> {
  const out = new Map<string, { slug: string; name: string }[]>();
  for (const { slug, recipe } of recipes) {
    const key = pageKey(recipe.source);
    if (!key) continue;
    const list = out.get(key) ?? [];
    list.push({ slug, name: recipe.name ?? slug });
    out.set(key, list);
  }
  return out;
}

/**
 * Who else cites a page, as a label check asks it (`ReadSourceLabelOptions
 * .others`): the names of the recipes in `contentDirectory` whose source is
 * that page, but those in `except` (the recipe written, by its slugs), plus
 * `extra` (recipes written alongside it, not yet on disk). Read only when
 * the page has a label to give.
 */
export function othersCiting(
  contentDirectory: string,
  {
    except = [],
    extra = [],
  }: {
    except?: readonly string[];
    extra?: readonly { url?: string; name?: string }[];
  } = {},
): (url: string) => Promise<string[]> {
  return async (url) => {
    const key = pageKey({ url });
    const onDisk = (await readRecipeFiles(contentDirectory)).filter(
      ({ slug, recipe }) =>
        !except.includes(slug) && pageKey(recipe.source) === key,
    );
    return [
      ...onDisk.map(({ slug, recipe }) => recipe.name ?? slug),
      ...extra
        .filter((each) => pageKey(each) === key)
        .map((each) => each.name ?? "an unnamed recipe"),
    ];
  };
}

/** The page a recipe's source names, when it is one a label can come from. */
export function labelSourceUrl(
  source: { url?: string } | undefined,
): { url: string } | { refused: string } {
  const url = source?.url?.trim();
  if (!url) return { refused: "it has no source page" };
  if (!/^https?:\/\//i.test(url)) {
    return { refused: `its source ("${url}") is not a web page` };
  }
  if (isVideoUrl(url)) {
    return { refused: "its source is a video, which publishes no label" };
  }
  return { url: url.split("#")[0] };
}

export interface ReadSourceLabelOptions {
  /** The recipe's name: picks the page's node (`pickPageLabel`). */
  name?: string;
  /** The values sent: pick among nodes named alike. */
  posted?: Pick<PostedPageLabel, "perServing">;
  /**
   * The other recipes citing the page (`pickPageLabel`'s `others`), or how
   * to find them (`othersCiting`), asked only when the page has a label.
   * Left out, a node must be named as this recipe.
   */
  others?: readonly string[] | ((url: string) => Promise<readonly string[]>);
  job?: JobRun;
  /** A page read in the last half hour stands (`pageLabelMemo.ts`). */
  memo?: boolean;
  /** Where a request waits (39's tiers): the backfill's is `batch`. */
  tier?: "interactive" | "batch";
}

/**
 * The label the recipe's source page publishes for it: read again (or
 * this process's recent reading of it), the node picked
 * (`pickPageLabel`). A page that answered an error status, or a fetch
 * that failed, is `failed` with why; the SSRF guard's refusal and a
 * cancel are thrown.
 */
export async function readSourceLabel(
  url: string,
  { name, posted, others, job, memo = true, tier }: ReadSourceLabelOptions = {},
): Promise<SourceLabelReading> {
  const pick = async (nodes: readonly PageNodeLabel[]) =>
    pickPageLabel(nodes, {
      name,
      posted,
      ...(others === undefined ||
      !nodes.some((node) => node.nutrition !== undefined)
        ? {}
        : {
            others: typeof others === "function" ? await others(url) : others,
          }),
    });
  const recent = memo ? recentPageLabels(url) : undefined;
  if (recent) {
    jobContext(job).log.info(
      "label.recent",
      `${url}: the page as read ${Math.round((Date.now() - recent.readAt) / 1000)} s ago`,
    );
    return pick(recent.nodes);
  }
  const [{ pacedRequest }, { fetchPageStep, parsePage }] = await Promise.all([
    import("./sitePacing"),
    import("../jobs/steps"),
  ]);
  const run = jobContext(job);
  try {
    const page = await pacedRequest(
      url,
      (retry) => fetchPageStep(url, retry, job),
      (fetched) => fetched.finalUrl,
      tier ? { ...run, tier } : job,
    );
    if (!page.ok) return { status: "failed", why: `HTTP ${page.status}` };
    const { parsed } = await parsePage(url, page, {
      base: page.finalUrl,
      job,
    });
    const readAt = Date.now();
    const nodes = pageNodeLabels(url, parsed, readAt);
    /* `parsePage` remembered it too; with `memo: false` this is the read. */
    rememberPageLabels([url, page.finalUrl], { readAt, nodes });
    return await pick(nodes);
  } catch (error) {
    if (run.signal?.aborted || error instanceof UrlRefusedError) throw error;
    return {
      status: "failed",
      why: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * A sent label checked against the recipe's source page (59b, D2): the
 * page's own label, read at `readAt`, when the values agree within
 * rounding — else refused, nothing written, with the reason.
 */
export async function verifyPageLabel(
  posted: PostedPageLabel,
  {
    source,
    name,
    others,
    job,
  }: {
    source?: { url?: string };
    name?: string;
    others?: ReadSourceLabelOptions["others"];
    job?: JobRun;
  },
): Promise<PageNutrition> {
  const where = labelSourceUrl(source);
  if ("refused" in where) {
    throw new ValidationError(
      `A page label is read off the recipe's source page, and ${where.refused}: nothing was written. Set source.url to the page that publishes the label, or leave nutrition out.`,
    );
  }
  const reading = await readSourceLabel(where.url, {
    name,
    posted,
    ...(others !== undefined ? { others } : {}),
    job,
  });
  switch (reading.status) {
    case "failed":
      throw new ImportError(
        `Couldn't read the source page ${where.url} to check the nutrition label (${reading.why}). Nothing was written; try again.`,
      );
    case "no-recipe":
      throw new ValidationError(
        `The source page ${where.url} has no recipe on it, so it publishes no nutrition label: nothing was written. Leave nutrition out.`,
      );
    case "no-label":
      throw new ValidationError(
        `The source page ${where.url} publishes no nutrition label: nothing was written. Leave nutrition out.`,
      );
    case "which":
      throw new ValidationError(
        `The source page ${where.url} has several recipes (${reading.names.join(", ")}), and none is named "${name ?? ""}" (or several are, and these values don't tell which): nothing was written.`,
      );
    case "ambiguous":
      throw new ValidationError(
        `The source page ${where.url}'s nutrition label can't be told to be this recipe's: ${reading.why}. A page label is stored only for the page's recipe named as this one, or for a page no other recipe cites: nothing was written.`,
      );
    case "label": {
      const differences = labelDifferences(posted, reading.nutrition);
      if (differences.length > 0) {
        throw new ValidationError(
          `The nutrition label isn't the source page's: ${differences.join("; ")}. A page label is only ever the page's own (page_inspect shows it under recipe.nutrition), so nothing was written.`,
        );
      }
      return reading.nutrition;
    }
  }
}

/**
 * The label a write stores (59b), given what it sent and what is stored:
 *
 * - `undefined`: leave it as it is (a create: none);
 * - `null`: drop the stored one — the write moved the recipe to another
 *   source page (or none), and the label was the old page's;
 * - a label: the source page's, verified (`verifyPageLabel`).
 *
 * A sent label that matches the stored one, on the same page, is kept as
 * stored with no request: a client sending back what `recipe_get` showed,
 * or the edit form's hidden field, is not a new label.
 */
export async function labelForWrite({
  posted,
  stored,
  storedSource,
  source,
  name,
  others,
  job,
}: {
  posted: PostedPageLabel | undefined;
  /** The recipe's label now (an update); absent on a create. */
  stored?: PageNutrition;
  /** The recipe's source page now (an update). */
  storedSource?: { url?: string };
  /** The source page after the write. */
  source: { url?: string } | undefined;
  name?: string;
  /** The other recipes citing the page (`ReadSourceLabelOptions.others`). */
  others?: ReadSourceLabelOptions["others"];
  job?: JobRun;
}): Promise<PageNutrition | null | undefined> {
  const before = stored ? checkPageNutrition(stored) : undefined;
  const moved =
    before !== undefined && pageKey(storedSource) !== pageKey(source);
  if (!posted) return moved ? null : undefined;
  if (before && !moved && labelDifferences(posted, before).length === 0) {
    return undefined;
  }
  return verifyPageLabel(posted, {
    source,
    name,
    ...(others !== undefined ? { others } : {}),
    job,
  });
}

/**
 * The form's picked recipes (36e's picker, the `form-batch` job) with each
 * label checked as the form's create checks its own (59b): the picks come
 * back from the browser, so a label rides on only when it is the page's —
 * the import's reading of it, or the page read again — and is dropped,
 * said in the job's log, when it isn't. A pick with none is as it was.
 */
export async function checkedPickLabels(
  picks: readonly BatchPick[],
  {
    url,
    contentDirectory,
    job,
  }: { url?: string; contentDirectory?: string; job?: JobRun },
): Promise<BatchPick[]> {
  const out: BatchPick[] = [];
  const sourceOf = (pick: BatchPick) =>
    pick.recipe.source?.url ? pick.recipe.source : { url };
  for (const pick of picks) {
    const { nutrition, ...recipe } = pick.recipe;
    if (nutrition === undefined) {
      out.push(pick);
      continue;
    }
    const posted = checkPageNutrition(nutrition);
    let label: PageNutrition | undefined;
    if (posted) {
      try {
        /* Who else cites the page: the repo's recipes and the batch's
         * other picks (not yet on disk). Without the repo, a name match. */
        const extra = picks
          .filter((other) => other !== pick)
          .map((other) => ({
            url: sourceOf(other).url,
            ...(other.recipe.name ? { name: other.recipe.name } : {}),
          }));
        label = await verifyPageLabel(posted, {
          source: sourceOf(pick),
          ...(recipe.name ? { name: recipe.name } : {}),
          ...(contentDirectory
            ? {
                others: othersCiting(contentDirectory, {
                  /* A pick's own slug (a retry's overwrite) is replaced. */
                  except: picks.flatMap((each) =>
                    each.slug ? [each.slug] : [],
                  ),
                  extra,
                }),
              }
            : {}),
          job,
        });
      } catch (error) {
        if (
          jobContext(job).signal?.aborted ||
          !(error instanceof ValidationError || error instanceof ImportError)
        ) {
          throw error;
        }
        jobContext(job).log.warn(
          "label",
          `${recipe.name ?? "a pick"}: its nutrition label was left out — ${error.message}`,
        );
      }
    }
    out.push({
      ...pick,
      recipe: { ...recipe, ...(label ? { nutrition: label } : {}) },
    });
  }
  return out;
}

/** A source's page, as "the same page" is told (`sourceUrlKey`). */
function pageKey(source: { url?: string } | undefined): string {
  const url = source?.url?.trim() ?? "";
  return sourceUrlKey(url) ?? url;
}
