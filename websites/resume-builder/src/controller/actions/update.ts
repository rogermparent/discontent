"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import parseResumeFormData from "../parseFormData";
import { ResumeFormState } from "../formState";
import { isSlugTaken, saveRefusal } from "../saveRefusal";
import type { Resume, ResumeEntryKey } from "../types";
import { resumeContentConfig } from "../resumeContentConfig";
import {
  ContentChangedError,
  ContentGoneError,
  SlugConflictError,
} from "@discontent/cms/content/errors";
import { updateContent } from "@discontent/cms/content/updateContent";
import { BASE_VERSION_FIELD } from "@discontent/cms/forms/formState";
import { keepOrProposeSlug } from "@discontent/cms/util/proposeSlug";
import z from "zod";

/** The answer to a form opened on a resume that is another one by now. */
function staleRefusal(error: unknown): ResumeFormState | undefined {
  if (error instanceof ContentChangedError) {
    return {
      errors: {},
      message: "This resume changed since you opened it, so nothing was saved.",
      changed: { version: error.version },
    };
  }
  if (error instanceof ContentGoneError) {
    return {
      errors: {},
      message:
        "This resume was deleted or renamed since you opened it, so nothing was saved.",
    };
  }
  return undefined;
}

export default async function updateResume(
  currentDate: number,
  currentSlug: string,
  _prevState: ResumeFormState,
  formData: FormData,
): Promise<ResumeFormState> {
  const validatedFields = parseResumeFormData(formData);

  if (!validatedFields.success) {
    return {
      errors: z.flattenError(validatedFields.error).fieldErrors,
      message: "Failed to update Resume.",
    };
  }

  const { date, slug, ...rest } = validatedFields.data;

  /* A blank slug keeps the resume's address; only a different one renames. */
  const finalSlug = keepOrProposeSlug(slug, currentSlug);
  const finalDate = date || currentDate;
  const currentIndexKey: ResumeEntryKey = [currentDate, currentSlug];

  const data: Resume = { ...rest, date: finalDate };
  const baseVersion = formData.get(BASE_VERSION_FIELD);

  try {
    if (finalSlug !== currentSlug && (await isSlugTaken(finalSlug))) {
      throw new SlugConflictError(finalSlug);
    }
    await updateContent({
      config: resumeContentConfig,
      slug: finalSlug,
      currentSlug,
      currentIndexKey,
      /* A form that sends no version is written as it always was. */
      expectVersion:
        typeof baseVersion === "string" && baseVersion
          ? baseVersion
          : undefined,
      data,
      commitMessage: `Update resume: ${finalSlug}`,
    });
  } catch (error) {
    return staleRefusal(error) ?? saveRefusal(error);
  }

  if (currentSlug !== finalSlug) {
    revalidatePath("/resume/" + currentSlug);
  }
  revalidatePath("/resume/" + finalSlug);
  revalidatePath("/");
  redirect("/resume/" + finalSlug);
}
