import type { ProjectIndexEntry } from "@discontent/projects-collection/controller/data/readIndex";
import {
  PROJECT_SAMPLE,
  RECIPE_SAMPLE,
  RESUME_SAMPLE,
  type Sample,
} from "./kinds";
import type { Samples } from "./model";

/**
 * The samples a site opens with. The portfolio's is its own: the first featured
 * work, or the newest, so "this portfolio is content too" is shown on the real
 * thing rather than claimed about a made-up one.
 */
export function samplesFor(projects: ProjectIndexEntry[]): Samples {
  const work = projects.find((project) => project.featured) ?? projects[0];
  return {
    recipe: RECIPE_SAMPLE,
    project: work ? projectSample(work) : PROJECT_SAMPLE,
    resume: RESUME_SAMPLE,
  };
}

function projectSample({
  slug,
  name,
  summary = "",
  role = "",
  tags = [],
}: ProjectIndexEntry): Sample {
  const values = { name, summary, role, tags: tags.join(", ") };
  return [
    { slug, values: { name, summary: "", role: "", tags: "" } },
    { slug, values },
  ];
}
