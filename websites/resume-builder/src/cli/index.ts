/**
 * `pnpm resumes <command>`: the resume tools from a terminal.
 */
import path from "node:path";
import { parseArgs } from "node:util";
import { main, readJson, usage } from "@discontent/content-tools/cli";
import {
  resolveTarget,
  type ContentTarget,
  type TargetOverrides,
} from "@discontent/content-tools/target";
import { z } from "zod";
import {
  copyResume,
  createResume,
  getResume,
  listResumes,
  reindexResumes,
  updateResume,
} from "../controller/curation/resumes";
import { ResumeInputSchema } from "../controller/curation/schema";

/** `websites/resume-builder`. */
const APP_DIRECTORY = path.resolve(__dirname, "../..");

export const resumeTarget = (overrides: TargetOverrides = {}): ContentTarget =>
  resolveTarget(overrides, { appDirectory: APP_DIRECTORY, prefix: "RESUME" });

export const HELP = `Usage: pnpm --silent resumes <command> [options]

  list                       every resume, newest first (--limit, --offset)
  show <slug>                one resume; contact details are named, not shown
  create <file>              a new resume from a JSON file
  copy <slug> <file>         a new resume from an old one: the file gives the
                             company, the job and whatever else changes
  update <slug> <file>       change the fields in the file, keep the rest
  reindex                    read the list again after editing files by hand
  schema                     the fields a file may hold, as JSON Schema

<file> is a path, or - to read standard input. In copy and update a list
replaces the whole list, and null clears a field.

  --slug <slug>              create, copy: its address (else company and job)
                             update: move it to another address
  --expect-version <v>       update: refuse if it changed since \`show\` said <v>
  --content-dir <dir>        the folder of resumes; else RESUME_CONTENT_DIRECTORY,
                             else the app's own
  --author "Name <email>"    who the commit names; else RESUME_AUTHOR
  -h, --help

Deleting a resume is left to the app.`;

const OPTIONS = {
  "content-dir": { type: "string" },
  author: { type: "string" },
  slug: { type: "string" },
  "expect-version": { type: "string" },
  limit: { type: "string" },
  offset: { type: "string" },
  help: { type: "boolean", short: "h" },
} as const;

/** How many words each command takes after its name. */
const COMMANDS: Record<string, number> = {
  list: 0,
  show: 1,
  create: 1,
  copy: 2,
  update: 2,
  reindex: 0,
  schema: 0,
};

function count(name: string, value: string | undefined, least: number) {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < least) {
    throw usage(`--${name} takes a whole number from ${least} up.`);
  }
  return parsed;
}

export async function run(argv: string[]): Promise<unknown> {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      options: OPTIONS,
      allowPositionals: true,
    });
  } catch (error) {
    throw usage((error as Error).message);
  }
  const { values, positionals } = parsed;
  const [command, ...words] = positionals;
  if (values.help || !command) return HELP;
  if (!Object.hasOwn(COMMANDS, command)) {
    throw usage(`There is no command "${command}". See --help.`);
  }
  if (words.length !== COMMANDS[command]) {
    throw usage(`Wrong number of arguments for ${command}. See --help.`);
  }
  if (command === "schema") {
    return z.toJSONSchema(ResumeInputSchema, { io: "input" });
  }

  const target = resumeTarget({
    contentDir: values["content-dir"],
    author: values.author,
  });
  const { slug } = values;
  switch (command) {
    case "list":
      return listResumes(target, {
        limit: count("limit", values.limit, 1),
        offset: count("offset", values.offset, 0),
      });
    case "show":
      return getResume(target, words[0]);
    case "create":
      return createResume(target, await readJson(words[0]), { slug });
    case "copy":
      return copyResume(target, words[0], await readJson(words[1]), { slug });
    case "update":
      return updateResume(target, words[0], await readJson(words[1]), {
        newSlug: slug,
        expectVersion: values["expect-version"],
      });
    default:
      return reindexResumes(target);
  }
}

/* tsx runs this file as CommonJS, as the recipe editor's CLI. */
if (require.main === module) void main(run);
