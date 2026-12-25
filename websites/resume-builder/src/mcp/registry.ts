/**
 * The resume tools an MCP client sees, over `controller/curation`.
 *
 * Success is the seat's own result, as structured content and as its JSON;
 * failure is `{error: {code, message, …}}` the same way with `isError`. Input
 * the schema refuses is answered by the SDK before it gets here.
 *
 * There is no tool that deletes a resume or reads its contact details; see
 * `resumes.ts` for why.
 */
import {
  McpServer,
  type CallToolResult,
  type ToolAnnotations,
} from "@modelcontextprotocol/server";
import { z } from "zod";
import packageJson from "../../package.json";
import { toErrorObject } from "../controller/curation/errors";
import {
  copyResume,
  createResume,
  getResume,
  listResumes,
  reindexResumes,
  updateResume,
  type CurationContext,
} from "../controller/curation/resumes";
import {
  ResumeCopySchema,
  ResumeInputSchema,
  ResumePatchSchema,
  SlugSchema,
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

async function answer(run: () => Promise<object>): Promise<CallToolResult> {
  let result: object;
  let isError = false;
  try {
    result = await run();
  } catch (error) {
    result = toErrorObject(error);
    isError = true;
  }
  return {
    content: [{ type: "text", text: JSON.stringify(result) }],
    structuredContent: result as Record<string, unknown>,
    ...(isError ? { isError } : {}),
  };
}

const READ: ToolAnnotations = { readOnlyHint: true, openWorldHint: false };
const ADD: ToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  openWorldHint: false,
};
/** Replaces what was there, so a client should treat it with care. */
const CHANGE: ToolAnnotations = { ...ADD, destructiveHint: true };

const newSlug = SlugSchema.optional().describe(
  "Its address in the app. Left out, it is made from the company and the job.",
);

export function createResumeServer(ctx: CurationContext): McpServer {
  const server = new McpServer(
    { name: "resumes", version: packageJson.version },
    { capabilities: { tools: {} }, instructions: INSTRUCTIONS },
  );

  server.registerTool(
    "resume_list",
    {
      title: "List resumes",
      description:
        "Every resume, newest first: its slug, company, job and date.",
      inputSchema: z.strictObject({
        limit: z.number().int().min(1).max(500).optional(),
        offset: z.number().int().min(0).optional(),
      }),
      annotations: READ,
    },
    (page) => answer(() => listResumes(ctx, page)),
  );

  server.registerTool(
    "resume_get",
    {
      title: "Read a resume",
      description:
        "One resume, with the version to send back to resume_update. Contact details are named in withheld, never shown.",
      inputSchema: z.strictObject({ slug: SlugSchema }),
      annotations: READ,
    },
    ({ slug }) => answer(() => getResume(ctx, slug)),
  );

  server.registerTool(
    "resume_create",
    {
      title: "Create a resume",
      description:
        "A new resume from scratch. To aim an existing one at another job, use resume_copy: it keeps the contact details you can't see.",
      inputSchema: z.strictObject({ resume: ResumeInputSchema, slug: newSlug }),
      annotations: ADD,
    },
    ({ resume, slug }) => answer(() => createResume(ctx, resume, { slug })),
  );

  server.registerTool(
    "resume_copy",
    {
      title: "Copy a resume for another job",
      description:
        "A new resume from the one at from, which stays as it is. changes needs the new company and job; any other field given replaces the old one, a list replaces the whole list, and null leaves it off the copy.",
      inputSchema: z.strictObject({
        from: SlugSchema,
        changes: ResumeCopySchema,
        slug: newSlug,
      }),
      annotations: ADD,
    },
    ({ from, changes, slug }) =>
      answer(() => copyResume(ctx, from, changes, { slug })),
  );

  server.registerTool(
    "resume_update",
    {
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
    },
    ({ slug, patch, ...options }) =>
      answer(() => updateResume(ctx, slug, patch, options)),
  );

  server.registerTool(
    "resume_reindex",
    {
      title: "Rebuild the list",
      description:
        "Read the list of resumes again from their files. Only needed after files were changed by hand or by git.",
      inputSchema: z.strictObject({}),
      annotations: { ...ADD, idempotentHint: true },
    },
    () => answer(() => reindexResumes(ctx)),
  );

  return server;
}
