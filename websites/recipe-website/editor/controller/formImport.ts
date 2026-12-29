/**
 * The `/new-recipe` form's import (moved here from `new-recipe/common.tsx`
 * in epic 37, so the job registry — which the CLI loads too — can run it as
 * the `form-url` / `form-text` job kinds; `common.tsx` re-exports it).
 *
 * It fills the form and writes nothing: yt-dlp for a video host, the page
 * importer otherwise, then the local model as the mode says (epic 36), with
 * the steps logged to the job (37a) when there is one.
 */
import {
  type FetchedPage,
  ImportedRecipe,
  isVideoUrl,
  mapRecipeNodes,
} from "recipe-website-common/util/importRecipeData";
import { fetchYtdlpMetadata, ytdlpToRecipe } from "./ytdlp";
import { withDescriptionRecipe } from "./descriptionRecipe";
import {
  applyLlm,
  readPastedText,
  schemaReadings,
  videoFetchOptions,
  videoSource,
  type ApplyLlmResult,
  type LlmImportInfo,
  type LlmMode,
  type SplitReading,
} from "./llm/importWithLlm";
import { pacedRequest } from "./curation/sitePacing";
import { withLinkedLinks } from "./curation/pageLinks";
import { withSourceGroups } from "recipe-website-common/util/cardGroups";
import { LINKED_PICK_MAX } from "recipe-website-common/util/linkedRecipes";
import type { CurationContext } from "./curation/context";
import type { RoundupItem } from "./curation/importList";
import type { LinkedReport } from "./curation/linkedImport";
import type { FormLinkedMode } from "./curation/linkedMode";
import { jobContext, type JobRun } from "./jobs/context";
import type { StoredPhoto } from "./jobs/photos";
import { fetchPageStep, parsePage, videoLinkStep } from "./jobs/steps";
import { notesModeFor, withPageNotes } from "./notes/importNotes";
import { PHOTO_TEXT_LABEL } from "./photoLimits";
import { withoutBlankRows } from "recipe-website-common/util/blankRows";
import { suggestChoices } from "recipe-website-common/util/suggestChoices";

export interface RecipeActionState {
  url?: string;
  /**
   * Remounts the recipe form on each import: a pasted text has no URL to do
   * it with (36c).
   */
  key?: string;
  message?: string;
  error?: Error;
  recipe?: Partial<ImportedRecipe>;
  /** The local model's part (epic 36), whenever it was asked. */
  llm?: LlmImportInfo;
  /** What the local model did, or why it was not used. */
  warnings?: string[];
  /**
   * The model found several recipes in a video or a paste (36e): the form
   * shows a picker instead of filling itself, and `recipe` is unused.
   */
  recipes?: SplitReading[];
  /** A several-recipe video's title: "Import as one recipe" names it so. */
  batchTitle?: string;
  /** Listed but left out of `recipes` (36e): counted in "2 of 4". */
  leftOut?: { n: number; name: string; reason: string }[];
  /** Read from pasted text (36c): the picker says "This text". */
  pastedText?: boolean;
  /**
   * Read from this many photos' transcription (38e): the picker says "This
   * photo", and the form may set the first photo as the recipe's image.
   */
  fromPhotos?: number;
  /** What the vision model read in the photos (38e): the form shows it. */
  transcription?: string;
  /**
   * The first photo as the job store holds it (38e review): the picker's
   * "Import selected" names it when "use the first photo as the recipe's
   * image" is ticked, so each recipe it creates gets the photo.
   */
  photo?: StoredPhoto;
  /**
   * The batch is a page's own Recipe nodes (38c), read by no model: the
   * picker says "This page", and the commits do not say "local model".
   */
  fromPage?: boolean;
  /** The import's job (epic 37): its step log. */
  job?: string;
  /**
   * The recipes the page links to (50e): linked to the ones already here,
   * the others imported (each its own commit) — the panel lists them — and
   * the form's lines that make them rewritten, marked (`linkedLines`).
   */
  linked?: LinkedReport;
  /**
   * 62a: the recipes the page links to as a pick list — the form's `pick`
   * mode, which imports none of them: each "already here" marked, for the
   * form to tick and import as one job (`import-list` with `linked`).
   */
  linkedPick?: LinkedPick;
}

/** 62a: a page's linked recipes, listed for the form to pick from. */
export interface LinkedPick {
  /** The page whose links they are (a video's followed page, else the URL). */
  page: string;
  items: RoundupItem[];
  /** No recipe index to ask: nothing is marked "already here" (35p). */
  warnings?: string[];
}

/** Where a form import may write the recipes its page links to (50e). */
export interface FormLinkedOptions {
  /** The corpus: without it nothing is followed or marked. */
  ctx?: CurationContext;
  /**
   * `off`: the form's "List linked recipes" switch is off; `pick` (62a,
   * the form's own): list them; `auto`: follow them in this job (50e).
   */
  linked?: FormLinkedMode;
}

/**
 * 50e: follow the page's linked recipes from the form — the same
 * `followLinked` as `recipes import` — when the switch is on and the form
 * can write; the state's recipe comes back with its lines rewritten and
 * marked, and `linked` says what was imported or linked.
 */
async function withFollowedLinks(
  state: RecipeActionState,
  applied: ApplyLlmResult,
  url: string,
  mode: LlmMode | undefined,
  { ctx, linked = "auto" }: FormLinkedOptions,
  job: JobRun,
): Promise<RecipeActionState> {
  const links = applied.linked;
  if (!ctx || linked === "off" || !state.recipe || state.recipes) return state;
  if (!links?.candidates.length) return state;
  if (linked === "pick") {
    /* 62a: listed, "already here" marked — nothing fetched or written. */
    const { linkedPickItems } = await import("./curation/linkedImport");
    const { items, warnings } = await linkedPickItems(
      ctx,
      links,
      applied.recipe?.ingredients,
    );
    return {
      ...state,
      linkedPick: {
        page: url,
        items,
        ...(warnings.length ? { warnings } : {}),
      },
    };
  }
  const { followLinked } = await import("./curation/linkedImport");
  const followed = await followLinked(
    ctx,
    {
      recipe: state.recipe,
      candidates: links.candidates,
      skipped: links.skipped,
      source: url,
      ...(mode ? { mode } : {}),
    },
    job,
  );
  return { ...state, recipe: followed.recipe, linked: followed.report };
}

/** A batch of a page's own Recipe nodes (38c): no reading has `llm`. */
function fromPageBatch(readings: readonly SplitReading[]): boolean {
  return readings.length > 0 && readings.every((reading) => !reading.llm);
}

/**
 * The form's recipe with the sets it looks like it holds (45e2, G5): a
 * suggestion the Steps section offers, marked; `choice` is never set here.
 */
function withSuggestedChoices(
  recipe: Partial<ImportedRecipe>,
): Partial<ImportedRecipe> {
  const suggestedChoices = suggestChoices(recipe.instructions);
  return suggestedChoices.length ? { ...recipe, suggestedChoices } : recipe;
}

function withLlm(
  url: string | undefined,
  { recipe, llm, warnings, recipes, leftOut }: ApplyLlmResult,
  message?: string,
): RecipeActionState {
  return {
    ...(url ? { url } : {}),
    /* 45d: an empty line or step is no row — the form would refuse it. */
    recipe: recipe && withSuggestedChoices(withoutBlankRows(recipe)),
    ...(message ? { message } : {}),
    ...(llm ? { llm } : {}),
    ...(warnings.length > 0 ? { warnings } : {}),
    /* A batch remounts its picker on every import, even of the same URL. */
    ...(recipes && recipes.length > 1
      ? {
          recipes: recipes.map((reading) => {
            const recipe = withoutBlankRows(reading.recipe);
            return recipe === reading.recipe ? reading : { ...reading, recipe };
          }),
          key: `batch-${crypto.randomUUID()}`,
          ...(leftOut?.length ? { leftOut } : {}),
        }
      : {}),
  };
}

/**
 * 62m: a reading as the form shows it — what `/new-recipe` fills itself
 * from when a batch's held link is opened (the 36e picker for a page with
 * several recipes of its own, "This page" when no model read them).
 */
export function formDraft(
  url: string,
  applied: ApplyLlmResult,
): RecipeActionState {
  const state = withLlm(url, applied);
  return state.recipes && applied.recipes && fromPageBatch(applied.recipes)
    ? { ...state, fromPage: true }
    : state;
}

/**
 * A recipe page in hand, as the form shows it: its recipe data, then the
 * local model as `mode` says, its notes, its links and its card's groups.
 * The one path for a page the editor fetched (`reduceRecipeImport`) and one
 * the person had open (`reduceClipImport`).
 */
async function pageState(
  url: string,
  pageUrl: string,
  page: FetchedPage,
  mode: LlmMode | undefined,
  follow: FormLinkedOptions,
  job: JobRun,
): Promise<RecipeActionState> {
  const { parsed, mapped } = await parsePage(pageUrl, page, { job });
  /* 38c: a page with several recipes of its own goes to the picker. */
  const several = mapRecipeNodes(pageUrl, parsed, { ok: page.ok });
  if (several) {
    return {
      ...withLlm(url, schemaReadings(several, { mode, job })),
      fromPage: true,
    };
  }
  /* 47j: and the page's own notes, by the import's path; 50e: and
   * the recipes it links to; 62n: and its card's groups, kept for
   * "Add groups from the source" (no second fetch). */
  const read = withSourceGroups(
    withLinkedLinks(
      await withPageNotes(
        await applyLlm({
          url: pageUrl,
          source: { html: page.html, ok: page.ok, meta: parsed.meta },
          mapped,
          mode,
          job,
        }),
        pageUrl,
        page.html,
        { mode: notesModeFor(mode), job },
      ),
      pageUrl,
      page.html,
      /* 62a (Da1): a pick list takes more than a follow's five. */
      follow.linked === "pick" ? { max: LINKED_PICK_MAX } : {},
    ),
    page.html,
  );
  return withFollowedLinks(
    withLlm(url, read),
    read,
    pageUrl,
    mode,
    follow,
    job,
  );
}

/**
 * The form's import: yt-dlp for a video host, the page importer otherwise,
 * then the local model as `mode` says (epic 36, D3: `auto` unless the form's
 * "Re-read with AI even if the page has recipe data" box asked for `force`).
 *
 * The video mapping is `ytdlpToRecipe`, the same one the curation layer uses
 * (26a), so a video imported here and one imported with `recipes import` carry
 * the same name, description, citation and thumbnail; the page goes through
 * the importer's own `fetchRecipePage` → `parseRecipePage` → `mapRecipePage`,
 * which `importRecipeData` is, because the model needs the HTML. A video
 * fetch asks yt-dlp for the pinned comment too when a model will read it
 * (`videoFetchOptions`, 36d).
 */
export async function reduceRecipeImport(
  _state: RecipeActionState | null,
  url: string | null,
  mode?: LlmMode,
  run?: JobRun,
  follow: FormLinkedOptions = {},
): Promise<RecipeActionState> {
  const job = jobContext(run);
  if (!url) {
    return { message: "No URL provided" };
  }
  try {
    if (typeof url === "string") {
      if (isVideoUrl(url)) {
        const result = await fetchYtdlpMetadata(url, {
          ...videoFetchOptions(mode),
          job,
        });
        if (result.status === "success") {
          const applied = await applyLlm({
            url,
            source: videoSource(result.metadata),
            mapped: ytdlpToRecipe(result.metadata, url),
            mode,
            /* 36e: several recipes come back to a picker. */
            split: true,
            job,
          });
          /* 38c: no recipe in the description, one recipe link — follow it. */
          const { followRecipeLink } = await import("./curation/videoFollow");
          const followed = await followRecipeLink({
            url,
            metadata: result.metadata,
            applied,
            mode,
            job,
          });
          /* 45d: the description's own lists when nothing read a recipe. */
          const described = withDescriptionRecipe(
            followed ?? applied,
            result.metadata.description,
            job,
          );
          /* 50e: the followed page's own linked recipes, too. */
          const state = await withFollowedLinks(
            withLlm(url, described),
            described,
            followed?.followed ?? url,
            mode,
            follow,
            job,
          );
          if (followed?.recipes && fromPageBatch(followed.recipes)) {
            return { ...state, fromPage: true };
          }
          return state.recipes && result.metadata.title
            ? { ...state, batchTitle: result.metadata.title }
            : state;
        }
        const message =
          result.status === "not-found"
            ? "yt-dlp binary was not found. Please check your settings."
            : `yt-dlp error: ${result.message}`;
        return withLlm(
          url,
          await applyLlm({
            url,
            source: { text: "" },
            /* The bare link, as a `parse` step: a video URL is not fetched. */
            mapped: await videoLinkStep(url, job),
            mode,
            job,
          }),
          message,
        );
      }
      const pageUrl = url.split("#")[0];
      /*
       * On the site's queue (37b), like every other page fetch: the polite
       * gap holds across processes, and a 403's one retry waits it too
       * (30-D5 over 31-D3's retry at once).
       */
      const page = await pacedRequest(
        pageUrl,
        (retry) => fetchPageStep(pageUrl, retry, job),
        (fetched) => fetched.finalUrl,
        job,
      );
      return await pageState(url, pageUrl, page, mode, follow, job);
    } else {
      return { message: "Invalid URL provided" };
    }
  } catch (e: unknown) {
    /* A cancel is the job's to record (37b/37c), not a form message. */
    if (job.signal?.aborted) throw e;
    const message = typeof e === "string" ? e : (e as Error)?.message;
    if (message) {
      return { message };
    }
    return { message: "Unknown error occurred!" };
  }
}

/**
 * The "Save recipe" bookmark's import (`/new-recipe/clip`): a page as the
 * person had it open, read as one the editor fetched is. Nothing is fetched
 * here — the picture is downloaded when the recipe is saved, by the same
 * guarded fetch as any import's — and nothing is written.
 *
 * `html` is whatever a site put on the page: untrusted, as a fetched page's
 * is, and read by the same readers, which take text and web addresses out
 * of it and run none of it.
 */
export async function reduceClipImport(
  url: string,
  html: string,
  mode: LlmMode,
  run?: JobRun,
  follow: FormLinkedOptions = {},
): Promise<RecipeActionState> {
  const job = jobContext(run);
  try {
    return await pageState(
      url,
      url,
      { html, status: 200, ok: true, finalUrl: url },
      mode,
      follow,
      job,
    );
  } catch (e: unknown) {
    if (job.signal?.aborted) throw e;
    const message = typeof e === "string" ? e : (e as Error)?.message;
    return { message: message || "Unknown error occurred!" };
  }
}

/**
 * The form's pasted-text mode (36c, D8; since 36d the "No link? Paste the
 * recipe text instead" fallback): the local model reads the pasted
 * recipe — `readPastedText`, the same reading as `recipes import --text` —
 * and fills the form as a URL import does. `source`, when given, is cited
 * (a video URL is also the video) and never fetched.
 */
export async function reduceTextImport(
  _state: RecipeActionState | null,
  text: string | null,
  source?: string | null,
  run?: JobRun,
): Promise<RecipeActionState> {
  const job = jobContext(run);
  if (!text?.trim()) {
    return { message: "No text provided" };
  }
  try {
    const reading = await readPastedText({
      text,
      source: source || undefined,
      job,
    });
    return {
      ...withLlm(reading.recipe.source?.url, reading),
      /* Unique per import, even two in one millisecond. */
      key: `text-${crypto.randomUUID()}`,
      pastedText: true,
    };
  } catch (e: unknown) {
    if (job.signal?.aborted) throw e;
    const message = typeof e === "string" ? e : (e as Error)?.message;
    return { message: message || "Unknown error occurred!" };
  }
}

/**
 * The form's Photo mode (38e, D5): the vision model transcribes the photos
 * (stored in the job store when the action started the job), then the
 * local model reads the transcription as it reads a paste — and fills the
 * form, or the 36e picker. The transcription comes back too, for the form
 * to show beside what was read from it.
 */
export async function reducePhotoImport(
  _state: RecipeActionState | null,
  photos: readonly StoredPhoto[],
  run?: JobRun,
  { dir }: { dir?: string } = {},
): Promise<RecipeActionState> {
  const job = jobContext(run);
  if (photos.length === 0) {
    return { message: "No photos provided" };
  }
  /* A failed reading still shows what the vision model read. */
  let text: string | undefined;
  try {
    const { photoText } = await import("./curation/importPhoto");
    text = await photoText(photos, { ...(dir ? { dir } : {}), job });
    const reading = await readPastedText({
      text,
      label: PHOTO_TEXT_LABEL,
      job,
    });
    return {
      ...withLlm(reading.recipe.source?.url, reading),
      key: `photo-${crypto.randomUUID()}`,
      fromPhotos: photos.length,
      transcription: text,
      photo: photos[0],
    };
  } catch (e: unknown) {
    if (job.signal?.aborted) throw e;
    const message = typeof e === "string" ? e : (e as Error)?.message;
    return {
      message: message || "Unknown error occurred!",
      ...(text ? { transcription: text } : {}),
    };
  }
}
