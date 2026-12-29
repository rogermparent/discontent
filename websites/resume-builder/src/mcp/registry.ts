/**
 * The resume tools an MCP client sees, over `controller/curation`.
 *
 * There is no tool that deletes a resume or reads its contact details; see
 * `resumes.ts` for why.
 */
import { SlugSchema } from "@discontent/content-tools/fields";
import {
  ADD,
  CHANGE,
  createServer,
  READ,
  tool,
  type Tool,
} from "@discontent/content-tools/mcp";
import type { ContentTarget } from "@discontent/content-tools/target";
import { z } from "zod";
import packageJson from "../../package.json";
import {
  copyResume,
  createResume,
  getResume,
  listResumes,
  reindexResumes,
  updateResume,
} from "../controller/curation/resumes";
import {
  ResumeCopySchema,
  ResumeInputSchema,
  ResumePatchSchema,
} from "../controller/curation/schema";

/** Kept by hand, so a tool that appears or goes shows up in a test. */
export const TOOL_NAMES = [
  "resume_list",
  "resume_get",
  "resume_create",
  "resume_copy",
  "resume_update",
  "resume_reindex",
] as const;

export const INSTRUCTIONS = `These are one person's own resumes, each aimed at one company and job.

To aim a resume at a new job, read the closest one with resume_get and make a copy with resume_copy; don't change one that may already have been sent unless asked.

Everything on a resume is a claim its owner makes. Reorder, shorten and reword what is there; never add an employer, a title, a date, a number, a skill or a link they haven't given you. Ask instead.

Phone, email and address are never shown. "withheld" names the ones that are filled in, a copy keeps them, and you can set them when told to.

There is no delete: that is done in the app.`;

const newSlug = SlugSchema.optional().describe(
  "Its address in the app. Left out, it is made from the company and the job.",
);

const resumeTools = (target: ContentTarget): Tool[] => [
  tool({
    name: "resume_list",
    title: "List resumes",
    description: "Every resume, newest first: its slug, company, job and date.",
    inputSchema: z.strictObject({
      limit: z.number().int().min(1).max(500).optional(),
      offset: z.number().int().min(0).optional(),
    }),
    annotations: READ,
    run: (page) => listResumes(target, page),
  }),

  tool({
    name: "resume_get",
    title: "Read a resume",
    description:
      "One resume, with the version to send back to resume_update. Contact details are named in withheld, never shown.",
    inputSchema: z.strictObject({ slug: SlugSchema }),
    annotations: READ,
    run: ({ slug }) => getResume(target, slug),
  }),

  tool({
    name: "resume_create",
    title: "Create a resume",
    description:
      "A new resume from scratch. To aim an existing one at another job, use resume_copy: it keeps the contact details you can't see.",
    inputSchema: z.strictObject({ resume: ResumeInputSchema, slug: newSlug }),
    annotations: ADD,
    run: ({ resume, slug }) => createResume(target, resume, { slug }),
  }),

  tool({
    name: "resume_copy",
    title: "Copy a resume for another job",
    description:
      "A new resume from the one at from, which stays as it is. changes needs the new company and job; any other field given replaces the old one, a list replaces the whole list, and null leaves it off the copy.",
    inputSchema: z.strictObject({
      from: SlugSchema,
      changes: ResumeCopySchema,
      slug: newSlug,
    }),
    annotations: ADD,
    run: ({ from, changes, slug }) =>
      copyResume(target, from, changes, { slug }),
  }),

  tool({
    name: "resume_update",
    title: "Change a resume",
    description:
      "Change the fields in patch and keep the rest. A list replaces the whole list, and null clears a field. Pass expectVersion from resume_get so a change made in the app since isn't written over. The slug stays when the company or job changes; newSlug moves it, and the old address stops working.",
    inputSchema: z.strictObject({
      slug: SlugSchema,
      patch: ResumePatchSchema,
      expectVersion: z.string().max(100).optional(),
      newSlug: SlugSchema.optional(),
    }),
    annotations: CHANGE,
    run: ({ slug, patch, ...options }) =>
      updateResume(target, slug, patch, options),
  }),

  tool({
    name: "resume_reindex",
    title: "Rebuild the list",
    description:
      "Read the list of resumes again from their files. Only needed after files were changed by hand or by git.",
    inputSchema: z.strictObject({}),
    annotations: { ...ADD, idempotentHint: true },
    run: () => reindexResumes(target),
  }),
];

export const createResumeServer = (target: ContentTarget) =>
  createServer(
    {
      name: "resumes",
      version: packageJson.version,
      instructions: INSTRUCTIONS,
    },
    resumeTools(target),
  );
