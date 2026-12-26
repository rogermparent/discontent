"use client";

import { RecipeFormFrame } from "recipe-website-common/components/Form/RecipeFormFrame";
import CreateForm from "./form";
import type { RecipeActionState } from "./common";
import type { TagPickerData } from "recipe-website-common/components/Form/Tags/tagPicker";
import type { PublicAiModels } from "recipe-editor/controller/llm/aiModels";
import type { ModelChoice } from "recipe-editor/controller/llm/modelChoice";
import type { FromBatch } from "./fromBatch";

/**
 * `/new-recipe` in edit form B, "Review, then save" (43e1): the frame — the
 * heading, the section rail with the save card, the column — around Start
 * from (a link, text, a photo, a roundup or a blank form; 35r's roundup
 * picker is one of the five) and the recipe form. While a roundup run is in
 * flight the form's Import and Create wait, so a hand-made recipe does not
 * race the run's commits for a slug.
 */
export default function NewRecipeWorkspace({
  initialState,
  initialJob,
  initialImportUrl,
  fromBatch,
  sharedText,
  sharedPhotos,
  lookForPhotos,
  tagPicker,
  terms,
  llmModel,
  visionModel,
  aiModels,
  modelDefault,
  localVision,
  startInPhoto,
}: {
  /** `/new-recipe?batch=<id>&link=<n>` (62m): a batch's held link. */
  fromBatch?: FromBatch;
  /** `/new-recipe?shared=<words>` (65h): a share to the app with no link. */
  sharedText?: string;
  /** `/new-recipe?photos=<id>`: photos shared to the app, on this device. */
  sharedPhotos?: string;
  /** Opened plain: photos shared earlier may be waiting on this device. */
  lookForPhotos?: boolean;
  initialState: RecipeActionState | null;
  /** `/new-recipe?job=<id>` (37c): the form import to reopen or follow. */
  initialJob?: string;
  /** `/new-recipe?import=<url>` (38b, D3): the URL to fill in, not fetch. */
  initialImportUrl?: string;
  /** The tag picker's vocabulary and counts (43e2). */
  tagPicker?: TagPickerData;
  terms: { slug: string; label: string }[];
  /** The local model's name, or nothing when none is configured (36b). */
  llmModel?: string;
  /** The vision model's name, or nothing: no Photo mode (38e). */
  visionModel?: string;
  /** 61a: what the "Read with" control offers, and its default. */
  aiModels?: PublicAiModels;
  modelDefault?: ModelChoice;
  /** 61a review: a local vision model is set up (Photo mode's Local). */
  localVision?: boolean;
  /** `?start=photo`: Start from opens on Photo. */
  startInPhoto?: boolean;
}) {
  return (
    <RecipeFormFrame title="New recipe">
      <CreateForm
        initialState={initialState}
        initialJob={initialJob}
        initialImportUrl={initialImportUrl}
        fromBatch={fromBatch}
        sharedText={sharedText}
        sharedPhotos={sharedPhotos}
        lookForPhotos={lookForPhotos}
        tagPicker={tagPicker}
        terms={terms}
        llmModel={llmModel}
        visionModel={visionModel}
        aiModels={aiModels}
        modelDefault={modelDefault}
        localVision={localVision}
        startInPhoto={startInPhoto}
      />
    </RecipeFormFrame>
  );
}
