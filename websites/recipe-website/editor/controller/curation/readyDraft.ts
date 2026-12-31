/**
 * A form's recipe as an action takes it, bounded: "Get ready to cook"'s draft
 * (65i) and, with the fields beside the lists, "Read everything"'s.
 */
import { z } from "zod";
import { DRINK_METHODS } from "recipe-website-common/controller/types";

/** A form's lists hold at most this many rows (a sanity bound, not a rule). */
const MAX_ROWS = 400;
const MAX_TEXT = 4_000;
/** A description or a note is prose, and longer than a line. */
const MAX_LONG = 20_000;
const MAX_MINUTES = 100_000;

/* What a proposal reads: each line's text, a heading's mark, a group's
 * name and its steps' text, name, stored uses and prep groups (all kept),
 * the times and the yield. The form keeps its own objects: the answer is
 * laid over them by text, in the browser. */
const LineSchema = z.object({
  ingredient: z.string().max(MAX_TEXT),
  type: z.literal("heading").optional(),
  choice: z.string().max(MAX_TEXT).optional(),
});
const StepSchema = z.object({
  text: z.string().max(MAX_TEXT),
  name: z.string().max(MAX_TEXT).optional(),
  uses: z.array(z.string().max(MAX_TEXT)).max(MAX_ROWS).optional(),
  prep: z
    .array(
      z.object({
        name: z.string().max(MAX_TEXT).optional(),
        note: z.string().max(MAX_TEXT).optional(),
        uses: z.array(z.string().max(MAX_TEXT)).max(MAX_ROWS).optional(),
      }),
    )
    .max(MAX_ROWS)
    .optional(),
});
const EntrySchema = z.union([
  z.object({
    name: z.string().max(MAX_TEXT),
    instructions: z.array(StepSchema).max(MAX_ROWS),
    choice: z.string().max(MAX_TEXT).optional(),
  }),
  StepSchema,
]);
const SectionSchema = z.object({
  name: z.string().max(MAX_TEXT).optional(),
  lines: z.array(z.string().max(MAX_TEXT)).max(MAX_ROWS),
});
export const ReadyDraftSchema = z.object({
  url: z.string().max(2_048).optional(),
  name: z.string().max(MAX_TEXT).optional(),
  ingredients: z.array(LineSchema).max(MAX_ROWS),
  instructions: z.array(EntrySchema).max(MAX_ROWS),
  prepTime: z.number().min(0).max(MAX_MINUTES).optional(),
  cookTime: z.number().min(0).max(MAX_MINUTES).optional(),
  totalTime: z.number().min(0).max(MAX_MINUTES).optional(),
  recipeYield: z.string().max(MAX_TEXT).optional(),
  /* The card's groups the import read (62n): laid with no fetch. Only a
   * card's — a model's or the steps' are never taken from a client. */
  sourceGroups: z
    .object({
      how: z.literal("card"),
      by: z.string().max(200),
      ingredients: z.array(SectionSchema).max(MAX_ROWS).optional(),
      steps: z.array(SectionSchema).max(MAX_ROWS).optional(),
    })
    .optional(),
});

/** … and what "Read everything" reads besides. */
export const ReadAllDraftSchema = ReadyDraftSchema.extend({
  description: z.string().max(MAX_LONG).optional(),
  notes: z.array(z.string().max(MAX_LONG)).max(MAX_ROWS).optional(),
  tags: z.array(z.string().max(MAX_TEXT)).max(MAX_ROWS).optional(),
  suggestedTags: z.array(z.string().max(MAX_TEXT)).max(MAX_ROWS).optional(),
  drink: z
    .object({
      method: z.enum(DRINK_METHODS).optional(),
      glass: z.string().max(MAX_TEXT).optional(),
      ice: z.string().max(MAX_TEXT).optional(),
      garnish: z.string().max(MAX_TEXT).optional(),
    })
    .optional(),
  hasImage: z.boolean().optional(),
  hasVideo: z.boolean().optional(),
  pageRead: z.boolean().optional(),
});
