"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import parseResumeFormData from "../parseFormData";
import { ResumeFormState } from "../formState";
import { isSlugTaken, saveRefusal } from "../saveRefusal";
import type { Resume, ResumeEntryKey } from "../types";
import { resumeContentConfig } from "../resumeContentConfig";
import { SlugConflictError } from "@discontent/cms/content/errors";
import { updateContent } from "@discontent/cms/content/updateContent";
import { keepOrProposeSlug } from "@discontent/cms/util/proposeSlug";
import z from "zod";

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

  try {
    if (finalSlug !== currentSlug && (await isSlugTaken(finalSlug))) {
      throw new SlugConflictError(finalSlug);
    }
    await updateContent({
      config: resumeContentConfig,
      slug: finalSlug,
      currentSlug,
      currentIndexKey,
      data,
      commitMessage: `Update resume: ${finalSlug}`,
    });
  } catch (error) {
    return saveRefusal(error);
  }

  if (currentSlug !== finalSlug) {
    revalidatePath("/resume/" + currentSlug);
  }
  revalidatePath("/resume/" + finalSlug);
  revalidatePath("/");
  redirect("/resume/" + finalSlug);
}
