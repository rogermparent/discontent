/**
 * What the command line and the MCP server accept as a resume.
 *
 * The one place these tools' fields are written down: the CLI's `schema`
 * command, every tool's input schema and the checks below come from here. A
 * field added to `Resume` (`../types.ts`) without a line here is a type error
 * (`fieldsCoverResume`), and until it has one the tools leave it out of what
 * they read back.
 *
 * Strict on purpose: a misspelled field is refused by name instead of being
 * stored where no page shows it.
 */
import { line, link, list, text } from "@discontent/content-tools/fields";
import { z } from "zod";
import type { Resume } from "../types";

/**
 * Markdown that prints as words. The page renders HTML and pictures too, and
 * both can fetch an address when the resume is opened; text that came by way
 * of a job ad has no business doing that. An attribute is what holds the
 * address, so `List<String>` passes and `<img src=…>` doesn't.
 */
const prose = () =>
  text()
    .refine((value) => !/!\[|<[a-z][^<>]*=/i.test(value), {
      message: "Plain Markdown only: no pictures, and no HTML attributes.",
    })
    .describe("Markdown, with no pictures or HTML.");

const dates = {
  startDate: line().optional().describe('As it prints, e.g. "Jan 2021".'),
  endDate: line().optional().describe('As it prints, e.g. "Present".'),
};

const EducationSchema = z.strictObject({
  school: line().optional(),
  achievement: line().optional().describe("The degree or certificate."),
  ...dates,
});

const ExperienceSchema = z.strictObject({
  company: line().optional(),
  title: line().optional(),
  description: prose().optional(),
  ...dates,
});

const ProjectSchema = z.strictObject({
  name: line().optional(),
  url: list(link()).optional(),
  description: prose().optional(),
  ...dates,
});

/**
 * Written by these tools, never read back by them: `resume_get` says which
 * are filled in and not what they hold, and a copy carries them over unseen.
 */
export const CONTACT_FIELDS = ["phone", "email", "address"] as const;

const required = {
  company: line().trim().min(1).describe("The company it is aimed at."),
  job: line().trim().min(1).describe("The job title it is aimed at."),
};

const optional = {
  name: line().describe("The applicant's name, as it prints."),
  phone: line(),
  email: line(),
  address: line(),
  github: link(),
  linkedin: link(),
  website: link(),
  skills: list(line().trim().min(1)),
  education: list(EducationSchema),
  experience: list(ExperienceSchema),
  projects: list(ProjectSchema),
};

/** `date` is the app's: when the resume was made, and its place in the list. */
type EditableField = Exclude<keyof Resume, "date">;
const fieldsCoverResume: Record<EditableField, z.ZodType> = {
  ...required,
  ...optional,
};

export const RESUME_FIELDS = Object.keys(fieldsCoverResume) as EditableField[];

const optionalShape = <T extends z.ZodRawShape>(shape: T) =>
  z.strictObject(shape).partial().shape;

export const ResumeInputSchema = z.strictObject({
  ...required,
  ...optionalShape(optional),
});
export type ResumeInput = z.infer<typeof ResumeInputSchema>;

const clearable = {
  name: optional.name.nullable(),
  phone: optional.phone.nullable(),
  email: optional.email.nullable(),
  address: optional.address.nullable(),
  github: optional.github.nullable(),
  linkedin: optional.linkedin.nullable(),
  website: optional.website.nullable(),
  skills: optional.skills.nullable(),
  education: optional.education.nullable(),
  experience: optional.experience.nullable(),
  projects: optional.projects.nullable(),
} satisfies Record<keyof typeof optional, z.ZodType>;

/** Only the fields to change: a list replaces the whole list, null clears. */
export const ResumePatchSchema = z.strictObject({
  ...optionalShape(required),
  ...optionalShape(clearable),
});
export type ResumePatch = z.infer<typeof ResumePatchSchema>;

/** A copy is for another job, so it has to say which. */
export const ResumeCopySchema = z.strictObject({
  ...required,
  ...optionalShape(clearable),
});
export type ResumeCopy = z.infer<typeof ResumeCopySchema>;
