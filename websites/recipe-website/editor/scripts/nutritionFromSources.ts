/*
 * The pure half of `nutrition-from-sources.ts` (58c): which recipes a
 * backfill would ask, in what order, what each page's label says against
 * the worked-out one, and the summary. No I/O here — the script reads the
 * recipes, fetches the pages politely and prints; the tests drive these.
 */
import type { Recipe } from "recipe-website-common/controller/types";
import { isDrinkRecipe } from "recipe-website-common/util/drinkCount";
import {
  recipeNutrition,
  type NutritionTables,
} from "recipe-website-common/util/nutrition";
import {
  labelDifference,
  type PageNutrition,
} from "recipe-website-common/util/pageNutrition";
import { paceKey } from "recipe-website-common/util/roundupPage";
import { isVideoUrl } from "recipe-website-common/util/videoUrl";

/** How many pages a run asks for, unless `--limit` says otherwise. */
export const DEFAULT_LIMIT = 40;
/** The sample's seed, unless `--seed` says otherwise: the same run twice asks the same pages. */
export const DEFAULT_SEED = 58;

export interface Candidate {
  slug: string;
  url: string;
  /** The polite queue's key (`paceKey`): the registrable domain. */
  host: string;
  recipe: Recipe;
}

export type SkipReason =
  "drink" | "no-source" | "not-a-page" | "video" | "has-label";

/**
 * The recipes a backfill could read a label for: food (58a's coverage
 * leaves drinks out too), a source link to a web page (not a video host),
 * and no page label stored yet. The rest are counted by why.
 */
export function candidatesOf(
  recipes: readonly { slug: string; recipe: Recipe }[],
): {
  candidates: Candidate[];
  skipped: Record<SkipReason, number>;
} {
  const skipped: Record<SkipReason, number> = {
    drink: 0,
    "no-source": 0,
    "not-a-page": 0,
    video: 0,
    "has-label": 0,
  };
  const candidates: Candidate[] = [];
  for (const { slug, recipe } of recipes) {
    if (isDrinkRecipe(recipe)) {
      skipped.drink++;
      continue;
    }
    const url = recipe.source?.url?.trim();
    if (!url) {
      skipped["no-source"]++;
      continue;
    }
    const host = /^https?:\/\//i.test(url) ? paceKey(url) : undefined;
    if (!host) {
      skipped["not-a-page"]++;
      continue;
    }
    if (isVideoUrl(url)) {
      skipped.video++;
      continue;
    }
    if (recipe.nutrition) {
      skipped["has-label"]++;
      continue;
    }
    candidates.push({ slug, url: url.split("#")[0], host, recipe });
  }
  return { candidates, skipped };
}

/** mulberry32: a small seeded generator, so a sample can be asked again. */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * `limit` candidates drawn at random (seeded: the same seed draws the same
 * ones, so the share with a label is an honest estimate for the
 * collection), then ordered one host at a time in turn — sites with the
 * most first — so a host's polite gap passes while the others are asked.
 */
export function sampleCandidates(
  candidates: readonly Candidate[],
  limit: number,
  seed: number = DEFAULT_SEED,
): Candidate[] {
  const pool = [...candidates].sort((a, b) => a.slug.localeCompare(b.slug));
  const random = seeded(seed);
  for (let index = pool.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [pool[index], pool[other]] = [pool[other], pool[index]];
  }
  return inTurnByHost(pool.slice(0, Math.max(0, limit)));
}

/**
 * Candidates one host at a time in turn — sites with the most first, each
 * site's in the order given — so a host's polite gap passes while the
 * others are asked (the sample's order, and 59b's apply over them all).
 */
export function inTurnByHost(candidates: readonly Candidate[]): Candidate[] {
  const byHost = new Map<string, Candidate[]>();
  for (const candidate of candidates) {
    const list = byHost.get(candidate.host) ?? [];
    list.push(candidate);
    byHost.set(candidate.host, list);
  }
  const queues = [...byHost.values()].sort(
    (a, b) => b.length - a.length || a[0].host.localeCompare(b[0].host),
  );
  const ordered: Candidate[] = [];
  while (ordered.length < candidates.length) {
    for (const queue of queues) {
      const next = queue.shift();
      if (next) ordered.push(next);
    }
  }
  return ordered;
}

/** What one page said. */
export type PageReading =
  | { status: "failed"; why: string }
  | { status: "no-recipe" }
  | { status: "no-label" }
  /**
   * 59b: several recipes on the page, none named as this one — or its
   * recipe can't be told to be this one (others cite the page).
   */
  | { status: "which"; why: string }
  | { status: "label"; nutrition: PageNutrition };

export interface Row {
  slug: string;
  host: string;
  url: string;
  status: PageReading["status"];
  why?: string;
  /** The page's calories a serving. */
  pageKcal?: number;
  servingSize?: string;
  /** The worked-out label's calories a serving (unrounded). */
  workedKcal?: number;
  /** `(worked − page) / page`. */
  ratio?: number;
  differs?: boolean;
  /** The worked-out servings are an estimate (D4's ≈), not the yield's. */
  servingsEstimate?: boolean;
  /** The counted lines' share of the known grams (58a's coverage). */
  byWeight?: number;
  /** Lines counted. */
  counted?: number;
}

/**
 * One recipe's row: the page's label beside the worked-out one (calories
 * a serving), when both are there and the worked-out label counted a line.
 */
export function compareRow(
  candidate: Candidate,
  reading: PageReading,
  tables: NutritionTables,
): Row {
  const row: Row = {
    slug: candidate.slug,
    host: candidate.host,
    url: candidate.url,
    status: reading.status,
  };
  if (reading.status === "failed" || reading.status === "which") {
    return { ...row, why: reading.why };
  }
  if (reading.status !== "label") return row;
  const { perServing, servingSize } = reading.nutrition;
  row.pageKcal = perServing.kcal;
  if (servingSize) row.servingSize = servingSize;
  const worked = recipeNutrition(candidate.recipe, tables);
  row.servingsEstimate = worked.servings.estimate;
  row.byWeight = Math.round(worked.coverage.byWeight * 1000) / 1000;
  row.counted = worked.coverage.counted;
  if (worked.coverage.counted === 0) return row;
  row.workedKcal = Math.round(worked.exact.perServing.kcal);
  const difference = labelDifference(
    perServing.kcal,
    worked.exact.perServing.kcal,
  );
  if (difference) {
    row.ratio = Math.round(difference.ratio * 1000) / 1000;
    row.differs = difference.differs;
  }
  return row;
}

/** The value `share` of the way through a sorted list (linear between). */
export function quantile(sorted: readonly number[], share: number): number {
  if (sorted.length === 0) return NaN;
  const at = (sorted.length - 1) * share;
  const low = Math.floor(at);
  const high = Math.ceil(at);
  return sorted[low] + (sorted[high] - sorted[low]) * (at - low);
}

export interface Spread {
  n: number;
  /** `(worked − page) / page`, as shares: median, quartiles. */
  median: number;
  p25: number;
  p75: number;
  /** The median of how far apart, either way. */
  medianAbs: number;
  /** worked − page in kcal: median and quartiles. */
  kcal: { median: number; p25: number; p75: number };
  /** More than `LABELS_DIFFER` apart. */
  differ: number;
}

export function spreadOf(rows: readonly Row[]): Spread | undefined {
  const compared = rows.filter(
    (row) =>
      row.ratio !== undefined &&
      row.pageKcal !== undefined &&
      row.workedKcal !== undefined,
  );
  if (compared.length === 0) return undefined;
  const ratios = compared.map((row) => row.ratio!).sort((a, b) => a - b);
  const abs = ratios.map(Math.abs).sort((a, b) => a - b);
  const kcal = compared
    .map((row) => row.workedKcal! - row.pageKcal!)
    .sort((a, b) => a - b);
  const round = (value: number, step = 1000) => Math.round(value * step) / step;
  return {
    n: compared.length,
    median: round(quantile(ratios, 0.5)),
    p25: round(quantile(ratios, 0.25)),
    p75: round(quantile(ratios, 0.75)),
    medianAbs: round(quantile(abs, 0.5)),
    kcal: {
      median: Math.round(quantile(kcal, 0.5)),
      p25: Math.round(quantile(kcal, 0.25)),
      p75: Math.round(quantile(kcal, 0.75)),
    },
    differ: compared.filter((row) => row.differs).length,
  };
}

/** A worked-out label counted well enough to judge the page's against. */
export const WELL_COUNTED = 0.8;

export interface Summary {
  asked: number;
  failed: number;
  /** The page published a Recipe node. */
  recipeNode: number;
  /** …with a nutrition label that read. */
  label: number;
  /** …that states calories. */
  kcal: number;
  /** Every row compared. */
  all?: Spread;
  /**
   * Like for like: the servings are the yield's (not D4's ≈) and the
   * worked-out label counted at least `WELL_COUNTED` of the known grams.
   */
  wellCounted?: Spread;
  /** The sites asked, with how many pages each. */
  hosts: Record<string, number>;
}

export function summarize(rows: readonly Row[]): Summary {
  const hosts: Record<string, number> = {};
  for (const row of rows) hosts[row.host] = (hosts[row.host] ?? 0) + 1;
  const all = spreadOf(rows);
  const wellCounted = spreadOf(
    rows.filter(
      (row) =>
        row.servingsEstimate === false && (row.byWeight ?? 0) >= WELL_COUNTED,
    ),
  );
  return {
    asked: rows.length,
    failed: rows.filter((row) => row.status === "failed").length,
    recipeNode: rows.filter(
      (row) =>
        row.status === "label" ||
        row.status === "no-label" ||
        row.status === "which",
    ).length,
    label: rows.filter((row) => row.status === "label").length,
    kcal: rows.filter((row) => row.pageKcal !== undefined).length,
    ...(all ? { all } : {}),
    ...(wellCounted ? { wellCounted } : {}),
    hosts,
  };
}

const pct = (value: number) =>
  `${value >= 0 ? "+" : ""}${Math.round(value * 100)}%`;

function spreadLines(title: string, spread: Spread | undefined): string[] {
  if (!spread) return [`${title}: none to compare`];
  return [
    `${title} (${spread.n}):`,
    `  worked-out vs the page, median ${pct(spread.median)} (quartiles ${pct(spread.p25)} to ${pct(spread.p75)}); median gap either way ${Math.round(spread.medianAbs * 100)}%`,
    `  in kcal a serving, median ${spread.kcal.median >= 0 ? "+" : ""}${spread.kcal.median} (quartiles ${spread.kcal.p25} to ${spread.kcal.p75})`,
    `  more than 25% apart: ${spread.differ} of ${spread.n}`,
  ];
}

/** The report as text: the counts, the two spreads, a line per page. */
export function reportText(
  summary: Summary,
  rows: readonly Row[],
  skipped: Record<SkipReason, number>,
  candidates: number,
): string {
  const lines = [
    "Nutrition from the source pages — a dry run; nothing was written.",
    `Candidates: ${candidates} food recipes with a source page and no page label (skipped: ${Object.entries(
      skipped,
    )
      .map(([why, n]) => `${why} ${n}`)
      .join(", ")}).`,
    `Asked ${summary.asked} pages on ${Object.keys(summary.hosts).length} sites; ${summary.failed} failed.`,
    `A Recipe node: ${summary.recipeNode}; with a nutrition label: ${summary.label}; stating calories: ${summary.kcal}.`,
    ...spreadLines("Every page compared", summary.all),
    ...spreadLines(
      `Well counted (servings from the yield, ≥ ${WELL_COUNTED * 100}% of the grams counted)`,
      summary.wellCounted,
    ),
    "",
    ...rows.map((row) =>
      [
        row.slug,
        row.status,
        row.pageKcal !== undefined ? `page ${row.pageKcal} kcal` : "",
        row.workedKcal !== undefined ? `worked ${row.workedKcal} kcal` : "",
        row.ratio !== undefined ? pct(row.ratio) : "",
        row.differs ? "DIFFERS" : "",
        row.servingsEstimate ? "servings ≈" : "",
        row.why ?? "",
      ]
        .filter(Boolean)
        .join(" · "),
    ),
  ];
  return `${lines.join("\n")}\n`;
}
