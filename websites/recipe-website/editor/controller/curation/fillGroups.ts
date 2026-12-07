/**
 * "Add groups from the source" (62n) — the `fill-groups` job's seat: the
 * edit page's and the new-recipe form's button (over the lines the form
 * holds, a `draft`), and `recipes fill <slug> --groups` (over the stored
 * recipe). Roger, 2026-12-07: "after importing a recipe without AI reading,
 * then tell the AI to read and fill in gaps (e.g. ingredient groups which
 * tend to be missing in SEO)". Fill gaps fills only empty fields, so a flat
 * list from schema.org never got its groups.
 *
 * 1. Nothing to do — both lists already grouped, or empty — answers so
 *    without a fetch.
 * 2. The source page is fetched once, on its site's queue (the polite gap),
 *    and its recipe card read by code (`cardGroups`): the plugins' group
 *    names, a card's own headings, the page's microdata.
 * 3. Only when the page has no ingredient list code can read (no card, no
 *    microdata) and the recipe's ingredients are flat, the model groups the
 *    recipe's OWN lines from the page's text (`groupLinesWithModel`:
 *    headings and line numbers only, checked). A card whose list has no
 *    headings is a page that does not group them: no model is asked.
 * 4. The groups are laid on the lines as structure only
 *    (`applySourceGroups`): never a line reworded, added or dropped.
 *
 * Nothing is written: the forms lay `groups` over their own values (marked,
 * Keep or Undo, Save writes), and the CLI writes `patch` — a model's only
 * with `--yes` (Dn3).
 */
import type {
  Ingredient,
  InstructionEntry,
} from "recipe-website-common/controller/types";
import type { ModelUsed } from "recipe-website-common/util/modelUsed";
import {
  applySourceGroups,
  hasHeadings,
  hasStepGroups,
  type GroupedPart,
  type SourceGroups,
} from "recipe-website-common/util/lineGroups";
import { cardGroups } from "recipe-website-common/util/cardGroups";
import { isVideoUrl } from "recipe-website-common/util/videoUrl";
import { pageText } from "recipe-website-common/util/pageText";
import type { FetchedPage } from "recipe-website-common/util/importRecipeData";
import { jobContext, type JobRun } from "../jobs/context";
import { fetchPageStep } from "../jobs/steps";
import type { CurationContext } from "./context";
import { ImportError, UrlRefusedError, UsageError } from "./errors";
import { patchInstructions } from "./fillRecipe";
import { getRecipe } from "./recipes";
import type { RecipePatch } from "./schema";
import { pacedRequest } from "./sitePacing";

/** The lines a grouping is laid on, and the page it reads. */
export interface GroupsDraft {
  url: string;
  ingredients: Ingredient[];
  instructions: InstructionEntry[];
}

/** What laying the groups did to one list (its new list is in `patch`). */
export type GroupsPartSummary = Omit<GroupedPart<unknown>, "list">;

export interface FillGroupsResult {
  /** The job that ran it: `recipes jobs show <job>` has its steps. */
  job?: string;
  /**
   * 61b: which model the job chose, and why (`withTaskModel`) — only when
   * the model was asked (`modelAsked`): a card read by code names none
   * (62n review 5).
   */
  modelUsed?: ModelUsed;
  /** The model was asked to group the lines (its answer taken or not). */
  modelAsked?: true;
  /** The stored recipe's slug (`recipes fill --groups`). */
  slug?: string;
  /** The page that was read (or would have been). */
  url: string;
  /**
   * What the source gives, as text: a form lays it over the lines it holds
   * now (`applySourceGroups`), so nothing typed since is lost. Absent when
   * nothing was read.
   */
  groups?: SourceGroups;
  ingredients: GroupsPartSummary;
  steps: GroupsPartSummary;
  /** The grouped lists as `recipes update` takes them: only those that changed. */
  patch: Pick<RecipePatch, "ingredients" | "instructions">;
  warnings?: string[];
}

export interface FillGroupsOptions {
  /** Ask a model when the page's card has no list (default true). */
  model?: boolean;
  /** Tests: a stand-in for the model step (never a real model in tests). */
  groupLines?: (typeof import("../llm/groupLines"))["groupLinesWithModel"];
  /** Tests: the page, instead of a fetch. */
  page?: FetchedPage;
}

function summary(part: GroupedPart<unknown>): GroupsPartSummary {
  const { list: _list, ...rest } = part;
  void _list;
  return rest;
}

/** A link the groups can be read from: a page, not a video. */
export function groupsSourceUrl(url: string | undefined): string | undefined {
  const trimmed = url?.trim();
  if (!trimmed || !/^https?:\/\//i.test(trimmed)) return undefined;
  return isVideoUrl(trimmed) ? undefined : trimmed;
}

/** The page, fetched once on its site's queue (as an import's is). */
async function fetchPage(url: string, run?: JobRun): Promise<FetchedPage> {
  const job = jobContext(run);
  try {
    return await pacedRequest(
      url,
      (retry) => fetchPageStep(url, retry, job),
      (page) => page.finalUrl,
      job,
    );
  } catch (error) {
    if (job.signal?.aborted || error instanceof UrlRefusedError) throw error;
    throw new ImportError(
      `Could not fetch ${url}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/** Read the source's groups and lay them on `draft` (see the module note). */
export async function readGroups(
  draft: GroupsDraft,
  { model = true, groupLines, page: given }: FillGroupsOptions = {},
  run?: JobRun,
): Promise<FillGroupsResult> {
  const job = jobContext(run);
  const { log } = job;
  const url = groupsSourceUrl(draft.url);
  if (!url) {
    throw new UsageError(
      isVideoUrl(draft.url ?? "")
        ? "Groups are read from a recipe page, not a video."
        : "The recipe has no source page to read its groups from.",
    );
  }
  const pageUrl = url.split("#")[0];
  const ingredients = draft.ingredients ?? [];
  const instructions = draft.instructions ?? [];
  const before = applySourceGroups({ ingredients, instructions }, {});
  const open = (part: GroupedPart<unknown>) =>
    part.status !== "already" && part.status !== "empty";
  if (!open(before.ingredients) && !open(before.steps)) {
    log.info(
      "groups",
      "both lists are already grouped or empty — nothing read",
    );
    return {
      url: pageUrl,
      ingredients: summary(before.ingredients),
      steps: summary(before.steps),
      patch: {},
    };
  }

  const page = given ?? (await fetchPage(pageUrl, job));
  if (!page.ok) {
    throw new ImportError(`${pageUrl} answered HTTP ${page.status}.`);
  }
  const warnings: string[] = [];
  let modelAsked = false;
  const card = cardGroups(page.html);
  let groups: SourceGroups | undefined =
    card && (card.ingredients || card.steps)
      ? {
          how: "card",
          by: card.plugin,
          ...(card.ingredients ? { ingredients: card.ingredients } : {}),
          ...(card.steps ? { steps: card.steps } : {}),
        }
      : undefined;
  log.info(
    "groups",
    groups
      ? `${card!.plugin}: ${[
          card!.ingredients
            ? `${card!.ingredients.length} ingredient groups`
            : "",
          card!.steps ? `${card!.steps.length} step groups` : "",
        ]
          .filter(Boolean)
          .join(", ")}`
      : card
        ? `${card.plugin}: its lists have no groups`
        : "no recipe card the code can read",
    { card: card?.plugin ?? null, lists: card?.lists ?? [] },
  );

  const flatLines = ingredients.filter((line) => line.ingredient.trim());
  if (
    !groups &&
    !card?.lists.includes("ingredients") &&
    model &&
    flatLines.length >= 2 &&
    !hasHeadings(ingredients)
  ) {
    const ask =
      groupLines ?? (await import("../llm/groupLines")).groupLinesWithModel;
    modelAsked = true;
    const read = await ask(
      flatLines.map((line) => line.ingredient),
      pageText(page.html),
      { job },
    );
    warnings.push(...read.warnings);
    if (read.sections && read.model) {
      groups = { how: "model", by: read.model, ingredients: read.sections };
    }
  } else if (!groups && card?.lists.includes("ingredients")) {
    warnings.push(
      `The page's recipe card (${card.plugin}) lists its ingredients without groups.`,
    );
  }

  const applied = applySourceGroups(
    { ingredients, instructions },
    groups ?? {},
  );
  /* A part already grouped is said as it was found, not as "none". */
  const part = <T>(laid: GroupedPart<T>, found: GroupedPart<T>) =>
    found.status === "already" || found.status === "empty" ? found : laid;
  const ingredientsPart = part(applied.ingredients, before.ingredients);
  const stepsPart = part(applied.steps, before.steps);
  if (!hasStepGroups(instructions) && stepsPart.status === "grouped") {
    log.info("groups", `steps: ${stepsPart.headings.join(", ")}`);
  }
  if (ingredientsPart.status === "grouped") {
    log.info("groups", `ingredients: ${ingredientsPart.headings.join(", ")}`);
  }
  return {
    url: pageUrl,
    ...(groups ? { groups } : {}),
    ingredients: summary(ingredientsPart),
    steps: summary(stepsPart),
    patch: {
      ...(ingredientsPart.status === "grouped" && ingredientsPart.list
        ? {
            ingredients: ingredientsPart.list.map((line) => ({
              ingredient: line.ingredient,
              ...(line.type === "heading" ? { type: "heading" as const } : {}),
              ...(line.type === "heading" && line.choice
                ? { choice: line.choice }
                : {}),
            })),
          }
        : {}),
      ...(stepsPart.status === "grouped" && stepsPart.list
        ? { instructions: patchInstructions(stepsPart.list) }
        : {}),
    },
    ...(warnings.length > 0 ? { warnings } : {}),
    ...(modelAsked ? { modelAsked: true as const } : {}),
  };
}

/**
 * `recipes fill <slug> --groups`: the stored recipe's lines, its source
 * link's page. `usage` when the recipe has no source page (a video's
 * groups are not read).
 */
export async function fillGroups(
  ctx: CurationContext,
  slug: string,
  options: FillGroupsOptions = {},
  run?: JobRun,
): Promise<FillGroupsResult> {
  const { recipe } = await getRecipe(ctx, slug);
  const url = groupsSourceUrl(recipe.source?.url);
  if (!url) {
    throw new UsageError(
      `"${slug}" has no source page to read its groups from — a source link to a recipe page (not a video).`,
    );
  }
  const result = await readGroups(
    {
      url,
      ingredients: recipe.ingredients ?? [],
      instructions: recipe.instructions ?? [],
    },
    options,
    run,
  );
  return { slug, ...result };
}
