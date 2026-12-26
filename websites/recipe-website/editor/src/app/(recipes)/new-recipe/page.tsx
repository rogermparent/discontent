import NewRecipeWorkspace from "./workspace";
import { auth, redirectToLogin } from "@/auth";
import {
  readTagPicker,
  readTagVocabulary,
} from "recipe-website-common/controller/data/readTermPage";
import { jobsDirectory } from "recipe-editor/controller/jobs/location";
import { findJob } from "recipe-editor/controller/jobs/store";
import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import { curationContextFor } from "recipe-editor/controller/apiContext";
import { openHeldLink } from "recipe-editor/controller/linkBatch";
import type { FromBatch } from "./fromBatch";
import {
  aiModels,
  publicAiModels,
} from "recipe-editor/controller/llm/aiModels";
import { readImportModelSetting } from "recipe-editor/controller/llm/importModelSetting";
import { visionConfig } from "recipe-editor/controller/llm/vision";
import { PageMain } from "recipe-website-common/components/PageLayout";
import type { RecipeActionState } from "./common";
import { capShared } from "@/pwa/shareTarget";
import { sharedPhotosParam } from "@/pwa/sharedPhotos";

/** The form kinds whose result fills this page (37c). */
const FORM_KINDS = new Set([
  "form-url",
  "form-text",
  "form-photo",
  "form-clip",
]);

/**
 * One search param as a string: a repeated one (`?import=a&import=b`) is an
 * array, and is ignored rather than trimmed into a 500 (38b review).
 */
function single(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" ? value : undefined;
}

/**
 * Where sign-in comes back to: the same `?job=`, `?batch=`, `?import=`,
 * (65h, a share with no link) `?shared=`, (shared photos) `?photos=` or
 * (`/books`) `?start=photo`.
 */
function returnTo(
  job?: string,
  importURL?: string,
  batch?: { id: string; link: string },
  shared?: string,
  photos?: string,
  startInPhoto = false,
): string {
  if (job) return `/new-recipe?job=${encodeURIComponent(job)}`;
  if (batch) {
    return `/new-recipe?batch=${encodeURIComponent(batch.id)}&link=${encodeURIComponent(batch.link)}`;
  }
  if (importURL) return `/new-recipe?import=${encodeURIComponent(importURL)}`;
  if (shared) return `/new-recipe?shared=${encodeURIComponent(shared)}`;
  if (photos) return `/new-recipe?photos=${photos}`;
  if (startInPhoto) return "/new-recipe?start=photo";
  return "/new-recipe";
}

export default async function NewRecipe({
  searchParams,
}: {
  searchParams: Promise<{
    import?: string | string[];
    job?: string | string[];
    batch?: string | string[];
    link?: string | string[];
    shared?: string | string[];
    photos?: string | string[];
    start?: string | string[];
  }>;
}) {
  const params = await searchParams;
  const importURL = single(params.import);
  const jobParam = single(params.job);
  const batchParam = single(params.batch);
  const linkParam = single(params.link);
  /* 65h: what a share to the app carried when it had no link (`/share`). */
  const shared = single(params.shared);
  const sharedParam = shared === undefined ? undefined : capShared(shared);
  /* Photos shared to the app: this device has them, by this id. */
  const photosParam = sharedPhotosParam(single(params.photos));
  /* `/books`: a paper cookbook's page, to photograph. */
  const startInPhoto = single(params.start) === "photo";
  const fromBatchParams =
    batchParam && linkParam ? { id: batchParam, link: linkParam } : undefined;
  const user = await auth();
  if (!user) {
    return redirectToLogin(
      returnTo(
        jobParam,
        importURL,
        fromBatchParams,
        sharedParam,
        photosParam,
        startInPhoto,
      ),
    );
  }

  /*
   * `?import=<url>` (the roundup picker's "Import it as one recipe", a
   * bookmarklet, a link): the URL field filled in, and nothing more — the
   * Import button starts the job (38b, D3). A GET never starts work, so a
   * reload, a restored tab, a history replay or a prefetch fetches nothing.
   */
  const initialImportUrl =
    importURL && !jobParam ? importURL.trim() || undefined : undefined;
  /* 65h: a share with no link — shown above Start from, in Text when a
   * model can read it; a GET reads nothing either way. */
  const sharedText =
    sharedParam && !jobParam && !importURL && !fromBatchParams
      ? sharedParam.trim() || undefined
      : undefined;

  /*
   * `?job=<id>` (37c, D7): reopen a form import — its result fills the form
   * (or the 36e picker) as it did when it ended; one still running is
   * followed by the progress panel.
   */
  let initialState: RecipeActionState | null = null;
  let initialJob: string | undefined;
  if (jobParam) {
    const meta = await findJob(jobsDirectory(), jobParam).catch(
      () => undefined,
    );
    if (meta && FORM_KINDS.has(meta.kind)) {
      initialJob = meta.id;
      const result = meta.result as RecipeActionState | undefined;
      if (result && typeof result === "object") {
        initialState = { ...result, job: meta.id };
      }
    } else {
      initialState = {
        message: meta
          ? `Job ${meta.id} is a ${meta.kind} job, not a form import: see /jobs/${meta.id}.`
          : `No import job "${jobParam}" — it may have been pruned.`,
      };
    }
  }
  /*
   * `?batch=<id>&link=<n>` (62m): a pasted link its batch held for you —
   * the form fills itself from the reading the batch kept, to adjust and
   * save (43e1); saved, the batch's row reads Imported (the save names the
   * batch and link, review 5). Read as this corpus's batch, and only while
   * the row still needs you (review 4): one imported or skipped since — a
   * reopened tab — says so with its link and fills nothing, so it cannot
   * be created twice. A GET fetches nothing and writes no recipe.
   */
  let fromBatch: FromBatch | undefined;
  if (fromBatchParams && !jobParam && !initialState) {
    const opened = await openHeldLink(
      curationContextFor(user.user?.email ?? "editor", getContentDirectory()),
      fromBatchParams.id,
      Number(fromBatchParams.link),
    ).catch(() => undefined);
    if (opened?.held) {
      const { item } = opened;
      fromBatch = {
        id: opened.batch.id,
        n: item.n,
        url: item.url,
        ...(item.needs?.reason ? { reason: item.needs.reason } : {}),
        ...(item.needs?.offer ? { offer: item.needs.offer } : {}),
      };
      if (opened.draft) initialState = opened.draft;
    } else if (opened) {
      const { item } = opened;
      fromBatch = {
        id: opened.batch.id,
        n: item.n,
        url: item.url,
        settled: {
          state: item.state,
          ...(item.slug ? { slug: item.slug } : {}),
        },
      };
    } else {
      initialState = {
        message: `No held link ${fromBatchParams.link} in batch "${fromBatchParams.id}" — it may have been pruned.`,
      };
    }
  }
  const [vocabulary, tagPicker, modelDefault] = await Promise.all([
    readTagVocabulary(),
    readTagPicker(),
    readImportModelSetting(),
  ]);
  /* 61a: a reader is the local model or Claude beside it (or the Pi's). */
  const models = aiModels();
  const anyReader = models.local.model ?? models.claude.model;
  const envVision = visionConfig();
  const anyVision = envVision?.model ?? models.claude.model;
  /* 61a review: Photo mode offers Local only with a local vision model. */
  const localVision =
    models.local.available && !!envVision && envVision.api !== "anthropic";

  return (
    <PageMain>
      {/* 43e1: Start from (the roundup picker one of its ways in), then the
          recipe form, in the section rail's frame. */}
      <NewRecipeWorkspace
        initialState={initialState}
        initialJob={initialJob}
        initialImportUrl={
          initialImportUrl ??
          (fromBatch && !fromBatch.settled && !initialState
            ? fromBatch.url
            : undefined)
        }
        fromBatch={fromBatch}
        sharedText={sharedText}
        sharedPhotos={photosParam}
        lookForPhotos={
          !jobParam && !importURL && !fromBatchParams && !sharedText
        }
        tagPicker={tagPicker}
        terms={vocabulary.map(({ slug, label }) => ({ slug, label }))}
        llmModel={anyReader}
        visionModel={anyVision}
        aiModels={publicAiModels(models)}
        modelDefault={modelDefault}
        localVision={localVision}
        startInPhoto={startInPhoto}
      />
    </PageMain>
  );
}
