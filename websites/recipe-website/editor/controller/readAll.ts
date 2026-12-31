/**
 * "Read everything" on the edit page and the new-recipe form: one job that
 * does what the separate AI actions do one at a time. It reads the source
 * page, estimates the times and the yield nobody states, groups the lines,
 * reads what each step uses, weighs the lines in grams, looks up the
 * nutrition the bank lacks and reads the tags. Nothing is written: the form
 * lays the answer over what it holds then (`curation/readAllReview.ts`) and
 * shows a before and after for each part, and accepting that is the write.
 *
 * Each part stands on its own: one that fails says so, and the others are
 * still offered. Only a cancel is thrown.
 *
 * The calls are the ones the separate actions make, on one model decided at
 * the job's start (`taskModelAsk`), so the checks on each answer are theirs.
 *
 * Outside `curation/`, which imports nothing of the curator's (the tags are
 * read by its rules).
 */
import { gramsTableOf } from "recipe-website-common/util/gramsBank";
import type { ImportedRecipe } from "recipe-website-common/util/importRecipeData";
import type { ModelUsed } from "recipe-website-common/util/modelUsed";
import { recipeNutrition } from "recipe-website-common/util/nutrition";
import { nutritionTableOfBank } from "recipe-website-common/util/nutritionBank";
import type { NutritionPanelData } from "recipe-website-common/util/nutritionLabel";
import {
  missingNutritionOf,
  panelOf,
  withModelValues,
} from "recipe-website-common/util/nutritionPanel";
import type { RereadChange } from "recipe-website-common/util/rereadTags";
import {
  gramsSuggestion,
  suggestGrams,
} from "recipe-website-common/util/suggestGrams";
import type {
  Ingredient,
  Recipe,
} from "recipe-website-common/controller/types";
import { tagSlug } from "recipe-website-common/controller/tagSlug";
import { categoryCourses, knownTags } from "./agent/intents/askTags";
import { RETAG_TAGS, retagRecipe } from "./agent/retag";
import type { CurationContext } from "./curation/context";
import {
  readGramsBankChecked,
  readNutritionBankChecked,
} from "./curation/conversions";
import {
  applyEstimate,
  estimateWanted,
  fillGaps,
  type EstimateField,
  type EstimateValues,
} from "./curation/fillGaps";
import { fillable } from "./curation/fillRecipe";
import type {
  ReadyDraft,
  ReadyGroupsPart,
  ReadyPartStatus,
  ReadyUsesPart,
} from "./curation/readyToCook";
import { jobContext, type JobContext, type JobRun } from "./jobs/context";
import type { GramsModelResult } from "./llm/gramsModel";
import type {
  NutritionModelAnswer,
  NutritionModelResult,
} from "./llm/nutritionModel";

/** The recipe as a form holds it when the read starts. */
export interface ReadAllDraft extends ReadyDraft {
  description?: string;
  notes?: string[];
  tags?: string[];
  drink?: Recipe["drink"];
  /** It has a picture, or a video: the page's is not offered. */
  hasImage?: boolean;
  hasVideo?: boolean;
  /**
   * An import has just read the page into the form: it is not fetched again,
   * and `sourceGroups` holds what its card said of the groups.
   */
  pageRead?: boolean;
  /** … with the tags the page suggested. */
  suggestedTags?: string[];
}

/** What one part came to: `said` is one sentence for the person. */
interface PartOutcome {
  status: ReadyPartStatus;
  said: string;
}

export interface ReadAllPage extends PartOutcome {
  url?: string;
  /** What the page offers, as fields a fill may take. */
  source?: Partial<ImportedRecipe>;
}

export interface ReadAllTimes extends PartOutcome {
  estimate?: {
    fields: EstimateField[];
    values: EstimateValues;
    basis: string;
    model: string;
  };
}

/** One line's grams: found again in the form by the line's own text. */
export interface ReadAllGramsLine {
  text: string;
  grams: number;
  source: "bank" | "model";
  why: string;
}

export interface ReadAllGrams extends PartOutcome {
  model?: string;
  lines?: ReadAllGramsLine[];
}

/** A label in the two figures a before and after needs. */
export interface ReadAllLabel {
  counted: number;
  of: number;
  /** Per serving; none when nothing counted. */
  kcal?: number;
  noun: string;
}

export interface ReadAllNutrition extends PartOutcome {
  model?: string;
  /** What the bank would be given, an ingredient each. */
  values?: Pick<NutritionModelAnswer, "key" | "per100g" | "each" | "why">[];
  before?: ReadAllLabel;
  after?: ReadAllLabel;
}

export interface ReadAllTags extends PartOutcome {
  add?: RereadChange[];
  /** Tags it carries and reads against: only ever offered. */
  doubts?: RereadChange[];
}

export interface ReadAllResult {
  /** The job that ran it: `/jobs/<job>` has its steps. */
  job?: string;
  /** The recipe it read, when it has an address yet. */
  slug?: string;
  modelUsed?: ModelUsed;
  modelAsked?: true;
  page: ReadAllPage;
  times: ReadAllTimes;
  groups: ReadyGroupsPart;
  uses: ReadyUsesPart;
  grams: ReadAllGrams;
  nutrition: ReadAllNutrition;
  tags: ReadAllTags;
  warnings?: string[];
}

export function isReadAllResult(value: unknown): value is ReadAllResult {
  const { page, groups, tags } = (value ?? {}) as Partial<ReadAllResult>;
  return !!page?.status && !!groups?.status && !!tags?.status;
}

/** Tests: stand-ins for what fetches a page or asks a model. */
export interface ReadAllSeams {
  importFromUrl?: (typeof import("./curation/importRecipe"))["importFromUrl"];
  estimateTimes?: (typeof import("./llm/estimateTimes"))["estimateTimes"];
  inferGroups?: (typeof import("./llm/inferGroups"))["inferGroupsWithModel"];
  suggestUses?: (typeof import("./llm/suggestUses"))["suggestUses"];
  askGrams?: (typeof import("./llm/gramsModel"))["askGrams"];
  askNutrition?: (typeof import("./llm/nutritionModel"))["askNutrition"];
}

/** Every course a page's category can name: a recipe with one keeps it. */
const COURSES = new Set([
  "main",
  "side",
  "salad",
  "soup",
  "sandwich",
  "breakfast",
  "snack",
  "dessert",
  "bread",
  "sauce",
  "pizza",
]);

const count = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

const sentence = (text: string) => `${text.replace(/[.\s]+$/, "")}.`;

/** Run a part as a job step; a throw (not a cancel) is that part's failure. */
async function part<T extends PartOutcome>(
  job: JobContext,
  name: string,
  fn: () => Promise<T>,
): Promise<T> {
  try {
    return await job.log.step(name, async (step) => {
      const result = await fn();
      step.set({ status: result.status });
      if (result.status === "failed") step.fail(result.said);
      return result;
    });
  } catch (error) {
    if (job.signal?.aborted) throw error;
    const why = error instanceof Error ? error.message : String(error);
    return { status: "failed", said: sentence(why) } as T;
  }
}

/** The draft as the recipe the parts read. */
function draftRecipe(draft: ReadAllDraft): Partial<ImportedRecipe> {
  return {
    name: draft.name ?? "",
    description: draft.description ?? "",
    recipeYield: draft.recipeYield ?? "",
    prepTime: draft.prepTime ?? 0,
    cookTime: draft.cookTime ?? 0,
    totalTime: draft.totalTime ?? 0,
    ingredients: draft.ingredients ?? [],
    instructions: draft.instructions ?? [],
    tags: draft.tags ?? [],
    notes: draft.notes ?? [],
    ...(draft.drink ? { drink: draft.drink } : {}),
  };
}

function labelOf(panel: NutritionPanelData): ReadAllLabel {
  const kcal = panel.rows.find((row) => row.key === "kcal")?.perServing;
  return {
    counted: panel.coverage.counted,
    of: panel.coverage.of,
    noun: panel.noun,
    ...(panel.coverage.counted > 0 && kcal ? { kcal } : {}),
  };
}

/** Read everything one read can say of `draft` (see the module note). */
export async function readAll(
  ctx: CurationContext,
  draft: ReadAllDraft,
  { slug, seams = {} }: { slug?: string; seams?: ReadAllSeams } = {},
  run?: JobRun,
): Promise<ReadAllResult> {
  const job = jobContext(run);
  const warnings: string[] = [];
  let asked = false;

  /* 1. The source page, read as an import reads it. */
  let read: Partial<ImportedRecipe> | undefined;
  const url = /^https?:\/\//i.test(draft.url ?? "") ? draft.url : undefined;
  const page = await part(job, "read.page", async (): Promise<ReadAllPage> => {
    if (draft.pageRead) {
      return { status: "nothing", said: "The page was read by the import." };
    }
    if (!url) {
      return {
        status: "skipped",
        said: "No source page to read: the recipe has no link.",
      };
    }
    const importFromUrl =
      seams.importFromUrl ??
      (await import("./curation/importRecipe")).importFromUrl;
    const imported = await importFromUrl(
      url,
      { llm: "auto", asOne: true },
      job,
    );
    if (imported.llm) asked = true;
    warnings.push(...imported.warnings);
    read = { ...imported.recipe, ...imported.fuller };
    return {
      status: "done",
      said: "The page was read.",
      url,
      source: fillable(read),
    };
  });

  const { recipe: filled } = fillGaps(draftRecipe(draft), page.source ?? {}, {
    keep: [
      ...(draft.hasImage ? (["image"] as const) : []),
      ...(draft.hasVideo ? (["video"] as const) : []),
    ],
  });
  let recipe = filled;
  const hasLines = (recipe.ingredients?.length ?? 0) > 0;
  const hasSteps = (recipe.instructions?.length ?? 0) > 0;

  /* 2. The times and the yield still empty, estimated in one call. */
  const times = await part(
    job,
    "read.times",
    async (): Promise<ReadAllTimes> => {
      const want = estimateWanted(recipe);
      if (want.length === 0) {
        return { status: "nothing", said: "The times and yield are there." };
      }
      if (!hasLines && !hasSteps) {
        return {
          status: "skipped",
          said: "No ingredients or steps to estimate the times from.",
        };
      }
      const estimateTimes =
        seams.estimateTimes ??
        (await import("./llm/estimateTimes")).estimateTimes;
      const { estimate, warnings: said } = await estimateTimes(recipe, {
        want,
        job,
      });
      if (!estimate) {
        return {
          status: said.length ? "failed" : "skipped",
          said: sentence(said[0] ?? "Nothing was estimated"),
        };
      }
      asked = true;
      const applied = applyEstimate(recipe, estimate.values);
      warnings.push(...applied.warnings);
      if (applied.estimated.length === 0) {
        return { status: "nothing", said: "The estimate did not fit." };
      }
      recipe = applied.recipe;
      return {
        status: "done",
        said: sentence(estimate.basis),
        estimate: {
          fields: applied.estimated,
          values: Object.fromEntries(
            applied.estimated.map((field) => [field, estimate.values[field]]),
          ),
          basis: estimate.basis,
          model: estimate.model,
        },
      };
    },
  );

  /* 3 and 4. Groups, then what each step uses, as Get ready to cook reads them. */
  const { readyToCook } = await import("./curation/readyToCook");
  const groupsAtHand = read?.sourceGroups ?? draft.sourceGroups;
  const ready = await readyToCook(
    {
      draft: {
        name: draft.name,
        ingredients: recipe.ingredients ?? [],
        instructions: recipe.instructions ?? [],
        ...(recipe.recipeYield ? { recipeYield: recipe.recipeYield } : {}),
        ...(groupsAtHand ? { sourceGroups: groupsAtHand } : {}),
      },
    },
    {
      withoutTimes: true,
      noCard:
        page.status === "done" || draft.pageRead
          ? "the page has no recipe card the code reads"
          : "the page was not read",
      ...(seams.inferGroups ? { inferGroups: seams.inferGroups } : {}),
      ...(seams.suggestUses ? { suggestUses: seams.suggestUses } : {}),
    },
    job,
  );
  if (ready.modelAsked) asked = true;
  warnings.push(...(ready.warnings ?? []));

  /* 5. Grams: the bank's, then the model's for the lines it lacks. */
  const { chosenEditModel, editModelFor } = await import("./llm/askEdit");
  const chosen = chosenEditModel() ?? editModelFor(undefined);
  const config = "config" in chosen ? chosen.config : undefined;
  const gramsBank = await readGramsBankChecked(ctx).catch(() => ({
    entries: [],
    problem: "it could not be read",
  }));
  const gramsTable = gramsTableOf(gramsBank.entries);
  let weighed: Ingredient[] = recipe.ingredients ?? [];
  const grams = await part(
    job,
    "read.grams",
    async (): Promise<ReadAllGrams> => {
      if (!hasLines) {
        return { status: "skipped", said: "No ingredient lines to weigh." };
      }
      const lines = recipe.ingredients ?? [];
      const plan = suggestGrams(lines, { table: gramsTable });
      const found = [...plan.suggestions];
      let answer: GramsModelResult | undefined;
      let unasked: string | undefined;
      if (plan.left.length > 0) {
        if (!config) {
          unasked = `${count(plan.left.length, "line")} could not be weighed: no model is set up in this editor`;
        } else {
          const askGrams =
            seams.askGrams ?? (await import("./llm/gramsModel")).askGrams;
          asked = true;
          answer = await askGrams(
            plan.left.map((line) => ({ line, text: lines[line].ingredient })),
            { config, table: gramsTable, job },
          );
          for (const each of answer.answers) {
            if (each.grams === undefined) continue;
            const made = gramsSuggestion(
              lines,
              each.line,
              each.grams,
              "model",
              each.why ?? `asked ${answer.model ?? "the model"}`,
            );
            if (made) found.push(made);
          }
          const failed = answer.answers.filter(
            (each) => each.grams === undefined,
          );
          if (failed.length > 0) {
            unasked = `${count(failed.length, "line")} got no weight (${failed[0].problem ?? "no answer"})`;
          }
        }
      }
      if (unasked) warnings.push(sentence(`Grams: ${unasked}`));
      if (found.length === 0) {
        return {
          status: unasked && plan.left.length ? "failed" : "nothing",
          said: unasked
            ? sentence(unasked)
            : "Every line that can be weighed gives grams already.",
        };
      }
      const after = new Map(found.map((each) => [each.line, each.after]));
      weighed = lines.map((line, index) =>
        after.has(index) ? { ...line, ingredient: after.get(index)! } : line,
      );
      return {
        status: "done",
        said: `${count(found.length, "line")} weighed.`,
        ...(answer?.model ? { model: answer.model } : {}),
        lines: found
          .sort((a, b) => a.line - b.line)
          .map((each) => ({
            text: each.before,
            grams: each.grams,
            source: each.source === "model" ? "model" : "bank",
            why: each.why,
          })),
      };
    },
  );

  /* 6. Nutrition: what the bank lacks for these lines. */
  const nutrition = await part(
    job,
    "read.nutrition",
    async (): Promise<ReadAllNutrition> => {
      if (!hasLines) {
        return { status: "skipped", said: "No ingredient lines to count." };
      }
      const bank = await readNutritionBankChecked(ctx);
      const counted = {
        ingredients: weighed,
        instructions: recipe.instructions,
        recipeYield: recipe.recipeYield || undefined,
        tags: recipe.tags,
        ...(recipe.drink ? { drink: recipe.drink } : {}),
      } as Parameters<typeof recipeNutrition>[0] &
        Parameters<typeof panelOf>[0];
      const result = recipeNutrition(counted, {
        grams: gramsTable,
        nutrition: nutritionTableOfBank(bank),
      });
      const { asks } = missingNutritionOf(counted, result);
      const before = labelOf(panelOf(counted, result));
      if (asks.length === 0) {
        return {
          status: "nothing",
          said: "The nutrition bank has every ingredient it can count.",
        };
      }
      if (!config) {
        return {
          status: "skipped",
          said: `${count(asks.length, "ingredient")} not in the nutrition bank, and no model is set up to ask.`,
        };
      }
      const askNutrition =
        seams.askNutrition ??
        (await import("./llm/nutritionModel")).askNutrition;
      asked = true;
      const answer: NutritionModelResult = await askNutrition(
        asks.map((ask) => ({
          key: ask.key,
          text: ask.text,
          need: ask.need,
          ...(ask.word ? { word: ask.word } : {}),
        })),
        { config, table: nutritionTableOfBank(bank), job },
      );
      /* A piece's weight with no nutrients to weigh it by counts nothing. */
      const values = answer.answers.filter((each) => {
        const ask = asks.find((one) => one.key === each.key);
        return (
          !!ask &&
          (ask.need === "both" ? !!each.per100g : !!(each.per100g || each.each))
        );
      });
      if (values.length === 0) {
        return {
          status: "failed",
          said: sentence(
            answer.answers.find((each) => each.problem)?.problem ??
              "The model gave no nutrition",
          ),
        };
      }
      const laid = withModelValues(bank, values);
      const after = labelOf(
        panelOf(
          counted,
          recipeNutrition(counted, {
            grams: gramsTable,
            nutrition: laid.nutrition,
            pending: laid.pending,
          }),
        ),
      );
      return {
        status: "done",
        said: `${count(values.length, "ingredient")} looked up.`,
        ...(answer.model ? { model: answer.model } : {}),
        values: values.map(({ key, per100g, each, why }) => ({
          key,
          ...(per100g ? { per100g } : {}),
          ...(each ? { each } : {}),
          ...(why ? { why } : {}),
        })),
        before,
        after,
      };
    },
  );

  /* 7. Tags: read by code, from the terms this content has. */
  const tags = await part(job, "read.tags", async (): Promise<ReadAllTags> => {
    const words = read?.suggestedTags ?? draft.suggestedTags ?? [];
    const suggested = [...words, ...(read?.tags ?? [])].map(tagSlug);
    const carried = (draft.tags ?? []).map(tagSlug);
    const courses =
      carried.some((tag) => COURSES.has(tag)) || recipe.drink
        ? []
        : categoryCourses(words);
    const known = new Set(
      await knownTags(ctx, [
        ...new Set([...RETAG_TAGS, ...courses, ...suggested]),
      ]),
    );
    const add: RereadChange[] = [];
    const offer = (tag: string, why: string) => {
      if (!known.has(tag) || carried.includes(tag)) return;
      if (add.some((change) => change.tag === tag)) return;
      add.push({ tag, why });
    };
    for (const course of courses) offer(course, "the page's own category");
    for (const tag of suggested) offer(tag, "the page's own keywords");
    /* The page's word is checked against the recipe itself: a "quick" page
     * that takes two hours is not quick. */
    const tagged = {
      name: draft.name ?? "",
      ingredients: recipe.ingredients,
      instructions: recipe.instructions,
      prepTime: recipe.prepTime,
      cookTime: recipe.cookTime,
      totalTime: recipe.totalTime,
      ...(recipe.drink ? { drink: recipe.drink } : {}),
    };
    const against = retagRecipe({
      ...tagged,
      tags: [...carried, ...add.map((change) => change.tag)],
    }).doubts;
    const kept = add.filter(
      (change) => !against.some((doubt) => doubt.tag === change.tag),
    );
    const own = retagRecipe(
      { ...tagged, tags: [...carried, ...kept.map((change) => change.tag)] },
      { known },
    );
    const all = [...kept, ...own.add];
    const doubts = own.doubts.filter((doubt) => carried.includes(doubt.tag));
    return all.length + doubts.length > 0
      ? {
          status: "done",
          said: `${count(all.length, "tag")} to add.`,
          add: all,
          doubts,
        }
      : { status: "nothing", said: "No tag to add." };
  });

  return {
    ...(slug ? { slug } : {}),
    ...(asked ? { modelAsked: true as const } : {}),
    page,
    times,
    groups: ready.groups,
    uses: ready.uses,
    grams,
    nutrition,
    tags,
    ...(warnings.length > 0 ? { warnings: [...new Set(warnings)] } : {}),
  };
}
