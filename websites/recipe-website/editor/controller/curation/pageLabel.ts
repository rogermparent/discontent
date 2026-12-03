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
 * - the page publishes no label (or no recipe, or several and none is this
 *   one);
 * - the page couldn't be read ("try again").
 *
 * A page read by this process in the last half hour is not asked again:
 * its reading stands (`pageLabelMemo.ts`).
 */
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

/** A recipe's name as two are compared: letters and digits, no "recipe". */
function nameKey(name: string | undefined): string {
  return (name ?? "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\brecipe\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** What a source page said about a recipe's label. */
export type SourceLabelReading =
  | { status: "label"; nutrition: PageNutrition }
  | { status: "no-label" }
  | { status: "no-recipe" }
  /** Several recipes on the page, and none is this one by name. */
  | { status: "which"; names: string[] }
  | { status: "failed"; why: string };

/**
 * The page's recipe that is this one: the only one, or the one named as
 * this one; with values sent, else the one whose label they match.
 */
export function pickPageLabel(
  nodes: readonly PageNodeLabel[],
  {
    name,
    posted,
  }: { name?: string; posted?: Pick<PostedPageLabel, "perServing"> },
): SourceLabelReading {
  if (nodes.length === 0) return { status: "no-recipe" };
  let chosen: PageNodeLabel | undefined;
  if (nodes.length === 1) {
    chosen = nodes[0];
  } else {
    const key = nameKey(name);
    const named = key ? nodes.filter((node) => nameKey(node.name) === key) : [];
    if (named.length === 1) {
      chosen = named[0];
    } else if (posted) {
      chosen = nodes.find(
        (node) =>
          node.nutrition &&
          labelDifferences(posted, node.nutrition).length === 0,
      );
    }
    if (!chosen) {
      return {
        status: "which",
        names: nodes.map((node, index) => node.name ?? `recipe ${index + 1}`),
      };
    }
  }
  return chosen.nutrition
    ? { status: "label", nutrition: chosen.nutrition }
    : { status: "no-label" };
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
  /** The recipe's name: picks the node on a page of several. */
  name?: string;
  /** The values sent: pick the node they match when names don't. */
  posted?: Pick<PostedPageLabel, "perServing">;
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
  { name, posted, job, memo = true, tier }: ReadSourceLabelOptions = {},
): Promise<SourceLabelReading> {
  const recent = memo ? recentPageLabels(url) : undefined;
  if (recent) {
    jobContext(job).log.info(
      "label.recent",
      `${url}: the page as read ${Math.round((Date.now() - recent.readAt) / 1000)} s ago`,
    );
    return pickPageLabel(recent.nodes, { name, posted });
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
    return pickPageLabel(nodes, { name, posted });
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
    job,
  }: { source?: { url?: string }; name?: string; job?: JobRun },
): Promise<PageNutrition> {
  const where = labelSourceUrl(source);
  if ("refused" in where) {
    throw new ValidationError(
      `A page label is read off the recipe's source page, and ${where.refused}: nothing was written. Set source.url to the page that publishes the label, or leave nutrition out.`,
    );
  }
  const reading = await readSourceLabel(where.url, { name, posted, job });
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
        `The source page ${where.url} has several recipes (${reading.names.join(", ")}), none named "${name ?? ""}" and none with these values: nothing was written.`,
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
  job?: JobRun;
}): Promise<PageNutrition | null | undefined> {
  const before = stored ? checkPageNutrition(stored) : undefined;
  const moved =
    before !== undefined && pageKey(storedSource) !== pageKey(source);
  if (!posted) return moved ? null : undefined;
  if (before && !moved && labelDifferences(posted, before).length === 0) {
    return undefined;
  }
  return verifyPageLabel(posted, { source, name, job });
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
  { url, job }: { url?: string; job?: JobRun },
): Promise<BatchPick[]> {
  const out: BatchPick[] = [];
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
        label = await verifyPageLabel(posted, {
          source: recipe.source?.url ? recipe.source : { url },
          ...(recipe.name ? { name: recipe.name } : {}),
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

function pageKey(source: { url?: string } | undefined): string {
  const url = source?.url?.trim() ?? "";
  return sourceUrlKey(url) ?? url;
}
