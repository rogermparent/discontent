/**
 * What "Read everything" would change, part by part, over the form as it is
 * now. Pure and browser-safe: the form runs it again whenever a part is left
 * out or taken back, and accepts exactly what it answered.
 *
 * **Laid over the form's values, never over what the read saw.** An empty
 * field is filled only while it is empty, a line is weighed or grouped only
 * where it still says the same words, a step's uses and prep groups only on a
 * step that still reads as it did. So typing done while the read ran is kept, and nothing it
 * changed is written over.
 *
 * **What starts taken.** Everything that adds something. What would replace
 * or take off something the recipe says already starts left out: the page's
 * own wording of a field that says something else, and the tags the recipe
 * reads against.
 *
 * The parts are laid in one order, each over the ones taken before it: the
 * page, the estimate, the groups, the grams, the step uses, the prep groups, the
 * tags.
 */
import type {
  Ingredient,
  Instruction,
  InstructionEntry,
  PrepGroup,
} from "recipe-website-common/controller/types";
import type { ImportedRecipe } from "recipe-website-common/util/importRecipeData";
import {
  fieldLines,
  lineDiff,
  sameEditValue,
  EDIT_FIELDS,
  type DiffRow,
  type EditField,
  type EditValues,
} from "recipe-website-common/util/editRequest";
import { ingredientChipLabel } from "recipe-website-common/components/Form/Instructions/stepChecks";
import { stripMarkup } from "recipe-website-common/util/ingredientNames";
import { applySourceGroups } from "recipe-website-common/util/lineGroups";
import { plainLine } from "recipe-website-common/components/Form/Ingredients/ingredientRows";
import {
  linesKept,
  storedUsesKept,
} from "recipe-website-common/util/stepGroups";
import {
  lineNames,
  resolveStepUses,
  stepSection,
  usesLine,
  usesName,
} from "recipe-website-common/util/stepIngredients";
import { stepPlainText } from "recipe-website-common/util/stepPlainText";
import { gramsSuggestion } from "recipe-website-common/util/suggestGrams";
import { prepWords } from "recipe-website-common/util/prepGroups";
import {
  fittingAnswers,
  stepChange,
  stepKey,
  usesChanges,
  type StepUsesAnswer,
} from "recipe-website-common/util/usesSuggestions";
import type { ReadAllLabel, ReadAllResult } from "../readAll";
import {
  applyEstimate,
  fillGaps,
  type EstimateField,
  type FillField,
} from "./fillGaps";
import { sourceDifferences } from "./sourceCompare";

/**
 * Where a part comes from, said on it: the page's own words, worked out by
 * code (the gram bank, the steps' own headings, the times), or a model's
 * guess.
 */
export type PartFrom = "page" | "worked-out" | "guess";

/** One change that reads better as a line of its own than as a diff. */
export interface PartChange {
  label: string;
  before?: string;
  after: string;
  /** Why, in a few words. */
  why?: string;
}

export interface ReviewPart {
  id: string;
  title: string;
  from: PartFrom;
  /** Who guessed. */
  model?: string;
  /** One sentence under the title. */
  note?: string;
  /** The lines before and after, or … */
  rows?: DiffRow[];
  /** … the changes one by one. */
  changes?: PartChange[];
  /** The page's picture. */
  picture?: string;
  /** Taken now. */
  taken: boolean;
  /** Starts left out: it replaces or takes off what is there. */
  replaces?: true;
}

/** The nutrition bank's part of an accept (it is no field of the recipe). */
export type NutritionValues = NonNullable<ReadAllResult["nutrition"]["values"]>;

export interface ReadAllReview {
  parts: ReviewPart[];
  /** The form's values with the parts taken laid in. */
  values: EditValues;
  /** The fields that change. */
  changed: EditField[];
  /** The page's picture or video, when taken. */
  imports: Pick<
    Partial<ImportedRecipe>,
    "imageImportUrl" | "images" | "videoImportUrl"
  >;
  nutrition: NutritionValues;
  /** Parts that could not be read, and why. */
  failed: { title: string; said: string }[];
}

/** What the form holds beside its values. */
export interface ReviewForm {
  values: EditValues;
  hasImage: boolean;
  hasVideo: boolean;
}

const FIELD_TITLES: Partial<Record<FillField, string>> = {
  description: "Description",
  recipeYield: "Yield",
  ingredients: "Ingredients",
  instructions: "Steps",
  prepTime: "Prep time",
  cookTime: "Cook time",
  totalTime: "Total time",
  drink: "Drink spec",
  notes: "Notes",
  image: "Picture",
  video: "Video",
};

const TIMES: readonly EstimateField[] = ["prepTime", "cookTime", "totalTime"];

/** A stored line as a person reads it, its scaling tags as their numbers. */
function readable(text: string): string {
  return plainLine(text).replace(/\s+/g, " ").trim();
}

/**
 * A field's before and after as a person reads them. Two values that differ
 * only in which numbers scale read the same: then the tags are shown.
 */
function rowsOf(field: EditField, before: unknown, after: unknown): DiffRow[] {
  const was = fieldLines(field, before);
  const now = fieldLines(field, after);
  const rows = lineDiff(was.map(readable), now.map(readable));
  return rows.some((row) => row.kind !== "same") ? rows : lineDiff(was, now);
}

function minutes(value: unknown): string {
  const n = typeof value === "number" ? value : 0;
  if (n < 60) return `${n} min`;
  return n % 60 ? `${Math.floor(n / 60)} h ${n % 60} min` : `${n / 60} h`;
}

/** Each step with its place, in reading order. */
function stepsOf(
  instructions: readonly InstructionEntry[],
): { entry: number; step: number; one: Instruction }[] {
  return instructions.flatMap((entry, i) =>
    "instructions" in entry
      ? (entry.instructions ?? []).map((one, j) => ({ entry: i, step: j, one }))
      : [{ entry: i, step: 0, one: entry }],
  );
}

/**
 * The answers where their steps are now: the read's groups may have been left
 * out, which moves every step's place but not its turn or its words.
 */
function placeAnswers(
  instructions: readonly InstructionEntry[],
  answers: readonly StepUsesAnswer[],
): StepUsesAnswer[] {
  const steps = stepsOf(instructions);
  const taken = new Set<number>();
  return answers.flatMap((answer) => {
    const says = (at: number) =>
      !taken.has(at) &&
      !!steps[at] &&
      stepKey(steps[at].one.text) === stepKey(answer.text);
    const turn = answer.number - 1;
    const at = says(turn) ? turn : steps.findIndex((_, index) => says(index));
    if (at < 0) return [];
    taken.add(at);
    return [{ ...answer, entry: steps[at].entry, step: steps[at].step }];
  });
}

/**
 * Steps whose stored ingredients, and their prep groups', still mean the same
 * lines once the lines' own words changed (grams put in): a name that no
 * longer finds its line is written anew.
 */
export function keepUses(
  instructions: readonly InstructionEntry[],
  before: readonly Ingredient[],
  after: readonly Ingredient[],
): InstructionEntry[] {
  const was = lineNames(before);
  const now = lineNames(after);
  const kept = (one: Instruction, section: string): Instruction => {
    const named = (names: readonly string[]) =>
      names.map((name) => {
        const line = usesLine(before, name, section, was);
        if (
          line === undefined ||
          usesLine(after, name, section, now) === line
        ) {
          return name;
        }
        return usesName(
          after,
          line,
          ingredientChipLabel(after[line]),
          section,
          now,
        );
      });
    const next: Instruction = {
      ...one,
      ...(Array.isArray(one.uses) ? { uses: named(one.uses) } : {}),
      ...(Array.isArray(one.prep)
        ? {
            prep: one.prep.map((group) =>
              group.uses ? { ...group, uses: named(group.uses) } : group,
            ),
          }
        : {}),
    };
    return JSON.stringify(next) === JSON.stringify(one) ? one : next;
  };
  return instructions.map((entry) => {
    const section = stepSection(entry);
    return "instructions" in entry
      ? {
          ...entry,
          instructions: (entry.instructions ?? []).map((one) =>
            kept(one, section),
          ),
        }
      : kept(entry, section);
  });
}

/** `instructions` with the groups of the steps `groups` names (entry:step). */
function withPrep(
  instructions: readonly InstructionEntry[],
  groups: ReadonlyMap<string, PrepGroup[]>,
): InstructionEntry[] {
  const given = <T extends Instruction>(one: T, at: string): T => {
    const prep = groups.get(at);
    return prep ? { ...one, prep } : one;
  };
  return instructions.map((entry, i) =>
    "instructions" in entry
      ? {
          ...entry,
          instructions: (entry.instructions ?? []).map((one, j) =>
            given(one, `${i}:${j}`),
          ),
        }
      : given(entry, `${i}:0`),
  );
}

function stepAt(
  instructions: readonly InstructionEntry[],
  { entry, step }: Pick<StepUsesAnswer, "entry" | "step">,
): Instruction | undefined {
  const at = instructions[entry];
  return at && "instructions" in at ? at.instructions?.[step] : at;
}

function short(text: string, max = 90): string {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

function labelWords(label: ReadAllLabel | undefined): string {
  if (!label) return "";
  const lines = `${label.counted} of ${label.of} lines counted`;
  return label.kcal ? `${label.kcal} kcal a ${label.noun}, ${lines}` : lines;
}

/** The review of `result` over `form`, with the person's own picks. */
export function reviewReadAll(
  result: ReadAllResult,
  form: ReviewForm,
  picks: Readonly<Record<string, boolean>> = {},
  /** A tag as the person reads it; and the tag's own term. */
  tagLabel: (tag: string) => string = (tag) => tag,
): ReadAllReview {
  const parts: ReviewPart[] = [];
  const add = (
    part: Omit<ReviewPart, "taken">,
    /** Lay it when it is taken. */
    take: () => void,
  ) => {
    const taken = picks[part.id] ?? !part.replaces;
    parts.push({ ...part, taken });
    if (taken) take();
  };
  let values: EditValues = { ...form.values };
  const imports: ReadAllReview["imports"] = {};
  const source = result.page.source ?? {};

  /* 1. The page: what it has for the fields that are empty. */
  const { recipe: filled, filled: fields } = fillGaps(
    { ...values, drink: blankDrink(values) } as Partial<ImportedRecipe>,
    source,
    {
      keep: [
        ...(form.hasImage ? (["image"] as const) : []),
        ...(form.hasVideo ? (["video"] as const) : []),
      ],
    },
  );
  const pageTimes = fields.filter((field) =>
    (TIMES as readonly string[]).includes(field),
  );
  for (const field of fields) {
    if (field === "image" || field === "video") {
      const image = field === "image";
      add(
        {
          id: `page-${field}`,
          title: FIELD_TITLES[field]!,
          from: "page",
          ...(image
            ? { picture: filled.imageImportUrl }
            : {
                changes: [
                  { label: "Video", after: filled.videoImportUrl ?? "" },
                ],
              }),
        },
        () => {
          if (image) {
            imports.imageImportUrl = filled.imageImportUrl;
            if (filled.images) imports.images = filled.images;
          } else {
            imports.videoImportUrl = filled.videoImportUrl;
          }
        },
      );
      continue;
    }
    if (pageTimes.includes(field)) {
      if (field !== pageTimes[0]) continue;
      add(
        {
          id: "page-times",
          title: "Times",
          from: "page",
          changes: pageTimes.map((time) => ({
            label: FIELD_TITLES[time]!,
            before: "empty",
            after: minutes(filled[time]),
          })),
        },
        () => {
          for (const time of pageTimes) put(time as EditField, filled[time]);
        },
      );
      continue;
    }
    const value =
      field === "drink"
        ? { ...values.drink, ...filled.drink }
        : (filled[field] as unknown);
    add(
      {
        id: `page-${field}`,
        title: FIELD_TITLES[field]!,
        from: "page",
        rows: rowsOf(field, values[field], value),
      },
      () => put(field, value),
    );
  }

  /* … and where it says something else than a field that is not. */
  for (const { field, value } of sourceDifferences(form.values, source)) {
    const rows = rowsOf(field, values[field], value);
    add(
      {
        id: `other-${field}`,
        title: `${FIELD_TITLES[field]}: the page's own`,
        from: "page",
        note: "Replaces what your recipe says now.",
        rows,
        replaces: true,
      },
      () => put(field, value),
    );
  }

  /* 2. The estimate, on what is empty still. */
  const estimate = result.times.estimate;
  if (estimate) {
    const lay = (only: readonly EstimateField[]) => {
      const wanted = Object.fromEntries(
        Object.entries(estimate.values).filter(([field]) =>
          (only as readonly string[]).includes(field),
        ),
      );
      return applyEstimate(
        { ...values, drink: undefined } as Partial<ImportedRecipe>,
        wanted,
      );
    };
    const times = lay(TIMES);
    if (times.estimated.length > 0) {
      add(
        {
          id: "guess-times",
          title: "Times",
          from: "guess",
          model: estimate.model,
          note: estimate.basis,
          changes: times.estimated.map((field) => ({
            label: FIELD_TITLES[field]!,
            before: "empty",
            after: `about ${minutes(times.recipe[field])}`,
          })),
        },
        () => {
          for (const field of times.estimated) put(field, times.recipe[field]);
        },
      );
    }
    const amount = lay(["recipeYield"]);
    if (amount.estimated.length > 0) {
      add(
        {
          id: "guess-yield",
          title: "Yield",
          from: "guess",
          model: estimate.model,
          rows: rowsOf(
            "recipeYield",
            values.recipeYield,
            amount.recipe.recipeYield,
          ),
        },
        () => put("recipeYield", amount.recipe.recipeYield),
      );
    }
  }

  /* 3. Groups: headings around the lines, no line changed. One part. */
  const groups = result.groups.groups;
  if (groups && result.groups.status === "done") {
    const lists = {
      ingredients: values.ingredients,
      instructions: values.instructions,
    };
    const applied = applySourceGroups(lists, groups);
    const next = {
      ingredients: applied.ingredients.list ?? lists.ingredients,
      instructions: applied.steps.list ?? lists.instructions,
    };
    if (
      applied.changed &&
      linesKept(lists, next) &&
      storedUsesKept(lists, next)
    ) {
      const moved = applied.ingredients.moved || applied.steps.moved;
      add(
        {
          id: "groups",
          title: "Groups",
          from:
            groups.how === "card"
              ? "page"
              : groups.how === "steps"
                ? "worked-out"
                : "guess",
          ...(groups.how === "model" || groups.how === "steps-model"
            ? { model: groups.by }
            : {}),
          note: `Headings only: no line is reworded${moved ? ", and lines move under the group that uses them" : ""}.`,
          changes: [
            ...groupChange(
              "Ingredients",
              ingredientGroups(next.ingredients),
              next.ingredients !== lists.ingredients,
            ),
            ...groupChange(
              "Steps",
              stepGroups(next.instructions),
              next.instructions !== lists.instructions,
            ),
          ],
        },
        () => {
          put("ingredients", next.ingredients);
          put("instructions", next.instructions);
        },
      );
    }
  }

  /* 4. Grams: the bank's and the model's, each its own part. */
  for (const by of ["bank", "model"] as const) {
    const wanted = new Map(
      (result.grams.lines ?? [])
        .filter((line) => line.source === by)
        .map((line) => [line.text, line]),
    );
    const lines = values.ingredients;
    const made = lines.flatMap((line, index) => {
      const found =
        line.type === "heading" ? undefined : wanted.get(line.ingredient);
      const one = found
        ? gramsSuggestion(lines, index, found.grams, by, found.why)
        : undefined;
      return one ? [one] : [];
    });
    if (made.length === 0) continue;
    const after = new Map(made.map((one) => [one.line, one.after]));
    const next = lines.map((line, index) =>
      after.has(index) ? { ...line, ingredient: after.get(index)! } : line,
    );
    add(
      {
        id: `grams-${by}`,
        title: "Grams",
        from: by === "bank" ? "worked-out" : "guess",
        ...(by === "model" && result.grams.model
          ? { model: result.grams.model }
          : {}),
        note:
          by === "bank"
            ? "From your table of what a cup weighs."
            : "For lines your table can't weigh.",
        changes: made.map((one) => ({
          label: readable(one.before),
          after: `${one.grams} g`,
          ...(by === "model" ? { why: one.why } : {}),
        })),
      },
      () => {
        put("instructions", keepUses(values.instructions, lines, next));
        put("ingredients", next);
      },
    );
  }

  /* 5. What each step uses, on the steps that store no list; then what is
   * measured out together, on the steps with no group of their own. */
  if (result.uses.answers?.length && result.uses.model) {
    const model = result.uses.model;
    /* The names were made over the lines without their new grams. */
    const bare = withoutGrams(values.ingredients, result);
    const read = placeAnswers(values.instructions, result.uses.answers).map(
      (answer) => {
        const section = stepSection(values.instructions[answer.entry]);
        const named = (names: readonly string[]) =>
          names.map((name) => {
            const line = usesLine(bare, name, section);
            return line === undefined ||
              usesLine(values.ingredients, name, section) === line
              ? name
              : usesName(
                  values.ingredients,
                  line,
                  ingredientChipLabel(values.ingredients[line]),
                  section,
                );
          });
        return {
          ...answer,
          uses: named(answer.uses),
          ...(answer.prep
            ? {
                prep: answer.prep.map((group) =>
                  group.uses ? { ...group, uses: named(group.uses) } : group,
                ),
              }
            : {}),
        };
      },
    );
    const stepWords = (answer: StepUsesAnswer) =>
      `Step ${answer.number}: ${short(stepPlainText(answer.text), 60)}`;
    const next = usesChanges(
      values.ingredients,
      values.instructions,
      read.map((answer) => ({ ...answer, prep: undefined })),
    );
    if (next.changed.length > 0) {
      add(
        {
          id: "uses",
          title: "What each step uses",
          from: "guess",
          model,
          note: "Shown beside the step in the cook view.",
          changes: next.changed.map((answer) => ({
            label: stepWords(answer),
            after: answer.uses.map(stripMarkup).join(", ") || "nothing new",
          })),
        },
        () => put("instructions", next.instructions),
      );
    }
    /* A group holds its step's own lines: a step whose list was left out, and
     * that shows other lines, is given none. */
    const shown = resolveStepUses(
      values.ingredients,
      values.instructions,
    ).lines;
    const grouped = fittingAnswers(
      values.ingredients,
      values.instructions,
      read,
    ).filter((answer) => {
      const change = stepChange(
        stepAt(values.instructions, answer),
        shown[answer.entry]?.[answer.step],
        answer,
      );
      return change?.prep && !change.uses;
    });
    if (grouped.length > 0) {
      add(
        {
          id: "prep",
          title: "Prep groups",
          from: "guess",
          model,
          note: "What to measure out together before you start, and what it goes into.",
          changes: grouped.flatMap((answer) =>
            answer.prep!.map((group) => ({
              label: `Step ${answer.number}`,
              after: prepWords({
                ...group,
                uses: (group.uses ?? answer.uses).map(stripMarkup),
              }),
            })),
          ),
        },
        () =>
          put(
            "instructions",
            withPrep(
              values.instructions,
              new Map(
                grouped.map((answer) => [
                  `${answer.entry}:${answer.step}`,
                  answer.prep!,
                ]),
              ),
            ),
          ),
      );
    }
  }

  /* 6. Tags. */
  const has = (tag: string) => values.tags.includes(tag);
  const tagsToAdd = (result.tags.add ?? []).filter(({ tag }) => !has(tag));
  if (tagsToAdd.length > 0) {
    add(
      {
        id: "tags",
        title: "Tags",
        from: tagsToAdd.every(({ why }) => why.startsWith("the page"))
          ? "page"
          : "worked-out",
        changes: tagsToAdd.map(({ tag, why }) => ({
          label: "Add",
          after: tagLabel(tag),
          why,
        })),
      },
      () => put("tags", [...values.tags, ...tagsToAdd.map(({ tag }) => tag)]),
    );
  }
  const doubts = (result.tags.doubts ?? []).filter(({ tag }) => has(tag));
  if (doubts.length > 0) {
    add(
      {
        id: "tags-off",
        title: "Tags to take off",
        from: "worked-out",
        changes: doubts.map(({ tag, why }) => ({
          label: "Take off",
          after: tagLabel(tag),
          why,
        })),
        replaces: true,
      },
      () =>
        put(
          "tags",
          values.tags.filter(
            (tag) => !doubts.some((doubt) => doubt.tag === tag),
          ),
        ),
    );
  }

  /* 7. Nutrition: the bank's, not the recipe's. */
  let nutrition: NutritionValues = [];
  const looked = result.nutrition.values ?? [];
  if (looked.length > 0) {
    add(
      {
        id: "nutrition",
        title: "Nutrition",
        from: "guess",
        ...(result.nutrition.model ? { model: result.nutrition.model } : {}),
        note: "Kept in your nutrition values, for every recipe that uses them.",
        changes: [
          {
            label: "This recipe's label",
            before: labelWords(result.nutrition.before),
            after: labelWords(result.nutrition.after),
          },
          ...looked.map((value) => ({
            label: value.key,
            after: [
              value.per100g ? `${value.per100g.kcal} kcal per 100 g` : "",
              ...Object.entries(value.each ?? {}).map(
                ([word, grams]) => `one ${word} is ${grams} g`,
              ),
            ]
              .filter(Boolean)
              .join(", "),
          })),
        ],
      },
      () => {
        nutrition = looked;
      },
    );
  }

  const failed = (
    [
      ["The page", result.page],
      ["Times and yield", result.times],
      ["Groups", result.groups],
      ["What each step uses, and prep groups", result.uses],
      ["Grams", result.grams],
      ["Nutrition", result.nutrition],
      ["Tags", result.tags],
    ] as const
  )
    .filter(([, part]) => part.status === "failed")
    .map(([title, part]) => ({ title, said: part.said }));

  return {
    /* What replaces something comes last, apart from what only adds. */
    parts: [
      ...parts.filter((part) => !part.replaces),
      ...parts.filter((part) => part.replaces),
    ],
    values,
    changed: EDIT_FIELDS.filter(
      (field) => !sameEditValue(values[field], form.values[field]),
    ),
    imports,
    nutrition,
    failed,
  };

  function put(field: EditField, value: unknown) {
    values = { ...values, [field]: value };
  }
}

/** A drink spec with nothing in it is none (the form always holds one). */
function blankDrink(values: EditValues) {
  return Object.values(values.drink).some((part) => part.trim())
    ? values.drink
    : undefined;
}

/** The lines as the read saw them: its own grams taken out again. */
function withoutGrams(
  lines: readonly Ingredient[],
  result: ReadAllResult,
): Ingredient[] {
  const before = new Map<string, string>();
  for (const { text, grams, source, why } of result.grams.lines ?? []) {
    const made = gramsSuggestion([{ ingredient: text }], 0, grams, source, why);
    if (made) before.set(made.after, text);
  }
  return lines.map((line) => {
    const text = before.get(line.ingredient);
    return text === undefined ? line : { ...line, ingredient: text };
  });
}

/** Each heading with how many lines it holds. */
function ingredientGroups(lines: readonly Ingredient[]): string[] {
  const out: { name: string; n: number }[] = [];
  let loose = 0;
  for (const line of lines) {
    if (line.type === "heading") {
      out.push({
        name: readable(line.ingredient).replace(/\s*:$/, ""),
        n: 0,
      });
    } else if (out.length > 0) out[out.length - 1].n += 1;
    else loose += 1;
  }
  return groupWords(out, loose, "line");
}

function stepGroups(entries: readonly InstructionEntry[]): string[] {
  const out: { name: string; n: number }[] = [];
  let loose = 0;
  for (const entry of entries) {
    if ("instructions" in entry) {
      out.push({ name: entry.name, n: entry.instructions?.length ?? 0 });
    } else loose += 1;
  }
  return groupWords(out, loose, "step");
}

function groupWords(
  groups: readonly { name: string; n: number }[],
  loose: number,
  noun: string,
): string[] {
  const many = (n: number) => `${n} ${noun}${n === 1 ? "" : "s"}`;
  return [
    ...groups.map(({ name, n }) => `${name} (${many(n)})`),
    ...(loose > 0 ? [`no group (${many(loose)})`] : []),
  ];
}

function groupChange(
  label: string,
  groups: readonly string[],
  changed: boolean,
): PartChange[] {
  return changed
    ? [{ label, before: "one list", after: groups.join(", ") }]
    : [];
}
