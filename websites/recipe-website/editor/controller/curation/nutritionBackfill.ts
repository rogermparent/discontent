/**
 * `recipes nutrition-backfill [--apply] [--limit N] [--resume]` and
 * `/api/nutrition-backfill` (59b, Roger's c04): the source pages' own
 * nutrition labels, read for the recipes that have none — the
 * `nutrition-backfill` job.
 *
 * - **Without `apply`, 58c's dry run**: a seeded sample (`--limit`, 40 by
 *   default) of the candidates, each page read and its label compared with
 *   the worked-out one (`compareRow`, `summarize`). Nothing is written.
 * - **With `apply`**: every candidate — a food recipe with a source page,
 *   not a video, and no label yet (`candidatesOf`) — one site at a time in
 *   turn (`inTurnByHost`), each page read on the site's polite queue
 *   (`pacedRequest`, 15 s between requests to a site, machine-wide) through
 *   the SSRF guard, and its label picked as a write's is checked
 *   (`readSourceLabel`, the same reading `verifyPageLabel` makes: the node
 *   an import would map). A label found is stored with `setPageLabel`,
 *   which writes `nutrition` and nothing else; **one commit per
 *   `BACKFILL_BATCH` (25) recipes**, "Add page nutrition labels: 25
 *   recipes (…)", made after the pages are read, never while one is.
 * - **Resumable**: a state file under the jobs directory
 *   (`nutrition-backfill/<content dir's hash>.json`) records each recipe's
 *   outcome as it is decided — written, no label, no recipe, which, failed,
 *   changed — so `--resume` skips what an earlier apply decided (a failed
 *   page is asked again). Without `--resume` an apply starts a fresh
 *   record; a recipe labelled since is no candidate either way.
 * - **Cancellable**: the job's Cancel ends the wait for the next page; the
 *   labels already read are committed first, and the record kept, so a
 *   `--resume` carries on.
 *
 * Reads the recipes' data files straight off disk, as 58c's script did: it
 * opens no index (F30), so a dry run against any content directory writes
 * nothing at all.
 */
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { writeJsonAtomic } from "@discontent/cms/fs/atomicWrite";
import { gramsTableOf } from "recipe-website-common/util/gramsBank";
import { nutritionTableOfBank } from "recipe-website-common/util/nutritionBank";
import type { PageNutrition } from "recipe-website-common/util/pageNutrition";
import {
  DEFAULT_LIMIT,
  DEFAULT_SEED,
  candidatesOf,
  compareRow,
  inTurnByHost,
  reportText,
  sampleCandidates,
  summarize,
  type Candidate,
  type PageReading,
  type Row,
  type SkipReason,
  type Summary,
} from "../../scripts/nutritionFromSources";
import { jobContext, type JobRun } from "../jobs/context";
import { jobsDirectory } from "../jobs/location";
import { withBatchCommit } from "./batch";
import type { CurationContext } from "./context";
import { readGramsBankChecked, readNutritionBankChecked } from "./conversions";
import { UrlRefusedError } from "./errors";
import {
  citersByPage,
  readRecipeFiles,
  readSourceLabel,
  type SourceLabelReading,
} from "./pageLabel";
import { sourceUrlKey } from "recipe-website-common/util/sourceUrlKey";
import { setPageLabel, type SetPageLabelOutcome } from "./recipes";

/** Labels written per commit. */
export const BACKFILL_BATCH = 25;

export interface NutritionBackfillOptions {
  /** Write the labels found; without it, 58c's dry run. */
  apply?: boolean;
  /**
   * At most this many pages read: the dry run's sample (default 40), an
   * apply's run (default: every candidate).
   */
  limit?: number;
  /** Carry on from the last apply's record (`apply` only). */
  resume?: boolean;
  /** The dry run's sample seed (default 58). */
  seed?: number;
}

/** What an apply decided for one recipe. */
export type BackfillOutcome =
  | "written"
  | "no-label"
  | "no-recipe"
  | "which"
  /**
   * The page's recipe can't be told to be this one: not named as it, and
   * other recipes cite the page (or one of them is named as it too).
   */
  | "ambiguous"
  | "failed"
  /**
   * It changed while its page was read: gone, labelled, moved, renamed or
   * made a drink.
   */
  | "changed";

export interface BackfillRecipe {
  slug: string;
  host: string;
  outcome: BackfillOutcome;
  why?: string;
  /** The page's calories a serving, when a label was written. */
  kcal?: number;
}

export interface NutritionBackfillResult {
  /** The job that ran it: `recipes jobs show <job>` has its steps. */
  job?: string;
  /** Food recipes with a source page and no label, before this run. */
  candidates: number;
  /** The rest, by why. */
  skipped: Record<SkipReason, number>;
  /** Pages read this run. */
  read: number;
  /** A dry run: nothing written (and the CLI says no stale-editor hint). */
  dryRun?: true;
  /** A dry run's report: 58c's. */
  report?: {
    seed: number;
    limit: number;
    summary: Summary;
    rows: Row[];
    /** The report as 58c's script printed it (`reportText`). */
    text: string;
  };
  /** An apply. */
  apply?: {
    written: number;
    /** Each commit's message, in order. */
    commits: string[];
    /** Candidates an earlier apply decided, skipped by `resume`. */
    resumed: number;
    /** Candidates left for another run (past `limit`). */
    left: number;
    /** The record a `--resume` reads. */
    state: string;
    recipes: BackfillRecipe[];
  };
}

/** The record an apply keeps between runs. */
export interface BackfillState {
  contentDirectory: string;
  updatedAt: number;
  recipes: Record<
    string,
    { outcome: BackfillOutcome; why?: string; at: number }
  >;
}

/** Where an apply's record lives: one per content directory. */
export function backfillStatePath(
  contentDirectory: string,
  dir: string = jobsDirectory(),
): string {
  const key = createHash("sha256")
    .update(path.resolve(contentDirectory))
    .digest("hex")
    .slice(0, 16);
  return path.join(dir, "nutrition-backfill", `${key}.json`);
}

async function readState(
  file: string,
  contentDirectory: string,
): Promise<BackfillState> {
  const fresh: BackfillState = {
    contentDirectory: path.resolve(contentDirectory),
    updatedAt: Date.now(),
    recipes: {},
  };
  try {
    const raw = JSON.parse(
      await readFile(/*turbopackIgnore: true*/ file, "utf8"),
    ) as Partial<BackfillState>;
    if (raw && typeof raw.recipes === "object" && raw.recipes) {
      return { ...fresh, recipes: raw.recipes };
    }
  } catch {
    /* None yet, or unreadable: a fresh record. */
  }
  return fresh;
}

/** A label check's reading as the report reads it. */
function asPageReading(reading: SourceLabelReading): PageReading {
  switch (reading.status) {
    case "which":
      return {
        status: "which",
        why: `several recipes on the page (${reading.names.join(", ")}), none named as this one`,
      };
    case "ambiguous":
      return { status: "which", why: reading.why };
    case "label":
      return { status: "label", nutrition: reading.nutrition };
    case "failed":
      return { status: "failed", why: reading.why };
    default:
      return reading;
  }
}

/** Why a recipe read for a label was left: it changed meanwhile. */
const CHANGED_WHY: Record<Exclude<SetPageLabelOutcome, "written">, string> = {
  gone: "the recipe is gone",
  "has-label": "it has a label now",
  moved: "its source is another page now",
  renamed: "it was renamed",
  drink: "it is a drink now",
};

/** "(sallysbakingaddiction.com 9, kingarthurbaking.com 4, 6 more sites)". */
export function backfillCommitMessage(
  written: readonly { host: string }[],
): string {
  const counts = new Map<string, number>();
  for (const { host } of written) counts.set(host, (counts.get(host) ?? 0) + 1);
  const sites = [...counts].sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
  );
  const shown = sites.slice(0, 3).map(([host, n]) => `${host} ${n}`);
  const more = sites.length - shown.length;
  if (more > 0) shown.push(`${more} more site${more === 1 ? "" : "s"}`);
  const n = written.length;
  return `Add page nutrition labels: ${n} recipe${n === 1 ? "" : "s"} (${shown.join(", ")})`;
}

/** Seams for the tests: the record's directory, the commit's size. */
export interface NutritionBackfillSeams {
  stateDir?: string;
  batchSize?: number;
}

export async function nutritionBackfill(
  ctx: CurationContext,
  options: NutritionBackfillOptions = {},
  run?: JobRun,
  seams: NutritionBackfillSeams = {},
): Promise<NutritionBackfillResult> {
  const recipes = await readRecipeFiles(ctx.contentDirectory);
  const { candidates, skipped } = candidatesOf(recipes);
  /* Who cites each page, every recipe counted (a drink, a labelled one):
   * a candidate's label is written only when the page's recipe is named as
   * it, or it is the page's only citer (59b review, D2). */
  const citers = citersByPage(recipes);
  const othersOf: OthersOf = (candidate) =>
    (citers.get(sourceUrlKey(candidate.url) ?? candidate.url) ?? [])
      .filter((each) => each.slug !== candidate.slug)
      .map((each) => each.name);
  return options.apply
    ? applyBackfill(ctx, candidates, skipped, options, run, seams, othersOf)
    : dryRunBackfill(ctx, candidates, skipped, options, run, othersOf);
}

/** The names of the other recipes citing a candidate's page. */
type OthersOf = (candidate: Candidate) => string[];

/** One page read, as the report and the apply both read it. */
async function readCandidate(
  candidate: Candidate,
  run: JobRun | undefined,
  othersOf: OthersOf,
): Promise<SourceLabelReading> {
  const job = jobContext(run);
  return job.log.step(
    "label",
    { slug: candidate.slug, host: candidate.host },
    async (step) => {
      let reading: SourceLabelReading;
      try {
        reading = await readSourceLabel(candidate.url, {
          name: candidate.recipe.name,
          others: othersOf(candidate),
          job: run,
          tier: "batch",
        });
      } catch (error) {
        /* A cancel is the job's; a refused address is this page's. */
        if (job.signal?.aborted || !(error instanceof UrlRefusedError)) {
          throw error;
        }
        reading = { status: "failed", why: error.message };
      }
      step.set({
        outcome: reading.status,
        ...(reading.status === "label" && reading.nutrition.perServing.kcal
          ? { kcal: reading.nutrition.perServing.kcal }
          : {}),
        ...(reading.status === "failed" || reading.status === "ambiguous"
          ? { why: reading.why }
          : {}),
      });
      return reading;
    },
  );
}

async function dryRunBackfill(
  ctx: CurationContext,
  candidates: Candidate[],
  skipped: Record<SkipReason, number>,
  { limit = DEFAULT_LIMIT, seed = DEFAULT_SEED }: NutritionBackfillOptions,
  run: JobRun | undefined,
  othersOf: OthersOf,
): Promise<NutritionBackfillResult> {
  const job = jobContext(run);
  const tables = {
    grams: gramsTableOf((await readGramsBankChecked(ctx)).entries),
    nutrition: nutritionTableOfBank(await readNutritionBankChecked(ctx)),
  };
  const sample = sampleCandidates(candidates, limit, seed);
  const rows: Row[] = [];
  for (const candidate of sample) {
    if (job.signal?.aborted) throw job.signal.reason;
    const reading = await readCandidate(candidate, run, othersOf);
    rows.push(compareRow(candidate, asPageReading(reading), tables));
  }
  const summary = summarize(rows);
  return {
    candidates: candidates.length,
    skipped,
    read: rows.length,
    dryRun: true,
    report: {
      seed,
      limit,
      summary,
      rows,
      text: reportText(summary, rows, skipped, candidates.length),
    },
  };
}

async function applyBackfill(
  ctx: CurationContext,
  candidates: Candidate[],
  skipped: Record<SkipReason, number>,
  { limit, resume = false }: NutritionBackfillOptions,
  run: JobRun | undefined,
  { stateDir, batchSize = BACKFILL_BATCH }: NutritionBackfillSeams,
  othersOf: OthersOf,
): Promise<NutritionBackfillResult> {
  const job = jobContext(run);
  const stateFile = backfillStatePath(ctx.contentDirectory, stateDir);
  const state: BackfillState = resume
    ? await readState(stateFile, ctx.contentDirectory)
    : {
        contentDirectory: path.resolve(ctx.contentDirectory),
        updatedAt: Date.now(),
        recipes: {},
      };
  const saveState = async () => {
    state.updatedAt = Date.now();
    await writeJsonAtomic(stateFile, state, { spaces: 2 });
  };
  const decided = (slug: string) => {
    const earlier = state.recipes[slug];
    return earlier !== undefined && earlier.outcome !== "failed";
  };
  const todo = inTurnByHost(
    candidates.filter((candidate) => !resume || !decided(candidate.slug)),
  );
  const resumed = candidates.length - todo.length;
  const asked = limit === undefined ? todo : todo.slice(0, Math.max(0, limit));

  const recipes: BackfillRecipe[] = [];
  const commits: string[] = [];
  let written = 0;
  let pending: { candidate: Candidate; label: PageNutrition }[] = [];
  const record = async (entry: BackfillRecipe) => {
    recipes.push(entry);
    state.recipes[entry.slug] = {
      outcome: entry.outcome,
      ...(entry.why ? { why: entry.why } : {}),
      at: Date.now(),
    };
    await saveState();
  };

  /** The labels read so far, written and committed as one. */
  const flush = async () => {
    if (pending.length === 0) return;
    const batch = pending;
    pending = [];
    const outcomes: [Candidate, PageNutrition, SetPageLabelOutcome][] = [];
    const landed: { host: string }[] = [];
    await job.log.step("write", { recipes: batch.length }, async (step) => {
      await withBatchCommit(
        ctx,
        () => backfillCommitMessage(landed),
        async (batchCtx) => {
          for (const { candidate, label } of batch) {
            const outcome = await setPageLabel(
              batchCtx,
              candidate.slug,
              label,
              {
                sourceUrl: candidate.url,
                name: candidate.recipe.name,
              },
            );
            outcomes.push([candidate, label, outcome]);
            if (outcome === "written") landed.push(candidate);
          }
        },
      );
      step.set({ written: landed.length });
    });
    if (landed.length > 0) commits.push(backfillCommitMessage(landed));
    for (const [candidate, label, outcome] of outcomes) {
      if (outcome === "written") written += 1;
      await record({
        slug: candidate.slug,
        host: candidate.host,
        ...(outcome === "written"
          ? {
              outcome: "written" as const,
              ...(label.perServing.kcal !== undefined
                ? { kcal: label.perServing.kcal }
                : {}),
            }
          : {
              outcome: "changed" as const,
              why: CHANGED_WHY[outcome],
            }),
      });
    }
  };

  let read = 0;
  try {
    for (const candidate of asked) {
      if (job.signal?.aborted) throw job.signal.reason;
      const reading = await readCandidate(candidate, run, othersOf);
      read += 1;
      if (reading.status === "label") {
        pending.push({ candidate, label: reading.nutrition });
        if (pending.length >= batchSize) await flush();
        continue;
      }
      await record({
        slug: candidate.slug,
        host: candidate.host,
        outcome: reading.status,
        ...(reading.status === "failed" || reading.status === "ambiguous"
          ? { why: reading.why }
          : {}),
        ...(reading.status === "which"
          ? { why: `several recipes: ${reading.names.join(", ")}` }
          : {}),
      });
    }
  } finally {
    /* A cancel (or a failure) still keeps what was read: written, committed
     * and recorded, so `--resume` carries on after it. */
    await flush();
  }
  return {
    candidates: candidates.length,
    skipped,
    read,
    apply: {
      written,
      commits,
      resumed,
      left: todo.length - asked.length,
      state: stateFile,
      recipes,
    },
  };
}
