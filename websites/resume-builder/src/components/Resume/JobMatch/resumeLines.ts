import type { Resume } from "@/controller/types";

/** Something a resume says, and where on it. */
export interface ResumeLine {
  text: string;
  /** "Skills", or the job, project or school it stands under. */
  where: string;
}

/** What a line of a description shows: no bullet, no Markdown marks. */
export function plainLine(line: string): string {
  return line
    .replace(/^\s*(?:[-*+•]|\d+[.)]|#+|>)\s+/, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__|`)(.+?)\1/g, "$2")
    .replace(/(^|\W)[*_](\S(?:.*?\S)?)[*_](?=\W|$)/g, "$1$2")
    .trim();
}

/**
 * The lines an ad is matched against. Employers, schools, addresses and the
 * company the resume is aimed at are left out: having worked at Oracle isn't
 * knowing Oracle, and none of them is a line to copy.
 */
export function resumeLines({
  job,
  skills,
  experience,
  projects,
  education,
}: Resume): ResumeLine[] {
  const lines: ResumeLine[] = [];
  const add = (where: string, text?: string | null) => {
    for (const line of text?.split("\n") ?? []) {
      const plain = plainLine(line);
      if (plain) lines.push({ text: plain, where });
    }
  };
  for (const skill of skills ?? []) add("Skills", skill);
  add("Job title", job);
  for (const { title, company, description } of experience ?? []) {
    const where = title || company || "Experience";
    add(where, title);
    add(where, description);
  }
  for (const { name, description } of projects ?? []) {
    const where = name || "Projects";
    add(where, name);
    add(where, description);
  }
  for (const { achievement } of education ?? []) add("Education", achievement);
  return lines;
}
