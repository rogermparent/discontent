import {
  cleanLineFills,
  type IngredientFill,
} from "recipe-website-common/util/fills";
import { ZodSafeParseResult, z } from "zod";
import parseFormData from "@discontent/cms/forms/parseFormData";
import checkboxSchema from "@discontent/cms/forms/schema/checkbox";
import dateEpochSchema from "@discontent/cms/forms/schema/dateEpoch";
import { tidyTagName } from "recipe-website-common/controller/tagRefs";
import { choiceProblems } from "recipe-website-common/util/choiceChecks";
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
import { PrepGroupSchema } from "./curation/schema";
import {
  NOTES_MAX,
  NOTE_MAX_CHARS,
  cleanNotes,
} from "recipe-website-common/util/recipeNotes";
import { pageNutritionFromText } from "recipe-website-common/util/pageNutrition";
import {
  DRINK_METHODS,
  type DrinkSpec,
  type Ingredient,
  type Instruction,
  type InstructionEntry,
  type PrepGroup,
} from "recipe-website-common/controller/types";

const durationSchema = z
  .object({
    hours: z.string().optional(),
    minutes: z.string().optional(),
  })
  .transform((arg, ctx) => {
    if (!arg) {
      return undefined;
    }
    const { hours, minutes } = arg;
    const hoursNumber = hours ? Number(hours) : 0;
    const minutesNumber = minutes ? Number(minutes) : 0;
    if (isNaN(hoursNumber)) {
      ctx.addIssue({
        code: "custom",
        path: ["hours"],
        message: "Invalid number",
      });
    }
    if (isNaN(minutesNumber)) {
      ctx.addIssue({
        code: "custom",
        path: ["minutes"],
        message: "Invalid number",
      });
    }
    return hoursNumber * 60 + minutesNumber;
  });

const optionalDurationSchema = z
  .object({
    hours: z.string().optional(),
    minutes: z.string().optional(),
  })
  .transform((arg, ctx) => {
    if (!arg) {
      return undefined;
    }
    const { hours, minutes } = arg;
    if (!hours && !minutes) {
      return undefined;
    }
    const hoursNumber = hours ? Number(hours) : 0;
    const minutesNumber = minutes ? Number(minutes) : 0;
    if (isNaN(hoursNumber)) {
      ctx.addIssue({
        code: "custom",
        path: ["hours"],
        message: "Invalid number",
      });
    }
    if (isNaN(minutesNumber)) {
      ctx.addIssue({
        code: "custom",
        path: ["minutes"],
        message: "Invalid number",
      });
    }
    return hoursNumber * 60 + minutesNumber;
  });

/**
 * Provenance (D6/22a). Three text inputs in the form's Advanced section, so an
 * untouched block still arrives as three empty strings — hence the collapse to
 * `undefined` rather than persisting an empty `source` object on the recipe.
 * `url` is the citation, so it is what decides whether a source exists at all,
 * and it is validated as a URL only once something has been typed into it.
 */
const sourceSchema = z
  .object({
    url: z.string().optional(),
    name: z.string().optional(),
    author: z.string().optional(),
  })
  .transform((arg, ctx) => {
    const url = arg?.url?.trim();
    if (!url) {
      return undefined;
    }
    try {
      new URL(url);
    } catch {
      ctx.addIssue({
        code: "custom",
        path: ["url"],
        message: "Source link isn't a URL",
      });
      return undefined;
    }
    return {
      url,
      name: arg.name?.trim() || undefined,
      author: arg.author?.trim() || undefined,
    };
  });

/**
 * The drink spec (25a/D3). Four always-mounted inputs in the form's Drink
 * section, so an untouched block arrives as four empty strings — trimmed to
 * `undefined` one by one, and the block itself to `undefined` when nothing is
 * left, exactly as `sourceSchema` keeps an empty `source` off disk. Unlike
 * `source` no single part decides existence: a garnish alone is a spec.
 */
const drinkSchema = z
  .object({
    method: z.enum(DRINK_METHODS).or(z.literal("")).optional(),
    glass: z.string().optional(),
    ice: z.string().optional(),
    garnish: z.string().optional(),
  })
  .transform((arg): DrinkSpec | undefined => {
    const drink: DrinkSpec = {
      method: arg?.method || undefined,
      glass: arg?.glass?.trim() || undefined,
      ice: arg?.ice?.trim() || undefined,
      garnish: arg?.garnish?.trim() || undefined,
    };
    return Object.values(drink).some(Boolean) ? drink : undefined;
  });

/** A posted row: lodash `set` builds objects, and leaves holes `undefined`. */
function rowOf(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function textOf(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** The times an option may carry (46f), in the order they are stored. */
const OPTION_TIMES = ["prepTime", "cookTime", "totalTime"] as const;

/** How a refusal names an option's time field (45d's rule: say where). */
const OPTION_TIME_WORDS: Record<(typeof OPTION_TIMES)[number], string> = {
  prepTime: "prep time",
  cookTime: "cook time",
  totalTime: "total time",
};

/**
 * An option's posted time (46f): its hours and minutes inputs, as
 * `optionalDurationSchema` reads a timeline's — both blank (or a total of
 * 0) is no time, so an untouched card stores nothing. A number that is not
 * one is refused once, naming the option and the field ("Option “Bagels”
 * prep time isn't a number").
 */
function optionMinutes(
  value: unknown,
  path: [number, (typeof OPTION_TIMES)[number]],
  where: string,
  ctx: z.RefinementCtx,
): number | undefined {
  const row = rowOf(value);
  if (!row) return undefined;
  const hours = textOf(row.hours).trim();
  const minutes = textOf(row.minutes).trim();
  if (!hours && !minutes) return undefined;
  const hoursNumber = hours ? Number(hours) : 0;
  const minutesNumber = minutes ? Number(minutes) : 0;
  const bad = (
    [
      ["hours", hoursNumber],
      ["minutes", minutesNumber],
    ] as const
  ).find(([, number]) => !Number.isFinite(number) || number < 0);
  if (bad) {
    ctx.addIssue({
      code: "custom",
      path: [...path, bad[0]],
      message: `${where} ${OPTION_TIME_WORDS[path[1]]} isn't a number`,
    });
    return undefined;
  }
  const total = Math.round(hoursNumber * 60 + minutesNumber);
  return total > 0 ? total : undefined;
}

/**
 * The ingredient rows (45d). A blank row — an untouched "Add ingredient",
 * a blank heading — is dropped rather than refused: it carries nothing, and
 * refusing it is what left Roger with "Error parsing recipe" and no field
 * to look at. A kept line is kept exactly as posted (D4's round trip). An
 * all-blank list is no list, as an untouched one is.
 */
const ingredientsSchema = z
  .array(z.unknown())
  .optional()
  .transform((rows, ctx): Ingredient[] | undefined => {
    if (!rows) return undefined;
    const kept: Ingredient[] = [];
    rows.forEach((value: unknown, index) => {
      const row = rowOf(value);
      if (!row) return;
      const { ingredient, type } = row;
      if (typeof ingredient !== "string" || !ingredient.trim()) return;
      if (type !== undefined && type !== "" && type !== "heading") {
        ctx.addIssue({
          code: "custom",
          path: [index, "type"],
          message: `Ingredient ${index + 1} has an unknown kind`,
        });
        return;
      }
      /* 45e: a heading's `choice` (a hidden input) ties it to an option. */
      const choice = textOf(row.choice).trim();
      /* 65k2: a line's fill-ins, one hidden input of JSON. */
      const fills =
        type === "heading" ? [] : readFormFills(row.fills, ingredient);
      kept.push(
        type === "heading"
          ? { ingredient, type, ...(choice ? { choice } : {}) }
          : { ingredient, ...(fills.length ? { fills } : {}) },
      );
    });
    return kept.length ? kept : undefined;
  });

/**
 * A step's stored "uses" (47f), from its hidden inputs: the names, when the
 * `usesSet` marker says a list was posted — FormData cannot carry an empty
 * one, and "brings nothing in" is one. No marker is no list: the step keeps
 * the automatic guess, and nothing is stored for it.
 *
 * The list keeps the limits every other seat has (`curation/schema.ts`), so
 * a recipe saved here is one the CLI, the API and MCP can read, change and
 * write back: a name too long or a list too long is refused, saying which
 * step.
 */
function usesOf(
  row: Record<string, unknown>,
  path: (string | number)[],
  step: number,
  ctx: z.RefinementCtx,
): { uses?: string[] } {
  if (!textOf(row.usesSet).trim()) return {};
  const posted = Array.isArray(row.uses) ? row.uses : [];
  const uses = posted.map((name) => textOf(name).trim()).filter(Boolean);
  if (uses.length > USES_MAX_NAMES) {
    ctx.addIssue({
      code: "custom",
      path: [...path, "uses"],
      message: `Step ${step} lists more than ${USES_MAX_NAMES} ingredients under “uses”`,
    });
  }
  if (uses.some((name) => name.length > USES_MAX_NAME_LENGTH)) {
    ctx.addIssue({
      code: "custom",
      path: [...path, "uses"],
      message: `Step ${step} has a “uses” name longer than ${USES_MAX_NAME_LENGTH} characters`,
    });
  }
  return { uses };
}

/** A step's prep groups, from their one hidden input of JSON. */
function prepOf(
  row: Record<string, unknown>,
  path: (string | number)[],
  step: number,
  ctx: z.RefinementCtx,
): { prep?: PrepGroup[] } {
  const posted = textOf(row.prep).trim();
  if (!posted) return {};
  let value: unknown;
  try {
    value = JSON.parse(posted);
  } catch {
    return {};
  }
  const read = z.array(PrepGroupSchema).max(PREP_GROUPS_MAX).safeParse(value);
  if (!read.success) {
    ctx.addIssue({
      code: "custom",
      path: [...path, "prep"],
      message: `Step ${step} has a prep group that can't be saved: a name has up to ${PREP_NAME_MAX} characters, a note up to ${PREP_NOTE_MAX}`,
    });
    return {};
  }
  const prep = cleanPrep(read.data);
  return prep ? { prep } : {};
}

/** A line's start, for a message: "Divide cold dough into four…". */
function excerpt(text: string, max = 30): string {
  const line = text.replace(/\s+/g, " ").trim();
  if (line.length <= max) return line;
  const cut = line.slice(0, max);
  const word = cut.lastIndexOf(" ");
  return `${(word > 0 ? cut.slice(0, word) : cut).trimEnd()}…`;
}

/** A nameless group, by its first step or its place (it shows no number). */
function groupPlace(firstStep: string | undefined, stepsBefore: number) {
  if (firstStep) return `The group starting “${excerpt(firstStep)}”`;
  return stepsBefore
    ? `The group after step ${stepsBefore}`
    : "The first group";
}

/**
 * The steps (45d), checked by hand so each refusal names the step as the
 * form numbers it: in reading order across groups, a group's steps counted
 * and the group itself not (`InstructionsListInput`'s numbers).
 *
 * Dropped: a step with no name and no text, and a group with no name whose
 * steps are all blank. Refused, each saying where — a group shows no number,
 * so it is named by its name, its first step or its place: a named step
 * with no text ("Step 4 has no text"), a group with steps and no name
 * ("The group starting “Divide cold dough…” needs a name", "The group
 * after step 4 needs a name"), a named group with no steps ("Group
 * “Topping” has no steps") or only blank ones ("… has only empty steps").
 * A step always posts its text (the markdown field's hidden input), so an
 * entry with neither text nor steps is a group whose steps were removed.
 *
 * A step's empty name is no name (43e2, De2-6): an untitled step posts
 * `""`, which is not written into the recipe.
 */
const instructionsSchema = z
  .array(z.unknown())
  .optional()
  .transform((entries, ctx): InstructionEntry[] | undefined => {
    if (!entries) return undefined;
    const kept: InstructionEntry[] = [];
    /* 45e2: the entries as the sets read them (`choiceProblems`), each with
     * its posted index — a refused one too, so a set keeps its options —
     * and the worked-on set it is an option of (its posted `choiceSet`;
     * none for a set as stored, which no rule judges: 43-D4). */
    const shape: InstructionEntry[] = [];
    const posted: number[] = [];
    const sets: (string | undefined)[] = [];
    const shaped = (entry: InstructionEntry, index: number, set?: string) => {
      shape.push(entry);
      posted.push(index);
      sets.push(set);
    };
    let step = 0;
    entries.forEach((value: unknown, index) => {
      const entry = rowOf(value);
      if (!entry) return;
      const name = textOf(entry.name);
      const isGroup =
        Array.isArray(entry.instructions) || entry.text === undefined;
      if (!isGroup) {
        step += 1;
        const text = textOf(entry.text);
        if (!text.trim()) {
          if (name.trim()) {
            shaped({ text }, index);
            ctx.addIssue({
              code: "custom",
              path: [index, "text"],
              message: `Step ${step} has no text`,
            });
          }
          return;
        }
        shaped({ text }, index);
        kept.push({
          name: name || undefined,
          text,
          ...usesOf(entry, [index], step, ctx),
          ...prepOf(entry, [index], step, ctx),
        });
        return;
      }
      /* 45e2: in a set when `choice` was posted, even blank (a label being
       * typed): a worked-on set's rules are `choiceProblems`', below. */
      const posting =
        entry.choice === undefined ? undefined : textOf(entry.choice);
      const set =
        posting !== undefined && textOf(entry.choiceSet).trim()
          ? textOf(entry.choiceSet).trim()
          : undefined;
      const before = step;
      const steps: Instruction[] = [];
      let refused = false;
      const children = Array.isArray(entry.instructions)
        ? entry.instructions
        : [];
      children.forEach((childValue: unknown, childIndex) => {
        const child = rowOf(childValue);
        if (!child) return;
        step += 1;
        const childName = textOf(child.name);
        const text = textOf(child.text);
        if (!text.trim()) {
          if (childName.trim()) {
            refused = true;
            ctx.addIssue({
              code: "custom",
              path: [index, "instructions", childIndex, "text"],
              message: `Step ${step} has no text`,
            });
          }
          return;
        }
        steps.push({
          name: childName || undefined,
          text,
          ...usesOf(child, [index, "instructions", childIndex], step, ctx),
          ...prepOf(child, [index, "instructions", childIndex], step, ctx),
        });
      });
      if (!name.trim() && steps.length === 0 && !refused) return;
      /* 46f: an option's times, from its card's hours and minutes (or a
       * plain group's leftover ones, from hidden inputs). */
      const times: Partial<Record<(typeof OPTION_TIMES)[number], number>> = {};
      const where = name.trim()
        ? `Option “${name.trim()}”`
        : groupPlace(steps[0]?.text, before);
      for (const field of OPTION_TIMES) {
        const minutes = optionMinutes(entry[field], [index, field], where, ctx);
        if (minutes !== undefined) times[field] = minutes;
      }
      shaped(
        {
          name,
          instructions: [],
          ...(posting !== undefined ? { choice: posting } : {}),
          ...times,
        },
        index,
        set,
      );
      if (!name.trim()) {
        /* A worked-on option's missing name is said as the set's (below). */
        if (set !== undefined) return;
        ctx.addIssue({
          code: "custom",
          path: [index, "name"],
          message: `${groupPlace(steps[0]?.text, before)} needs a name`,
        });
        return;
      }
      if (steps.length === 0) {
        if (!refused) {
          ctx.addIssue({
            code: "custom",
            path: [index, "instructions"],
            message: `Group “${excerpt(name)}” has ${
              children.length ? "only empty steps" : "no steps"
            }`,
          });
        }
        return;
      }
      /* 45e: an option's set and yield ride along in hidden inputs, so a
         save with no changes keeps them (43-D4); 45e2 edits them. */
      const choice = (posting ?? "").trim();
      const optionYield = textOf(entry.recipeYield);
      kept.push({
        name,
        instructions: steps,
        ...(choice ? { choice } : {}),
        ...(optionYield.trim() ? { recipeYield: optionYield } : {}),
        ...times,
      });
    });
    for (const problem of choiceProblems(shape, sets)) {
      ctx.addIssue({
        code: "custom",
        path: [posted[problem.index], problem.field],
        message: problem.message,
      });
    }
    return kept.length ? kept : undefined;
  });

/**
 * The notes (47j): one markdown field a row, posted `notes[0]`, `notes[1]`…
 * (lodash `set` leaves a removed row's hole `undefined`). Trimmed, blank
 * rows dropped, and none at all is no `notes`. A note past the length
 * limit, or more notes than the limit, is refused where it is.
 */
const notesSchema = z
  .array(z.unknown())
  .optional()
  .transform((rows, ctx): string[] | undefined => {
    if (!rows) return undefined;
    const notes: string[] = [];
    rows.forEach((row, index) => {
      const note = cleanNotes([typeof row === "string" ? row : ""])[0];
      if (!note) return;
      if (note.length > NOTE_MAX_CHARS) {
        ctx.addIssue({
          code: "custom",
          path: [index],
          message: `Note ${notes.length + 1} is longer than ${NOTE_MAX_CHARS.toLocaleString("en-US")} characters`,
        });
      }
      notes.push(note);
    });
    if (notes.length > NOTES_MAX) {
      ctx.addIssue({
        code: "custom",
        path: [],
        message: `A recipe has at most ${NOTES_MAX} notes`,
      });
    }
    return notes.length ? notes : undefined;
  });

const RecipeFormSchema = z.object({
  name: z.string().min(1, { error: "Name is required" }),
  description: z.string().optional(),
  image: z.instanceof(File).optional(),
  clearImage: checkboxSchema,
  video: z.instanceof(File).optional(),
  clearVideo: checkboxSchema,
  videoImportUrl: z.string().optional(),
  videoUrl: z
    .string()
    .url({ error: "Video link isn't a URL" })
    .optional()
    .or(z.literal("")),
  date: z.optional(dateEpochSchema),
  slug: z.string().optional(),
  imageImportUrl: z.string().optional(),
  prepTime: durationSchema.optional(),
  cookTime: durationSchema.optional(),
  totalTime: durationSchema.optional(),
  recipeYield: z.string().optional(),
  source: sourceSchema.optional(),
  drink: drinkSchema.optional(),
  tags: z
    .array(z.string())
    .optional()
    /* Names as typed (slug refs): the save stores each as its term's slug
     * and labels a new term with it (`storedFormTags`). */
    .transform((tags) =>
      tags ? tags.map(tidyTagName).filter(Boolean) : undefined,
    ),
  ingredients: ingredientsSchema,
  instructions: instructionsSchema,
  notes: notesSchema,
  /*
   * 58c: the source page's nutrition label, a hidden field holding the
   * import's as JSON. Checked as a stored one is (`checkPageNutrition`);
   * what doesn't check is no label rather than an error no field can show.
   */
  nutrition: z
    .string()
    .optional()
    .transform((text) => pageNutritionFromText(text)),
  /* 71b: an import's "the page has a video", a hidden field. */
  pageVideo: z
    .string()
    .optional()
    .transform((value) => (value === "1" ? (true as const) : undefined)),
  timelines: z
    .array(
      z.object({
        name: z.string().optional(),
        note: z.string().optional(),
        default_offset: optionalDurationSchema.optional(),
        events: z.array(
          z.object({
            name: z.string().optional(),
            activeTime: checkboxSchema,
            defaultLength: durationSchema.transform((val) => val || 0),
            minLength: optionalDurationSchema.optional(),
            maxLength: optionalDurationSchema.optional(),
          }),
        ),
      }),
    )
    .optional(),
  action: z.enum(["overwrite"]).optional(),
});

export type ParsedRecipeFormData = z.infer<typeof RecipeFormSchema>;

export default function parseRecipeFormData(
  formData: FormData,
): ZodSafeParseResult<ParsedRecipeFormData> {
  return parseFormData(formData, RecipeFormSchema);
}

/**
 * 65k2: a line's fill-ins from the form's hidden JSON, kept within the
 * seats' caps and only while their words stand in the line; anything
 * unreadable is none.
 */
function readFormFills(value: unknown, ingredient: string): IngredientFill[] {
  const text = textOf(value).trim();
  if (!text) return [];
  try {
    /* The seats' caps and word check (`cleanLineFills`): a fill-in whose
     * words the line lost is dropped here, as the edit form's chip said. */
    return cleanLineFills(JSON.parse(text), ingredient).kept;
  } catch {
    return [];
  }
}
