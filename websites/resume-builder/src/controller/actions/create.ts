"use server";

import parseResumeFormData from "../parseFormData";
import { proposeSlug } from "@discontent/cms/util/proposeSlug";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ResumeFormState } from "../formState";
import { saveRefusal } from "../saveRefusal";
import type { Resume } from "../types";
import { resumeContentConfig } from "../resumeContentConfig";
import { createContent } from "@discontent/cms/content/createContent";
import z from "zod";

export default async function createResume(
  _prevState: ResumeFormState,
  formData: FormData,
): Promise<ResumeFormState> {
  const validatedFields = parseResumeFormData(formData);

  if (!validatedFields.success) {
    return {
      errors: z.flattenError(validatedFields.error).fieldErrors,
      message: "Failed to create Resume.",
    };
  }

  const { date: givenDate, slug: givenSlug, ...rest } = validatedFields.data;
  const date: number = givenDate || Date.now();
  const slug = proposeSlug(
    givenSlug || resumeContentConfig.createDefaultSlug!({ ...rest, date }),
  );

  const data: Resume = { ...rest, date };

  try {
    await createContent({
      config: resumeContentConfig,
      slug,
      data,
      commitMessage: `Add new resume: ${slug}`,
    });
  } catch (error) {
    return saveRefusal(error);
  }

  revalidatePath("/resume/" + slug);
  revalidatePath("/resumes");
  revalidatePath("/");
  redirect("/resume/" + slug);
}
