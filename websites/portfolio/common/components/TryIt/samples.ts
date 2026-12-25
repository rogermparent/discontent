import type { Project } from "@discontent/projects-collection/controller/types";
import { RECIPE_SAMPLE, RESUME_SAMPLE } from "./kinds";
import type { Samples } from "./model";

/**
 * The samples the bench opens with. The project is the one whose page it is on,
 * so "the page you're reading is content too" is shown on the real thing rather
 * than claimed about a made-up one.
 */
export function samplesFor(
  slug: string,
  { name, summary = "", role = "", tags = [] }: Project,
): Samples {
  return {
    recipe: RECIPE_SAMPLE,
    project: [
      { slug, values: { name, summary: "", role: "", tags: "" } },
      { slug, values: { name, summary, role, tags: tags.join(", ") } },
    ],
    resume: RESUME_SAMPLE,
  };
}
