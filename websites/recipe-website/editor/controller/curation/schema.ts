/**
 * What a caller may hand this layer, and what it becomes.
 *
 * The browser forms have `parseFormData.ts`; JSON callers have this. The two
 * are deliberately separate schemas over the same content types, because the
 * inputs differ in kind: `FormData` is all strings and cannot carry an empty
 * array (T11), while a JSON body carries real numbers, real arrays, and
 * `null` — which is the one thing a form can never say and the one thing a
 * *patch* needs, since "clear this field" and "leave it alone" are different
 * intents.
 *
 * Everything is `.strict()` on purpose. A typo'd key in a hand-written or
 * agent-written JSON file is the failure this layer is most likely to see, and
 * `Recipe` has an index signature — so a silently accepted `tag:` or
 * `ingredents:` would be written verbatim into `recipe.json` and never noticed.
 */
import {
  FILL_COUNT_MAX,
  FILL_NAME_MAX,
  FILL_VALUE_MAX,
} from "recipe-website-common/util/fills";
import { createIngredient } from "recipe-website-common/util/parseIngredients";
import {
  DRINK_METHODS,
  type DrinkSpec,
} from "recipe-website-common/controller/types";
import type {
  GroupItem,
  Ingredient,
  Instruction,
  InstructionEntry,
  InstructionGroup,
} from "recipe-website-common/controller/types";
import { AISLES } from "recipe-website-common/util/aisles";
import type { PageNutrient } from "recipe-website-common/util/pageNutrition";
import { SCALE_MESSAGE, isValidScale } from "recipe-website-common/util/scale";
import {
  PLAN_COOK_ID,
  PLAN_COOK_ID_MAX,
  PLAN_DAY_MAX,
  PLAN_MEAL_MAX,
  PLAN_PORTIONS_MAX,
  planLinkProblem,
} from "recipe-website-common/util/planDayItems";
import { STORE_ID_PATTERN } from "recipe-website-common/util/shoppingTypes";
import {
  ASKABLE_UNITS,
  MERGE_ID_PATTERN,
  MERGE_LIMITS,
} from "recipe-website-common/util/shoppingMerges";
import { featureKey } from "recipe-website-common/components/MakePage/kinds";
import { isCookedDay } from "recipe-website-common/util/cookedEntry";
import { patternError } from "recipe-website-common/util/matchers";
import {
  choiceProblems,
  everySet,
} from "recipe-website-common/util/choiceChecks";
import {
  LAYER_ID_PATTERN,
  LAYER_ITEM_ID_PATTERN,
  LAYER_LIMITS,
} from "recipe-website-common/util/shoppingLayers";
import {
  USES_MAX_NAMES,
  USES_MAX_NAME_LENGTH,
} from "recipe-website-common/util/stepIngredients";
import {
  PREP_GROUPS_MAX,
  PREP_NAME_MAX,
  PREP_NOTE_MAX,
  cleanPrep,
} from "recipe-website-common/util/prepGroups";
import {
  NOTES_MAX,
  NOTE_MAX_CHARS,
  cleanNotes,
} from "recipe-website-common/util/recipeNotes";
import { z } from "zod";
import { ValidationError, issuesOf } from "./errors";

/**
 * A date as an epoch integer, or as anything `Date.parse` understands.
 *
 * The retry with a `Z` suffix mirrors `packages/cms/forms/schema/dateEpoch.ts`,
 * which is what the browser forms use: a bare `2026-05-04T18:30` from a
 * datetime-local input is parsed by `Date.parse` as *local* time, and the forms
 * have always pinned it to UTC. Trying the string as given first is the
 * addition — a caller that writes `2026-05-04T18:30:00Z` or an RFC 2822 date
 * means exactly what it says.
 */
export const EpochSchema = z.union([
  z.number().int(),
  z.string().transform((value, ctx) => {
    const direct = Date.parse(value);
    if (!Number.isNaN(direct)) return direct;
    const asUtc = Date.parse(`${value}Z`);
    if (!Number.isNaN(asUtc)) return asUtc;
    ctx.addIssue({ code: "custom", message: "Invalid Date" });
    return z.NEVER;
  }),
]);

/**
 * A set of alternatives' label (45e, G1): "Then make", "Frosting". Trimmed,
 * and never blank — a blank one would be no set at all, so it is refused
 * rather than stored.
 */
const ChoiceLabelSchema = z.string().trim().min(1).max(80);

/**
 * A line's fill-in (65k2): a named blank, by the default words the line
 * has ("jam", "raspberry"), which a plan row fills in.
 */
export const IngredientFillSchema = z.strictObject({
  name: z.string().trim().min(1, "A fill-in needs a name").max(FILL_NAME_MAX),
  words: z
    .string()
    .trim()
    .min(1, "A fill-in needs the words it stands for")
    .max(FILL_VALUE_MAX),
});

const IngredientObjectSchema = z
  .strictObject({
    ingredient: z.string(),
    type: z.literal("heading").optional(),
    /** Ties a heading's lines to the option it names (45e). */
    choice: ChoiceLabelSchema.optional(),
    /** 65k2: the line's fill-ins. */
    fills: z.array(IngredientFillSchema).max(FILL_COUNT_MAX).optional(),
  })
  /* 65k2: a fill-in whose words aren't in the line (a line reworded, a
   * heading) is dropped by the write with a warning, never refused here:
   * resending the lines after a reword must still save
   * (`curation/recipes.ts`). */
  .refine((line) => line.choice === undefined || line.type === "heading", {
    message: '`choice` goes on a heading (`type: "heading"`)',
    path: ["choice"],
  });

/** A line of ingredients is either prose or an already-shaped `Ingredient`. */
export const IngredientInputSchema = z.union([
  z.string(),
  IngredientObjectSchema,
]);

/** Names of a step's ingredient lines, as `uses` holds them. */
const stepLineNames = (field: string) =>
  z
    .array(
      z
        .string()
        .trim()
        .min(1, { error: `A step's \`${field}\` names can't be blank` })
        .max(USES_MAX_NAME_LENGTH, {
          error: `A step's \`${field}\` name is too long`,
        }),
    )
    .max(USES_MAX_NAMES, {
      error: `A step's \`${field}\` lists too many names`,
    });

/**
 * One of a step's prep groups: ingredients measured out together before
 * cooking starts, with a name, a note, or both.
 */
export const PrepGroupSchema = z.strictObject({
  name: z.string().trim().max(PREP_NAME_MAX).optional(),
  note: z.string().trim().max(PREP_NOTE_MAX).optional(),
  uses: stepLineNames("prep").optional(),
});

const InstructionObjectSchema = z.strictObject({
  name: z.string().optional(),
  text: z.string(),
  /**
   * The ingredient lines the step brings in (47f), by name ("heavy cream"),
   * in order: it replaces the guess from the step's text. `[]` is a step
   * that brings nothing in. A name no ingredient line goes by is not an
   * error here — the list may be written before the lines are — and shows
   * nowhere but the edit form.
   */
  uses: stepLineNames("uses").optional(),
  /** Its lines in named groups, to measure out up front. */
  prep: z.array(PrepGroupSchema).max(PREP_GROUPS_MAX).optional(),
});

/**
 * An option's time (46f): whole minutes, none negative. A 0 is no time —
 * dropped, as the form drops a blank one, so it is never stored.
 */
const OptionMinutesSchema = z
  .number()
  .int()
  .min(0)
  .transform((minutes) => minutes || undefined);

const InstructionGroupSchema = z.strictObject({
  name: z.string(),
  instructions: z.array(InstructionObjectSchema),
  /**
   * Alternatives (45e, G1): consecutive groups with the same `choice` are one
   * set the reader picks an option of; the group's `name` is the option's.
   */
  choice: ChoiceLabelSchema.optional(),
  /** An option's own yield ("8 bagels"). */
  recipeYield: z.string().optional(),
  /** An option's own times in minutes (46f): the recipe's when it is made. */
  prepTime: OptionMinutesSchema.optional(),
  cookTime: OptionMinutesSchema.optional(),
  totalTime: OptionMinutesSchema.optional(),
});

/**
 * A write's steps judged by the edit form's rules for alternatives (45e2,
 * `choiceProblems`), every set as worked on: a label two sets share, a set
 * of one, an option with no name or a name its set has twice is a
 * `validation` error in the form's words. Only a write that carries
 * `instructions` is judged.
 */
function checkChoices(
  instructions: readonly unknown[] | null | undefined,
  ctx: z.RefinementCtx,
): void {
  if (!instructions) return;
  const entries = instructions as InstructionEntry[];
  for (const problem of choiceProblems(entries, everySet(entries))) {
    ctx.addIssue({
      code: "custom",
      path: [problem.index, problem.field],
      message: problem.message,
    });
  }
}

/*
 * Group before step: both shapes carry `name`, and only the group carries
 * `instructions`, so trying the narrower one first is what keeps a group from
 * failing as a step with a missing `text`.
 */
export const InstructionInputSchema = z.union([
  z.string(),
  InstructionGroupSchema,
  InstructionObjectSchema,
]);

const TimelineEventSchema = z.looseObject({
  name: z.string().optional(),
  activeTime: z.boolean(),
  defaultLength: z.number(),
  minLength: z.number().optional(),
  maxLength: z.number().optional(),
});

const TimelineSchema = z.looseObject({
  name: z.string().optional(),
  events: z.array(TimelineEventSchema),
  default_offset: z.number().optional(),
  note: z.string().optional(),
});

const SourceSchema = z.strictObject({
  url: z.string().min(1),
  name: z.string().optional(),
  author: z.string().optional(),
});

const optionalTrimmed = z
  .string()
  .optional()
  .transform((value) => value?.trim() || undefined);

/**
 * The drink spec (25a). Strict like everything here, so a `glas` typo fails
 * rather than landing in `recipe.json`. Blank parts are dropped, and a block
 * with nothing left becomes `null` — which `buildRecipeWrite`'s `put` treats as
 * "clear", so in a patch `{}` and `null` mean the same thing and neither ever
 * stores an empty object (D3/D4). It is a whole-object value: a patch's `drink`
 * replaces the stored one, it does not merge into it.
 */
export const DrinkSpecSchema = z
  .strictObject({
    method: z.enum(DRINK_METHODS).optional(),
    glass: optionalTrimmed,
    ice: optionalTrimmed,
    garnish: optionalTrimmed,
  })
  .transform((drink): DrinkSpec | null => {
    const kept = Object.fromEntries(
      Object.entries(drink).filter(([, value]) => value !== undefined),
    ) as DrinkSpec;
    return Object.keys(kept).length > 0 ? kept : null;
  });

/**
 * A recipe's notes (47j): each one note, markdown, at most `NOTE_MAX_CHARS`
 * long, at most `NOTES_MAX` of them; trimmed, and blank ones dropped — so
 * `[]` (or only blanks) is no notes, and a patch's `[]` clears them.
 */
export const NotesSchema = z
  .array(
    z.string().max(NOTE_MAX_CHARS, {
      error: `A note is at most ${NOTE_MAX_CHARS.toLocaleString("en-US")} characters`,
    }),
  )
  .max(NOTES_MAX, { error: `At most ${NOTES_MAX} notes` })
  .transform((notes) => cleanNotes(notes));

/** One nutrient a serving, in the label's unit (kcal, g or mg). */
const nutrientAmount = () => z.number().nonnegative().optional();

/**
 * A page label sent with a write (59b, Roger's c01): verified, never stored
 * as sent — the write reads the recipe's source page again and stores what
 * it publishes (`labelForWrite`, D2), refusing values that differ beyond
 * the label's rounding. `readAt` and `lessThan` are taken so `recipe_get`'s
 * label can be sent back, and ignored: the page's reading sets them.
 */
export const PageLabelInputSchema = z
  .strictObject({
    source: z.literal("page").optional(),
    perServing: z
      .strictObject({
        kcal: nutrientAmount(),
        fat: nutrientAmount(),
        satFat: nutrientAmount(),
        transFat: nutrientAmount(),
        unsatFat: nutrientAmount(),
        cholesterol: nutrientAmount(),
        sodium: nutrientAmount(),
        carbs: nutrientAmount(),
        fiber: nutrientAmount(),
        sugars: nutrientAmount(),
        protein: nutrientAmount(),
        potassium: nutrientAmount(),
        calcium: nutrientAmount(),
        iron: nutrientAmount(),
      } satisfies Record<PageNutrient, unknown>)
      .refine(
        (values) => Object.values(values).some((value) => value !== undefined),
        { error: "A page label states at least one nutrient" },
      ),
    servingSize: z.string().optional(),
    readAt: z.number().optional(),
    lessThan: z.record(z.string(), z.boolean()).optional(),
  })
  .describe(
    "The source page's own nutrition label, a serving (kcal, g, mg). Checked: the write reads source.url again and stores what that page publishes.",
  );

export type PageLabelInput = z.infer<typeof PageLabelInputSchema>;

export const RecipeInputSchema = z.strictObject({
  name: z.string().min(1, "A recipe needs a name"),
  slug: z.string().optional(),
  date: EpochSchema.optional(),
  description: z.string().optional(),
  tags: z.array(z.string()).optional(),
  prepTime: z.number().optional(),
  cookTime: z.number().optional(),
  totalTime: z.number().optional(),
  recipeYield: z.string().optional(),
  ingredients: z.array(IngredientInputSchema).optional(),
  instructions: z
    .array(InstructionInputSchema)
    .superRefine(checkChoices)
    .optional(),
  timelines: z.array(TimelineSchema).optional(),
  source: SourceSchema.optional(),
  drink: DrinkSpecSchema.optional(),
  /** The recipe's own notes (47j), after the steps. */
  notes: NotesSchema.optional(),
  /** The source page's label (59b): verified against the page, never stored as sent. */
  nutrition: PageLabelInputSchema.optional(),
  /** Downloaded into the recipe's uploads directory, never stored verbatim. */
  imageImportUrl: z.string().optional(),
  /** A video the site links rather than hosts. */
  videoUrl: z.string().optional(),
  videoImportUrl: z.string().optional(),
  /** The source page has a video this recipe doesn't embed (71b). */
  pageVideo: z.boolean().optional(),
});

/** The fields a patch takes `null` for: on a create, `null` is "none" (47h). */
const NONE_ON_CREATE = [
  "description",
  "tags",
  "prepTime",
  "cookTime",
  "totalTime",
  "recipeYield",
  "ingredients",
  "instructions",
  "timelines",
  "source",
  "drink",
  "notes",
  "imageImportUrl",
  "videoUrl",
  "videoImportUrl",
  "pageVideo",
] as const;

/**
 * A create's input with `null` read as "none" (47h): in each field the
 * patch takes `null` for (where it clears), a create has nothing to clear,
 * so a draft or a hand-written `create --file` with `"videoImportUrl":
 * null` is a recipe without one, not a validation error. `name` and `date`
 * stay strict, as on a patch. The write paths parse with this; the tool
 * schema MCP advertises (`RecipeInputSchema`) is unchanged, so a client
 * that reads it never sends `null` and the local model's tool view keeps
 * its size.
 */
export function noneForNull(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const record = raw as Record<string, unknown>;
  if (!NONE_ON_CREATE.some((key) => record[key] === null)) return raw;
  const kept = { ...record };
  for (const key of NONE_ON_CREATE) if (kept[key] === null) delete kept[key];
  return kept;
}

export type RecipeInput = z.infer<typeof RecipeInputSchema>;

/**
 * The same fields, all optional, and `null` where clearing is meaningful.
 *
 * `name` and `date` are not nullable: a recipe with no name is not a recipe,
 * and a cleared date would take the index key with it.
 */
export const RecipePatchSchema = z.strictObject({
  name: z.string().min(1).optional(),
  slug: z.string().optional(),
  date: EpochSchema.optional(),
  description: z.string().nullable().optional(),
  tags: z.array(z.string()).nullable().optional(),
  prepTime: z.number().nullable().optional(),
  cookTime: z.number().nullable().optional(),
  totalTime: z.number().nullable().optional(),
  recipeYield: z.string().nullable().optional(),
  ingredients: z.array(IngredientInputSchema).nullable().optional(),
  instructions: z
    .array(InstructionInputSchema)
    .superRefine(checkChoices)
    .nullable()
    .optional(),
  timelines: z.array(TimelineSchema).nullable().optional(),
  source: SourceSchema.nullable().optional(),
  /** Replaces the whole spec; `null` — or an all-blank object — clears it. */
  drink: DrinkSpecSchema.nullable().optional(),
  /** Replaces every note (47j); `null` or `[]` clears them. */
  notes: NotesSchema.nullable().optional(),
  /**
   * The source page's label (59b), verified against the page. Not
   * nullable: a label goes only with its page (a patch that moves
   * `source` to another page drops it).
   */
  nutrition: PageLabelInputSchema.optional(),
  /** A URL replaces the image; `null` clears it, as `clearImage` does (26a). */
  imageImportUrl: z.string().nullable().optional(),
  /** Remove the image. Loses to an `imageImportUrl` in the same patch. */
  clearImage: z.boolean().optional(),
  videoUrl: z.string().nullable().optional(),
  videoImportUrl: z.string().nullable().optional(),
  /** The source page has a video (71b); `false` or `null` takes it off. */
  pageVideo: z.boolean().nullable().optional(),
});

export type RecipePatch = z.infer<typeof RecipePatchSchema>;

/**
 * A recipe multiplier (epic 32, D4): trimmed, then refused unless
 * `parseScale` reads it as a positive number. A function so each use gets its
 * own instance.
 */
export function ScaleSchema() {
  return z.string().trim().refine(isValidScale, { message: SCALE_MESSAGE });
}

/** 58e1 (D10): a `cook` or `from` id — a word, at most 24 characters. */
function PlanCookIdSchema(field: "cook" | "from") {
  return z
    .string()
    .trim()
    .min(1, `\`${field}\` names a cook id`)
    .max(
      PLAN_COOK_ID_MAX,
      `\`${field}\` is at most ${PLAN_COOK_ID_MAX} characters`,
    )
    .regex(
      PLAN_COOK_ID,
      `\`${field}\` is a word of letters, digits, "-" and "_"`,
    );
}

/**
 * 58e1 (D10): a list's `cook` / `from` links checked as a whole — a cook id
 * once, every `from` naming a cook of the list, never before its day
 * (`planLinkProblem`) — or the layer's own `ValidationError` at the row.
 */
export function checkPlanLinks(items: readonly GroupItem[]): void {
  const problem = planLinkProblem(items);
  if (!problem) return;
  throw new ValidationError(problem.message, [
    {
      path: `items.${problem.index}.${problem.field}`,
      message: problem.message,
    },
  ]);
}

/**
 * 58e1 (D10): a whole-day plan row's five optional fields — `day`, `meal`,
 * `portions`, `cook`, `from` — as one shape, so the item schema and
 * `group_add_item`'s input check them by the same rules.
 */
export function PlanItemFields() {
  return {
    day: z
      .number()
      .int("`day` is a whole number")
      .min(1, "`day` counts from 1")
      .max(PLAN_DAY_MAX, `\`day\` is at most ${PLAN_DAY_MAX}`)
      .optional(),
    meal: z
      .string()
      .trim()
      .min(1, "`meal` names a meal")
      .max(PLAN_MEAL_MAX, `\`meal\` is at most ${PLAN_MEAL_MAX} characters`)
      .optional(),
    portions: z
      .number()
      .positive("`portions` is more than 0")
      .max(PLAN_PORTIONS_MAX, `\`portions\` is at most ${PLAN_PORTIONS_MAX}`)
      .optional(),
    cook: PlanCookIdSchema("cook").optional(),
    from: PlanCookIdSchema("from").optional(),
  };
}

/**
 * One item, as JSON: a recipe **or** a group, the two free-text fields, and
 * a recipe row's `scale`.
 *
 * Exported since 23c so `POST /api/group/<slug>/items` can parse its body with
 * it rather than with a private near-copy — the route had one, and a route
 * schema that drifts from this one is a body the CLI accepts and the API does
 * not.
 *
 * The XOR is a `.refine` rather than a union of two object schemas, exactly as
 * `FeaturedInputSchema`'s is and for the same reason: naming both, or neither,
 * fails as one message on one field instead of as two unreadable branch
 * failures. It reports on `recipe` because that is the side a caller who named
 * nothing is looking at.
 *
 * `scale` (epic 32, D4) is a multiplier string `fraction.js` reads — `"2"`,
 * `"1/2"`, `"1.5"` — and must be positive; it is stored as written, trimmed.
 * A `{group}` row may not carry one: a sub-group has no quantities, and a
 * scale written there would be a value nothing ever reads.
 */
/**
 * 65k: a recipe row's variation — which option of a `choice` set, or which
 * side of an "X or Y" ingredient line, it cooks. `picks` is the recipe
 * page's `?pick=`: an object of set or line key → option or side slug
 * (`{"almonds-or-pistachios": "pistachios"}`), or the `?pick=` text itself
 * (`"pistachios"`, `"then-make:bagels"`). The write reads the recipe, stores
 * the object form and refuses a pick the recipe does not have.
 */
const PICK_TEXT_MAX = 200;
/** The most picks one row's variation holds (65k). */
export const VARIATION_PICKS_MAX = 20;

/**
 * 65k2: a fill's value — a word or two, never a link: it is put into a
 * line's markdown (escaped), and a jam's name has no `://`.
 */
const FillValueSchema = z
  .string()
  .trim()
  .max(FILL_VALUE_MAX)
  .refine((value) => !/:\/\/|\bwww\./i.test(value), {
    message: "A fill-in's value is a word or two, not a link",
  });

export const ItemVariationSchema = z.strictObject({
  /** 65k2: fill-in key → this row's value (`{jam: "apricot"}`). */
  fills: z
    .record(z.string().trim().min(1).max(PICK_TEXT_MAX), FillValueSchema)
    .refine((fills) => Object.keys(fills).length <= FILL_COUNT_MAX, {
      message: `A row fills at most ${FILL_COUNT_MAX} blanks`,
    })
    .optional(),
  /** 65k2: the batch's own name ("almond + raspberry"), when typed. */
  label: z.string().trim().max(80).optional(),
  picks: z
    .union([
      z.string().trim().min(1, "`picks` names an option").max(PICK_TEXT_MAX),
      z
        .record(
          z.string().trim().min(1).max(PICK_TEXT_MAX),
          z.string().trim().min(1).max(PICK_TEXT_MAX),
        )
        .refine((picks) => Object.keys(picks).length <= VARIATION_PICKS_MAX, {
          message: `A row picks at most ${VARIATION_PICKS_MAX} things`,
        }),
    ])
    .optional(),
});

export const GroupItemObjectSchema = z
  .strictObject({
    recipe: z.string().min(1).optional(),
    group: z.string().min(1).optional(),
    label: z.string().optional(),
    note: z.string().optional(),
    scale: ScaleSchema().optional(),
    /* 65k: the row's variation of its recipe. */
    variation: ItemVariationSchema.optional(),
    /* 58e1 (D10): a whole-day plan's structure (`GroupItem`'s note). */
    ...PlanItemFields(),
  })
  .refine((data) => Boolean(data.recipe) !== Boolean(data.group), {
    message: "Name exactly one of `recipe` or `group`",
    path: ["recipe"],
  })
  .refine((data) => !(data.group && data.scale !== undefined), {
    message: "`scale` applies to recipe items only, not to a `group` item",
    path: ["scale"],
  })
  .refine((data) => !(data.group && data.variation !== undefined), {
    message: "`variation` applies to recipe items only, not to a `group` item",
    path: ["variation"],
  })
  .refine(
    (data) =>
      !(
        data.group &&
        (data.portions !== undefined ||
          data.cook !== undefined ||
          data.from !== undefined)
      ),
    {
      message:
        "`portions`, `cook` and `from` apply to recipe items only, not to a `group` item",
      path: ["group"],
    },
  )
  .refine((data) => !(data.cook && data.from && data.cook === data.from), {
    message: "An item can't eat from its own `cook`",
    path: ["from"],
  });

/**
 * `"first-recipe:Mon · Dinner@2"` is the shorthand `--item` accepts:
 * `slug[:label][@scale]`. `toGroupItems` says how it splits.
 *
 * The string form stays **recipe-only** (D15). A bare slug is what a human
 * types after `--item`, and making it ambiguous between the two content types
 * would be a guess; the CLI's `--group-item` and the object form's `{group}`
 * are the two ways to name a group.
 */
export const GroupItemInputSchema = z.union([
  z.string(),
  GroupItemObjectSchema,
]);

/**
 * The kinds a group may be **written** with: `meal-plan` alone, since 31c.
 *
 * `Group.kind` narrowed at 24e (`24-D5`, landed as 31c): a curated collection
 * is now a term with a pinned front (`term_create`, `term_assign`), and a group
 * is an ordered, dated, per-item-annotated list — a meal plan. The *type* keeps
 * `"collection"` so records already on disk stay readable and editable; only a
 * create, or a patch that names a kind, is refused one. The message is the
 * whole migration guide an agent gets, so it names the replacement.
 */
export const GroupWriteKindSchema = z.enum(["meal-plan"], {
  error:
    'Only "meal-plan" groups can be created now — a collection is a term: create it with term_create and tag recipes with term_assign',
});

export const GroupInputSchema = z.strictObject({
  name: z.string().min(1, "A group needs a name"),
  slug: z.string().optional(),
  kind: GroupWriteKindSchema.default("meal-plan"),
  description: z.string().optional(),
  date: EpochSchema.optional(),
  /**
   * Import the group's picture from a URL (22h) — the CLI's `--image-url` and
   * the API's own key. Declared rather than tolerated: this is a
   * `strictObject`, so an undeclared key is a validation error, which is the
   * property the "rejects unknown keys" case pins.
   */
  imageImportUrl: z.string().optional(),
  /**
   * The site's one `tag` vocabulary, which groups joined at 24b (D4).
   * Declared rather than tolerated for the same reason `imageImportUrl` is —
   * this is a `strictObject`, so an undeclared key is a validation error and a
   * group write carrying tags would fail outright (T7).
   */
  tags: z.array(z.string()).optional(),
  items: z.array(GroupItemInputSchema).default([]),
});

export type GroupInput = z.infer<typeof GroupInputSchema>;

/**
 * The same fields, all optional, and `null` where clearing is meaningful.
 *
 * **No `items`** (D4). Item edits stay on `setItems`/`addItem`/`removeItem`, so
 * a patch meaning "rename this group" cannot silently wipe a meal plan — the
 * one mistake a hand-written patch over an existing plan is most likely to
 * make, and `strictObject` turns an `items` key here into a validation error
 * rather than a lost week. `name`, `kind` and `date` are not nullable for the
 * reason `RecipePatchSchema`'s are not: a group with no name is not a group,
 * and a cleared date would take the index key with it.
 */
export const GroupPatchSchema = z.strictObject({
  name: z.string().min(1).optional(),
  slug: z.string().optional(),
  /*
   * `meal-plan` only (31c). A patch that leaves `kind` out keeps whatever the
   * record has, so an existing collection can still be renamed or re-tagged —
   * it just cannot be *made* one.
   */
  kind: GroupWriteKindSchema.optional(),
  date: EpochSchema.optional(),
  description: z.string().nullable().optional(),
  imageImportUrl: z.string().nullable().optional(),
  /** `null` clears every tag; an array replaces the whole list (T7). */
  tags: z.array(z.string()).nullable().optional(),
});

export type GroupPatch = z.infer<typeof GroupPatchSchema>;

/**
 * What `feature` accepts: exactly one target of **three** (24c), and the three
 * fields around it.
 *
 * The rule is a `.refine` rather than a union of object schemas, so a body
 * naming two — or none — fails as one message on one field, exactly as
 * `parseFeaturedRecipeFormData`'s refine does for the form. Counting rather
 * than comparing, now that there are three: `Boolean(a) !== Boolean(b)` says
 * "exactly one" only for a pair. It reports on `recipe` for the same reason it
 * always has: it is the side a caller who named nothing is looking at.
 */
export const FeaturedInputSchema = z
  .strictObject({
    recipe: z.string().min(1).optional(),
    group: z.string().min(1).optional(),
    /** A term record's slug (24c) — not a bare tag: the record must exist. */
    term: z.string().min(1).optional(),
    note: z.string().optional(),
    date: EpochSchema.optional(),
    slug: z.string().optional(),
    /**
     * Feature a target that is already featured (epic 31, D2). Without it a
     * second feature of the same recipe, group or term is `slug_conflict`.
     */
    again: z.boolean().optional(),
  })
  .refine(
    (data) => [data.recipe, data.group, data.term].filter(Boolean).length === 1,
    {
      message: "Name exactly one of `recipe`, `group` or `term`",
      path: ["recipe"],
    },
  );

export type FeaturedInput = z.infer<typeof FeaturedInputSchema>;

/* --- terms (31c, 24e) ----------------------------------------------------- */

/**
 * The recipe slugs a term pins to the front of its page, in order (24c/D5).
 * The seat checks that each one actually carries the tag; the schema checks
 * only that they are slugs at all.
 */
const PinnedSchema = z.array(z.string().min(1));

/**
 * Other spellings that should reach the term (32i, D5): search,
 * autocomplete and `/tags/<alias>` resolve them to it. Free text, as a tag
 * is; the seat slugs each one and refuses one that names this term, another
 * term, or another term's alias.
 */
const AliasesSchema = z.array(
  z.string().trim().min(1, "An alias cannot be blank"),
);

/**
 * A new term **record** (`term_create`).
 *
 * `slug` defaults to the label's slug — the identity every carrier string is
 * folded to (`tagSlug`), so a record created from "Christmas Cookies" lands at
 * `christmas-cookies`, exactly where the carriers' fold already puts the term.
 * `parent` names another record's slug; `pinned` names recipe slugs.
 * `imageImportUrl` is fetched at write time, as a group's is.
 */
export const TermInputSchema = z.strictObject({
  label: z.string().trim().min(1, "A term needs a label"),
  slug: z.string().optional(),
  description: z.string().optional(),
  parent: z.string().min(1).optional(),
  pinned: PinnedSchema.optional(),
  aliases: AliasesSchema.optional(),
  imageImportUrl: z.string().optional(),
  date: EpochSchema.optional(),
});

export type TermInput = z.infer<typeof TermInputSchema>;

/**
 * The same fields, all optional, and `null` where clearing is meaningful.
 *
 * **No `slug`.** Moving a term is `term_rename`, because a rename also rewrites
 * every carrier's tag string — a patch that only moved the record would leave
 * the carriers folding to the old slug and the record describing nothing.
 */
export const TermPatchSchema = z.strictObject({
  label: z.string().trim().min(1, "A term needs a label").optional(),
  description: z.string().nullable().optional(),
  /** `null` makes the term a root. */
  parent: z.string().min(1).nullable().optional(),
  /** Replaces the whole list; `null` clears it. */
  pinned: PinnedSchema.nullable().optional(),
  /** Replaces the whole list; `null` clears it. */
  aliases: AliasesSchema.nullable().optional(),
  imageImportUrl: z.string().nullable().optional(),
  date: EpochSchema.optional(),
});

export type TermPatch = z.infer<typeof TermPatchSchema>;

/**
 * `term_rename`: the new slug — or a label, which is slugged — and optionally
 * the label the record (and every carrier) should carry afterwards.
 */
export const TermRenameSchema = z.strictObject({
  to: z.string().trim().min(1),
  label: z.string().trim().min(1).optional(),
});

export type TermRenameInput = z.infer<typeof TermRenameSchema>;

/** `term_merge`: fold this term into `into`. */
export const TermMergeSchema = z.strictObject({
  into: z.string().trim().min(1),
});

/** Which carrier type `term_assign` names. Recipes unless said otherwise. */
export const TermCarrierTypeSchema = z.enum(["recipe", "group"]);

/**
 * `term_assign`: carriers to tag and to untag, one update each. A slug in both
 * lists is refused rather than resolved by order. `force` (35-D10) lets an
 * `add` name a carrier that does not exist yet: it is reported under
 * `missing` with a warning instead of refused as `unknown_recipe` /
 * `unknown_group`.
 */
export const TermAssignSchema = z
  .strictObject({
    add: z.array(z.string().min(1)).optional(),
    remove: z.array(z.string().min(1)).optional(),
    type: TermCarrierTypeSchema.optional(),
    force: z.boolean().optional(),
  })
  .refine((data) => (data.add?.length ?? 0) + (data.remove?.length ?? 0) > 0, {
    message: "Name at least one carrier to `add` or `remove`",
    path: ["add"],
  })
  .refine(
    (data) => !(data.add ?? []).some((slug) => data.remove?.includes(slug)),
    {
      message: "A slug may not be in both `add` and `remove`",
      path: ["remove"],
    },
  );

export type TermAssignInput = z.infer<typeof TermAssignSchema>;

/* --- inventory (25d) ----------------------------------------------------- */

/**
 * One thing on hand, as a person writes it — "vodka", "Gnista", "lime". The
 * same limits the browser's import applies (`inventoryText.ts`), so a list
 * that round-trips through Export → `inventory set` cannot be refused here.
 */
export const InventoryItemSchema = z.string().trim().min(1).max(80);

/**
 * An item to add (43m): a pattern — `bean*`, `/may(o|onnaise)/` — must be one
 * the page can use; the refusal says why, as the page's add field does.
 * Removing takes any text, so a broken pattern stored before can go.
 */
export const InventoryAddItemSchema = InventoryItemSchema.superRefine(
  (item, ctx) => {
    const error = patternError(item);
    if (error) ctx.addIssue({ code: "custom", message: `${item}: ${error}` });
  },
);

/** At most 500 items, the import cap. */
const InventoryItems = z.array(InventoryItemSchema).max(500);
const InventoryAddItems = z.array(InventoryAddItemSchema).max(500);

/**
 * `{add?, remove?}` — a diff, which is what both the browser's "Save to
 * shared list" and an agent's "I bought Gnista" are. Remove applies first,
 * then add, so an item in both ends up present.
 */
export const InventoryPatchSchema = z
  .strictObject({
    add: InventoryAddItems.optional(),
    remove: InventoryItems.optional(),
  })
  .refine((data) => (data.add?.length ?? 0) + (data.remove?.length ?? 0) > 0, {
    message: "Name at least one item to `add` or `remove`",
    path: ["add"],
  });

export type InventoryPatch = z.infer<typeof InventoryPatchSchema>;

/** The day one thing on the list is from: today when `day` is absent. */
export const InventoryDaySchema = z.strictObject({
  item: InventoryItemSchema,
  day: z.string().refine(isCookedDay, "A date is YYYY-MM-DD").optional(),
});

/** `{items}` — the whole list, replaced. Held back from the agent's seats. */
export const InventorySetSchema = z.strictObject({ items: InventoryAddItems });

/**
 * What to judge the list against: a search-language scope (every recipe when
 * absent; `tag:drink` narrows to drinks), how many rows each bucket answers
 * with, and whether pantry staples count as on hand (U5: on unless `false`).
 * `beanSwaps` (42m's bean-swap tier) is accepted and ignored since 43m, so
 * an agent that learned it isn't refused.
 */
export const InventoryMakeQuerySchema = z.strictObject({
  query: z.string().optional(),
  /**
   * Featured ingredients (41i): `/make`'s featuring, each an ingredient name
   * as a list item is written ("lime", "gin"). Every one must meet a
   * required line of a recipe for it to be judged (Dh7).
   */
  feature: z
    .array(
      z
        .string()
        .trim()
        .min(1)
        .max(80)
        /* What `/make` features is the name outside a parenthetical
         * (`featureKey`): `()` or `"` would feature nothing (41i review). */
        .refine((name) => /[\p{L}\p{N}]/u.test(featureKey(name)), {
          message: "A feature must name an ingredient, e.g. lime",
        }),
    )
    .max(10)
    .optional(),
  limit: z.number().int().min(1).max(500).optional(),
  staples: z.boolean().optional(),
  beanSwaps: z
    .boolean()
    .optional()
    .describe(
      "Ignored since 43m: the bean-swap tier is gone — put a pattern (bean*) or `any bean` on the list instead.",
    ),
});

/* --- shopping list (35c) ------------------------------------------------- */

/**
 * One free-text line, as a person types it ("paper towels", "2 lemons").
 * Control characters — a pasted newline or tab — collapse to one space, so a
 * line stays one line in the file, the commit subject and the copy text.
 */
export const ShoppingTextSchema = z
  .string()
  .transform((text) => text.replace(/[\u0000-\u001f\u007f]+/g, " "))
  .pipe(z.string().trim().min(1).max(300));

/** An override's key: an ingredient name, with no control characters. */
const ShoppingNameKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[^\u0000-\u001f\u007f]+$/, {
    message: "A name may not contain control characters",
  });

/** At most this many keys in one override change (the stored maps cap at 1000). */
const MAX_OVERRIDE_CHANGES = 200;
const capKeys = (record: Record<string, unknown> | undefined) =>
  Object.keys(record ?? {}).length <= MAX_OVERRIDE_CHANGES;

/**
 * 50d (Dd2): which shopping list a call is about — `main`, a saved list's
 * id, or its name. Left out: the list the transport named (`?list=`,
 * `--list`), else the main list.
 */
export const ShoppingListRefSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[^\u0000-\u001f\u007f]+$/, {
    message: "A list may not contain control characters",
  });

/**
 * 64d (D2): an item id a device minted for a line it added — a ULID in
 * lowercase, as the server's own ids are (26 of Crockford's base 32).
 */
export const ShoppingClientIdSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[0-9a-hjkmnp-tv-z]{26}$/, "An item id is a ULID (26 characters)");

/** 64d (D2): a typed line with the id its device gave it. */
export const ShoppingClientLineSchema = z.strictObject({
  id: ShoppingClientIdSchema,
  text: ShoppingTextSchema,
});

/**
 * What to put on the list (epic 35, D7): a recipe's lines, a meal plan's
 * (nested plans included), or lines typed by hand — exactly one. `scale`
 * multiplies a recipe or a whole plan (`"2"`, `"1/2"`). 64d (D2): a typed
 * line may be `{id, text}`, the id minted on the device (a lowercase ULID),
 * so a replayed add can't add it twice: an id on the list already is left
 * as it is (`existing`), and one that was on it and has been removed since
 * is not put back (`gone`: removal wins, D3).
 */
export const ShoppingAddSchema = z
  .strictObject({
    recipe: z.string().min(1).optional(),
    group: z.string().min(1).optional(),
    scale: ScaleSchema().optional(),
    /*
     * A recipe's alternatives (45e): set key → option slug, or "all" —
     * what the recipe page sends for the reader's pick. Sets left out use
     * their first option; unknown keys are ignored. 200 characters: the
     * keys and slugs come from labels and group names (plus a `-2` when
     * two meet), which nothing caps at 80.
     */
    picks: z
      .record(z.string().min(1).max(200), z.string().min(1).max(200))
      .optional(),
    /* 65k2: the page's fill-ins, from a plan's link. */
    fills: z
      .record(z.string().min(1).max(200), FillValueSchema)
      .refine((fills) => Object.keys(fills).length <= FILL_COUNT_MAX)
      .optional(),
    items: z
      .array(z.union([ShoppingTextSchema, ShoppingClientLineSchema]))
      .min(1)
      .max(200)
      .optional(),
    /* 50d: the list to add to. */
    list: ShoppingListRefSchema.optional(),
  })
  .refine(
    (data) =>
      [data.recipe, data.group, data.items].filter(
        (value) => value !== undefined,
      ).length === 1,
    {
      message: "Name exactly one of `recipe`, `group` or `items`",
      path: ["recipe"],
    },
  )
  .refine((data) => !(data.picks && data.recipe === undefined), {
    message: "`picks` applies to a `recipe` only",
    path: ["picks"],
  })
  .refine((data) => !(data.fills && data.recipe === undefined), {
    message: "`fills` applies to a `recipe` only",
    path: ["fills"],
  })
  .refine((data) => !(data.items && data.scale !== undefined), {
    message: "`scale` applies to a `recipe` or a `group`, not to `items`",
    path: ["scale"],
  })
  .refine(
    (data) => {
      const ids = (data.items ?? []).flatMap((line) =>
        typeof line === "string" ? [] : [line.id],
      );
      return new Set(ids).size === ids.length;
    },
    { message: "Each line's `id` must be its own", path: ["items"] },
  );

export type ShoppingAddInput = z.infer<typeof ShoppingAddSchema>;

/** Item ids, as the list hands them out (lowercase ULIDs). */
const ShoppingIds = z.array(z.string().trim().min(1).max(64)).max(2000);
const ShoppingNames = z.array(ShoppingTextSchema).max(200);

/**
 * `{recipe}` or `{group}`: every item that came from it. `{for}` (39c): every
 * item a sub-recipe's expansion put there — `for` names that sub-recipe's
 * slug, at any depth of an item's `for` path.
 */
export const ShoppingSourceSchema = z
  .strictObject({
    recipe: z.string().min(1).optional(),
    group: z.string().min(1).optional(),
    for: z.string().min(1).optional(),
  })
  .refine(
    (data) => [data.recipe, data.group, data.for].filter(Boolean).length === 1,
    {
      message: "Name exactly one of `recipe`, `group` or `for`",
      path: ["recipe"],
    },
  );

/**
 * Changes to items already on the list, in one commit. Ids name items;
 * `names` ticks every unticked item of that ingredient ("I bought eggs") and
 * `uncheckNames` unticks; `removeSource` drops what a recipe or plan added,
 * or what a sub-recipe expanded into (39c);
 * `set` puts items on one store (`null` clears it); `buyOn` has them wait
 * for a later trip (`null`: buy them now).
 */
export const ShoppingPatchSchema = z
  .strictObject({
    check: ShoppingIds.optional(),
    uncheck: ShoppingIds.optional(),
    remove: ShoppingIds.optional(),
    need: ShoppingIds.optional(),
    unneed: ShoppingIds.optional(),
    names: ShoppingNames.optional(),
    uncheckNames: ShoppingNames.optional(),
    removeSource: ShoppingSourceSchema.optional(),
    set: z
      .strictObject({
        ids: ShoppingIds.min(1),
        store: z.string().min(1).nullable(),
      })
      .optional(),
    buyOn: z
      .strictObject({
        ids: ShoppingIds.min(1),
        day: z.iso.date().nullable(),
      })
      .optional(),
    /* 50d: the list these items are on. */
    list: ShoppingListRefSchema.optional(),
  })
  .refine(
    (data) =>
      (data.check?.length ?? 0) +
        (data.uncheck?.length ?? 0) +
        (data.remove?.length ?? 0) +
        (data.need?.length ?? 0) +
        (data.unneed?.length ?? 0) +
        (data.names?.length ?? 0) +
        (data.uncheckNames?.length ?? 0) +
        (data.removeSource ? 1 : 0) +
        (data.set ? 1 : 0) +
        (data.buyOn ? 1 : 0) >
      0,
    { message: "Name at least one change", path: ["check"] },
  );

export type ShoppingPatchInput = z.infer<typeof ShoppingPatchSchema>;

/**
 * 49a (Da4): a person's answer to a "same thing, different names" proposal —
 * or a change to a merge already made. `id` names a proposal on the list now
 * or a stored decision; `keys` (two or more name keys) names the set
 * directly. `merged` takes an optional `name` (the row's label) and `amount`
 * (its own amount, held while the row covers the same items); `apart` takes
 * neither. `note` is stored for 49b's model and read by nothing in 49a.
 * 49b: `replaces` names a stored decision this answer takes the place of,
 * deleted in the same commit — a merged row the model splits ("merge only
 * these two") or keeps apart, accepted.
 */
export const ShoppingMergeSchema = z
  .strictObject({
    id: z
      .string()
      .trim()
      .toLowerCase()
      .regex(MERGE_ID_PATTERN, "A merge id is 16 hex characters")
      .optional(),
    keys: z
      .array(z.string().trim().min(1).max(MERGE_LIMITS.key))
      .min(2)
      .max(MERGE_LIMITS.keys)
      .optional(),
    status: z.enum(["merged", "apart"]),
    name: z
      .string()
      .trim()
      .min(1)
      .max(MERGE_LIMITS.name)
      .regex(/^[^\n\r\t]*$/, "A name is one line")
      .optional(),
    amount: z
      .string()
      .trim()
      .min(1)
      .max(MERGE_LIMITS.amount)
      .regex(/^[^\n\r\t]*$/, "An amount is one line")
      .optional(),
    /*
     * 49c review: the item ids an `amount` was worked out for (a model ask's
     * converted sum); without it the seat takes the row's ids now.
     */
    amountFor: z
      .array(z.string().trim().min(1).max(64))
      .min(1)
      .max(MERGE_LIMITS.ids)
      .optional(),
    note: z.string().trim().min(1).max(MERGE_LIMITS.note).optional(),
    replaces: z
      .string()
      .trim()
      .toLowerCase()
      .regex(MERGE_ID_PATTERN, "A merge id is 16 hex characters")
      .optional(),
  })
  .refine((data) => (data.id === undefined) !== (data.keys === undefined), {
    message: "Name exactly one of `id` or `keys`",
    path: ["id"],
  })
  .refine((data) => data.amountFor === undefined || data.amount !== undefined, {
    message: "`amountFor` goes with an `amount`",
    path: ["amountFor"],
  })
  .refine(
    (data) =>
      data.status === "merged" ||
      (data.name === undefined && data.amount === undefined),
    {
      message: "`name` and `amount` apply to a merge, not to keeping apart",
      path: ["name"],
    },
  );

export type ShoppingMergeInput = z.infer<typeof ShoppingMergeSchema>;

/** 49a: Split — the decision to delete (merged or apart). */
export const ShoppingSplitSchema = z.strictObject({
  id: z
    .string()
    .trim()
    .toLowerCase()
    .regex(MERGE_ID_PATTERN, "A merge id is 16 hex characters"),
});

// --- 50a: the list's layers and the rules for every list --------------------

const oneLine = (max: number, what: string) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[^\n\r\t]*$/, `${what} is one line`);

const LayerIdsSchema = z
  .array(
    z
      .string()
      .trim()
      .toLowerCase()
      .regex(LAYER_ITEM_ID_PATTERN, "An item id is the item's ULID"),
  )
  .min(1)
  .max(LAYER_LIMITS.ids);

/** One op of a layer (Da2): what it does to the rows its item ids reach. */
export const ShoppingLayerOpSchema = z.discriminatedUnion("op", [
  z.strictObject({
    op: z.literal("merge"),
    ids: LayerIdsSchema.min(2, "A merge names two or more items"),
    name: oneLine(LAYER_LIMITS.name, "A name").optional(),
    amount: oneLine(LAYER_LIMITS.amount, "An amount").optional(),
  }),
  z.strictObject({
    op: z.literal("rename"),
    ids: LayerIdsSchema,
    name: oneLine(LAYER_LIMITS.name, "A name"),
  }),
  z.strictObject({
    op: z.literal("drop"),
    ids: LayerIdsSchema,
    reason: oneLine(LAYER_LIMITS.reason, "A reason"),
  }),
  z
    .strictObject({
      op: z.literal("amount"),
      ids: LayerIdsSchema,
      amount: oneLine(LAYER_LIMITS.amount, "An amount").optional(),
      unit: z.enum(ASKABLE_UNITS).optional(),
      /* 50b (Db3): more on top of the list's sum, added by the code. */
      add: oneLine(LAYER_LIMITS.amount, "An amount to add").optional(),
    })
    .refine(
      (data) =>
        [data.amount, data.unit, data.add].filter(
          (value) => value !== undefined,
        ).length === 1,
      {
        message: "An amount op names exactly one of `amount`, `unit` or `add`",
        path: ["amount"],
      },
    ),
  z.strictObject({
    op: z.literal("note"),
    ids: LayerIdsSchema,
    text: oneLine(LAYER_LIMITS.text, "A note"),
  }),
  z.strictObject({
    op: z.literal("aisle"),
    ids: LayerIdsSchema,
    aisle: z.enum(AISLES),
  }),
]);

/**
 * 50a: a new layer for this list — its ops, why, and who made it. The seat
 * gives it its id and time; it starts on unless `on: false`.
 */
export const ShoppingLayerAddSchema = z.strictObject({
  ops: z.array(ShoppingLayerOpSchema).min(1).max(LAYER_LIMITS.ops),
  reason: oneLine(LAYER_LIMITS.reason, "A reason").optional(),
  note: z.string().trim().min(1).max(LAYER_LIMITS.note).optional(),
  by: z
    .strictObject({
      kind: z.enum(["you", "model"]),
      model: oneLine(LAYER_LIMITS.model, "A model's name").optional(),
    })
    .optional(),
  on: z.boolean().optional(),
  from: oneLine(LAYER_LIMITS.from, "A suggestion id").optional(),
});

export type ShoppingLayerAddInput = z.infer<typeof ShoppingLayerAddSchema>;

const LayerIdSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(LAYER_ID_PATTERN, "A change's id is a ULID");

/** 50a: turn a layer on or off (undo, redo). */
export const ShoppingLayerSetSchema = z.strictObject({
  id: LayerIdSchema,
  on: z.boolean(),
});

/** 50a: remove a layer (its file). */
export const ShoppingLayerRemoveSchema = z.strictObject({ id: LayerIdSchema });

/**
 * 50a: a leave-off rule for every list, by name — `leaveOff: false` brings
 * a name back (Restore), built-in water included.
 */
export const ShoppingLeaveOffSchema = z
  .strictObject({
    name: oneLine(LAYER_LIMITS.name, "A name").optional(),
    /* The name key itself (a left-off row's `key`): what Restore sends. */
    key: oneLine(160, "A name key").optional(),
    leaveOff: z.boolean(),
    reason: oneLine(LAYER_LIMITS.reason, "A reason").optional(),
  })
  .refine((data) => (data.name === undefined) !== (data.key === undefined), {
    message: "Name exactly one of `name` or `key`",
    path: ["name"],
  });

/**
 * 50c: switch a rule for every list off or on — a rule's file
 * (`rules/<id>.json`: a leave-off, a rename) or a 49a merge decision's —
 * keeping the file. Built-in water switches by `leave-off` with its key.
 */
export const ShoppingRuleSetSchema = z.strictObject({
  kind: z.enum(["rule", "merge"]),
  id: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[0-9a-f]{16}$/, "A rule's id is 16 hex characters"),
  on: z.boolean(),
});

/**
 * 50c: remove a rule for every list — a rule's file, or an aisle by name
 * (`key`, as `aisleOverrides` stores it). A merge decision's removal is
 * 49a's Split.
 */
export const ShoppingRuleRemoveSchema = z.union([
  z.strictObject({
    kind: z.literal("rule"),
    id: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[0-9a-f]{16}$/, "A rule's id is 16 hex characters"),
  }),
  z.strictObject({
    kind: z.literal("aisle"),
    key: oneLine(160, "A name key"),
  }),
]);

/** 50c: "Always do this" — a change of this list made rules for every list. */
export const ShoppingLayerPromoteSchema = z.strictObject({ id: LayerIdSchema });

/** 50c: Accept of a model's suggestion as the person edited it. */
export const TidyAcceptEditSchema = z
  .array(ShoppingLayerOpSchema)
  .min(1)
  .max(LAYER_LIMITS.ops);

/** `checked` (the default) clears what was bought; `all` empties the list. */
export const ShoppingClearSchema = z.strictObject({
  scope: z.enum(["checked", "all"]).optional(),
  /* 50d: the list to clear. */
  list: ShoppingListRefSchema.optional(),
});

/**
 * 52d: "Refresh from the recipes" — each recipe-sourced line read again;
 * `dryRun` says what would change and writes nothing.
 */
export const ShoppingRefreshSchema = z.strictObject({
  list: ShoppingListRefSchema.optional(),
  dryRun: z.boolean().optional(),
});

/** 50d: a saved list's name, as typed (one line). */
const ShoppingListNameSchema = oneLine(80, "A list's name");

/**
 * 50d (Dd6): a new list — `name`, or `plan` (a meal plan's slug: named
 * after it, holding its recipes at the plan's scales, times `scale`), or
 * both.
 */
export const ShoppingListCreateSchema = z
  .strictObject({
    name: ShoppingListNameSchema.optional(),
    plan: z.string().trim().min(1).max(200).optional(),
    scale: ScaleSchema().optional(),
  })
  .refine((data) => data.name !== undefined || data.plan !== undefined, {
    message: "Name the list, or a meal plan to make it from",
    path: ["name"],
  })
  .refine((data) => !(data.scale !== undefined && data.plan === undefined), {
    message: "`scale` applies to a list made from a `plan`",
    path: ["scale"],
  });

/**
 * What a list is made of from scratch: recipes, meal plans and typed lines,
 * each as `ShoppingAddSchema` takes one (the list is named beside them).
 */
const ShoppingSourcesSchema = z
  .array(
    ShoppingAddSchema.refine((source) => source.list === undefined, {
      message: "`list` is named once, beside `sources`",
      path: ["list"],
    }),
  )
  .min(1)
  .max(20);

/**
 * "Replace my shopping list with the pernil's ingredients": everything on
 * the list goes and `sources` come on, one commit. `expect` is the item ids
 * the list held when it was compared: a list changed since is refused.
 */
export const ShoppingReplaceSchema = z.strictObject({
  list: ShoppingListRefSchema.optional(),
  sources: ShoppingSourcesSchema,
  expect: z.array(z.string().trim().min(1).max(64)).max(5000).optional(),
});

/** Rewind: lines put back as a save of the list's history had them. */
export const ShoppingPutBackSchema = z.strictObject({
  list: ShoppingListRefSchema.optional(),
  save: z.string().regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/, {
    message: "A save is a commit's full id",
  }),
  ids: z
    .array(z.string().regex(/^[0-9a-z]{10,64}$/i))
    .min(1)
    .max(5000),
});

/** The other choice: the same `sources` as a new list, the old one kept. */
export const ShoppingListFromSchema = z.strictObject({
  name: ShoppingListNameSchema,
  sources: ShoppingSourcesSchema,
});

/** 50d (Dd4): rename a saved list, delete it (archive) or bring it back. */
export const ShoppingListEditSchema = z
  .strictObject({
    id: ShoppingListRefSchema,
    name: ShoppingListNameSchema.optional(),
    archived: z.boolean().optional(),
  })
  .refine((data) => data.name !== undefined || data.archived !== undefined, {
    message: "Name a new `name`, or `archived`",
    path: ["name"],
  });

export const ShoppingListIdSchema = z.strictObject({
  id: ShoppingListRefSchema,
});

const AisleSchema = z.enum(AISLES);

/**
 * A settings change, merged into what is stored: features one by one; the
 * maps key by key, `null` removing a key; `aisleOrder` and `stores` whole.
 * Override keys are ingredient names ("Eggs"), keyed the way the list keys
 * rows. Every store a setting names must be in `stores`.
 */
export const ShoppingSettingsPatchSchema = z
  .strictObject({
    features: z
      .strictObject({
        merge: z.boolean().optional(),
        quantities: z.boolean().optional(),
        aisles: z.boolean().optional(),
        stores: z.boolean().optional(),
        onHand: z.boolean().optional(),
        sources: z.boolean().optional(),
        subRecipes: z.boolean().optional(),
        holdTicks: z.boolean().optional(),
      })
      .optional(),
    aisleOrder: z.array(AisleSchema).max(AISLES.length).optional(),
    stores: z
      .array(
        z.strictObject({
          id: z.string().regex(STORE_ID_PATTERN, {
            message: "A store id is lowercase words joined by hyphens",
          }),
          name: z.string().trim().min(1).max(60),
        }),
      )
      .min(1)
      .max(20)
      .refine(
        (stores) =>
          new Set(stores.map((store) => store.id)).size === stores.length,
        { message: "Store ids must be unique" },
      )
      .optional(),
    defaultStore: z.string().min(1).optional(),
    storeByAisle: z
      .partialRecord(AisleSchema, z.string().min(1).nullable())
      .optional(),
    aisleOverrides: z
      .record(ShoppingNameKeySchema, AisleSchema.nullable())
      .refine(capKeys, {
        message: `At most ${MAX_OVERRIDE_CHANGES} names per change`,
      })
      .optional(),
    storeOverrides: z
      .record(ShoppingNameKeySchema, z.string().min(1).nullable())
      .refine(capKeys, {
        message: `At most ${MAX_OVERRIDE_CHANGES} names per change`,
      })
      .optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "Name at least one setting",
    path: ["features"],
  });

export type ShoppingSettingsPatch = z.infer<typeof ShoppingSettingsPatchSchema>;

/* --- git (23d/D23) ------------------------------------------------------- */

/**
 * Which content type a git seat is talking about.
 *
 * A closed enum rather than a free string, so the published JSON Schema names
 * the choices (`term` joined at 31c) and a typo is a schema rejection instead of a `not_found`
 * from inside `git.ts`. Singular, because these name one item.
 */
export const GitTypeSchema = z.enum(["recipe", "group", "featured", "term"]);

export type GitTypeInput = z.infer<typeof GitTypeSchema>;

export const GitLogQuerySchema = z.strictObject({
  type: GitTypeSchema.optional(),
  slug: z.string().min(1).optional(),
  limit: z.number().int().min(1).optional(),
  offset: z.number().int().min(0).optional(),
});

/**
 * A commit hash, in the only shape git will answer to.
 *
 * The pattern is published *and* re-checked. Here it buys an early, documented
 * rejection: the JSON Schema an MCP client reads says what a hash looks like,
 * so `{hash: "zzz"}` is refused before dispatch with the SDK's own message
 * (T28) instead of travelling two layers to be refused there. `git.ts` checks
 * the same pattern anyway, because that check is not about a request's shape —
 * it is what keeps a string from reaching git's argv as an option (T45), and a
 * direct caller of the module has no schema in front of it.
 *
 * Slugs and revisions stay bare strings on purpose: a revision is `HEAD~2`,
 * `v1.2`, a branch name or a hash, and enumerating that in a schema would
 * refuse legitimate input.
 */
export const GitHashSchema = z
  .string()
  .regex(/^[0-9a-f]{7,40}$/i, "Expected 7 to 40 hexadecimal characters");

export const GitRevertSchema = z.strictObject({
  hash: GitHashSchema,
});

export const GitRestoreSchema = z.strictObject({
  type: GitTypeSchema,
  slug: z.string().min(1),
  rev: z.string().min(1),
});

export const GitPushSchema = z.strictObject({
  remote: z.string().min(1).optional(),
  setUpstream: z.boolean().optional(),
});

/** `git fetch` and `git pull` (27b): which remote, defaulting to the upstream's. */
export const GitFetchSchema = z.strictObject({
  remote: z.string().min(1).optional(),
});

export const GitPullSchema = GitFetchSchema;

/**
 * `git sync {remote?}` (epic 28, D3). The mirror's ssh host and directory for
 * the mirror-dirty preflight are *not* accepted over the wire: they come from
 * the workstation's own configuration (28c) or the local CLI's flags, so a
 * request cannot choose what this process ssh-es to.
 */
export const GitSyncSchema = GitFetchSchema;

/** `git status --fetch`: refresh the remote refs first, so ahead/behind are current. */
export const GitStatusQuerySchema = z.strictObject({
  fetch: z.boolean().optional(),
});

export const GitDiffQuerySchema = z.strictObject({
  from: z.string().min(1),
  to: z.string().min(1).optional(),
  path: z.string().min(1).optional(),
});

export const GitFileQuerySchema = z.strictObject({
  type: GitTypeSchema,
  slug: z.string().min(1),
  rev: z.string().min(1),
});

/* --- coercions ----------------------------------------------------------- */

/**
 * Prose becomes an `Ingredient` through the same parser the paste flow uses, so
 * `"2 cups flour"` gains its `<Multiplyable>` markup here exactly as it would
 * in the browser. `createIngredient` returns `undefined` for a blank line.
 */
export function toIngredients(
  input: z.infer<typeof IngredientInputSchema>[],
): Ingredient[] {
  return input
    .map((entry) =>
      typeof entry === "string" ? createIngredient(entry) : entry,
    )
    .filter((entry): entry is Ingredient => Boolean(entry));
}

export function toInstructions(
  input: z.infer<typeof InstructionInputSchema>[],
): InstructionEntry[] {
  const step = ({ prep, ...one }: Instruction): Instruction => {
    const groups = cleanPrep(prep);
    return groups ? { ...one, prep: groups } : one;
  };
  return input.map((entry) => {
    if (typeof entry === "string") return { text: entry };
    return "instructions" in entry
      ? ({
          ...entry,
          instructions: entry.instructions.map(step),
        } as InstructionGroup)
      : step(entry);
  });
}

/**
 * The shorthand's trailing scale: an `@` and then, to the end of the string,
 * only the characters a plain multiplier is written with — digits, `.`, `/`
 * and a sign. No whitespace, so `"Dinner @ 7pm"` stays a label; no letters,
 * so `"Dinner@home"` does too. A sign is admitted only so that `@-1` reaches
 * the validator and fails loudly rather than becoming part of a slug.
 */
const TRAILING_SCALE = /@([-+0-9./]+)$/;

/**
 * Split one shorthand item: `slug[:label][@scale]`.
 *
 * The scale comes off **first**, from the end (`TRAILING_SCALE`); then
 * `slug:label` splits at the **first** colon, so a label may contain one —
 * `"first-recipe:Mon: Dinner"` is a Monday dinner, not a parse error. A slug
 * cannot contain a colon, so the first one is unambiguous; nor an `@`, so
 * `"stew@2"` is the stew, doubled. The only label a scale suffix can swallow
 * is one that itself ends in `@<number>`, and that one needs the object form.
 */
function parseItemShorthand(
  entry: string,
): z.infer<typeof GroupItemObjectSchema> {
  const match = TRAILING_SCALE.exec(entry);
  const rest = match ? entry.slice(0, match.index) : entry;
  const colon = rest.indexOf(":");
  const recipe = (colon === -1 ? rest : rest.slice(0, colon)).trim();
  const label = colon === -1 ? "" : rest.slice(colon + 1).trim();
  return {
    recipe,
    ...(label ? { label } : {}),
    ...(match ? { scale: match[1] } : {}),
  };
}

/**
 * The input list, every string in it expanded by `parseItemShorthand`.
 *
 * A shorthand's scale arrives here unvalidated — the input schema can only
 * say "a string" — so an expanded item that carries one goes through
 * `GroupItemObjectSchema` as well, and a bad value fails as the same
 * `validation` error the object form gets, at `items.<n>.scale`.
 */
export function toGroupItems(
  input: z.infer<typeof GroupItemInputSchema>[],
): GroupItem[] {
  return (
    input
      .map((entry, index): z.infer<typeof GroupItemObjectSchema> => {
        if (typeof entry !== "string") return entry;
        const item = parseItemShorthand(entry);
        if (item.scale === undefined) return item;
        const result = GroupItemObjectSchema.safeParse(item);
        if (!result.success) {
          throw new ValidationError(
            "Invalid input",
            issuesOf(result.error).map((issue) => ({
              ...issue,
              path: `items.${index}.${issue.path}`,
            })),
          );
        }
        return result.data;
      })
      /* An item naming neither is a row the caller left blank, not an error. */
      .filter((item) => Boolean(item.recipe || item.group))
      /*
       * The parsed object keeps both keys optional — the XOR lives in a refine,
       * which zod cannot narrow a type through — while `GroupItem` is a union
       * that has already made the choice. The filter above is what makes the
       * assertion true; the entries themselves pass through verbatim, so an
       * object item lands on disk exactly as it was written.
       */
      .map((item) => item as GroupItem)
  );
}

/** Parse, or throw the layer's own `ValidationError` with zod's issues on it. */
export function parseInput<TSchema extends z.ZodType>(
  schema: TSchema,
  raw: unknown,
): z.infer<TSchema> {
  const result = schema.safeParse(raw);
  if (!result.success) {
    throw new ValidationError("Invalid input", issuesOf(result.error));
  }
  return result.data;
}
