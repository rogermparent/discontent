import type { Resume } from "@/controller/types";

/**
 * "Jane Doe - Engineer". The browser offers a page's title as the name of a
 * saved PDF, so it names the person and the job and never the company, which
 * the slug starts with.
 */
export function resumeTitle({ name, job }: Pick<Resume, "name" | "job">) {
  return [name, job]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(" - ");
}
