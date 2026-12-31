/**
 * "Get ready to cook" (65i) — one proposal that readies a recipe for the
 * cook view (42c2), written nowhere. Roger, 2026-12-16: "Is there an
 * ability to have AI read the recipe and infer groups from the instructions
 * and put together everything for cook mode?"
 *
 * `readyToCook` is the one server-side seat. The `ready` job runs it for the
 * edit page and the new-recipe form (over the lines the form holds), for
 * `recipes ready <slug>` and `POST /api/recipe/<slug>/ready` (over the stored
 * recipe); the curator's ask (65i2) calls it too. It writes nothing: the
 * form lays the proposal marked (Save is the approval), the CLI prints the
 * patch.
 *
 * Three parts, each on its own — one failing is said and the others stand:
 *
 * 1. **Groups.** Lists already grouped are left alone. Else the source
 *    page's recipe card, read by code as 62n reads it (`readGroups`, no
 *    model) — or the card's groups an import already read (`sourceGroups`,
 *    no fetch). With no card that groups the recipe (no source, no card
 *    code reads, a flat card), the groups are read from the recipe's OWN
 *    steps: by code where it is sure ("For the crust: …", step groups it
 *    has; `inferGroupsByCode`), else by the model (`inferGroupsWithModel`:
 *    headings and numbers, checked). A recipe in one part gets none, said
 *    "one part, no groups". Laid as structure only (`applySourceGroups`),
 *    checked by `linesKept`.
 * 2. **Step uses.** What each step brings in, for the steps that store no
 *    list (47g's `suggestUses` and `usesChanges`, over the grouped lists — the uses follow the
 *    groups): a stored list is kept. Asked of the job's model whatever it is
 *    (as "Suggest step uses" is): the person asked for it.
 * 3. **Times.** The prep and cook times still empty, estimated (45b's
 *    `estimateTimes`, held by `applyEstimate`'s rules), marked.
 *
 * Then what the cook view will show (`cookViewSummary`: groups, steps that
 * know their ingredients, timer buttons) before and after.
 *
 * Its model is the job's: `taskModelAsk` gives the `ready` kind the "other
 * AI tasks" choice (61b), decided once at the job's start, and the parts'
 * calls read it through `taskLlmConfig()`. A caller outside a job runs it
 * through `runSpec({kind: "ready", …})` to get that decision.
 */
import { ingredientPatchLine } from "recipe-website-common/util/fills";
import type {
  Ingredient,
  InstructionEntry,
} from "recipe-website-common/controller/types";
import type { ImportedRecipe } from "recipe-website-common/util/importRecipeData";
import {
  applySourceGroups,
  type GroupedPart,
  type SourceGroups,
} from "recipe-website-common/util/lineGroups";
import {
  cookViewSummary,
  flatSteps,
  inferGroupsByCode,
  linesKept,
  storedUsesKept,
  type CookViewSummary,
} from "recipe-website-common/util/stepGroups";
import {
  numberList,
  stableAnswers,
  usesChanges,
  type StepUsesAnswer,
} from "recipe-website-common/util/usesSuggestions";
import type { FetchedPage } from "recipe-website-common/util/importRecipeData";
import { cleanPrep } from "recipe-website-common/util/prepGroups";
import type { ModelUsed } from "recipe-website-common/util/modelUsed";
import { jobContext, type JobContext, type JobRun } from "../jobs/context";
import type { chatJson, LlmConfig } from "../llm/client";
import type { CurationContext } from "./context";
import { UrlRefusedError } from "./errors";
import { applyEstimate, isEmptyField } from "./fillGaps";
import {
  groupsSourceUrl,
  readGroups,
  type GroupsPartSummary,
} from "./fillGroups";
import { patchInstructions } from "./fillRecipe";
import { getRecipe } from "./recipes";
import type { RecipePatch } from "./schema";

/** The lines and fields a proposal is made over. */
export interface ReadyDraft {
  /** The source link; a page's card is read for its groups. */
  url?: string;
  name?: string;
  ingredients: Ingredient[];
  instructions: InstructionEntry[];
  prepTime?: number;
  cookTime?: number;
  totalTime?: number;
  recipeYield?: string;
  /**
   * The card's groups an import already read (62n `withSourceGroups`): laid
   * with no fetch. A `sourceGroups` with neither list is a card that lists
   * the recipe flat: no fetch either.
   */
  sourceGroups?: SourceGroups;
}

/** What `readyToCook` reads: a form's draft, or a stored recipe. */
export type ReadyInput =
  { draft: ReadyDraft } | { ctx: CurationContext; slug: string };

/**
 * - `done`: the part proposes a change.
 * - `nothing`: nothing to change (already grouped, one part, every step
 *   stores its list, the times are there).
 * - `skipped`: not tried (nothing to read it from, no model).
 * - `failed`: tried, and it went wrong — said in `said`; the other parts
 *   stand.
 */
export type ReadyPartStatus = "done" | "nothing" | "skipped" | "failed";

export interface ReadyGroupsPart {
  status: ReadyPartStatus;
  /** One sentence: what was done, or skipped and why. */
  said: string;
  /** The groups laid, and who read them (the form lays these, by text). */
  groups?: SourceGroups;
  /** The recipe is in one part: no groups, and that is no failure. */
  onePart?: true;
  ingredients?: GroupsPartSummary;
  steps?: GroupsPartSummary;
}

export interface ReadyUsesPart {
  status: ReadyPartStatus;
  said: string;
  /** Who read them. */
  model?: string;
  /** Every step's checked answer, over the grouped lists. */
  answers?: StepUsesAnswer[];
  /** The numbers of the steps given a list (reading order, from 1). */
  steps?: number[];
}

export interface ReadyTimesPart {
  status: ReadyPartStatus;
  said: string;
  estimate?: {
    fields: ("prepTime" | "cookTime")[];
    values: { prepTime?: number; cookTime?: number };
    basis: string;
    model: string;
  };
}

export interface ReadyProposal {
  /** The job that ran it: `recipes jobs show <job>` has its steps. */
  job?: string;
  /** 61b: which model the job chose, and why — only when a model was asked. */
  modelUsed?: ModelUsed;
  modelAsked?: true;
  /** The stored recipe's slug, when it was one. */
  slug?: string;
  /** The source page read for its card, when one was. */
  url?: string;
  groups: ReadyGroupsPart;
  uses: ReadyUsesPart;
  times: ReadyTimesPart;
  /** What the cook view shows now, and with the proposal taken. */
  cookView: { before: CookViewSummary; after: CookViewSummary };
  /** The changed fields as `recipes update` takes them. */
  patch: Pick<
    RecipePatch,
    "ingredients" | "instructions" | "prepTime" | "cookTime"
  >;
  warnings?: string[];
}

export interface ReadyOptions {
  /**
   * 65i2 (the curator's ask): ask what each step uses only when some step
   * doesn't know its ingredients yet — the cook view's count, the matcher's
   * guesses included. Unset (the form, the CLI): every step that stores no
   * list is asked, as 65i does.
   */
  usesWhenUnknown?: boolean;
  /**
   * 65i2 review: a recipe of at most this many steps whose parts code
   * can't read is one part, with no model asked (the curator: 2). Unset:
   * the model reads it, as 65i does.
   */
  onePartUpTo?: number;
  /**
   * 65i2: the model the parts ask, and how — the curator run's own model,
   * its counting call (the run's usage and $1 cap) and its signal (its wall
   * time). Unset: the task's model (61b's `taskLlmConfig()`), `chatJson`.
   */
  model?: {
    config: LlmConfig;
    chat: typeof chatJson;
    signal?: AbortSignal;
  };
  /**
   * "Read everything": the page was read already and has no card the code
   * reads, said in these words. Nothing is fetched for its groups.
   */
  noCard?: string;
  /** "Read everything" estimates the times itself, with the yield. */
  withoutTimes?: boolean;
  /** Tests: the page, instead of a fetch. */
  page?: FetchedPage;
  /** Tests: stand-ins for the model steps (never a real model in tests). */
  inferGroups?: (typeof import("../llm/inferGroups"))["inferGroupsWithModel"];
  suggestUses?: (typeof import("../llm/suggestUses"))["suggestUses"];
  estimateTimes?: (typeof import("../llm/estimateTimes"))["estimateTimes"];
}

/** The parts' model options, when the caller set one (65i2). */
function modelOptions(options: ReadyOptions) {
  const model = options.model;
  if (!model) return {};
  return {
    config: model.config,
    chat: model.chat,
    ...(model.signal ? { signal: model.signal } : {}),
  };
}

interface Lists {
  ingredients: Ingredient[];
  instructions: InstructionEntry[];
}

function summary(part: GroupedPart<unknown>): GroupsPartSummary {
  const { list: _list, ...rest } = part;
  void _list;
  return rest;
}

/** Run a part as a job step; a throw (not a cancel) is the part's failure. */
async function part<T extends { status: ReadyPartStatus; said: string }>(
  job: JobContext,
  name: string,
  fn: () => Promise<T>,
): Promise<T | { status: "failed"; said: string }> {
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
    return { status: "failed", said: `It failed: ${why}.` };
  }
}

/** "The model's …" as the middle of a sentence. */
function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

/** Who read the groups, for a sentence. */
function readBy(groups: SourceGroups): string {
  switch (groups.how) {
    case "card":
      return `the page's recipe card (${groups.by})`;
    case "model":
      return `${groups.by}, from the page's text`;
    case "steps":
      return "the recipe's own steps, by code";
    case "steps-model":
      return `${groups.by}, from the recipe's own steps`;
  }
}

async function groupsPart(
  draft: ReadyDraft,
  lists: Lists,
  options: ReadyOptions,
  job: JobContext,
  warnings: string[],
  asked: { model: boolean; url?: string },
): Promise<ReadyGroupsPart & { lists?: Lists }> {
  const before = applySourceGroups(lists, {});
  const open = (one: GroupedPart<unknown>) =>
    one.status !== "already" && one.status !== "empty";
  if (!open(before.ingredients) && !open(before.steps)) {
    return {
      status: "nothing",
      said:
        before.steps.status === "empty"
          ? "No steps to group."
          : "Already grouped: the lists keep their groups.",
      ingredients: summary(before.ingredients),
      steps: summary(before.steps),
    };
  }

  /* 1. The card: the import's, else the page's (62n, by code only). */
  let groups: SourceGroups | undefined;
  let cardNote: string | undefined;
  const atHand = draft.sourceGroups;
  if (atHand) {
    if (atHand.ingredients || atHand.steps) groups = atHand;
    else cardNote = "the page's recipe card lists them flat";
  } else if (options.noCard) {
    cardNote = options.noCard;
  } else {
    const url = groupsSourceUrl(draft.url);
    if (url) {
      asked.url = url.split("#")[0];
      try {
        const read = await readGroups(
          { url, ...lists },
          { model: false, ...(options.page ? { page: options.page } : {}) },
          job,
        );
        if (
          read.groups &&
          (read.ingredients.status === "grouped" ||
            read.steps.status === "grouped")
        ) {
          groups = read.groups;
        } else {
          cardNote = read.groups
            ? "the page's card groups don't match these lines"
            : (read.warnings?.length ?? 0) > 0
              ? "the page's recipe card lists them flat"
              : "the page has no recipe card the code reads";
        }
      } catch (error) {
        if (job.signal?.aborted) throw error;
        const why = error instanceof Error ? error.message : String(error);
        if (error instanceof UrlRefusedError) cardNote = why;
        else cardNote = `the source page could not be read (${why})`;
        warnings.push(`The groups were read from the steps: ${cardNote}.`);
      }
    } else {
      cardNote = "the recipe has no source page";
    }
  }

  /* 2. The recipe's own steps: code, then the model. */
  let onePartSaid: string | undefined;
  if (!groups) {
    const code = inferGroupsByCode(lists.ingredients, lists.instructions);
    if (code.status === "grouped") {
      groups = code.groups;
    } else if (
      code.status === "unsure" &&
      options.onePartUpTo !== undefined &&
      flatSteps(lists.instructions).length <= options.onePartUpTo
    ) {
      onePartSaid = `One part, no groups: ${flatSteps(lists.instructions).length} steps are too few to have parts.`;
    } else if (code.status === "unsure") {
      const ask =
        options.inferGroups ??
        (await import("../llm/inferGroups")).inferGroupsWithModel;
      const read = await ask(
        { name: draft.name, ...lists },
        { job, ...modelOptions(options) },
      );
      if (read.asked) asked.model = true;
      warnings.push(...read.warnings);
      if (read.groups) groups = read.groups;
      else if (read.onePart) {
        onePartSaid = `One part, no groups: ${read.model ?? "the model"} read the steps as one.`;
      } else {
        return {
          status: read.asked ? "failed" : "skipped",
          said: `No groups: ${cardNote ?? "no card"}, the steps open no parts the code is sure of, and ${lowerFirst(read.warnings[0]?.replace(/\.$/, "") ?? "the model gave none")}.`,
          ingredients: summary(before.ingredients),
          steps: summary(before.steps),
        };
      }
    } else if (code.status === "one-part" || code.status === "empty") {
      onePartSaid =
        code.status === "empty"
          ? "No groups: too few steps to group."
          : "One part, no groups: the recipe's step groups name one part.";
    } else {
      onePartSaid = "No groups: the lists are already grouped.";
    }
  }
  if (!groups) {
    return {
      status: "nothing",
      said: onePartSaid ?? "One part, no groups.",
      onePart: true,
      ingredients: summary(before.ingredients),
      steps: summary(before.steps),
    };
  }

  /* 3. Laid as structure only, and checked. */
  const applied = applySourceGroups(lists, groups);
  const grouped = {
    ingredients:
      applied.ingredients.status === "grouped" && applied.ingredients.list
        ? applied.ingredients.list
        : lists.ingredients,
    instructions:
      applied.steps.status === "grouped" && applied.steps.list
        ? applied.steps.list
        : lists.instructions,
  };
  if (!applied.changed) {
    return {
      status: "nothing",
      said: `No groups: ${readBy(groups)} gave groups that don't fit these lines.`,
      groups,
      ingredients: summary(applied.ingredients),
      steps: summary(applied.steps),
    };
  }
  if (!linesKept(lists, grouped)) {
    return {
      status: "failed",
      said: "The grouping would have changed a line, so it was not used.",
    };
  }
  if (!storedUsesKept(lists, grouped)) {
    return {
      status: "failed",
      said: "The grouping would have pointed a step's stored ingredients at other lines, so it was not used.",
    };
  }
  const parts = [
    applied.steps.status === "grouped"
      ? `steps — ${applied.steps.headings.join(", ")}`
      : undefined,
    applied.ingredients.status === "grouped"
      ? `ingredients — ${applied.ingredients.headings.join(", ")}`
      : undefined,
  ].filter(Boolean);
  const flat =
    applied.ingredients.status !== "grouped" &&
    before.ingredients.status !== "already";
  return {
    status: "done",
    said: `Grouped by ${readBy(groups)}: ${parts.join("; ")}.${
      applied.ingredients.moved
        ? " Ingredient lines were moved under their groups, in the order the steps use them."
        : ""
    }${flat ? " The ingredients stay in one list: no part has lines of its own." : ""}`,
    groups,
    ingredients: summary(applied.ingredients),
    steps: summary(applied.steps),
    lists: grouped,
  };
}

/** The steps' flat indices `answers` cover (for the cook view's count). */
function answeredSteps(
  instructions: readonly InstructionEntry[],
  answers: readonly StepUsesAnswer[],
): Set<number> {
  const flat = flatSteps(instructions);
  const out = new Set<number>();
  for (const answer of answers) {
    const at = flat.findIndex(
      (step) => step.entry === answer.entry && step.step === answer.step,
    );
    if (at >= 0) out.add(at);
  }
  return out;
}

/**
 * Ready `input` for the cook view — a proposal, written nowhere (see the
 * module note). Throws only for a recipe that is not there (`not_found`)
 * or a cancel; every part's own trouble is in its result.
 */
export async function readyToCook(
  input: ReadyInput,
  options: ReadyOptions = {},
  run?: JobRun,
): Promise<ReadyProposal> {
  const job = jobContext(run);
  let draft: ReadyDraft;
  let slug: string | undefined;
  if ("draft" in input) {
    draft = input.draft;
  } else {
    const { recipe } = await getRecipe(input.ctx, input.slug);
    slug = input.slug;
    draft = {
      ...(recipe.source?.url ? { url: recipe.source.url } : {}),
      name: recipe.name,
      ingredients: recipe.ingredients ?? [],
      instructions: recipe.instructions ?? [],
      prepTime: recipe.prepTime,
      cookTime: recipe.cookTime,
      totalTime: recipe.totalTime,
      ...(recipe.recipeYield ? { recipeYield: recipe.recipeYield } : {}),
    };
  }
  const original: Lists = {
    ingredients: draft.ingredients ?? [],
    instructions: draft.instructions ?? [],
  };
  const warnings: string[] = [];
  const asked: { model: boolean; url?: string } = { model: false };

  /* 1. Groups. */
  const grouping = await part(job, "ready.groups", () =>
    groupsPart(draft, original, options, job, warnings, asked),
  );
  const { lists: groupedLists, ...groups } = grouping as ReadyGroupsPart & {
    lists?: Lists;
  };
  const lists = groupedLists ?? original;

  /* 2. Step uses, over the grouped lists. */
  let withUses = lists.instructions;
  const uses = await part(
    job,
    "ready.uses",
    async (): Promise<ReadyUsesPart> => {
      const steps = flatSteps(lists.instructions).filter((step) =>
        step.text.trim(),
      );
      if (steps.length === 0 || lists.ingredients.length === 0) {
        return {
          status: "skipped",
          said: "No step uses: the recipe has no ingredient lines or no steps.",
        };
      }
      const open = steps.filter((step) => {
        const entry = lists.instructions[step.entry];
        const one =
          entry && "instructions" in entry
            ? entry.instructions[step.step]
            : entry;
        /* A stored list stands, and may still have no groups. */
        return !one?.uses || (one.uses.length > 1 && !cleanPrep(one.prep));
      });
      if (open.length === 0) {
        return {
          status: "nothing",
          said: "Every step already stores what it uses: kept.",
        };
      }
      if (options.usesWhenUnknown) {
        const now = cookViewSummary(lists.ingredients, lists.instructions);
        if (now.steps > 0 && now.stepsKnown === now.steps) {
          return {
            status: "nothing",
            said: `Every step already knows its ingredients (${now.stepsKnown} of ${now.steps}): no model was asked.`,
          };
        }
      }
      const ask =
        options.suggestUses ?? (await import("../llm/suggestUses")).suggestUses;
      /* Asked whatever the model is (`force`), as "Suggest step uses" is. */
      const read = await ask(
        { name: draft.name, ...lists },
        { job, force: true, ...modelOptions(options) },
      );
      warnings.push(...read.warnings);
      if (!read.model) {
        return {
          status: read.warnings.length ? "failed" : "skipped",
          said: read.warnings.length
            ? `No step uses: ${read.warnings[0].replace(/\.$/, "")}.`
            : "No step uses: no model is set up to read them.",
        };
      }
      asked.model = true;
      /* Names that mean the same lines with the groups and without: Undo
       * on the form takes the groups out, and an accepted list stays. */
      let answers = read.answers;
      if (lists !== original && answers.length > 0) {
        const stable = stableAnswers(answers, lists, original);
        answers = stable.answers;
        if (stable.unnamed.length > 0) {
          warnings.push(
            `What ${stable.unnamed.length === 1 ? "step" : "steps"} ${numberList(stable.unnamed)} ${stable.unnamed.length === 1 ? "uses" : "use"} was left out: a line in it can't be named the same with the groups and without.`,
          );
        }
      }
      if (answers.length === 0) {
        return {
          status: read.warnings.length ? "failed" : "nothing",
          said: read.warnings.length
            ? `No step uses: ${read.warnings[0].replace(/\.$/, "")}.`
            : `${read.model} read the steps and had nothing to add.`,
          model: read.model,
        };
      }
      const changes = usesChanges(
        lists.ingredients,
        lists.instructions,
        answers,
      );
      withUses = changes.instructions;
      const changed = changes.changed.map((answer) => answer.number);
      return {
        status: changed.length ? "done" : "nothing",
        said: changed.length
          ? `${read.model} read what ${changed.length === 1 ? "step" : "steps"} ${changed.join(", ")} ${changed.length === 1 ? "uses" : "use"}${changes.changed.some(({ prep }) => prep) ? ", and named what to measure out together" : ""}; the other steps already show it.`
          : `${read.model} read every step: the page already shows what each uses.`,
        model: read.model,
        answers,
        steps: changed,
      };
    },
  );

  /* 3. The prep and cook times still empty. */
  let timesPatch: { prepTime?: number; cookTime?: number } = {};
  const times = await part(
    job,
    "ready.times",
    async (): Promise<ReadyTimesPart> => {
      if (options.withoutTimes) {
        return { status: "nothing", said: "The times were read already." };
      }
      const recipe: Partial<ImportedRecipe> = {
        name: draft.name,
        ...lists,
        prepTime: draft.prepTime ?? 0,
        cookTime: draft.cookTime ?? 0,
        totalTime: draft.totalTime ?? 0,
        ...(draft.recipeYield ? { recipeYield: draft.recipeYield } : {}),
      };
      const want = (["prepTime", "cookTime"] as const).filter((field) =>
        isEmptyField(recipe, field),
      );
      if (want.length === 0) {
        return {
          status: "nothing",
          said: "The prep and cook times are there.",
        };
      }
      if (flatSteps(lists.instructions).length === 0) {
        return {
          status: "skipped",
          said: "No times: the recipe has no steps to estimate from.",
        };
      }
      const estimate =
        options.estimateTimes ??
        (await import("../llm/estimateTimes")).estimateTimes;
      const result = await estimate(recipe, {
        want,
        job,
        ...modelOptions(options),
      });
      if (result.estimate) asked.model = true;
      warnings.push(...result.warnings);
      if (!result.estimate) {
        return {
          status: result.warnings.length ? "failed" : "skipped",
          said: `No times: ${result.warnings[0]?.replace(/\.$/, "") ?? "nothing was estimated"}.`,
        };
      }
      const values = Object.fromEntries(
        want.flatMap((field) =>
          result.estimate!.values[field] !== undefined
            ? [[field, result.estimate!.values[field]]]
            : [],
        ),
      ) as { prepTime?: number; cookTime?: number };
      const applied = applyEstimate(recipe, values);
      warnings.push(...applied.warnings);
      const fields = applied.estimated.filter(
        (field): field is "prepTime" | "cookTime" =>
          field === "prepTime" || field === "cookTime",
      );
      if (fields.length === 0) {
        return {
          status: "nothing",
          said: "No times: the estimate did not fit.",
        };
      }
      timesPatch = Object.fromEntries(
        fields.map((field) => [field, values[field]]),
      );
      const words = fields
        .map(
          (field) =>
            `${field === "prepTime" ? "prep" : "cook"} ${values[field]} min`,
        )
        .join(", ");
      return {
        status: "done",
        said: `Estimated by ${result.estimate.model}: ${words} — ${result.estimate.basis}`,
        estimate: {
          fields,
          values: Object.fromEntries(
            fields.map((field) => [field, values[field]]),
          ),
          basis: result.estimate.basis,
          model: result.estimate.model,
        },
      };
    },
  );

  const answers = "answers" in uses ? (uses.answers ?? []) : [];
  const groupedNow = groups.status === "done";
  const usesNow = uses.status === "done";
  return {
    ...(slug ? { slug } : {}),
    ...(asked.url ? { url: asked.url } : {}),
    ...(asked.model ? { modelAsked: true as const } : {}),
    groups,
    uses,
    times,
    cookView: {
      before: cookViewSummary(original.ingredients, original.instructions),
      after: cookViewSummary(lists.ingredients, withUses, {
        answered: answeredSteps(withUses, answers),
      }),
    },
    patch: {
      ...(groupedNow && lists.ingredients !== original.ingredients
        ? {
            ingredients: lists.ingredients.map(ingredientPatchLine),
          }
        : {}),
      ...((groupedNow && lists.instructions !== original.instructions) ||
      usesNow
        ? { instructions: patchInstructions(withUses) }
        : {}),
      ...timesPatch,
    },
    ...(warnings.length > 0 ? { warnings: [...new Set(warnings)] } : {}),
  };
}
