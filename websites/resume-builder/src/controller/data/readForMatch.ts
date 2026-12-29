import type { ResumeToMatch } from "@/components/Resume/JobMatch/matchAd";
import { resumeLines } from "@/components/Resume/JobMatch/resumeLines";
import type { Resume } from "../types";
import getResumeBySlug from "./read";
import getResumes from "./readIndex";

const toMatch = (slug: string, resume: Resume): ResumeToMatch => ({
  slug,
  name: [resume.job, resume.company].filter(Boolean).join(" for "),
  lines: resumeLines(resume),
});

/**
 * A resume and every other one, newest first, as the lines an ad is matched
 * against. Contact details stay behind: no line holds them.
 */
export async function getResumesToMatch(slug: string, resume: Resume) {
  const { resumes } = await getResumes();
  const others = await Promise.all(
    resumes
      .map(({ key }) => key[1])
      .filter((other) => other !== slug)
      .map(async (other) => {
        try {
          return [toMatch(other, await getResumeBySlug(other))];
        } catch (e) {
          /* Listed, but its file is gone: nothing to copy from it. */
          if ((e as { code: string }).code === "ENOENT") return [];
          throw e;
        }
      }),
  );
  return { asked: toMatch(slug, resume), others: others.flat() };
}
