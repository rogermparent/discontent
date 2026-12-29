"use server";

import { lockedRebuild } from "../lockedRebuild";
import { formTermsAlongside, storedFormTags } from "../formTags";
import { rebuildIndex } from "@discontent/cms/content/rebuildIndex";
import { revalidateDerivedState } from "@discontent/cms/content/next/revalidateDerived";
import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import {
  keepOrProposeSlug,
  proposeSlug,
} from "@discontent/cms/util/proposeSlug";
import { redirect } from "next/navigation";
import createDefaultGroupSlug from "recipe-website-common/controller/createGroupSlug";
import { featuredRecipeContentConfig } from "recipe-website-common/controller/featuredRecipeContentConfig";
import { getGroupBySlug } from "recipe-website-common/controller/data/readGroups";
import { groupContentConfig } from "recipe-website-common/controller/groupContentConfig";
import type { GroupFormState } from "recipe-website-common/controller/groupFormState";
import type {
  Group,
  GroupEntryKey,
  GroupItem,
  Recipe,
  RecipeEntryKey,
  RecipeEntryValue,
} from "recipe-website-common/controller/types";
import { readContentFileOrNull } from "@discontent/cms/content/readContentFile";
import { recipeContentConfig } from "recipe-website-common/controller/recipeContentConfig";
import {
  recipesToAppend,
  type GroupChoice,
} from "recipe-website-common/util/groupChoices";
import { z } from "zod";
import parseGroupFormData, {
  ParsedGroupFormData,
  planLinkFormError,
} from "../parseGroupFormData";
import type { UploadSpec } from "@discontent/cms/content/types";
import type { EditorContentConfig } from "@discontent/cms/content/editorContentConfig";
import { createGenericActions } from "@discontent/cms/content/genericActions";
import { authenticateUser } from "./shared";
import {
  groupDeleteSuccessConfig,
  groupSuccessConfig,
} from "../successConfigs";
import { curationContextFor } from "../apiContext";
import {
  addItem,
  assertNoGroupCycle,
  checkVariations,
  deleteGroup as deleteGroupAndFeatures,
  freeGroupSlug,
  getGroup,
  groupStoredAt,
  readGroupChoices,
  setItems,
} from "../curation/groups";
import type { PlanInstead } from "recipe-website-common/components/GroupDetailPage/types";
import { retickCooked } from "../curation/cooked";
import { followPlanRename } from "../curation/lookBack";
import { planInstead } from "../curation/planInstead";
import {
  GroupCycleError,
  ValidationError,
  toErrorObject,
} from "../curation/errors";
import {
  PLAN_CHANGED,
  planItemsKey,
} from "recipe-website-common/util/planPage";

/**
 * The parsed form, as a group record plus the uploads that go with it. The one
 * place the shape is assembled.
 *
 * Modelled on `buildRecipeData` (`actions/index.ts`) and for the same reason:
 * the data file's `image` and the upload's fate are two statements of one
 * decision, and deriving them apart is how a record ends up naming a file that
 * was never written. `current` is the record on disk — the *raw* read, never
 * the cached one (T5) — which is what carries an untouched picture forward
 * through an edit that says nothing about it.
 */
function buildGroupData(
  parsed: ParsedGroupFormData,
  date: number,
  current?: Group | null,
): {
  data: Group;
  uploads: Record<string, UploadSpec>;
} {
  const { name, kind, description, items, image, clearImage, tags } = parsed;

  /*
   * An empty `File` is what an untouched file input submits, so size is the
   * test for "a file was chosen", exactly as the recipe path has it.
   */
  const uploadedImage = image && image.size > 0 ? image : undefined;

  const uploads: Record<string, UploadSpec> = {
    image: {
      file: uploadedImage,
      clearFile: clearImage,
      existingFile: current?.image,
    },
  };

  const imageFileName = uploadedImage
    ? uploadedImage.name
    : clearImage
      ? undefined
      : current?.image;

  const data: Group = {
    name,
    date,
    kind,
    description,
    image: imageFileName,
    /*
     * Spread, never assigned (T16/24b). `tags` is already normalised and
     * defaulted to `[]` by the parser, so an untagged group writes no `tags`
     * key at all and its data file stays byte-identical to what it was — which
     * is also what clears the list when every chip is removed.
     */
    ...(tags.length > 0 ? { tags } : {}),
    items,
  };

  return { data, uploads };
}

const groupEditorConfig: EditorContentConfig<
  Group,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  any,
  GroupEntryKey,
  GroupFormState,
  ParsedGroupFormData
> = {
  contentConfig: groupContentConfig,
  successConfig: groupSuccessConfig,
  deleteSuccessConfig: groupDeleteSuccessConfig,
  label: "group",
  noun: "plan",
  // Auth is injected rather than imported: the factory lives in
  // @discontent/cms and cannot reach this app's `@/auth` alias. Required by
  // the type, so a content type cannot ship an unauthenticated write path.
  authenticate: authenticateUser,
  onRename: followPlanRename,

  parseFormData(formData: FormData) {
    const formResult = parseGroupFormData(formData);
    if (!formResult.success) {
      return {
        success: false as const,
        state: {
          errors: z.flattenError(formResult.error).fieldErrors,
          message: "Error parsing group",
        },
      };
    }
    return { success: true as const, parsed: formResult.data };
  },

  async buildCreateData(parsed, contentDirectory) {
    const date: number = parsed.date || Date.now();
    const slug = proposeSlug(
      parsed.slug || createDefaultGroupSlug({ name: parsed.name, date }),
    );
    const { data } = buildGroupData(parsed, date);
    return { slug, data: await withStoredTags(data, parsed, contentDirectory) };
  },

  async buildUpdateData(parsed, currentSlug, currentDate, contentDirectory) {
    /*
     * The *current* slug is the fallback, not a slug re-derived from the name:
     * renaming a group must not silently move its URL, which is how the
     * featured and page configs differ from each other and why this follows
     * featured recipes.
     */
    const slug = keepOrProposeSlug(parsed.slug, currentSlug);
    const date = parsed.date || currentDate || Date.now();
    const current = await getGroupBySlug({
      slug: currentSlug,
      contentDirectory,
    });
    const { data } = buildGroupData(parsed, date, current);
    return { slug, data: await withStoredTags(data, parsed, contentDirectory) };
  },

  async buildCreateUploads(parsed) {
    const { uploads } = buildGroupData(parsed, 0);
    return uploads;
  },

  async buildUpdateUploads(parsed, currentSlug, contentDirectory) {
    const current = await getGroupBySlug({
      slug: currentSlug,
      contentDirectory,
    });
    const { uploads } = buildGroupData(parsed, 0, current);
    return uploads;
  },

  buildCurrentIndexKey(currentDate, currentSlug): GroupEntryKey {
    return [currentDate, currentSlug];
  },

  /* What was typed, for a save refused over a newer version: the form's
   * inputs start over after any answer, so it mounts again with these. */
  extractFormData: ({ name, kind, description, date, slug, tags, items }) => ({
    name,
    kind,
    description,
    date: date || undefined,
    slug,
    tags,
    items,
  }),

  /* Slug refs: a tag no term has yet gets its record in the same commit. */
  alongside: (parsed, author) => formTermsAlongside(parsed.tags, author),

  /* A rename onto another plan is refused by name, not by the failed move. */
  checkSlugConflict: (slug, contentDirectory) =>
    groupStoredAt({ contentDirectory }, slug),
};

/** Slug refs: the group's tag names stored as term slugs (none: no key). */
async function withStoredTags(
  data: Group,
  parsed: { tags: string[] },
  contentDirectory: string,
): Promise<Group> {
  const tags = await storedFormTags(contentDirectory, parsed.tags);
  const { tags: _named, ...rest } = data;
  void _named;
  return tags ? { ...rest, tags } : (rest as Group);
}

const groupActions = createGenericActions(groupEditorConfig);

/**
 * `Group.kind` narrowed to `"meal-plan"` (31c, `24-D5`): a curated collection
 * is a term with a pinned front now. The curation seat refuses one in its
 * schema; the form is refused here, as a field error on Kind, because the
 * generic actions' build hooks cannot return one.
 */
const NEW_COLLECTION_REFUSED =
  "A new one is a meal plan. A collection is now a tag: tag its recipes, then describe the tag on its page.";

function refuseCollection(): GroupFormState {
  return {
    message: "Error parsing group",
    errors: { kind: [NEW_COLLECTION_REFUSED] },
  };
}

/**
 * The form's "Add group" rows can name any group (epic 31), so a write that
 * would make a group contain itself — directly or through a sub-group — is
 * refused here, before the generic action writes, with the curation seat's own
 * check. `null` when the items are fine, or there is nothing to check.
 */
async function groupCycleError(
  formData: FormData,
  fallbackSlug?: string,
): Promise<GroupFormState | null> {
  const parsed = parseGroupFormData(formData);
  if (!parsed.success || !(await authenticateUser())) return null;
  const { items, name, date } = parsed.data;
  if (!items.some((item) => item.group)) return null;
  const slug = fallbackSlug
    ? keepOrProposeSlug(parsed.data.slug, fallbackSlug)
    : proposeSlug(
        parsed.data.slug ||
          createDefaultGroupSlug({ name, date: date || Date.now() }),
      );
  try {
    await assertNoGroupCycle(
      { contentDirectory: getContentDirectory() },
      slug,
      items,
    );
  } catch (error) {
    if (error instanceof GroupCycleError) {
      const message = `That would put a plan inside itself: ${(error.details.groups ?? []).join(" → ")}.`;
      return { message, errors: { items: [message] } };
    }
    throw error;
  }
  return null;
}

/**
 * 58e1 (D10): the form carries a day plan's `cook` / `from` through, so a
 * save is held to the seat's rule (`planLinkFormError`). `null` when the
 * links hold.
 */
function planLinkError(formData: FormData): GroupFormState | null {
  const parsed = parseGroupFormData(formData);
  return parsed.success ? planLinkFormError(parsed.data.items) : null;
}

/**
 * 65k: each recipe row's Variation must be one its recipe has (the
 * curation seat's `checkVariations`, unforced), as the field error on
 * Items. `null` when they hold, or there is nothing to check.
 */
async function variationError(
  formData: FormData,
): Promise<GroupFormState | null> {
  const parsed = parseGroupFormData(formData);
  if (!parsed.success || !(await authenticateUser())) return null;
  if (!parsed.data.items.some((item) => item.variation)) return null;
  try {
    await checkVariations(
      { contentDirectory: getContentDirectory() },
      parsed.data.items,
      false,
    );
  } catch (error) {
    if (error instanceof ValidationError) {
      return { message: error.message, errors: { items: [error.message] } };
    }
    throw error;
  }
  return null;
}

/**
 * A save refused because its address is taken, with one like it that is free
 * for the form to offer. `self`: the plan being saved. The offer is a kindness:
 * failing to find one leaves the refusal as it was.
 */
async function withFreeSlug(
  state: GroupFormState,
  self?: string,
): Promise<GroupFormState> {
  if (!state.slugConflict) return state;
  const freeSlug = await freeGroupSlug(
    { contentDirectory: getContentDirectory() },
    state.slugConflict,
    self,
  ).catch(() => undefined);
  return freeSlug ? { ...state, freeSlug } : state;
}

export async function createGroup(
  prevState: GroupFormState | null,
  formData: FormData,
): Promise<GroupFormState> {
  if (formData.get("kind") === "collection") return refuseCollection();
  return (
    planLinkError(formData) ??
    (await variationError(formData)) ??
    (await groupCycleError(formData)) ??
    withFreeSlug(await groupActions.create(prevState, formData))
  );
}

/**
 * An existing collection may be re-saved as one — the form offers the legacy
 * option only to a group that already is a collection — but no other group
 * may become one. The record is read raw (T5), as `buildUpdateData` reads it.
 */
export async function updateGroup(
  currentDate: number,
  currentSlug: string,
  prevState: GroupFormState | null,
  formData: FormData,
): Promise<GroupFormState> {
  if (formData.get("kind") === "collection") {
    const current = await getGroupBySlug({
      slug: currentSlug,
      contentDirectory: getContentDirectory(),
    }).catch(() => null);
    if (current?.kind !== "collection") return refuseCollection();
  }
  return (
    planLinkError(formData) ??
    (await variationError(formData)) ??
    (await groupCycleError(formData, currentSlug)) ??
    withFreeSlug(
      await groupActions.update(currentDate, currentSlug, prevState, formData),
      currentSlug,
    )
  );
}

/**
 * The group page's Delete, through the curation seat rather than the generic
 * delete (epic 32, D1): `curation/groups.ts` `deleteGroup` also takes the
 * group's featured entries off the strip, and the browser and `group_delete`
 * should not disagree about what a delete does. `curationContextFor` gives it
 * the same revalidation a form write gets (`groupDeleteSuccessConfig`, and
 * the featured config for each unfeature); the redirect is the one the
 * generic delete made. `_currentDate` stays in the signature the page binds:
 * the seat reads the index key from the record itself.
 */
export async function deleteGroup(
  _currentDate: number,
  slug: string,
): Promise<void> {
  const email = await authenticateUser();
  if (!email) {
    throw new Error("Authentication required");
  }
  await deleteGroupAndFeatures(curationContextFor(email), slug);
  /* Outside any try: `redirect` throws, and that throw is the navigation. */
  redirect(groupDeleteSuccessConfig.redirectTo?.(slug) ?? "/groups");
}

/** A plan page write's answer (43p1): `{ok}`, or the seat's error message. */
export type PlanWriteResult = { ok: true } | { error: string };

/** The same, with something the person should know of a change that was made. */
export type PlanChangeResult = { ok: true; note?: string } | { error: string };

async function planWrite(
  run: (email: string) => Promise<unknown>,
): Promise<PlanWriteResult> {
  const email = await authenticateUser();
  if (!email) return { error: "Sign in to change the plan." };
  try {
    await run(email);
    return { ok: true };
  } catch (error) {
    return { error: toErrorObject(error).error.message };
  }
}

/**
 * The plan page's **Save** (43p1, D5): the rows in their new order, each
 * with its scale, and without the rows taken off — one commit through the
 * curation seat's `setItems`, which `PUT /api/group/<slug>` and the agents'
 * `group_set_items` also write through. The seat validates every item (a
 * scale must be positive, a sub-group row carries none) and refuses a
 * cycle. `force`: the page writes back rows it already had, and a dangling
 * row is a state the plan was in, not one this Save made (Dp1-5).
 */
export async function savePlanItems(
  slug: string,
  items: unknown,
  base: unknown,
): Promise<PlanWriteResult> {
  /*
   * `base`: the key of the rows the page's draft was made over
   * (`planItemsKey`). When the stored rows differ — another tab, the API or
   * an agent wrote since the page rendered — nothing is written and the page
   * says so, rather than this Save silently undoing that write.
   */
  if (typeof base !== "string") return { error: PLAN_CHANGED };
  return planWrite((email) =>
    setItems(curationContextFor(email), slug, items, {
      force: true,
      unchanged: (current) => planItemsKey(current) === base,
      changedMessage: PLAN_CHANGED,
    }),
  );
}

/**
 * "Tomorrow instead" and the plan's other changes (docs/plan-changes.md): the
 * rows as `planMove.ts` gave them, written as a Save is, and the log's ticks
 * moved to their rows' new keys. The plan is saved first: a log that can't be
 * written then is said, and undoes nothing.
 */
export async function changePlanItems(
  slug: string,
  items: unknown,
  base: unknown,
  ticks: readonly (readonly [string, string])[],
): Promise<PlanChangeResult> {
  const saved = await savePlanItems(slug, items, base);
  if ("error" in saved || !Array.isArray(ticks) || ticks.length === 0) {
    return saved;
  }
  const email = await authenticateUser();
  try {
    await retickCooked(curationContextFor(email!), { plan: slug, rows: ticks });
    return saved;
  } catch (error) {
    return {
      ok: true,
      note: `The plan is saved, but a tick may be on the wrong batch: ${toErrorObject(error).error.message}`,
    };
  }
}

/** What `insteadOf` offers for a plan's row, and what scales a pick for it. */
export async function readPlanInstead(
  slug: string,
  row: number,
  base: string,
  leaveOut: readonly string[],
): Promise<PlanInstead | { error: string }> {
  const email = await authenticateUser();
  if (!email) return { error: "Sign in to change the plan." };
  try {
    return await planInstead(curationContextFor(email), {
      slug,
      row,
      base,
      leaveOut,
    });
  } catch (error) {
    return { error: toErrorObject(error).error.message };
  }
}

/**
 * "Try to merge" (46h, 43-Dp1-11): the plan's rows as stored now, read
 * fresh from the content repository (no cached read), and each row's name
 * by its `recipe:<slug>` / `group:<slug>` key for the merge's lines. The
 * page merges them with its draft and writes the result through
 * `savePlanItems`, checked against exactly these rows.
 */
export async function readPlanItems(
  slug: string,
): Promise<
  { items: GroupItem[]; names: Record<string, string> } | { error: string }
> {
  const email = await authenticateUser();
  if (!email) return { error: "Sign in to change the plan." };
  try {
    const detail = await getGroup(curationContextFor(email), slug);
    const names: Record<string, string> = {};
    for (const item of detail.items) {
      const key =
        item.group !== undefined
          ? `group:${item.group}`
          : `recipe:${item.recipe}`;
      names[key] = item.name ?? item.group ?? item.recipe ?? key;
    }
    return { items: detail.group.items ?? [], names };
  } catch (error) {
    return { error: toErrorObject(error).error.message };
  }
}

/**
 * The plan page's "Add a recipe or a plan by name" (43p1): one row at the
 * end, one commit (`addItem`). Not forced — a name the page offered exists,
 * and a plan that would contain itself is refused.
 */
export async function addPlanItem(
  slug: string,
  ref: unknown,
): Promise<PlanWriteResult> {
  const value = (ref ?? {}) as { recipe?: unknown; group?: unknown };
  const target =
    typeof value.group === "string"
      ? { group: value.group }
      : typeof value.recipe === "string"
        ? { recipe: value.recipe }
        : undefined;
  if (!target) return { error: "Name a recipe or a plan to add." };
  return planWrite((email) => addItem(curationContextFor(email), slug, target));
}

/**
 * The recipe page's "Group" picker (51, Dg2): one row at the end, no label,
 * one commit (`addItem`, under the write lock). Not forced — a recipe the
 * page showed exists. A group that already has the recipe is the picker's
 * business (it opens that group); a stale picker adding it twice is allowed
 * (a plan may cook a dish twice). The answer carries the group's name for
 * the "Added to …" line, and `busy` says what to do in words.
 */
export type AddToGroupResult =
  { ok: true; slug: string; name: string } | { error: string };

export async function addRecipeToGroup(
  group: unknown,
  recipe: unknown,
): Promise<AddToGroupResult> {
  if (typeof group !== "string" || typeof recipe !== "string" || !group) {
    return { error: "Pick a plan to add the recipe to." };
  }
  const email = await authenticateUser();
  if (!email) return { error: "Sign in to add this recipe to a plan." };
  const ctx = curationContextFor(email);
  try {
    await addItem(ctx, group, { recipe });
    /* Written already: a failed name read must not read as a failed add. */
    const name = await getGroup(ctx, group)
      .then((detail) => detail.group.name)
      .catch(() => group);
    return { ok: true, slug: group, name };
  } catch (error) {
    const { code, message } = toErrorObject(error).error;
    if (code === "busy") {
      return {
        error:
          "Another change is being saved. Wait a few seconds and try again.",
      };
    }
    if (code === "not_found") {
      return { error: "That plan is gone. Reload the page to see the list." };
    }
    if (code === "unknown_recipe") {
      return { error: "This recipe is gone, so it can't be added." };
    }
    return { error: message };
  }
}

/**
 * The groups that picker offers, for a recipe that isn't open: the installed
 * app's own menu on a link to it (70i).
 */
export async function groupChoicesFor(
  recipe: unknown,
): Promise<{ groups: GroupChoice[] } | { error: string }> {
  if (typeof recipe !== "string" || !recipe) {
    return { error: "This recipe is gone, so it can't be added." };
  }
  const email = await authenticateUser();
  if (!email) return { error: "Sign in to add this recipe to a plan." };
  try {
    return {
      groups: await readGroupChoices(curationContextFor(email), recipe),
    };
  } catch (error) {
    return { error: toErrorObject(error).error.message };
  }
}

/**
 * `/search`'s "Add to a group" (65j): the picked recipes appended to the
 * group in the order given, each recipe the group already names skipped and
 * counted — one commit through the curation seat's `setItems`, the write the
 * plan page's Save makes, checked under the write lock against the rows it
 * read: when another write changed the group since, nothing is written and
 * the answer says to try again. Forced as Save is (a row already
 * dangling is a state the group was in), so the new recipes are checked here
 * first: a recipe the page showed may have been deleted since.
 */
export type AddRecipesResult =
  | { ok: true; slug: string; name: string; added: number; skipped: number }
  | { error: string };

/** More than a page of picks is a hand-forged post, not a selection. */
const ADD_MAX = 500;

export async function addRecipesToGroup(
  group: unknown,
  recipes: unknown,
): Promise<AddRecipesResult> {
  if (
    typeof group !== "string" ||
    !group ||
    !Array.isArray(recipes) ||
    recipes.length === 0 ||
    recipes.length > ADD_MAX ||
    !recipes.every((slug) => typeof slug === "string" && slug)
  ) {
    return { error: "Pick a plan and at least one recipe." };
  }
  const email = await authenticateUser();
  if (!email) return { error: "Sign in to add recipes to a plan." };
  const ctx = curationContextFor(email);
  try {
    const detail = await getGroup(ctx, group);
    const current = detail.group.items ?? [];
    const { add, skipped } = recipesToAppend(current, recipes as string[]);
    const name = detail.group.name;
    if (add.length === 0) {
      return { ok: true, slug: group, name, added: 0, skipped: skipped.length };
    }
    const gone: string[] = [];
    for (const recipe of add) {
      const found = await readContentFileOrNull<
        Recipe,
        RecipeEntryValue,
        RecipeEntryKey
      >({
        config: recipeContentConfig,
        slug: recipe,
        contentDirectory: ctx.contentDirectory,
      });
      if (!found) gone.push(recipe);
    }
    if (gone.length > 0) {
      return {
        error: `${gone.join(", ")} ${gone.length === 1 ? "is" : "are"} gone. Reload the page and pick again.`,
      };
    }
    const base = planItemsKey(current);
    await setItems(
      ctx,
      group,
      [...current, ...add.map((recipe) => ({ recipe }))],
      {
        force: true,
        unchanged: (stored) => planItemsKey(stored) === base,
        changedMessage:
          "The plan changed while adding. Reload the page and try again.",
      },
    );
    return {
      ok: true,
      slug: group,
      name,
      added: add.length,
      skipped: skipped.length,
    };
  } catch (error) {
    const { code, message } = toErrorObject(error).error;
    if (code === "busy") {
      return {
        error:
          "Another change is being saved. Wait a few seconds and try again.",
      };
    }
    if (code === "not_found") {
      return { error: "That plan is gone. Reload the page to see the list." };
    }
    return { error: message };
  }
}

export async function rebuildGroupIndex() {
  /* A server action is a public POST: the button's page is signed in, a
   * request need not be. */
  if (!(await authenticateUser())) return;
  const contentDirectory = getContentDirectory();
  /* Under the write lock (34d): see `lockedRebuild`. Busy: nothing moved. */
  const rebuilt = await lockedRebuild(contentDirectory, "rebuild groups", () =>
    rebuildIndex({
      config: groupContentConfig,
      contentDirectory,
    }),
  );
  if (!rebuilt) return;
  /*
   * Two configs, and the second one is not a widening — it is what the rebuild
   * actually did. `rebuildIndex` cascades through `referencedBy` by default,
   * and since 22g groups have a dependent: a featured entry may point at a
   * group, borrowing its `name` and `kind`. So this call has already
   * reprojected the featured-recipes index as well, and a seat that named only
   * groups would leave every featured *group* card serving pre-rebuild borrowed
   * values — the exact failure the button exists to repair.
   *
   * The narrowness that remains is still the point, and it is the same argument
   * `rebuildFeaturedRecipeIndex` makes: a group rebuild moves no recipe record,
   * no recipe page and no recipe aggregate, so recipes are not on this list.
   *
   * It expands to five tags: the group keyspace, the "Appears in" aggregate and
   * `item:groups`, then the featured keyspace and `item:featured-recipes`. The
   * item catch-alls are what every repair seat fires, because a rebuild
   * reprojects and cannot know which cached records are still right.
   */
  revalidateDerivedState([groupContentConfig, featuredRecipeContentConfig]);
}
