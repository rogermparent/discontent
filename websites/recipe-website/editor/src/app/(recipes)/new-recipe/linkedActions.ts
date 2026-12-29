"use server";

/**
 * The import panel's Rename (50 confirm, e06): a linked recipe the import
 * saved under its site's suffix ("whipped-cream-zoebakes", because
 * "whipped-cream" is another source's) moved to the slug the person types —
 * `updateRecipe`'s rename, the same one the edit page's Slug field makes,
 * one commit. The form then points the parent's lines at it (the parent is
 * not saved yet, so nothing else links the old slug). Signed in, as every
 * editor action.
 */
import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import { curationContextFor } from "recipe-editor/controller/apiContext";
import { authenticateUser } from "recipe-editor/controller/actions/shared";
import { toErrorObject } from "recipe-editor/controller/curation/errors";
import { updateRecipe } from "recipe-editor/controller/curation/recipes";

export interface RenameLinkedState {
  /** Where it is now. */
  slug?: string;
  message?: string;
}

/** Move the linked recipe at `from` to `to` (slugified). */
export async function renameLinkedAction(
  from: string,
  to: string,
): Promise<RenameLinkedState> {
  const email = await authenticateUser();
  if (!email) return { message: "Sign in to rename it." };
  if (typeof from !== "string" || !from || typeof to !== "string") {
    return { message: "No recipe to rename." };
  }
  const wanted = to.trim();
  if (!wanted) return { message: "Type the new address first." };
  if (wanted === from) return { slug: from };
  try {
    const ctx = curationContextFor(email, getContentDirectory());
    const written = await updateRecipe(ctx, from, { slug: wanted });
    return { slug: written.slug };
  } catch (error) {
    const { error: shaped } = toErrorObject(error);
    return {
      message:
        shaped.code === "slug_conflict"
          ? `"${shaped.slug ?? wanted}" is taken too — try another.`
          : shaped.message,
    };
  }
}
