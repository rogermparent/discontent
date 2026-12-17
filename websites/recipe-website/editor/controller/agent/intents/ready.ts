/**
 * "Get the pernil ready to cook" (65i2, Roger 2026-12-16: "Build the
 * curator ask too"): the curator's way to 65i's Get ready to cook.
 *
 * 1. **The ask, in code** (`readyAsk`): "get X ready to cook", "ready X for
 *    cook mode", "group the ingredients in X", "split X into parts" and
 *    their kin. No model reads the ask, on Claude or a local model alike.
 * 2. **The recipes, in code**: the words split as a removal's dishes are
 *    (56a's `dishesOnPlan`, over every recipe), so "the fruit pizza and the
 *    linzer cookies" is two and "mac and cheese" one. A name that could be
 *    several recipes, or none, is said and holds nothing; at most
 *    `READY_MAX` recipes an ask.
 * 3. **What's already so, said** (`alreadyReady`): a recipe whose groups are
 *    settled (grouped, or one part by code), whose every step knows its
 *    ingredients in the cook view, and whose prep and cook times are there
 *    asks no model and holds nothing.
 * 4. **The proposal** (`readyToCook`, 65i's core, over the recipe as read):
 *    groups, step uses (only when some step doesn't know its ingredients,
 *    `usesWhenUnknown`) and the empty times — its model the task's own
 *    choice (Settings › Tools' "other AI tasks", `model.choose`), and on a
 *    Claude run Claude's (58h: no local model).
 * 5. **One held `recipe_update` per recipe**, its patch the proposal's, its
 *    card Before/After per part (`ReadyCard`). It is stamped with the recipe
 *    as it stood (`expectRecipe`): a Save after the recipe changed writes
 *    nothing (the 56c rule). A run that writes as it goes (the CLI) holds
 *    nothing and points at `recipes ready`.
 */
import type {
  Ingredient,
  InstructionEntry,
} from "recipe-website-common/controller/types";
import {
  cookViewSummary,
  cookViewWords,
  flatSteps,
  inferGroupsByCode,
  type CookViewSummary,
} from "recipe-website-common/util/stepGroups";
import { stepPlainText } from "recipe-website-common/util/stepPlainText";
import { fold } from "recipe-website-common/util/fold";
import type {
  ReadyPartStatus,
  ReadyProposal,
} from "../../curation/readyToCook";
import { getRecipe, readAllRecipeRows } from "../../curation/recipes";
import { readyFingerprint } from "../readyStamp";
import { namesWords, plainAsk } from "./lists";
import {
  dishesOnPlan,
  splitHint,
  type DishHow,
  type DishReading,
  type PlanRow,
} from "./planRemove";
import type { IntentRun } from "./runner";

/** The most recipes one ask readies; more is said, never run. */
export const READY_MAX = 4;

/** What a ready ask names: the recipes, in its words. */
export interface ReadyAsk {
  /** "the fruit pizza and the linzer cookies". */
  dishes: string;
}

/** Words that may lead an ask and are no part of it (as 56c's). */
const LEAD =
  "(?:(?:please|pls|ok|okay|hey|so|now|also|then|and|actually|can you|could you|would you|will you|i want to|i'?d like to|let'?s|help me)[\\s,]+)*";

/** "to cook", "for cook mode", "for the cook view", "for cooking". */
const FOR_COOKING =
  "(?:to\\s+cook|for\\s+(?:the\\s+)?cook(?:ing)?(?:\\s+(?:mode|view))?)";

/** Ingredients and/or steps, as a group ask names them. */
const LISTS =
  "(?:(?:the|its|their|all\\s+the)\\s+)?(?:ingredients?(?:\\s+lines)?|steps|instructions)(?:\\s+and\\s+(?:the\\s+)?(?:ingredients|steps|instructions))?";

/** The ready shapes, each with the recipes' words as its one group. */
const SHAPES: readonly RegExp[] = [
  /* "get the pernil ready to cook", "get my lasagna ready for cook mode",
   * "make the pernil cook-ready", "get X all set for the cook view" */
  new RegExp(
    `^${LEAD}(?:get|make|have|set)\\s+(.+?)\\s+(?:all\\s+)?(?:ready|set(?:\\s+up)?|prepped)\\s+${FOR_COOKING}$`,
  ),
  new RegExp(`^${LEAD}(?:get|make)\\s+(.+?)\\s+cook[- ]ready$`),
  /* "ready my lasagna for cook mode", "set up the pernil for cook mode" */
  new RegExp(
    `^${LEAD}(?:ready|prep|prepare|set\\s+up)\\s+(.+?)\\s+${FOR_COOKING}$`,
  ),
  /* "group the ingredients in the linzer cookies", "group the ingredients
   * and steps of X" */
  new RegExp(`^${LEAD}group\\s+${LISTS}\\s+(?:in|of|for|on)\\s+(.+)$`),
  /* "group the pernil's ingredients" */
  new RegExp(`^${LEAD}group\\s+(.+?)'s?\\s+${LISTS}$`),
  /* "split the linzer cookies into parts" */
  new RegExp(
    `^${LEAD}(?:split|break|divide)\\s+(.+?)\\s+(?:up\\s+)?into\\s+(?:its\\s+|their\\s+)?(?:parts|sections|components)$`,
  ),
  /* "add groups to the linzer cookies" */
  new RegExp(
    `^${LEAD}add\\s+(?:ingredient\\s+|step\\s+)?groups\\s+to\\s+(.+)$`,
  ),
];

/** What may close an ask: a reason ("so I can cook it tonight"), "please". */
const CLOSE =
  /(?:[\s,;]+(?:so|because|since|before)\b.*)?[\s,]*(?:please|thanks|thank you)?[\s.!?]*$/;

/** The recipes' words, cleaned: no "recipe" after them, no quotes. */
function cleanDishes(words: string): string {
  return words
    .replace(/^["“”']+|["“”']+$/g, "")
    .replace(/\s+recipes?$/, "")
    .replace(/^(?:both|all\s+of|each\s+of)\s+/, "")
    .trim();
}

/**
 * The recipes a ready ask names (65i2), or `undefined` when the ask is not
 * one: the whole ask is the ready ask, its verb first.
 */
export function readyAsk(prompt: string): ReadyAsk | undefined {
  const words = plainAsk(prompt).replace(CLOSE, "");
  for (const shape of SHAPES) {
    const match = shape.exec(words);
    if (!match) continue;
    const dishes = cleanDishes(match[1]);
    if (
      !dishes ||
      /^(?:it|this|that|them|these|those|this one)$/.test(dishes)
    ) {
      return undefined;
    }
    return { dishes };
  }
  return undefined;
}

/* ------------------------------------------------------------------ */
/* The outcome                                                          */
/* ------------------------------------------------------------------ */

/** One part of a recipe as the card shows it: its name, steps and lines. */
export interface ReadyPartView {
  /** The group's heading; "" for the steps or lines before the first. */
  name: string;
  /** Its steps, numbered as the cook view reads them (1-based). */
  steps: number[];
  /** Its ingredient lines, as read. */
  lines: string[];
}

/** One step given its ingredients, as the card shows it. */
export interface ReadyStepUses {
  number: number;
  /** The step's opening words. */
  text: string;
  uses: string[];
}

export interface ReadyTimesView {
  prepTime?: number;
  cookTime?: number;
}

/** One recipe readied (or already ready), as its card shows it. */
export interface ReadyRecipe {
  slug: string;
  name: string;
  /** The ask's words for it. */
  asked: string;
  /** How it was found: its slug, its name, every word of it, a close name. */
  how: DishHow;
  /** The held `recipe_update` (`call_plan_<n>`), when one was held. */
  call?: string;
  /** Held (or, unheld, written) without an error. */
  proposed: boolean;
  error?: string;
  /** Nothing to change: what is so is said, and nothing held. */
  already?: true;
  groups: {
    status: ReadyPartStatus;
    said: string;
    before: ReadyPartView[];
    after: ReadyPartView[];
    /** Ingredient lines were moved under their groups. */
    moved?: true;
  };
  uses: { status: ReadyPartStatus; said: string; steps: ReadyStepUses[] };
  times: {
    status: ReadyPartStatus;
    said: string;
    before: ReadyTimesView;
    after: ReadyTimesView;
    basis?: string;
  };
  cookView: { before: CookViewSummary; after: CookViewSummary };
  /** Who read it ("local model qwen3:8b"), when a model was asked. */
  model?: string;
}

/** What the ready intent did (the job's `outcome`). */
export interface ReadyOutcome {
  kind: "ready";
  recipes: ReadyRecipe[];
  /** Said, nothing held: a name not found, or more than one recipe. */
  notes: string[];
  /** The run wrote as it went (the CLI): nothing was held, and nothing written. */
  unheld?: true;
}

/* ------------------------------------------------------------------ */
/* Views                                                                */
/* ------------------------------------------------------------------ */

const headingText = (text: string) =>
  stepPlainText(text).replace(/:\s*$/, "").trim();

/** A recipe's parts as the card shows them, before or after. */
export function partsView(
  ingredients: readonly Ingredient[],
  instructions: readonly InstructionEntry[],
): ReadyPartView[] {
  /* Steps by group, in order. */
  const stepParts: { name: string; steps: number[] }[] = [];
  let number = 0;
  for (const entry of instructions) {
    if ("instructions" in entry) {
      stepParts.push({
        name: entry.name ?? "",
        steps: entry.instructions.map(() => (number += 1)),
      });
    } else {
      number += 1;
      const last = stepParts.at(-1);
      if (last && last.name === "") last.steps.push(number);
      else stepParts.push({ name: "", steps: [number] });
    }
  }
  /* Lines by heading, in order. */
  const lineParts: { name: string; lines: string[] }[] = [];
  for (const line of ingredients) {
    if (line.type === "heading") {
      lineParts.push({ name: headingText(line.ingredient), lines: [] });
      continue;
    }
    const text = stepPlainText(line.ingredient ?? "").trim();
    if (!text) continue;
    if (lineParts.length === 0) lineParts.push({ name: "", lines: [] });
    lineParts.at(-1)!.lines.push(text);
  }
  const named = (parts: readonly { name: string }[]) =>
    parts.filter((part) => part.name).length;
  if (named(stepParts) === 0 && named(lineParts) === 0) return [];
  /* Paired by name; what pairs with nothing stands alone. */
  const out: ReadyPartView[] = stepParts.map((part) => ({
    name: part.name,
    steps: part.steps,
    lines: [],
  }));
  for (const part of lineParts) {
    const twin = out.find(
      (each) => fold(each.name) === fold(part.name) && each.lines.length === 0,
    );
    if (twin) twin.lines = part.lines;
    else out.push({ name: part.name, steps: [], lines: part.lines });
  }
  return out.filter((part) => part.steps.length || part.lines.length);
}

/** "Steps 1–2", "step 3", "steps 1, 3 and 5". */
export function stepsWords(steps: readonly number[]): string {
  if (steps.length === 0) return "no steps";
  if (steps.length === 1) return `step ${steps[0]}`;
  const run = steps.every(
    (each, index) => index === 0 || each === steps[index - 1] + 1,
  );
  return run
    ? `steps ${steps[0]}–${steps.at(-1)}`
    : `steps ${namesWords(steps.map(String))}`;
}

const minutes = (value: number | undefined) =>
  typeof value === "number" && value > 0 ? value : undefined;

/* ------------------------------------------------------------------ */
/* Already ready                                                        */
/* ------------------------------------------------------------------ */

/**
 * Whether a recipe is ready with no model asked: its groups settled (both
 * lists grouped, or one part by code, or too few steps), every step known
 * in the cook view, its prep and cook times there — what is so, in words.
 */
export function alreadyReady(recipe: {
  ingredients: readonly Ingredient[];
  instructions: readonly InstructionEntry[];
  prepTime?: number;
  cookTime?: number;
}): { said: string[]; cookView: CookViewSummary } | undefined {
  const cookView = cookViewSummary(recipe.ingredients, recipe.instructions);
  if (cookView.steps === 0 || cookView.stepsKnown < cookView.steps) {
    return undefined;
  }
  const prep = minutes(recipe.prepTime);
  const cook = minutes(recipe.cookTime);
  if (!prep || !cook) return undefined;
  const code = inferGroupsByCode(recipe.ingredients, recipe.instructions);
  const groups =
    code.status === "already"
      ? `already grouped (${cookView.groups} ${cookView.groups === 1 ? "group" : "groups"})`
      : code.status === "one-part"
        ? "one part, no groups"
        : code.status === "empty"
          ? "too few steps to group"
          : undefined;
  if (!groups) return undefined;
  return {
    said: [
      groups,
      `${cookView.stepsKnown} of ${cookView.steps} ${cookView.steps === 1 ? "step knows its" : "steps know their"} ingredients`,
      `prep ${prep} min and cook ${cook} min are there`,
    ],
    cookView,
  };
}

/* ------------------------------------------------------------------ */
/* The run                                                              */
/* ------------------------------------------------------------------ */

/** The ask's example, for a note that asks for a recipe's name. */
const NAME_IT = "(“get the pernil ready to cook”)";

/** A recipe as the answer links it. */
const recipeLink = (recipe: { slug: string; name: string }) =>
  `[${recipe.name.replace(/[[\]]/g, "")}](/recipe/${recipe.slug})`;

/** What the run said about one dish that holds nothing, by its reading. */
function unfoundNote(reading: DishReading): string | undefined {
  if (!reading.found) {
    const hint = splitHint(reading.dish);
    /* "the pernil" alone, or "pernil" in a list: said the same way. */
    const dish = reading.dish.replace(/^(?:the|my|our|a|an)\s+/, "");
    return `I couldn't find a recipe called “${dish}”, so nothing is held for it.${hint ? ` ${hint}` : ""}`;
  }
  if ("ambiguous" in reading.found) {
    const names = reading.found.ambiguous
      .slice(0, 5)
      .map((row) => recipeLink(row));
    return `“${reading.dish}” could be more than one recipe — ${namesWords(names)}${reading.found.ambiguous.length > 5 ? " and more" : ""} — so nothing is held for it. Name the one you mean.`;
  }
  return undefined;
}

/** The proposal for one recipe: the task's model, or the tests' stand-ins. */
async function propose(
  run: IntentRun,
  slug: string,
  draft: Parameters<typeof import("../../curation/readyToCook").readyToCook>[0],
): Promise<ReadyProposal> {
  const { readyToCook } = await import("../../curation/readyToCook");
  const standIn = run.readyStandIn;
  if (standIn) {
    return readyToCook(draft, { ...standIn, usesWhenUnknown: true }, run.job);
  }
  /* 61b: the task's own model, decided once here as a `model.choose`
   * step — and on a Claude run (58h) Claude, never a local model. */
  const { withTaskModel } = await import("../../jobs/kinds");
  return withTaskModel(
    {
      kind: "ready",
      slug,
      contentDirectory: run.ctx.contentDirectory,
    },
    run.job,
    () => readyToCook(draft, { usesWhenUnknown: true }, run.job),
  );
}

/** One recipe readied: read, checked, proposed, held. */
async function readyOne(
  run: IntentRun,
  reading: DishReading & { found: { row: PlanRow } },
): Promise<ReadyRecipe> {
  const { row } = reading.found;
  const how: DishHow = reading.how ?? "name";
  const { recipe } = await getRecipe(run.ctx, row.slug);
  const ingredients = (recipe.ingredients ?? []) as Ingredient[];
  const instructions = (recipe.instructions ?? []) as InstructionEntry[];
  const name = recipe.name || row.name;
  const base = {
    slug: row.slug,
    name,
    asked: reading.dish,
    how,
  };
  const before = partsView(ingredients, instructions);
  const timesBefore: ReadyTimesView = {
    ...(minutes(recipe.prepTime) ? { prepTime: recipe.prepTime } : {}),
    ...(minutes(recipe.cookTime) ? { cookTime: recipe.cookTime } : {}),
  };

  /* 3. What's already so: no model asked, nothing held. */
  const ready = alreadyReady({
    ingredients,
    instructions,
    prepTime: recipe.prepTime,
    cookTime: recipe.cookTime,
  });
  if (ready) {
    run.say(`“${name}” is already ready to cook: nothing to ask.`);
    return {
      ...base,
      proposed: false,
      already: true,
      groups: {
        status: "nothing",
        said: ready.said[0].replace(/^./, (first) => first.toUpperCase()) + ".",
        before,
        after: before,
      },
      uses: {
        status: "nothing",
        said: `${ready.said[1].replace(/^./, (first) => first.toUpperCase())}.`,
        steps: [],
      },
      times: {
        status: "nothing",
        said: "The prep and cook times are there.",
        before: timesBefore,
        after: timesBefore,
      },
      cookView: { before: ready.cookView, after: ready.cookView },
    };
  }

  /* 4. The proposal, over the recipe exactly as read. */
  run.say(
    `Reading “${name}” for the cook view: its parts, what each step uses, its times.`,
  );
  const proposal = await propose(run, row.slug, {
    draft: {
      ...(recipe.source?.url ? { url: recipe.source.url } : {}),
      name,
      ingredients,
      instructions,
      ...(minutes(recipe.prepTime) ? { prepTime: recipe.prepTime } : {}),
      ...(minutes(recipe.cookTime) ? { cookTime: recipe.cookTime } : {}),
      ...(minutes(recipe.totalTime) ? { totalTime: recipe.totalTime } : {}),
      ...(recipe.recipeYield ? { recipeYield: recipe.recipeYield } : {}),
    },
  });
  const patch = proposal.patch;
  const afterLists = {
    ingredients: (patch.ingredients as Ingredient[] | undefined) ?? ingredients,
    instructions: (patch.instructions as InstructionEntry[] | undefined)
      ? normalizedSteps(patch.instructions as unknown[])
      : instructions,
  };
  const usesSteps: ReadyStepUses[] = (
    proposal.uses.status === "done" ? (proposal.uses.answers ?? []) : []
  )
    .filter((answer) => proposal.uses.steps?.includes(answer.number))
    .map((answer) => ({
      number: answer.number,
      text: shortStep(answer.text),
      uses: answer.uses.map((use) => stepPlainText(use)),
    }));
  const estimate = proposal.times.estimate;
  const timesAfter: ReadyTimesView = {
    ...timesBefore,
    ...(estimate?.values.prepTime !== undefined
      ? { prepTime: estimate.values.prepTime }
      : {}),
    ...(estimate?.values.cookTime !== undefined
      ? { cookTime: estimate.values.cookTime }
      : {}),
  };
  const model = proposal.modelUsed?.model
    ? `${proposal.modelUsed.use === "claude" ? "Claude" : "local model"} ${proposal.modelUsed.model}`
    : (proposal.uses.model ?? estimate?.model);
  const result: ReadyRecipe = {
    ...base,
    proposed: false,
    groups: {
      status: proposal.groups.status,
      said: proposal.groups.said,
      before,
      after:
        proposal.groups.status === "done"
          ? partsView(afterLists.ingredients, afterLists.instructions)
          : before,
      ...(proposal.groups.ingredients?.moved ? { moved: true as const } : {}),
    },
    uses: {
      status: proposal.uses.status,
      said: proposal.uses.said,
      steps: usesSteps,
    },
    times: {
      status: proposal.times.status,
      said: proposal.times.said,
      before: timesBefore,
      after: timesAfter,
      ...(estimate?.basis ? { basis: estimate.basis } : {}),
    },
    cookView: proposal.cookView,
    ...(model ? { model } : {}),
  };
  if (Object.keys(patch).length === 0) {
    return { ...result, already: true };
  }

  /* 5. One held update — or none on a run that writes as it goes. */
  if (!run.hold || !run.has("recipe_update")) return result;
  const changed = [
    proposal.groups.status === "done" ? "its groups" : undefined,
    proposal.uses.status === "done" ? "what its steps use" : undefined,
    proposal.times.status === "done" ? "its times" : undefined,
  ].filter((each): each is string => !!each);
  run.say(
    `Holding ${namesWords(changed)} for “${name}”: saved only on your OK.`,
  );
  const held = await run.tool(
    "recipe_update",
    { slug: row.slug, patch },
    { expectRecipe: readyFingerprint(recipe), name },
  );
  return {
    ...result,
    call: held.call,
    proposed: !held.isError,
    ...(held.isError && held.error ? { error: held.error } : {}),
  };
}

/** A patch's steps as entries (a string step is `{text}`). */
function normalizedSteps(steps: readonly unknown[]): InstructionEntry[] {
  const one = (step: unknown) =>
    typeof step === "string" ? { text: step } : (step as { text: string });
  return steps.map((entry) =>
    entry && typeof entry === "object" && "instructions" in entry
      ? {
          ...(entry as object),
          instructions: (
            (entry as { instructions: unknown[] }).instructions ?? []
          ).map(one),
        }
      : one(entry),
  ) as InstructionEntry[];
}

/** A step's opening words, for the card. */
function shortStep(text: string, max = 90): string {
  const plain = stepPlainText(text).replace(/\s+/g, " ").trim();
  if (plain.length <= max) return plain;
  const cut = plain.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 15))}…`;
}

export async function runReady(
  run: IntentRun,
): Promise<{ text: string; outcome: ReadyOutcome }> {
  const outcome: ReadyOutcome = { kind: "ready", recipes: [], notes: [] };
  if (!run.hold) outcome.unheld = true;
  const done = () => ({ text: readyAnswer(outcome, run.hold), outcome });

  /* 1. The ask, in code. */
  const ask = readyAsk(run.prompt);
  if (!ask) {
    outcome.notes.push(
      `I couldn't tell which recipe to get ready to cook, so I changed nothing. Name it ${NAME_IT}.`,
    );
    return done();
  }

  /* 2. The recipes, in code. */
  run.say(`Finding “${ask.dishes}” among your recipes.`);
  const rows: PlanRow[] = await readAllRecipeRows(run.ctx).then(
    (list) =>
      list.map((row) => ({ slug: row.slug, name: row.name, sub: false })),
    () => [],
  );
  const readings = dishesOnPlan(ask.dishes, rows);
  const found = new Map<string, DishReading & { found: { row: PlanRow } }>();
  for (const reading of readings) {
    const note = unfoundNote(reading);
    if (note) {
      outcome.notes.push(note);
      continue;
    }
    const sure = reading as DishReading & { found: { row: PlanRow } };
    if (!found.has(sure.found.row.slug)) found.set(sure.found.row.slug, sure);
  }
  if (found.size > READY_MAX) {
    outcome.notes.unshift(
      `That's ${found.size} recipes, and I get at most ${READY_MAX} ready at once, so I changed nothing. Ask for them a few at a time.`,
    );
    return done();
  }

  /* 3–5. Each recipe: already so, or proposed and held. */
  for (const reading of found.values()) {
    run.check();
    try {
      outcome.recipes.push(await readyOne(run, reading));
    } catch (error) {
      if (run.signal.aborted) throw error;
      const why = error instanceof Error ? error.message : String(error);
      outcome.notes.push(
        `${recipeLink(reading.found.row)} could not be read for the cook view (${why}), so nothing is held for it.`,
      );
    }
  }
  return done();
}

/* ------------------------------------------------------------------ */
/* The answer                                                           */
/* ------------------------------------------------------------------ */

/** "prep 40 min (estimated)". */
function timesWords(recipe: ReadyRecipe): string | undefined {
  const fields = (["prepTime", "cookTime"] as const).filter(
    (field) =>
      recipe.times.after[field] !== undefined &&
      recipe.times.before[field] === undefined,
  );
  if (fields.length === 0) return undefined;
  return fields
    .map(
      (field) =>
        `${field === "prepTime" ? "prep" : "cook"} ${recipe.times.after[field]} min (estimated)`,
    )
    .join(", ");
}

/** One recipe's line in the answer. */
function recipeLines(recipe: ReadyRecipe, hold: boolean): string[] {
  const link = recipeLink(recipe);
  const found =
    recipe.how === "words" || recipe.how === "close"
      ? ` (I took “${recipe.asked}” to be this one)`
      : "";
  if (recipe.already) {
    const so = [recipe.groups.said, recipe.uses.said, recipe.times.said]
      .map((said) => said.replace(/\.$/, ""))
      .map((said) => said.charAt(0).toLowerCase() + said.slice(1));
    return [
      `- ${link}${found} is already ready to cook: ${so.join("; ")}. Nothing held.`,
    ];
  }
  const changes = [
    recipe.groups.status === "done"
      ? `groups — ${namesWords(
          recipe.groups.after
            .filter((part) => part.name)
            .map((part) => `${part.name} (${stepsWords(part.steps)})`),
        )}`
      : undefined,
    recipe.uses.status === "done"
      ? `what ${stepsWords(recipe.uses.steps.map((step) => step.number))} ${recipe.uses.steps.length === 1 ? "uses" : "use"}`
      : undefined,
    timesWords(recipe),
  ].filter((each): each is string => !!each);
  const head = !hold
    ? `- ${link}${found}: ${changes.join("; ")} — not written: this run writes as it goes, and a recipe's update waits for your OK on the curator page (or \`recipes ready ${recipe.slug} --out patch.json\`, then \`recipes update ${recipe.slug} --file patch.json\`).`
    : recipe.proposed
      ? `- ${link}${found}: ${changes.join("; ")}. Held for your OK.`
      : `- ${link}${found}: ${changes.join("; ")} — could not be held${recipe.error ? `: ${recipe.error}` : ""}.`;
  return [
    head,
    `  Cook view now: ${cookViewWords(recipe.cookView.before)}; with these: ${cookViewWords(recipe.cookView.after)}.`,
  ];
}

/** The ready answer's Markdown, from what the run did. */
export function readyAnswer(outcome: ReadyOutcome, hold: boolean): string {
  const lines: string[] = [];
  for (const recipe of outcome.recipes)
    lines.push(...recipeLines(recipe, hold));
  const failed = outcome.recipes.flatMap((recipe) =>
    (["groups", "uses", "times"] as const)
      .filter((part) => recipe[part].status === "failed")
      .map((part) => `${recipe.name}: ${recipe[part].said}`),
  );
  const heads = [...outcome.notes, ...failed];
  if (lines.length === 0 && heads.length === 0)
    lines.push("Nothing to change.");
  if (heads.length > 0) {
    if (lines.length > 0) lines.push("");
    lines.push(`**Heads up:** ${heads.join(" ")}`);
  }
  return lines.join("\n");
}
