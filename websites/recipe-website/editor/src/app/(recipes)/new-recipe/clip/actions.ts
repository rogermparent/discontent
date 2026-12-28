"use server";

import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import { authenticateUser } from "recipe-editor/controller/actions/shared";
import { curationContextFor } from "recipe-editor/controller/apiContext";
import { clipAddress } from "recipe-editor/controller/clipAddress";
import { storeClip } from "recipe-editor/controller/jobs/clips";
import { corpusOf, startSpec } from "recipe-editor/controller/jobs/kinds";
import { jobsDirectory } from "recipe-editor/controller/jobs/location";
import { aiModels } from "recipe-editor/controller/llm/aiModels";
import {
  isVideoUrl,
  mapRecipeNodes,
  mapRecipePage,
  parseRecipePage,
} from "recipe-website-common/util/importRecipeData";
import { pageHalves } from "recipe-website-common/util/pageBody";
import { missingHalf } from "recipe-website-common/util/recipeHalf";
import { CLIP_HTML_MAX, CLIP_URL_MAX } from "@/clip/message";

/** What `/new-recipe/clip` shows, or where it goes, for a page sent to it. */
export type ClipAnswer =
  /** The import's job: `/new-recipe?job=<id>` fills the form from it. */
  | { job: string }
  /**
   * The page has no recipe data, or none of its steps (`missing`): ask before
   * a model reads its words.
   */
  | { ask: { name?: string; missing?: "steps" | "ingredients" } }
  /** A video's page: its link is the way in. */
  | { video: string }
  | { message: string };

/**
 * A page the "Save recipe" bookmark took from the tab it was pressed in
 * (`clip/ClipReceiver.tsx`). Any site can open the receiving page and send it
 * something, so nothing here is taken as the person's word:
 *
 * - signed in only, and Next refuses an action another site posts;
 * - the page is capped, stored in the job store and read as an import's is
 *   (`reduceClipImport`): it fills a form nobody has saved;
 * - nothing is fetched, and no model is asked — either costs something —
 *   until the person presses the button that says so (`read: "ai"`).
 */
export async function clipPageAction(formData: FormData): Promise<ClipAnswer> {
  const email = await authenticateUser();
  if (!email) return { message: "Sign in to save a recipe." };
  const raw = formData.get("url");
  const html = formData.get("html");
  const read = formData.get("read");
  if (typeof raw !== "string" || typeof html !== "string" || !html.trim()) {
    return { message: "No page came with that." };
  }
  if (raw.length > CLIP_URL_MAX || html.length > CLIP_HTML_MAX) {
    return { message: "That page is too big to read." };
  }
  if (!clipAddress(raw)) {
    return { message: "Only a page on the web can be saved." };
  }
  if (isVideoUrl(raw)) return { video: clipAddress(raw)! };
  try {
    const parsed = parseRecipePage(html, raw);
    const url = clipAddress(raw, parsed.meta.canonical)!;
    const mapped = mapRecipePage(url, parsed);
    if (read !== "ai" && read !== "plain") {
      const { autoWantsModel } =
        await import("recipe-editor/controller/llm/importWithLlm");
      const { local, claude } = aiModels();
      /* Steps the page's data leaves out, but the page lists, need no model. */
      const half = missingHalf(mapped);
      const pageLists = half && { [half]: pageHalves(html)[half]?.[half] };
      if (
        !mapRecipeNodes(url, parsed) &&
        autoWantsModel({ ...mapped, ...pageLists }) &&
        (local.available || claude.available)
      ) {
        return {
          ask: {
            ...(mapped?.name ? { name: mapped.name } : {}),
            ...(half
              ? {
                  missing:
                    half === "ingredients"
                      ? ("ingredients" as const)
                      : ("steps" as const),
                }
              : {}),
          },
        };
      }
    }
    const clip = await storeClip(jobsDirectory(), html);
    const { job, stored } = await startSpec({
      kind: "form-clip",
      url,
      clip,
      llm: read === "ai" ? "auto" : "off",
      ...corpusOf(curationContextFor(email, getContentDirectory())),
    });
    /* The form follows a job by its record. */
    return stored
      ? { job }
      : { message: "The editor couldn't keep that page. Try again." };
  } catch (error) {
    return {
      message: `That page couldn't be read: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}
