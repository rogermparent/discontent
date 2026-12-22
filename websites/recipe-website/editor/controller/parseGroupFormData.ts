import { ZodSafeParseResult, z } from "zod";
import parseFormData from "@discontent/cms/forms/parseFormData";
import checkboxSchema from "@discontent/cms/forms/schema/checkbox";
import dateEpochSchema from "@discontent/cms/forms/schema/dateEpoch";
import { tidyTagName } from "recipe-website-common/controller/tagRefs";
import type { GroupItem } from "recipe-website-common/controller/types";
import { SCALE_MESSAGE, isValidScale } from "recipe-website-common/util/scale";
import {
  parseItemFills,
  parseItemPicks,
} from "recipe-website-common/util/itemVariation";
import {
  PLAN_COOK_ID,
  PLAN_COOK_ID_MAX,
  PLAN_DAY_MAX,
  PLAN_MEAL_MAX,
  PLAN_PORTIONS_MAX,
  planLinkProblem,
  withoutDanglingFrom,
} from "recipe-website-common/util/planDayItems";

/** Blank text is absent text — the form always submits the input, empty or not. */
const optionalText = z
  .string()
  .optional()
  .transform((value) => {
    const trimmed = value?.trim();
    return trimmed ? trimmed : undefined;
  });

/**
 * One row of the items fieldset: a recipe the picker chose, or a sub-group the
 * form is carrying through read-only (23c/D18).
 *
 * Both refs are optional and neither is refused when both arrive, unlike the
 * JSON schema's XOR: this parses a *browser form*, whose group rows are hidden
 * inputs the page rendered from what was already on disk, and the honest
 * failure mode for a hand-forged post is a row that writes one key, not a 400
 * on a form nobody can submit wrong. `{group}` wins because a group row has no
 * recipe input at all.
 */
const GroupItemSchema = z.object({
  recipe: optionalText,
  group: optionalText,
  label: optionalText,
  note: optionalText,
  /*
   * A recipe row's multiplier (epic 32, D4), blank for none. Validated on the
   * list below, not here, so only a row that is kept can fail on it.
   */
  scale: optionalText,
  /*
   * 65k: the row's variation, `key:slug,key:slug` (`formatItemPicks`), from
   * the row's Variation selects; blank for the recipe as written. Checked
   * against the recipe by the action (`checkVariations`).
   */
  pick: optionalText,
  /* 65k2: the row's fill-ins (JSON, `formatItemFills`) and batch name. */
  fills: optionalText,
  variationLabel: optionalText,
  /*
   * 58e1 (D10): a day plan's structure, carried through as hidden inputs
   * (`Form/Group`): the form doesn't edit it, and a save must not drop it.
   * Read leniently, as the rest of the form is: a value out of bounds is
   * left off, never a 400 on a form nobody can submit wrong.
   */
  day: optionalText,
  meal: optionalText,
  portions: optionalText,
  cook: optionalText,
  from: optionalText,
});

/** A carried `day` or `portions`: a number in bounds, else none. */
function planNumber(
  text: string | undefined,
  { whole, max }: { whole: boolean; max: number },
): number | undefined {
  if (text === undefined) return undefined;
  const value = Number(text);
  if (!Number.isFinite(value) || value <= 0 || value > max) return undefined;
  if (whole && !Number.isInteger(value)) return undefined;
  return value;
}

/** A carried `cook` or `from` id, else none. */
function planId(text: string | undefined): string | undefined {
  return text && text.length <= PLAN_COOK_ID_MAX && PLAN_COOK_ID.test(text)
    ? text
    : undefined;
}

const GroupFormSchema = z.object({
  name: z.string().min(1, "Name is required"),
  /*
   * Defaulted rather than required so a form posted without the select — a
   * programmatic write, or a future create surface — lands on the one kind a
   * new group may have (31c). `collection` still *parses*, because re-saving
   * an existing collection posts it back; whether it may be written is the
   * action's call (`actions/groups.ts`), which knows the record on disk.
   */
  kind: z.enum(["meal-plan", "collection"]).default("meal-plan"),
  description: optionalText,
  /*
   * The group's own picture (22h), declared exactly as the recipe form declares
   * its own: the file itself, and the checkbox that clears one. There is no
   * `imageImportUrl` here — the browser form has no import flow, and the
   * import-by-URL path is the CLI's (`--image-url` → `GroupInputSchema`).
   */
  image: z.instanceof(File).optional(),
  clearImage: checkboxSchema,
  date: z.optional(dateEpochSchema),
  slug: z.string().optional(),
  /*
   * The tag chips (24b). `.default([])` for exactly the reason `items` has one:
   * `FormData` cannot represent an empty array, so a group whose every chip was
   * removed submits no `tags[...]` key at all and the parsed value would be
   * `undefined` — a validation failure on the one edit that means "clear them".
   *
   * Normalised here rather than trusted from the client: the chips input
   * normalises as it commits, but a hand-forged post is the reason this runs
   * server-side, and the same function the curation seat uses is what keeps the
   * two write paths naming terms identically.
   */
  /* Names as typed (slug refs): stored as term slugs on save. */
  tags: z
    .array(z.string())
    .default([])
    .transform((tags) => tags.map(tidyTagName).filter(Boolean)),
  /*
   * `.default([])` is load-bearing (T11): `FormData` cannot represent an empty
   * array, so a group with every row removed submits no `items[...]` key at all
   * and the parsed value is `undefined`. Without the default that is a
   * validation failure on the one edit a curator most wants — emptying a group
   * — rather than an empty group.
   */
  items: z
    .array(GroupItemSchema)
    .default([])
    /*
     * A kept recipe row's scale must be positive, with the message the JSON
     * schemas use; the error lands on `items` and prints above the rows
     * (`GroupFormErrors`). Checked here rather than on the field so a blank
     * row (dropped just below) or a group row (whose scale the last transform
     * drops; it has no Scale input) can't fail the whole form over junk in a
     * field nobody will read (32-close). The path keeps the row's form index.
     */
    .superRefine((items, ctx) => {
      items.forEach((item, index) => {
        if (item.group || !item.recipe || item.scale === undefined) return;
        if (!isValidScale(item.scale)) {
          ctx.addIssue({
            code: "custom",
            path: [index, "scale"],
            message: SCALE_MESSAGE,
          });
        }
      });
    })
    /*
     * A row that names neither is a row the user added and left blank, not an
     * error: the picker starts empty and "Add recipe" appends another empty
     * one. Dropping them here keeps the form forgiving and keeps every ref
     * downstream non-empty — the aggregate folds would otherwise key a list on
     * "". `optionalText` has already trimmed and emptied both.
     */
    .transform((items) =>
      items.filter((item) => Boolean(item.recipe || item.group)),
    )
    /*
     * One key each, group first. The rows are what goes on disk, and a recipe
     * row carrying `group: undefined` — or worse, both — would be a data file
     * that no longer matches `GroupItem`'s union.
     */
    .transform((items): GroupItem[] =>
      withoutDanglingFrom(
        items.map(
          ({
            recipe,
            group,
            label,
            note,
            scale,
            pick,
            fills: fillsText,
            variationLabel,
            ...plan
          }): GroupItem => {
            const picks = group ? {} : parseItemPicks(pick);
            const fills = group ? {} : parseItemFills(fillsText);
            const batch =
              !group && variationLabel ? variationLabel.slice(0, 80) : "";
            const variation = {
              ...(Object.keys(picks).length > 0 ? { picks } : {}),
              ...(Object.keys(fills).length > 0 ? { fills } : {}),
              ...(batch ? { label: batch } : {}),
            };
            const day = planNumber(plan.day, {
              whole: true,
              max: PLAN_DAY_MAX,
            });
            const meal =
              plan.meal && plan.meal.length <= PLAN_MEAL_MAX
                ? plan.meal
                : undefined;
            const portions = group
              ? undefined
              : planNumber(plan.portions, {
                  whole: false,
                  max: PLAN_PORTIONS_MAX,
                });
            const cook = group ? undefined : planId(plan.cook);
            const from = group ? undefined : planId(plan.from);
            return {
              ...(group ? { group } : { recipe: recipe as string }),
              ...(label ? { label } : {}),
              ...(note ? { note } : {}),
              ...(scale && !group ? { scale } : {}),
              ...(Object.keys(variation).length > 0 ? { variation } : {}),
              ...(day !== undefined ? { day } : {}),
              ...(meal ? { meal } : {}),
              ...(portions !== undefined ? { portions } : {}),
              ...(cook ? { cook } : {}),
              ...(from && from !== cook ? { from } : {}),
            } as GroupItem;
          },
        ),
      ),
    ),
});

export type ParsedGroupFormData = z.infer<typeof GroupFormSchema>;

export default function parseGroupFormData(
  formData: FormData,
): ZodSafeParseResult<ParsedGroupFormData> {
  return parseFormData(formData, GroupFormSchema);
}

/**
 * 58e1 (D10): a parsed form's rows held to the seat's link rule
 * (`checkPlanLinks`): a cook id once, and no row eating from a cook before
 * its day — as the form's field error on Items, or `null` when they hold.
 * (A `from` naming no cook was already dropped by the parse.)
 */
export function planLinkFormError(
  items: readonly GroupItem[],
): { message: string; errors: { items: string[] } } | null {
  const problem = planLinkProblem(items);
  return problem
    ? { message: problem.message, errors: { items: [problem.message] } }
    : null;
}
