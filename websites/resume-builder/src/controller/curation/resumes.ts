/**
 * What the command line and the MCP server can do with resumes: the shared
 * `collection`, with the resume's own rules.
 *
 * Two things are left out on purpose:
 *
 * - **Deleting.** It stays a button in the app.
 * - **Contact details.** A phone number, an email or a street address can be
 *   written but is never read back; a read answers which are filled in.
 *   Whoever asks for a resume here is usually a model somewhere else, and it
 *   can tailor one without them.
 */
import {
  collection,
  type Row,
  type Written,
} from "@discontent/content-tools/collection";
import type { ContentTarget } from "@discontent/content-tools/target";
import { resumeContentConfig } from "../resumeContentConfig";
import type { Resume, ResumeEntryValue } from "../types";
import {
  CONTACT_FIELDS,
  RESUME_FIELDS,
  ResumeCopySchema,
  ResumeInputSchema,
  ResumePatchSchema,
} from "./schema";

const resumes = collection<Resume, ResumeEntryValue>({
  config: resumeContentConfig,
  noun: "resume",
  fields: RESUME_FIELDS,
  withhold: CONTACT_FIELDS,
  pathOf: (slug) => `/resume/${slug}`,
});

export type ResumeRow = ResumeEntryValue & Row;
export type ResumeWritten = Written<ResumeEntryValue>;

export async function listResumes(
  target: ContentTarget,
  page: { limit?: number; offset?: number } = {},
) {
  const { items, ...rest } = await resumes.list(target, page);
  return { resumes: items as ResumeRow[], ...rest };
}

export async function getResume(target: ContentTarget, slug: string) {
  const { item, ...rest } = await resumes.get(target, slug);
  return { resume: item, ...rest };
}

export async function createResume(
  target: ContentTarget,
  input: unknown,
  options: { slug?: string } = {},
): Promise<ResumeWritten> {
  const fields = ResumeInputSchema.parse(input);
  return resumes.create(target, { ...fields, date: Date.now() }, options);
}

/** For another job, so `changes` has to say which. */
export async function copyResume(
  target: ContentTarget,
  from: string,
  changes: unknown,
  options: { slug?: string } = {},
): Promise<ResumeWritten> {
  return resumes.copy(target, from, ResumeCopySchema.parse(changes), options);
}

export async function updateResume(
  target: ContentTarget,
  slug: string,
  changes: unknown,
  options: { newSlug?: string; expectVersion?: string } = {},
): Promise<ResumeWritten> {
  return resumes.update(
    target,
    slug,
    ResumePatchSchema.parse(changes),
    options,
  );
}

export const reindexResumes = resumes.reindex;
