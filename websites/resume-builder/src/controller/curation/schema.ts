/**
 * What the command line and the MCP server accept as a resume.
 *
 * The one place these tools' fields are written down: the CLI's `schema`
 * command, every tool's input schema and the checks below come from here. A
 * field added to `Resume` (`../types.ts`) without a line here is a type error
 * (`fieldsCoverResume`), and until it has one the tools leave it out of what
 * they read back (`readable` in `resumes.ts`: unknown means withheld).
 *
 * Strict on purpose: a misspelled field is refused by name instead of being
 * stored where no page shows it.
 */
import { z } from "zod";
import type { Resume } from "../types";

/** Far past any real resume, and short of filling a disk by mistake. */
const MAX_LINE = 500;
const MAX_TEXT = 20_000;
const MAX_ITEMS = 200;

const line = () => z.string().max(MAX_LINE);
const text = () => z.string().max(MAX_TEXT);

/** Schemes that run or open something instead of going to a page. */
const UNSAFE_SCHEME = /^(?:javascript|data|vbscript|file|blob|about):/i;

/**
 * An address that ends up in an `href`. A bare domain is fine; a scheme that
 * runs code is not, and neither is a control character, which browsers skip
 * when they read a scheme (`java\nscript:`).
 */
const link = () =>
  line()
    .refine((value) => !/[\u0000-\u001f\u007f]/.test(value), {
      message: "A link can't hold line breaks or control characters.",
    })
    .refine((value) => !UNSAFE_SCHEME.test(value.trim()), {
      message: "A link has to be a web address.",
    });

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
  url: z.array(link()).max(MAX_ITEMS).optional(),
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
  skills: z.array(line().trim().min(1)).max(MAX_ITEMS),
  education: z.array(EducationSchema).max(MAX_ITEMS),
  experience: z.array(ExperienceSchema).max(MAX_ITEMS),
  projects: z.array(ProjectSchema).max(MAX_ITEMS),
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

export const SlugSchema = z.string().min(1).max(200);
