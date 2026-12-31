"use client";

import Link from "next/link";
import UpdateRecipeFields from "recipe-website-common/components/Form/Update";
import { RecipeFormShell } from "recipe-website-common/components/Form/RecipeFormShell";
import {
  RecipeFormFrame,
  RecipeFormRail,
} from "recipe-website-common/components/Form/RecipeFormFrame";
import {
  useActionState,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import {
  changedFields,
  withSlugConflict,
} from "recipe-website-common/components/Form/sections";
import {
  recipeToFormValues,
  useRecipeForm,
  type RecipeFormValues,
} from "recipe-website-common/components/Form/formContext";
import type { FillMarks } from "recipe-website-common/components/Form/fillMarks";
import {
  pictureCarry,
  pictureTouched,
  readPictureInputs,
  type PictureInputs,
} from "recipe-website-common/components/Form/pictureCarry";
import type {
  InstructionEntry,
  Recipe,
} from "recipe-website-common/controller/types";
import {
  SAVE_AS_FIELD,
  type RecipeFormState,
} from "recipe-website-common/controller/formState";
import { BASE_VERSION_FIELD } from "@discontent/cms/forms/formState";
import { ChangedSinceOpened } from "recipe-website-common/components/Form/ChangedSinceOpened";
import {
  keptPictures,
  marksStillHeld,
  sameRecipeForm,
  valuesAsRecipe,
  type RecipeDraft,
} from "recipe-website-common/components/Form/recipeDraft";
import {
  DraftBar,
  DraftKept,
  draftTime,
} from "recipe-website-common/components/Form/DraftBar";
import {
  DraftPartsProvider,
  useDraftParts,
} from "recipe-website-common/components/Form/draftParts";
import {
  savesDraft,
  type DraftOf,
  type DraftReading,
} from "recipe-website-common/state/draftKeeper";
import { useDraft, useDraftKeeper } from "recipe-website-common/state/useDraft";
import {
  changedPictures,
  RECIPE_MERGE_FIELDS,
} from "recipe-website-common/components/Form/recipeMerge";
import type { MergeSide } from "recipe-website-common/util/threeWayMerge";
import { useStore } from "@tanstack/react-form";
import type { ImportedRecipe } from "recipe-website-common/util/importRecipeData";
import { suggestChoices } from "recipe-website-common/util/suggestChoices";
import { usesOffers } from "recipe-website-common/util/usesSuggestions";
import { StaticImageProps } from "@discontent/next-static-image/src";
import type { TagPickerData } from "recipe-website-common/components/Form/Tags/tagPicker";
import {
  applyEstimate,
  fillGaps,
} from "recipe-editor/controller/curation/fillGaps";
import type { ComparedField } from "recipe-editor/controller/curation/sourceCompare";
import type { FillResult } from "recipe-editor/controller/curation/fillRecipe";
import { saveRecipe } from "../../../../../../controller/actions";
import { useKeptEdit, type KeptEditForm } from "@/outbox/useKeptEdit";
import FillFromSource, { type FillOutcome } from "./FillFromSource";
import AddGroups from "../../../new-recipe/AddGroups";
import ReadEverything, {
  type ReadableForm,
} from "../../../new-recipe/ReadEverything";
import ReadyToCook from "../../../new-recipe/ReadyToCook";
import { SubmitOnce } from "../../../new-recipe/SubmitOnce";
import type { ReadAllReview } from "recipe-editor/controller/curation/readAllReview";
import {
  ReadyFormBridge,
  FormMarksProvider,
} from "recipe-website-common/components/Form/readyMark";
import { GroupsFormBridge } from "recipe-website-common/components/Form/groupsMark";
import {
  hasHeadings,
  hasStepGroups,
} from "recipe-website-common/util/lineGroups";
import { isVideoUrl } from "recipe-website-common/util/videoUrl";
import EditWithAi, {
  type EditApplied,
  type EditModelsShown,
  type EditUndone,
} from "./EditWithAi";
import {
  acceptEdit,
  stackEdit,
  undoEdit,
} from "recipe-website-common/components/Form/editMarks";
import {
  editValuesOf,
  sameEditValue,
  type EditField,
  type EditValues,
} from "recipe-website-common/util/editRequest";
import type { EditResult } from "recipe-editor/controller/llm/editResult";
import {
  ModelChoicesProvider,
  type ModelChoices,
} from "recipe-website-common/components/Form/Instructions/modelChoices";
import { choicesResultAction, choicesStartAction } from "./choicesActions";
import {
  GramsProvider,
  type GramsSurface,
} from "recipe-website-common/components/Form/Ingredients/gramsContext";
import { GramMarksProvider } from "recipe-website-common/components/Form/Ingredients/gramMarks";
import type { GramsBankEntry } from "recipe-website-common/util/gramsBank";
import {
  gramsResultAction,
  gramsStartAction,
  saveGramsToBankAction,
} from "./gramsActions";
import {
  NutritionProvider,
  type NutritionSurface,
} from "recipe-website-common/components/Form/Ingredients/nutritionContext";
import {
  nutritionPreviewAction,
  nutritionResultAction,
  nutritionStartAction,
  saveNutritionToBankAction,
} from "./nutritionActions";

/** The read a reload of this page follows, in its address. */
function followRead(job: string | undefined) {
  const url = new URL(window.location.href);
  if (job) url.searchParams.set("read", job);
  else url.searchParams.delete("read");
  window.history.replaceState(window.history.state, "", url);
}

/** A fill the form holds (45b): what it was remounted with, and its marks. */
interface AppliedFill {
  key: string;
  recipe: Partial<ImportedRecipe>;
  marks: FillMarks;
  /**
   * Changes the form's values miss: a picture or video waiting as an import
   * URL, and the picture inputs carried over the remount.
   */
  extraChanges: number;
  /** The picture and video inputs the person had set, carried (F1). */
  pictures?: PictureInputs;
}

/** What the form holds now: its values, and its uncontrolled picture inputs. */
interface FormReading {
  values: RecipeFormValues;
  pictures: PictureInputs;
  /** What it was filled with: a mark goes once a field says something else. */
  left?: RecipeFormValues;
}

/**
 * Hands the parent a way to read the form's current values: the fill
 * strip sits outside the form (its state outlives a remount), and fills
 * over what the person has typed, not over the stored recipe (F1) — the
 * picture and video inputs included, which the form instance does not hold.
 */
function ValuesProbe({
  readRef,
}: {
  readRef: RefObject<(() => FormReading) | undefined>;
}) {
  const form = useRecipeForm();
  useEffect(() => {
    readRef.current = () => {
      const element = document.getElementById("recipe-form");
      return {
        values: form.state.values,
        pictures: element ? readPictureInputs(element) : {},
        left: form.options.defaultValues,
      };
    };
  }, [form, readRef]);
  return null;
}

/**
 * The picture and video inputs as they were at the last Save, for the form a
 * refused save mounts afresh: they are not in the values the server hands
 * back, and a file can't be typed again.
 */
function useSentPictures(stored: Recipe) {
  const [sent, setSent] = useState<PictureInputs>();
  useEffect(() => {
    const onSubmit = (event: Event) => {
      const form = event.target;
      if (!(form instanceof HTMLFormElement) || form.id !== "recipe-form") {
        return;
      }
      const inputs = readPictureInputs(form);
      setSent(pictureCarry(inputs, pictureTouched(inputs, stored)));
    };
    /* On the document: the form is another element after each remount. */
    document.addEventListener("submit", onSubmit, true);
    return () => document.removeEventListener("submit", onSubmit, true);
  }, [stored]);
  return sent;
}

/** What the form was opened on: the stored recipe, where it is, its version. */
interface Opened {
  recipe: Recipe;
  slug: string;
  version: string;
}

/** `ChangedSinceOpened` over the form's live values. */
function RecipeChanged({
  opened,
  now,
  since,
  onMerge,
}: {
  opened: Opened;
  now: Opened;
  /** The time of the draft it changed since; none, since it was opened. */
  since?: number;
  onMerge(values: RecipeFormValues, kept: "both" | MergeSide): void;
}) {
  const form = useRecipeForm();
  const mine = useStore(form.store, (state) => state.values);
  const pictures = changedPictures(opened.recipe, now.recipe);
  return (
    <ChangedSinceOpened
      noun="recipe"
      since={
        since === undefined
          ? undefined
          : `since your unsaved changes from ${draftTime(since)}`
      }
      fields={RECIPE_MERGE_FIELDS}
      base={recipeToFormValues(opened.recipe, opened.slug)}
      mine={mine}
      theirs={recipeToFormValues(now.recipe, now.slug)}
      notes={
        pictures.length
          ? [
              `Its ${pictures.join(" and ")} changed too. The newer ${
                pictures.length > 1 ? "ones stay" : "one stays"
              } unless you set your own below.`,
            ]
          : []
      }
      onMerge={onMerge}
    />
  );
}

/**
 * `/recipe/<slug>/edit` in edit form B (43e1): the same rail and sections as
 * a new recipe, without Start from — Save and Cancel in the rail (a sticky
 * bar on a phone), with the count of fields changed since the page loaded.
 *
 * 45b: with a source link (or a video) the form starts with "Fill gaps from
 * the source": the fill job's result fills the form's empty fields — a
 * remount with the merged values, while the rail's baseline stays the
 * stored recipe, so "N changes · not saved" counts the fills — each marked,
 * until Save writes them or Undo puts the stored recipe back.
 */
export default function EditRecipeForm({
  recipe: openedRecipe,
  slug: openedSlug,
  version: openedVersion,
  history = false,
  defaultImage: openedImage,
  tagPicker,
  fillSource,
  llmModel,
  usesModel,
  away,
  initialFillJob,
  initialReadJob,
  readModel,
  initialRequest,
  choicesModel,
  choicesUnavailable,
  editModels,
  usesAsk,
  grams,
  nutrition,
}: {
  slug: string;
  recipe: Recipe;
  /** `contentVersion` of `recipe`: Save is refused over any other. */
  version: string;
  /** It has saved versions to go back to. */
  history?: boolean;
  defaultImage?: StaticImageProps | undefined;
  /** The tag picker's vocabulary and counts (43e2). */
  tagPicker?: TagPickerData;
  /** The link "Fill gaps from the source" reads (45b); none, no fill. */
  fillSource?: string;
  /** The editor's model, for the fill's estimate (45b). */
  llmModel?: string;
  /** The model a fill asks what each step uses (47g); none, it asks none. */
  usesModel?: string;
  /** `?away=<id>`: an edit kept on this device, to open here. */
  away?: string;
  /** `?fill=<job>`: a fill to follow, or to apply again (45b). */
  initialFillJob?: string;
  /** `?read=<job>`: a "Read everything" to follow, or to look over again. */
  initialReadJob?: string;
  /** Who "Read everything" asks; none, it is not offered. */
  readModel?: string;
  /** What "Edit with AI" opens with: a Made it note. */
  initialRequest?: string;
  /** Who "Look for alternatives with the model" asks (46f). */
  choicesModel?: string;
  /** Why it is off, when no model is set up (46f). */
  choicesUnavailable?: string;
  /** Who answers "Edit with AI" requests (47i): the local model, Claude. */
  editModels?: EditModelsShown;
  /** Who "Suggest step uses" asks (47i), or why nobody is. */
  usesAsk?: { model: string } | { unavailable: string };
  /**
   * 51f: "Add grams" — the gram bank's entries, and who the model step
   * asks (or why nobody can be).
   */
  grams?: {
    entries: GramsBankEntry[];
    model?: string;
    unavailable?: string;
  };
  /** 58b: "Add nutrition" — who the model step asks (or why nobody can be). */
  nutrition?: {
    model?: string;
    unavailable?: string;
  };
}) {
  /*
   * What the form's edits are over: the recipe the page loaded, until a merge
   * with a newer version puts that one in its place — for what counts as a
   * change, what Undo goes back to, and the version Save sends. State, not
   * the props: a refresh hands this form newer props and never newer inputs,
   * and a newer version beside old inputs is the overwrite Save must refuse.
   */
  const [opened, setOpened] = useState<Opened>({
    recipe: openedRecipe,
    slug: openedSlug,
    version: openedVersion,
  });
  const { recipe, slug, version } = opened;
  /* The newest version this page knows: what discarding a draft goes back to. */
  const [newest, setNewest] = useState<Opened>(opened);
  /* 70d: a restored draft made over an older version than the newest. */
  const [outdated, setOutdated] = useState<{ at: number }>();
  const keeper = useDraftKeeper<RecipeDraft>();
  const parts = useDraftParts(keeper.touch);
  /* The page made this for the picture it loaded; another has none here. */
  const defaultImage =
    recipe.image === openedRecipe.image && slug === openedSlug
      ? openedImage
      : undefined;
  /* 46f: the Steps section's model action, bound to this recipe. */
  const modelChoices = useMemo<ModelChoices>(
    () => ({
      model: choicesModel,
      unavailable: choicesUnavailable,
      start: (name, outline) => choicesStartAction(slug, name, outline),
      result: (job) => choicesResultAction(job),
    }),
    [slug, choicesModel, choicesUnavailable],
  );
  /* 51f: "Add grams", bound to this recipe. */
  const gramsSurface = useMemo<GramsSurface | undefined>(
    () =>
      grams
        ? {
            entries: grams.entries,
            ...(grams.model ? { model: grams.model } : {}),
            ...(grams.unavailable ? { unavailable: grams.unavailable } : {}),
            ask: (lines) => gramsStartAction(slug, lines),
            result: (job) => gramsResultAction(job),
            saveToBank: (input) => saveGramsToBankAction(input),
          }
        : undefined,
    [grams, slug],
  );
  /* 58b: "Add nutrition", bound to this recipe. */
  const pageLabel = recipe.nutrition;
  const nutritionSurface = useMemo<NutritionSurface | undefined>(
    () =>
      nutrition
        ? {
            ...(nutrition.model ? { model: nutrition.model } : {}),
            ...(nutrition.unavailable
              ? { unavailable: nutrition.unavailable }
              : {}),
            /* The page's own label goes with the form's values: with no yield,
               the servings are counted by it, as on the recipe's page. */
            preview: (input, pending) =>
              nutritionPreviewAction(
                { ...input, nutrition: pageLabel },
                pending,
              ),
            ask: (asks) => nutritionStartAction(slug, asks),
            result: (job) => nutritionResultAction(job),
            saveToBank: (input) => saveNutritionToBankAction(input),
          }
        : undefined,
    [nutrition, slug, pageLabel],
  );
  const { date } = recipe;
  const initialState = { message: "", errors: {} } as RecipeFormState;
  /* With the editor out of reach, Save keeps the edit on the device. */
  const formNow = useRef<KeptEditForm>(undefined);
  const edits = useKeptEdit(formNow, away);
  const [state, dispatch] = useActionState(
    edits.through(
      savesDraft(saveRecipe.bind(null, date, slug), () => {
        keeper.finish();
        edits.saved();
      }),
      keeper.finish,
    ),
    initialState,
  );
  /* One state for every save: a refused Overwrite is said like any other. */
  const saveAs = (how: "overwrite" | "new") => (formData: FormData) => {
    formData.set(SAVE_AS_FIELD, how);
    dispatch(formData);
  };
  const sentPictures = useSentPictures(recipe);
  const [applied, setApplied] = useState<AppliedFill | null>(null);
  /* The fill or request the form holds now, for the callbacks below. */
  const appliedNow = useRef<AppliedFill | null>(null);
  /* Remounts the form: a fill, then an Undo, each a fresh instance. */
  const [undoKey, setUndoKey] = useState<string>();
  const remounts = useRef(0);
  const readForm = useRef<(() => FormReading) | undefined>(undefined);
  /*
   * The save state a fill or an Undo came after (45b review): a failed
   * save remounts the form with what was sent, but a fill or Undo after it
   * wins — until the next save answers a new state.
   */
  const [passedState, setPassedState] = useState<RecipeFormState>();
  const stateNow = useRef(state);
  useEffect(() => {
    stateNow.current = state;
  }, [state]);
  const passed = passedState !== undefined && state === passedState;
  const failed = state.formData && !passed ? state : undefined;
  /* What the save said, unless a fill or Undo came after it. */
  const shown = passed ? initialState : state;
  /* The recipe changed, or went, since the form was opened: nothing saved. */
  const changed = shown.changed;
  const refused = useMemo<Opened | undefined>(
    () =>
      changed && {
        recipe: changed.record as Recipe,
        slug: changed.slug,
        version: changed.version,
      },
    [changed],
  );
  const now = refused ?? (outdated ? newest : undefined);
  const [mergedNote, setMergedNote] = useState<string>();
  /* Each such refusal mounts the form afresh, a second one like the first:
   * React resets a form its action answered, and a picked file with it. */
  const [refusals, setRefusals] = useState({ state, count: 0 });
  if (refusals.state !== state) {
    setRefusals({ state, count: refusals.count + 1 });
  }
  /* After a failed save the form holds what was sent: no fill marks then. */
  const fill = failed ? undefined : applied;
  /* 47i review: what the callbacks build on is what the form shows — no
   * marks after a failed save — and is current before any event runs. */
  useLayoutEffect(() => {
    appliedNow.current = fill ?? null;
  }, [fill]);
  const effectiveRecipe = failed
    ? { ...recipe, ...failed.formData }
    : (fill?.recipe ?? recipe);
  /* A fill keeps a slug typed before it (the form's values carry it). */
  const effectiveSlug =
    failed?.formData?.slug ||
    (typeof fill?.recipe.slug === "string" ? fill.recipe.slug : "") ||
    slug;
  const baseline = useMemo(
    () => recipeToFormValues(recipe, slug),
    [recipe, slug],
  );

  const onApply = useCallback(
    (result: FillResult): FillOutcome => {
      const reading = readForm.current?.();
      const current = valuesAsRecipe(recipe, reading?.values);
      /* A picture or video the person set is theirs: not filled, carried. */
      const inputs = reading?.pictures ?? {};
      const touched = pictureTouched(inputs, recipe);
      const { recipe: filled, filled: fields } = fillGaps(
        current,
        result.source,
        {
          keep: [
            ...(touched.image ? (["image"] as const) : []),
            ...(touched.video ? (["video"] as const) : []),
          ],
        },
      );
      const {
        recipe: merged,
        estimated,
        warnings,
      } = applyEstimate(filled, result.estimated?.values);
      /* 47g: the model's reading of what each step uses, over the steps
       * the form holds now — offered under each step, never applied. */
      const uses = result.uses
        ? usesOffers(
            merged.ingredients ?? [],
            merged.instructions ?? [],
            result.uses.answers,
          )
        : undefined;
      const offered = uses?.offered ?? [];
      if (
        fields.length === 0 &&
        estimated.length === 0 &&
        offered.length === 0
      ) {
        return { nothing: true, warnings };
      }
      const pictures = pictureCarry(inputs, touched);
      const marks: FillMarks = {
        filled: fields,
        estimated,
        ...(estimated.length && result.estimated
          ? { basis: result.estimated.basis, model: result.estimated.model }
          : {}),
        ...(offered.length && result.uses
          ? { uses: { model: result.uses.model, steps: offered } }
          : {}),
        /* 47i Di8: a request's marks stay under a fill that lands after it. */
        ...(appliedNow.current?.marks.edited
          ? { edited: appliedNow.current.marks.edited }
          : {}),
      };
      remounts.current += 1;
      /* 45e2: groups that look like alternatives — filled from the source
       * or already stored — offered as a marked suggestion, never set. */
      const suggestedChoices = suggestChoices(merged.instructions);
      setApplied({
        key: `fill-${remounts.current}`,
        recipe: {
          ...merged,
          ...(suggestedChoices.length ? { suggestedChoices } : {}),
          /* Every fitting answer for a step that stores no list now, not
           * only the ones offered: one comes into play when a list before
           * it changes its step's guess (47f Df5). A step that stores a
           * list gets none (`usesOffers`): that list is the person's. */
          ...(uses?.steps.length && result.uses
            ? {
                suggestedUses: { model: result.uses.model, steps: uses.steps },
              }
            : {}),
        },
        marks,
        extraChanges:
          (fields.includes("image") ? 1 : 0) +
          (fields.includes("video") ? 1 : 0) +
          (pictures ? 1 : 0),
        ...(pictures ? { pictures } : {}),
      });
      setPassedState(stateNow.current);
      return { marks, warnings };
    },
    [recipe],
  );

  /**
   * 47i: remount the form on `values` (its other fields as they are), with
   * `marks` — the picture and video inputs carried, and the fill's or the
   * steps' open suggestions too (they follow their steps by themselves).
   */
  const remountWith = useCallback(
    (
      reading: FormReading,
      values: RecipeFormValues,
      marks: FillMarks,
      extra: Partial<ImportedRecipe> = {},
    ) => {
      const held = appliedNow.current;
      const inputs = reading.pictures;
      const touched = pictureTouched(inputs, recipe);
      const pictures = pictureCarry(inputs, touched);
      remounts.current += 1;
      setApplied({
        key: `edit-${remounts.current}`,
        recipe: {
          ...valuesAsRecipe(held?.recipe ?? recipe, values),
          ...extra,
        },
        marks,
        extraChanges:
          (marks.filled.includes("image") ? 1 : 0) +
          (marks.filled.includes("video") ? 1 : 0) +
          (pictures ? 1 : 0),
        ...(pictures ? { pictures } : {}),
      });
      setPassedState(stateNow.current);
    },
    [recipe],
  );

  /* "Re-read the page": one field as the page has it, or put back. */
  const onTake = useCallback(
    (field: ComparedField, value: unknown, fromSource: boolean) => {
      const reading = readForm.current?.();
      if (!reading) return;
      const marks = appliedNow.current?.marks ?? { filled: [], estimated: [] };
      const others = marks.filled.filter((one) => one !== field);
      remountWith(
        reading,
        { ...reading.values, [field]: value },
        {
          ...marks,
          filled: fromSource ? [...others, field] : others,
          estimated: marks.estimated.filter((one) => one !== field),
        },
        field === "instructions"
          ? { suggestedChoices: suggestChoices(value as InstructionEntry[]) }
          : {},
      );
    },
    [remountWith],
  );

  /* 47i: a request's checked change, laid on the form as it is now. */
  const onEdit = useCallback(
    (result: EditResult, sent: EditValues): EditApplied => {
      const reading = readForm.current?.();
      if (
        !reading ||
        result.task !== "request" ||
        result.status !== "changed"
      ) {
        return { applied: [], skipped: [] };
      }
      const stacked = stackEdit(
        appliedNow.current?.marks,
        editValuesOf(reading.values),
        sent,
        {
          fields: result.fields,
          change: result.change,
          request: {
            request: result.request,
            model: result.model ?? "the model",
            ...(result.note ? { note: result.note } : {}),
          },
        },
      );
      if (stacked.applied.length > 0) {
        remountWith(
          reading,
          { ...reading.values, ...stacked.values },
          stacked.marks,
        );
      }
      return { applied: stacked.applied, skipped: stacked.skipped };
    },
    [remountWith],
  );

  /* 47i: "Suggest step uses" — offered under each step, never applied. */
  const onUses = useCallback(
    (result: EditResult, sent: EditValues): EditApplied => {
      const reading = readForm.current?.();
      if (!reading || result.task !== "uses" || !result.model) {
        return { applied: [], skipped: [] };
      }
      const values = reading.values;
      if (
        !sameEditValue(values.instructions, sent.instructions) ||
        !sameEditValue(values.ingredients, sent.ingredients)
      ) {
        return { applied: [], skipped: ["instructions"] };
      }
      const uses = usesOffers(
        values.ingredients,
        values.instructions,
        result.answers,
      );
      if (uses.offered.length === 0) return { applied: [], skipped: [] };
      const held = appliedNow.current;
      remountWith(
        reading,
        values,
        {
          ...(held?.marks ?? { filled: [], estimated: [] }),
          uses: { model: result.model, steps: uses.offered },
        },
        {
          suggestedUses: { model: result.model, steps: uses.steps },
        },
      );
      return { applied: ["instructions"], skipped: [], offered: uses.offered };
    },
    [remountWith],
  );

  /* 47i: Accept takes a field's mark away; nothing is remounted. */
  const onAcceptEdit = useCallback((field: EditField) => {
    setApplied((held) =>
      held ? { ...held, marks: acceptEdit(held.marks, field) } : held,
    );
  }, []);

  /* 47i: Undo puts fields back to before the requests changed them. */
  /* A field edited by hand since the request is the person's: its mark
   * goes, its value stays (47i review) — Undo never wipes typing. */
  const onUndoEdit = useCallback(
    (fields: readonly EditField[]): EditUndone => {
      const reading = readForm.current?.();
      const held = appliedNow.current;
      if (!reading || !held?.marks.edited) return { undone: [], kept: [] };
      const current = editValuesOf(reading.values);
      const after = held.marks.edited.after;
      const kept = fields.filter(
        (field) => !sameEditValue(current[field], after[field]),
      );
      const undone = undoEdit(held.marks, current, fields);
      for (const field of kept) {
        (undone.values as Record<string, unknown>)[field] = current[field];
      }
      remountWith(
        reading,
        { ...reading.values, ...undone.values },
        undone.marks,
      );
      return {
        undone: fields.filter((field) => !kept.includes(field)),
        kept,
      };
    },
    [remountWith],
  );

  /* "Read everything": the parts taken, laid in at once, then saved. */
  const readable = (): ReadableForm | undefined => {
    const reading = readForm.current?.();
    if (!reading) return undefined;
    const { values, pictures } = reading;
    const touched = pictureTouched(pictures, recipe);
    const held = appliedNow.current?.recipe;
    return {
      values,
      hasImage: !!(recipe.image || held?.imageImportUrl || touched.image),
      hasVideo: !!(recipe.video || held?.videoImportUrl || touched.video),
      unsaved:
        changedFields(baseline, values).length > 0 ||
        touched.image ||
        touched.video,
    };
  };
  const [submitting, setSubmitting] = useState(false);
  const submitted = useCallback(() => setSubmitting(false), []);
  const onReadAll = (review: ReadAllReview, how: "save" | "form") => {
    const reading = readForm.current?.();
    if (!reading) return;
    const now = editValuesOf(reading.values);
    const { changed: fields, imports } = review;
    const { marks } = stackEdit(appliedNow.current?.marks, now, now, {
      fields,
      change: review.values,
      request: { request: "Read everything", model: readModel ?? "the model" },
    });
    remountWith(
      reading,
      { ...reading.values, ...review.values },
      {
        ...fields.reduce(acceptEdit, marks),
        filled: [
          ...marks.filled,
          ...(imports.imageImportUrl ? (["image"] as const) : []),
          ...(imports.videoImportUrl ? (["video"] as const) : []),
        ],
      },
      imports,
    );
    if (how === "save") setSubmitting(true);
  };

  const onUndo = useCallback(() => {
    remounts.current += 1;
    setApplied(null);
    setUndoKey(`undo-${remounts.current}`);
    setPassedState(stateNow.current);
  }, []);

  /**
   * A merge with the newer version, as the panel worked it out: the form
   * starts again on that version with these values in, and Save writes over
   * it. The picture and video inputs come along (the values don't hold them).
   */
  const onMerge = useCallback(
    (values: RecipeFormValues, kept: "both" | MergeSide) => {
      if (!now) return;
      const inputs = readForm.current?.().pictures ?? {};
      const pictures =
        kept === "theirs"
          ? undefined
          : pictureCarry(inputs, pictureTouched(inputs, recipe));
      remounts.current += 1;
      setOpened(now);
      setNewest(now);
      setOutdated(undefined);
      setApplied({
        key: `merge-${remounts.current}`,
        recipe: valuesAsRecipe(now.recipe, values),
        marks: { filled: [], estimated: [] },
        extraChanges: pictures ? 1 : 0,
        ...(pictures ? { pictures } : {}),
      });
      setPassedState(stateNow.current);
      setMergedNote(
        kept === "both"
          ? "Both changes are in the form. Check them, then Save."
          : kept === "mine"
            ? "Save writes your version over the newer one."
            : "The form has the newer version now.",
      );
    },
    [now, recipe],
  );

  /* 70d: what a draft keeps of the form, and the form filled from one. */
  const readDraft = (): DraftReading<RecipeDraft> | undefined => {
    const reading = readForm.current?.();
    if (!reading) return undefined;
    const { values } = reading;
    const inputs = pictureCarry(
      reading.pictures,
      pictureTouched(reading.pictures, recipe),
    );
    const { pictures, files } = keptPictures(inputs);
    const marks = marksStillHeld(fill?.marks, reading.left, values);
    const kept = parts.read();
    return {
      held: {
        recipe: valuesAsRecipe(effectiveRecipe, values),
        slug: values.slug,
        base: { recipe, slug },
        ...(edits.held ? { away: edits.held } : {}),
        ...(marks ? { marks } : {}),
        ...(pictures ? { pictures } : {}),
        ...(Object.keys(kept).length > 0 ? { parts: kept } : {}),
      },
      title: values.name,
      over: version,
      files,
      pristine:
        !fill?.marks.filled.some(
          (field) => field === "image" || field === "video",
        ) && sameRecipeForm(baseline, values, inputs),
    };
  };
  const restoreDraft = (found: DraftOf<RecipeDraft> | null) => {
    remounts.current += 1;
    setPassedState(stateNow.current);
    setMergedNote(undefined);
    edits.hold(found?.held.away);
    const { recipe: kept, base, marks, pictures } = found?.held ?? {};
    /* A refused save has just said what the recipe is now. */
    const latest = refused ?? newest;
    setNewest(latest);
    const current = !found || !base || found.over === latest.version;
    setOpened(current ? latest : { ...base, version: found.over ?? "unknown" });
    setOutdated(current ? undefined : { at: found.at });
    setApplied(
      found && kept
        ? {
            key: `draft-${remounts.current}`,
            recipe: { ...kept, slug: found.held.slug },
            marks: marks ?? { filled: [], estimated: [] },
            extraChanges:
              (marks?.filled.includes("image") ? 1 : 0) +
              (marks?.filled.includes("video") ? 1 : 0) +
              (pictures ? 1 : 0),
            ...(pictures ? { pictures } : {}),
          }
        : null,
    );
    setUndoKey(`undo-${remounts.current}`);
    parts.restore(found?.held.parts ?? {});
  };
  useLayoutEffect(() => {
    formNow.current = {
      read: readDraft,
      stay() {
        const reading = readForm.current?.();
        if (!reading) return;
        setMergedNote(undefined);
        remountWith(
          reading,
          reading.values,
          appliedNow.current?.marks ?? { filled: [], estimated: [] },
        );
      },
      open(found) {
        keeper.setAside(`recipe/${openedSlug}`);
        restoreDraft(found);
      },
    };
  });
  const drafts = useDraft(
    keeper,
    {
      item: `recipe/${openedSlug}`,
      also: openedRecipe.formerSlugs?.map((former) => `recipe/${former}`),
      auto: true,
      read: readDraft,
      restore: restoreDraft,
    },
    fill,
  );

  /* 62n: "Add groups from the source" — a source page (not a video), and a
   * list still flat. */
  const groupsSource =
    recipe.source?.url &&
    /^https?:\/\//i.test(recipe.source.url) &&
    !isVideoUrl(recipe.source.url) &&
    (!hasHeadings(recipe.ingredients ?? []) ||
      !hasStepGroups(recipe.instructions ?? []))
      ? recipe.source.url
      : undefined;

  const readValues = () => {
    const reading = readForm.current?.();
    return reading ? editValuesOf(reading.values) : undefined;
  };

  return (
    /* 62n: the groups mark outlives the shell's remounts (a fill, a request);
     * 65i's ready mark too. */
    <DraftPartsProvider parts={parts}>
      <FormMarksProvider>
        <RecipeFormFrame
          eyebrow={
            <>
              Editing recipe<span className="sr-only">:</span>
            </>
          }
          title={recipe.name}
        >
          {history ? (
            <p className="-mt-4 text-sm">
              <Link href={`/recipe/${slug}/history`} className="underline">
                Earlier versions
              </Link>
            </p>
          ) : null}
          <DraftBar keeper={keeper} view={drafts} noun="recipe" />
          {readModel ? (
            <ReadEverything
              slug={slug}
              model={readModel}
              sourceUrl={fillSource}
              initialJob={initialReadJob}
              saveWords="save"
              readForm={readable}
              onAccept={onReadAll}
              onFollow={followRead}
            />
          ) : null}
          <EditWithAi
            slug={slug}
            models={editModels ?? {}}
            usesAsk={usesAsk}
            marks={fill?.marks}
            readValues={readValues}
            onEdit={onEdit}
            onUses={onUses}
            onAccept={onAcceptEdit}
            onUndo={onUndoEdit}
            initialRequest={initialRequest}
            foldParts={!!readModel}
            partsOpen={!!initialFillJob}
            moreParts={
              <>
                {groupsSource ? (
                  <AddGroups
                    sourceUrl={groupsSource}
                    model="the model set for other AI tasks"
                  />
                ) : null}
                {/* 65i: groups, step uses and times for the cook view, in one job. */}
                <ReadyToCook />
              </>
            }
            fill={
              fillSource
                ? (active) => (
                    <FillFromSource
                      slug={slug}
                      sourceUrl={fillSource}
                      stored={recipe}
                      llmModel={llmModel}
                      usesModel={usesModel}
                      initialJob={initialFillJob}
                      applied={fill?.marks}
                      onApply={onApply}
                      onUndo={onUndo}
                      readValues={readValues}
                      onTake={onTake}
                      quiet={!active.fill}
                      busy={active.busy}
                      onStart={active.startedFill}
                      onRunning={active.fillRunning}
                      nested={active.nested}
                    />
                  )
                : undefined
            }
          />
          <ModelChoicesProvider value={modelChoices}>
            <GramsProvider value={gramsSurface}>
              {/* 51f review finding 2: the gram marks outlive the shell's
            remounts (a fill, Edit with AI, an Undo of either). */}
              <GramMarksProvider>
                {/* 58b: Add nutrition's marks and kept yield, above the shell too. */}
                <NutritionProvider surface={nutritionSurface}>
                  <DraftKept view={drafts}>
                    <RecipeFormShell
                      key={
                        refused
                          ? `changed-${refusals.count}`
                          : failed
                            ? failed.message
                            : (fill?.key ?? undoKey)
                      }
                      action={dispatch}
                      recipe={effectiveRecipe}
                      slug={effectiveSlug}
                      tagPicker={tagPicker}
                      className="flex w-full flex-col gap-7"
                    >
                      <ValuesProbe readRef={readForm} />
                      <input
                        type="hidden"
                        name={BASE_VERSION_FIELD}
                        value={version}
                      />
                      {now ? (
                        <RecipeChanged
                          key={now.version}
                          opened={opened}
                          now={now}
                          since={refused ? undefined : outdated?.at}
                          onMerge={onMerge}
                        />
                      ) : null}
                      {submitting && !failed ? (
                        <SubmitOnce onDone={submitted} />
                      ) : null}
                      <GroupsFormBridge />
                      <ReadyFormBridge />
                      <UpdateRecipeFields
                        recipe={effectiveRecipe}
                        slug={effectiveSlug}
                        storedSlug={slug}
                        state={withSlugConflict(shown)}
                        defaultImage={defaultImage}
                        fill={fill?.marks}
                        pictures={refused ? sentPictures : fill?.pictures}
                      />
                      {/* Last: on a phone its save bar ends the form, sticky above the tab bar. */}
                      <RecipeFormRail
                        mode="edit"
                        eyebrow="Editing"
                        picture={
                          (refused ? sentPictures : fill?.pictures)
                            ? "new"
                            : fill?.recipe.imageImportUrl &&
                                fill.marks.filled.includes("image")
                              ? "page"
                              : defaultImage
                                ? "saved"
                                : "none"
                        }
                        errors={withSlugConflict(shown).errors}
                        saveLabel="Save"
                        cancelHref={`/recipe/${slug}`}
                        message={shown.message || undefined}
                        notice={
                          shown.message ? undefined : mergedNote ? (
                            <p
                              className="border-l-2 border-primary pl-2 text-sm"
                              role="status"
                              data-testid="recipe-form-merged"
                            >
                              {mergedNote}
                            </p>
                          ) : edits.kept && !now ? (
                            <p
                              className="border-l-2 border-primary pl-2 text-sm"
                              role="status"
                              data-testid="recipe-form-kept"
                            >
                              {edits.kept.said}
                              {edits.kept.href ? (
                                <>
                                  {" "}
                                  <Link
                                    href={edits.kept.href}
                                    className="underline"
                                  >
                                    Open the recipe
                                  </Link>
                                </>
                              ) : null}
                            </p>
                          ) : undefined
                        }
                        overwrite={
                          shown.slugConflict
                            ? saveAs("overwrite")
                            : shown.gone
                              ? saveAs("new")
                              : undefined
                        }
                        overwriteLabel={
                          shown.gone
                            ? "Save as a new recipe"
                            : shown.formerSlugOf
                              ? "Take the address"
                              : undefined
                        }
                        baseline={baseline}
                        fill={fill?.marks}
                        extraChanges={fill?.extraChanges}
                      />
                    </RecipeFormShell>
                  </DraftKept>
                </NutritionProvider>
              </GramMarksProvider>
            </GramsProvider>
          </ModelChoicesProvider>
        </RecipeFormFrame>
      </FormMarksProvider>
    </DraftPartsProvider>
  );
}
