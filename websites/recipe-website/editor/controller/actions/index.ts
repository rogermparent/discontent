"use server";

import { lockedRebuild } from "../lockedRebuild";
import { isMirror, mirrorRefusal } from "recipe-website-common/config/role";
import { normalizeRecipeText } from "recipe-website-common/util/recipeText";
import {
  checkPageNutrition,
  type PageNutrition,
} from "recipe-website-common/util/pageNutrition";
import { sourceUrlKey } from "recipe-website-common/util/sourceUrlKey";
import { auth } from "@/auth";
import {
  keepOrProposeSlug,
  proposeSlug,
} from "@discontent/cms/util/proposeSlug";
import { deleteContent } from "@discontent/cms/content/deleteContent";
import { derivedContentPaths } from "@discontent/cms/content/derivedPaths";
import { rebuildIndex } from "@discontent/cms/content/rebuildIndex";
import { revalidateDerivedState } from "@discontent/cms/content/next/revalidateDerived";
import type { UploadSpec } from "@discontent/cms/content/types";
import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import { directoryIsGitRepo } from "@discontent/cms/git/commit";
import { withWriteLock } from "@discontent/cms/git/writeLock";
import {
  writeIndexedHead,
  writeIndexVersion,
} from "@discontent/cms/git/indexStamp";
import { writeFile } from "fs-extra";
import { revalidatePath } from "next/cache";
import { join } from "node:path";
import createDefaultSlug from "recipe-website-common/controller/createSlug";
import { getRecipeBySlug } from "recipe-website-common/controller/data/read";
import {
  CHANGE_ID_FIELD,
  SAVE_AS_FIELD,
  type RecipeFormData,
  type RecipeFormState,
} from "recipe-website-common/controller/formState";
import { featuredRecipeContentConfig } from "recipe-website-common/controller/featuredRecipeContentConfig";
import { keptDetails } from "recipe-website-common/util/keptDetails";
import { withVideoTimes } from "recipe-website-common/util/videoTimes";
import { recipeContentConfig } from "recipe-website-common/controller/recipeContentConfig";
import type {
  Recipe,
  RecipeEntryKey,
} from "recipe-website-common/controller/types";
import { SimpleGit } from "simple-git";
import { contentGit } from "@discontent/cms/git/client";
import { z } from "zod";
import parseRecipeFormData, { ParsedRecipeFormData } from "../parseFormData";
import { recipeFormFailure } from "../recipeFormErrors";
import { recipeContentTypes } from "../contentTypes";
import {
  CurationError,
  ImportError,
  UrlRefusedError,
} from "../curation/errors";
import { changeNote } from "../curation/committedBefore";
import { labelForWrite, othersCiting } from "../curation/pageLabel";
import { followRecipeRename } from "../curation/recipeRenamed";
import { fetchImageFilePaced } from "../imageImport";
import { formTermsAlongside, storedFormTags } from "../formTags";
import { currentIndexVersion } from "../indexVersion";
import type { EditorContentConfig } from "@discontent/cms/content/editorContentConfig";
import { createGenericActions } from "@discontent/cms/content/genericActions";
import { authenticateUser } from "./shared";
import {
  recipeDeleteSuccessConfig,
  recipeSuccessConfig,
} from "../successConfigs";

const INITIAL_COMMIT_MESSAGE = "Initial commit";

function formDataFromParsed(parsed: ParsedRecipeFormData): RecipeFormData {
  return {
    name: parsed.name,
    description: parsed.description,
    slug: parsed.slug,
    date: parsed.date || undefined,
    ingredients: parsed.ingredients,
    instructions: parsed.instructions,
    notes: parsed.notes,
    timelines: parsed.timelines,
    prepTime: parsed.prepTime,
    cookTime: parsed.cookTime,
    totalTime: parsed.totalTime,
    recipeYield: parsed.recipeYield,
    tags: parsed.tags,
    source: parsed.source,
    drink: parsed.drink,
    nutrition: parsed.nutrition,
    videoUrl: parsed.videoUrl || undefined,
  };
}

/**
 * The image an `imageImportUrl` names, downloaded and checked (26a), or
 * `undefined` when the form sends no import URL or something that beats it.
 *
 * Memoized per parsed submission: the generic actions call `buildCreateData`
 * and `buildCreateUploads` separately, and both reach `buildRecipeData`, so
 * without this every save would download the image twice.
 */
const importedImages = new WeakMap<
  ParsedRecipeFormData,
  Promise<File | undefined>
>();

function importedImage(
  parsed: ParsedRecipeFormData,
): Promise<File | undefined> {
  const { image, clearImage, imageImportUrl } = parsed;
  if ((image && image.size > 0) || clearImage || !imageImportUrl) {
    return Promise.resolve(undefined);
  }
  let pending = importedImages.get(parsed);
  if (!pending) {
    /* On the site's queue (38b), as every request to a site is: a person
     * is waiting, so it is `interactive` — ahead of a roundup's requests,
     * though still the polite gap after the last one there. */
    pending = fetchImageFilePaced(imageImportUrl);
    importedImages.set(parsed, pending);
  }
  return pending;
}

/**
 * The page label a form save stores (59b, D2), memoized per parsed
 * submission as the image is (the generic actions build the data twice).
 *
 * - **A create** carries the import's label in the hidden field: it is
 *   checked against the source page (`verifyPageLabel` — the import's own
 *   reading of the page when it was this editor's, in the last half hour,
 *   else the page read again), and the page's is stored. A label that
 *   doesn't check (crafted, the page changed or unreadable) is left out and
 *   the recipe saved without it: the form never fails a save over a label
 *   nobody typed, and the backfill can add it later.
 * - **An update** keeps the stored label (58c's Dc4: the hidden field
 *   carries it back), unless the source page changed — then the old page's
 *   is dropped — or the field was made to say something else, which is
 *   checked as a create's is and kept as stored when it doesn't check.
 */
const savedLabels = new WeakMap<
  ParsedRecipeFormData,
  Promise<PageNutrition | undefined>
>();

function savedLabel(
  parsed: ParsedRecipeFormData,
  currentRecipeData: Recipe | null | undefined,
  { contentDirectory, currentSlug }: FormWhere,
): Promise<PageNutrition | undefined> {
  let pending = savedLabels.get(parsed);
  if (!pending) {
    pending = (async () => {
      const stored =
        currentRecipeData === undefined
          ? undefined
          : checkPageNutrition(currentRecipeData?.nutrition);
      try {
        const label = await labelForWrite({
          posted: parsed.nutrition,
          ...(currentRecipeData
            ? { stored, storedSource: currentRecipeData.source }
            : {}),
          source: parsed.source,
          name: parsed.name,
          /* Stored only when the page's recipe is this one: named as it, or
           * the page's only one and no other recipe cites the page. */
          others: othersCiting(contentDirectory ?? getContentDirectory(), {
            except: currentSlug ? [currentSlug] : [],
          }),
        });
        return label === null ? undefined : (label ?? stored);
      } catch (error) {
        if (!(error instanceof CurationError)) throw error;
        /* Not the page's: none on a create; on an update the stored one,
         * unless the recipe moved off that page. */
        return stored &&
          sourceUrlKey(currentRecipeData?.source?.url ?? "") ===
            sourceUrlKey(parsed.source?.url ?? "")
          ? stored
          : undefined;
      }
    })();
    savedLabels.set(parsed, pending);
  }
  return pending;
}

/** Where a form save lands: the content directory, the slug it updates. */
interface FormWhere {
  contentDirectory?: string;
  currentSlug?: string;
}

async function buildRecipeData(
  parsed: ParsedRecipeFormData,
  date: number,
  currentRecipeData?: Recipe | null,
  where: FormWhere = {},
): Promise<{
  data: Recipe;
  uploads: Record<string, UploadSpec>;
}> {
  const {
    name,
    description,
    ingredients,
    instructions,
    clearImage,
    image,
    video,
    clearVideo,
    videoUrl,
    videoImportUrl,
    prepTime,
    cookTime,
    totalTime,
    recipeYield,
    timelines,
    tags,
    source,
    drink,
    notes,
  } = parsed;

  // Determine final video value with priority handling
  const videoValue =
    video && video.size > 0
      ? undefined
      : videoUrl
        ? videoUrl
        : videoImportUrl
          ? videoImportUrl
          : clearVideo
            ? undefined
            : currentRecipeData?.video;

  /*
   * The import URL is fetched here, not by the engine: `fetchImageFile` checks
   * the status, the type and the size, and names the file with a real
   * extension (T9). The engine then streams it like any other upload.
   */
  const imported = await importedImage(parsed);

  const uploads: Record<string, UploadSpec> = {
    image: {
      file: image && image.size > 0 ? image : imported,
      clearFile: clearImage,
      existingFile: currentRecipeData?.image,
    },
    video: {
      file: video && video.size > 0 ? video : undefined,
      clearFile: clearVideo && !videoUrl && !videoImportUrl,
      existingFile:
        currentRecipeData?.video && !currentRecipeData.video.startsWith("http")
          ? currentRecipeData.video
          : undefined,
    },
  };

  const imageFileName =
    image && image.size > 0
      ? image.name
      : clearImage
        ? undefined
        : imported
          ? imported.name
          : currentRecipeData?.image;
  const videoFileName = video && video.size > 0 ? video.name : videoValue;

  /* 71b: a create takes the import's; an update keeps the stored one while
   * the source page is the same. */
  const pageVideo = currentRecipeData
    ? currentRecipeData.pageVideo &&
      currentRecipeData.source?.url === source?.url
    : parsed.pageVideo;

  /* What the form has no field for stays as it is stored. */
  const kept = keptDetails(currentRecipeData);

  const data: Recipe = {
    ...kept,
    name,
    description,
    ingredients,
    instructions,
    image: imageFileName,
    video: videoFileName,
    pageVideo: pageVideo && !videoFileName ? true : undefined,
    date,
    prepTime,
    cookTime,
    totalTime,
    recipeYield,
    timelines,
    tags: tags && tags.length > 0 ? tags : undefined,
    source,
    drink,
    notes,
    /* 58c: the page's label — a create's from the import, an update's
     * kept; 59b: either checked against the source page (`savedLabel`). */
    nutrition:
      (await savedLabel(parsed, currentRecipeData, where)) ?? kept.nutrition,
  };

  /* A textarea submits `\r\n`; store `\n` (28d). */
  return {
    data: withVideoTimes(
      normalizeRecipeText(data),
      video && video.size > 0 ? undefined : currentRecipeData?.videoTimes,
    ),
    uploads,
  };
}

const recipeEditorConfig: EditorContentConfig<
  Recipe,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  any,
  RecipeEntryKey,
  RecipeFormState,
  ParsedRecipeFormData
> = {
  contentConfig: recipeContentConfig,
  successConfig: recipeSuccessConfig,
  deleteSuccessConfig: recipeDeleteSuccessConfig,
  label: "recipe",
  // Auth is injected rather than imported: the factory lives in
  // @discontent/cms and cannot reach this app\'s `@/auth` alias. Required by
  // the type, so a content type cannot ship an unauthenticated write path.
  authenticate: authenticateUser,

  parseFormData(formData: FormData) {
    const formResult = parseRecipeFormData(formData);
    if (!formResult.success) {
      /* 45d: each problem says where it is, and the message names the
       * sections — never a bare "Error parsing recipe" again. */
      return {
        success: false as const,
        state: recipeFormFailure(formResult.error),
      };
    }
    return { success: true as const, parsed: formResult.data };
  },

  async buildCreateData(parsed, contentDirectory) {
    const date: number = parsed.date || Date.now();
    const slug = proposeSlug(parsed.slug || createDefaultSlug(parsed));
    const { data } = await buildRecipeData(parsed, date);
    /* Slug refs: the names typed are stored as term slugs. */
    data.tags = await storedFormTags(contentDirectory, parsed.tags);
    return { slug, data };
  },

  async buildUpdateData(parsed, currentSlug, currentDate, contentDirectory) {
    const currentRecipeData = await getRecipeBySlug({
      slug: currentSlug,
      contentDirectory,
    });
    /* Wave 2e: the stored slug is the identity. A blank slug field or the
     * same slug sent back keeps it; only a different typed slug renames —
     * never the name, and never a changed slug generator. */
    const slug = keepOrProposeSlug(parsed.slug, currentSlug);
    const date = parsed.date || currentDate || Date.now();
    const { data } = await buildRecipeData(parsed, date, currentRecipeData, {
      contentDirectory,
      currentSlug,
    });
    data.tags = await storedFormTags(contentDirectory, parsed.tags);
    return { slug, data };
  },

  async buildCreateUploads(parsed) {
    const { uploads } = await buildRecipeData(parsed, 0);
    return uploads;
  },

  async buildUpdateUploads(parsed, currentSlug, contentDirectory) {
    const currentRecipeData = await getRecipeBySlug({
      slug: currentSlug,
      contentDirectory,
    });
    const { uploads } = await buildRecipeData(parsed, 0, currentRecipeData, {
      contentDirectory,
      currentSlug,
    });
    return uploads;
  },

  buildCurrentIndexKey(currentDate, currentSlug) {
    return [currentDate, currentSlug];
  },

  extractFormData: formDataFromParsed,

  /* 52b, 71f: a rename repoints the shopping lists' items and the cooked
   * log in its own commit. */
  onRename: followRecipeRename,

  commitNote: (formData) => changeNote(formData.get(CHANGE_ID_FIELD)),

  /* Slug refs: a tag no term has yet gets its record in the same commit. */
  alongside: (parsed, author) => formTermsAlongside(parsed.tags, author),

  async checkSlugConflict(slug, contentDirectory) {
    try {
      const existing = await getRecipeBySlug({ slug, contentDirectory });
      return !!existing;
    } catch {
      return false;
    }
  },

  async keepFromOverwritten(data, slug, contentDirectory) {
    const replaced = await getRecipeBySlug({ slug, contentDirectory }).catch(
      () => undefined,
    );
    const kept = keptDetails(replaced);
    return { ...kept, ...data, nutrition: data.nutrition ?? kept.nutrition };
  },

  async deleteConflictingContent(slug, contentDirectory, email) {
    try {
      const existingRecipe = await getRecipeBySlug({ slug, contentDirectory });
      if (existingRecipe) {
        const indexKey: RecipeEntryKey = [existingRecipe.date, slug];
        await deleteContent({
          config: recipeContentConfig,
          slug,
          indexKey,
          contentDirectory,
          author: { name: email, email },
          commitMessage: `Delete recipe before overwrite: ${slug}`,
        });
      }
    } catch {
      // Recipe doesn't exist at target slug — nothing to delete
    }
  },
};

const recipeActions = createGenericActions(recipeEditorConfig);

/**
 * An image import that fails (`fetchImageFile`'s `ImportError`, or the SSRF
 * guard's `UrlRefusedError`, 46a) as a form message rather than a crashed
 * action.
 *
 * The generic actions build the data and uploads *outside* their own
 * try/catch, and they live in `@discontent/cms`, which portfolio shares; so the
 * catch is here, around the four recipe writes, with the submitted values
 * handed back so nothing typed is lost.
 */
function reportImageImportErrors<Args extends [...unknown[], FormData]>(
  action: (...args: Args) => Promise<RecipeFormState>,
) {
  return async (...args: Args): Promise<RecipeFormState> => {
    try {
      return await action(...args);
    } catch (error) {
      /* 46a: and an image address the SSRF guard refused. */
      if (!(error instanceof ImportError || error instanceof UrlRefusedError)) {
        throw error;
      }
      const formData = args[args.length - 1] as FormData;
      const parsed = parseRecipeFormData(formData);
      return {
        message: `Could not import the image: ${error.message}`,
        errors: {},
        ...(parsed.success
          ? { formData: formDataFromParsed(parsed.data) }
          : {}),
      } as RecipeFormState;
    }
  };
}

/**
 * 62m review 5: a create from a batch's held link (`/new-recipe?batch=&link=`,
 * the form's hidden `fromBatch` / `fromBatchLink`) settles that row as
 * Imported on the server, by batch and link — whatever the person did to
 * the source URL. The create's success is its redirect, so the row is
 * settled from the slug it lands on, then the redirect goes on.
 */
function settlesBatchLink(
  action: (
    prevState: RecipeFormState | null,
    formData: FormData,
  ) => Promise<RecipeFormState>,
) {
  return async (
    prevState: RecipeFormState | null,
    formData: FormData,
  ): Promise<RecipeFormState> => {
    try {
      return await action(prevState, formData);
    } catch (error) {
      if (formData.get("fromBatch")) {
        const { batchLinkOf, redirectedRecipeSlug, settleLinkFromForm } =
          await import("../linkBatch");
        const from = batchLinkOf(formData);
        const slug = redirectedRecipeSlug(error);
        if (from && slug) {
          await settleLinkFromForm(
            getContentDirectory(),
            from.id,
            from.n,
            slug,
          ).catch(() => false);
        }
      }
      throw error;
    }
  };
}

export const createRecipe = settlesBatchLink(
  reportImageImportErrors(recipeActions.create),
);
export const overwriteRecipe = settlesBatchLink(
  reportImageImportErrors(recipeActions.overwriteCreate),
);
export const updateRecipe = reportImageImportErrors(recipeActions.update);
export const overwriteUpdateRecipe = reportImageImportErrors(
  recipeActions.overwriteUpdate,
);
export const deleteRecipe = recipeActions.delete;

/**
 * The edit form's one action, so every answer lands in one state: Save, and
 * the two saves a refusal can offer (the `SAVE_AS_FIELD` its button sets) —
 * Overwrite, for a slug that is taken, and a new recipe, for one deleted
 * since the form was opened.
 */
export async function saveRecipe(
  currentDate: number,
  currentSlug: string,
  prevState: RecipeFormState | null,
  formData: FormData,
): Promise<RecipeFormState> {
  switch (formData.get(SAVE_AS_FIELD)) {
    case "overwrite":
      return overwriteUpdateRecipe(
        currentDate,
        currentSlug,
        prevState,
        formData,
      );
    case "new":
      return createRecipe(prevState, formData);
    default:
      return updateRecipe(currentDate, currentSlug, prevState, formData);
  }
}

const remoteSchema = z.object({
  remoteName: z.string().min(1, "Remote Name is required"),
  remoteUrl: z.string().min(1, "Remote URL is required"),
});

export async function rebuildRecipeIndex() {
  /* A server action is a public POST: the button's page is signed in, a
   * request need not be. */
  if (!(await authenticateUser())) return;
  const contentDirectory = getContentDirectory();
  /* Under the write lock (34d): see `lockedRebuild`. Busy: nothing moved. */
  const rebuilt = await lockedRebuild(contentDirectory, "rebuild recipes", () =>
    rebuildIndex({
      config: recipeContentConfig,
      contentDirectory,
    }),
  );
  if (!rebuilt) return;
  /*
   * A P3 gap, found while giving featured recipes the same seat: this fired
   * only `revalidatePath("/")` and no tags at all, so a rebuild reprojected
   * every page and the site went on serving the old ones. Worst on the git
   * branch-switch path, which called this until 27b moved it to
   * `rebuildAllIndexes`.
   *
   * The argument is the blast radius, stated once: **the two configs this
   * rebuild moves.** `rebuildIndex` cascades to dependents by default (D1), so
   * a recipe rebuild really does move featured recipes too. What that expands
   * to — one tag per keyspace, one per aggregate, plus each type's item
   * catch-all — is `derivedTagsOf`'s business, and it stays right when a config
   * gains an index. The five hand-written `revalidateTag` calls this replaces
   * were correct on the day they were written and had no way to stay correct;
   * that is the third seat of §11.4, and F22 is the entry that derives it.
   *
   * A repair seat is also the one place the item catch-all belongs. A *write*
   * must never fire it — it knows which slugs it touched, and expiring the type
   * would be the over-invalidation §6.4 exists to prevent — but a rebuild knows
   * nothing and wants everything, which matters most on the branch-switch path:
   * without it every record cached under the old branch survives the checkout.
   *
   * No `revalidatePath("/")`. These tags are exactly what the homepage reads
   * through (see `successConfig`), so the path call was the same redundancy
   * `paginationOnly` removes from the write path.
   */
  revalidateDerivedState([recipeContentConfig, featuredRecipeContentConfig]);
}

/**
 * Rebuild **every** index this site owns, then invalidate everything derived
 * from any of them.
 *
 * The seat `rebuildRecipeIndex` could not become. That one is pinned by
 * `test/revalidateDerived.test.ts` as a *narrow* seat — recipes and the
 * featured recipes its cascade reaches, and deliberately nothing else. It used
 * to be what the git branch-switch path called, on the argument that widening
 * it would drop the whole cache on every checkout for no reason; but a checkout
 * swaps groups and term records too, and a cache that survives it is the wrong
 * one (D2). Nothing in the app calls it since 27b; the test still pins its
 * shape.
 *
 * What needed a wider one was the export (T9/22b): `buildExport` called
 * `rebuildRecipeIndex` to self-heal a content directory that predates an index,
 * and groups are not recipe dependents, so a directory with unbuilt groups
 * shipped a `/groups` that was silently empty with no error at all. That is the
 * same class of bug §13 keeps producing, and the fix is to ask the registry
 * rather than to name two more configs here.
 *
 * Since 27b it is also what every tree-moving path calls — pull, sync, merge,
 * abort, commit-working-changes, branch checkout and Settings → Maintenance.
 * Those used to call the narrow seat, so a pull that brought in groups or term
 * records left those indexes describing the old tree (`agent-epic-27.md` D2).
 * The loop is `reindex`'s all-types pass, which also stamps the HEAD it
 * indexed — the stamp the stale-index banner reads.
 *
 * A `reindex` job since epic 39 (D2), so `/jobs` shows it with its per-type
 * steps. Called inside the write lock by the `/git` page's pull, merge and
 * checkout, it runs in that scope and skips the repository's line
 * (`jobs/repo.ts`: waiting there for a sync that waits for the lock would
 * be a deadlock).
 */
export async function rebuildAllIndexes({
  onlyChanged,
}: {
  /** After a pull or a merge: read only the records it changed. */
  onlyChanged?: boolean;
} = {}) {
  /* Every caller has checked already; a request naming this action hasn't. */
  if (!(await authenticateUser())) throw new Error("Authentication required");
  const { runSpec } = await import("../jobs/kinds");
  await runSpec({
    kind: "reindex",
    contentDirectory: getContentDirectory(),
    trigger: "editor",
    ...(onlyChanged ? { onlyChanged } : {}),
  });
  /* One call over the whole registry: everything moved, so everything expires. */
  revalidateDerivedState(recipeContentTypes);
}

export async function createRemote(
  _state: string | undefined,
  formData: FormData,
) {
  // Auth check
  const session = await auth();
  if (!session?.user?.email) {
    return "Authentication required";
  }
  if (isMirror()) return mirrorRefusal("managing remotes");

  const contentDirectory = getContentDirectory();
  const result = remoteSchema.safeParse({
    remoteName: formData.get("remoteName"),
    remoteUrl: formData.get("remoteUrl"),
  });

  if (!result.success) {
    const flattenedErrors = z.flattenError(result.error);

    return (
      flattenedErrors.fieldErrors.remoteName?.[0] ??
      flattenedErrors.fieldErrors.remoteUrl?.[0]
    );
  }

  if (await directoryIsGitRepo(contentDirectory)) {
    try {
      const git = contentGit({
        baseDir: contentDirectory,
      });
      await git.addRemote(result.data.remoteName, result.data.remoteUrl);
    } catch (e) {
      if (
        e &&
        typeof e === "object" &&
        "message" in e &&
        typeof e.message === "string"
      ) {
        return e.message;
      } else {
        throw e;
      }
    }
  }
  revalidatePath("/git");
}

export async function createBranch(
  _state: string | undefined,
  formData: FormData,
) {
  // Auth check
  const session = await auth();
  if (!session?.user?.email) {
    return "Authentication required";
  }
  if (isMirror()) return mirrorRefusal("managing branches");

  const contentDirectory = getContentDirectory();
  const branchName = formData.get("branchName") as string;
  if (!branchName) {
    return "Branch Name is required";
  }
  if (await directoryIsGitRepo(contentDirectory)) {
    try {
      /* HEAD moves to the new branch: not under an engine commit (34d). */
      await withWriteLock(contentDirectory, `create branch ${branchName}`, () =>
        contentGit(contentDirectory).checkout(["-b", branchName]),
      );
    } catch (e) {
      if (
        e &&
        typeof e === "object" &&
        "message" in e &&
        typeof e.message === "string"
      ) {
        return e.message;
      } else {
        throw e;
      }
    }
  }
  revalidatePath("/git");
}

const commandHandlers: Record<
  string,
  (args: { git: SimpleGit; branch: string }) => Promise<void>
> = {
  async checkout({ git, branch }) {
    if (!branch) {
      throw new Error("Invalid branch");
    }
    /* The rebuild follows in `branchCommandAction`, once, for checkout only. */
    await git.checkout(branch);
  },
  async delete({ git, branch }) {
    if (!branch) {
      throw new Error("Invalid branch");
    }
    await git.deleteLocalBranch(branch);
  },
  async forceDelete({ git, branch }) {
    if (!branch) {
      throw new Error("Invalid branch");
    }
    await git.deleteLocalBranch(branch, true);
  },
};

export async function branchCommandAction(
  _previousState: string | null,
  formData: FormData,
): Promise<string | null> {
  // Auth check
  const session = await auth();
  if (!session?.user?.email) {
    return "Authentication required";
  }
  if (isMirror()) return mirrorRefusal("managing branches");

  const contentDirectory = getContentDirectory();
  const command = formData.get("command");
  if (typeof command !== "string") {
    return "No command provided!";
  }
  const commandHandler = commandHandlers[command];
  if (!commandHandler) {
    return `Invalid command: ${command}`;
  }
  const branch = formData.get("branch");
  if (typeof branch !== "string") {
    return `Invalid branch`;
  }
  if (!(await directoryIsGitRepo(contentDirectory))) {
    return "Content directory is not a Git repository.";
  }
  try {
    const git = contentGit({
      baseDir: contentDirectory,
    });
    /*
     * A checkout swaps the whole tree, so every index is stale (D2). Deleting
     * a branch moves nothing on disk; it used to rebuild anyway, and twice for
     * a checkout (once in the handler, once after it). Under the write lock
     * (34d, epic 34 D6): no engine write may land mid-swap, and the rebuild
     * indexes exactly the checked-out tree.
     */
    await withWriteLock(
      contentDirectory,
      `branch ${command} ${branch}`,
      async () => {
        await commandHandler({ git, branch });
        if (command === "checkout") {
          await rebuildAllIndexes({ onlyChanged: true });
        }
      },
    );
  } catch (e) {
    if (
      e &&
      typeof e === "object" &&
      "message" in e &&
      typeof e.message === "string"
    ) {
      return e.message;
    } else {
      throw e;
    }
  }
  revalidatePath("/git");
  return null;
}

export async function initializeContentGit() {
  // Auth check
  const session = await auth();
  if (!session?.user?.email) {
    throw new Error("Authentication required");
  }
  const {
    user: { email },
  } = session;

  const contentDirectory = getContentDirectory();
  if (!(await directoryIsGitRepo(contentDirectory))) {
    const git = contentGit({
      baseDir: contentDirectory,
    });
    await git.init();
    await writeFile(
      join(contentDirectory, ".gitignore"),
      /*
       * The pagination keyspace and its dirty-page artifact are derived from
       * the content index, which is itself derived from the data files — all
       * three rebuild from what is tracked. `git.add(".")` just below would
       * otherwise sweep LMDB binaries into the initial commit.
       *
       * Derived from the registry rather than typed out (F21). The list this
       * replaced had drifted twice in the direction its own comment predicted:
       * the featured-recipes pair went missing until D2a, and `/pages/index`
       * was still absent here after the Playwright equivalent gained it. The
       * harness writes its own `.gitignore` and never exercises this one, so
       * nothing goes red — which is why the fix is a single owner rather than
       * a third careful reading.
       */
      derivedContentPaths(recipeContentTypes),
    );
    await git.add(".");
    await git.commit(INITIAL_COMMIT_MESSAGE, {
      "--author": `${email} <${email}>`,
    });
    /*
     * The indexes already described these files before there was a
     * repository; the first commit names them, so stamp it (27b) rather than
     * greet a freshly initialized repo with the stale-index banner — and the
     * index version (epic 39, D1): this process's code built them.
     */
    await writeIndexedHead(contentDirectory);
    await writeIndexVersion(contentDirectory, currentIndexVersion());
  }
  revalidatePath("/git");
}
