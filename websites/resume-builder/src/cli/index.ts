/**
 * `pnpm resumes <command>`: the resume tools from a terminal.
 *
 * Every answer is JSON on stdout. A refusal is `{error: {code, message, …}}`
 * on stderr with exit code 1, or 2 when the command itself was wrong.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import { z } from "zod";
import { ResumeError, toErrorObject } from "../controller/curation/errors";
import {
  copyResume,
  createResume,
  getResume,
  listResumes,
  reindexResumes,
  updateResume,
  type CurationContext,
} from "../controller/curation/resumes";
import { ResumeInputSchema } from "../controller/curation/schema";
import { resolveTarget } from "./target";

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

const usage = (message: string) => new ResumeError("usage", message);

function count(name: string, value: string | undefined, least: number) {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < least) {
    throw usage(`--${name} takes a whole number from ${least} up.`);
  }
  return parsed;
}

async function readJson(file: string): Promise<unknown> {
  let raw: string;
  if (file === "-") {
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
    raw = Buffer.concat(chunks).toString("utf8");
  } else {
    const from = process.env.INIT_CWD || process.cwd();
    raw = await readFile(path.resolve(from, file), "utf8").catch(() => {
      throw usage(`Can't read ${file}.`);
    });
  }
  try {
    return JSON.parse(raw);
  } catch {
    /* Not the parser's message: it quotes the text, contact details and all. */
    throw usage(`${file === "-" ? "Standard input" : file} isn't JSON.`);
  }
}

export async function run(
  argv: string[],
  target: (overrides: {
    contentDir?: string;
    author?: string;
  }) => CurationContext = resolveTarget,
): Promise<unknown> {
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

  const ctx = target({
    contentDir: values["content-dir"],
    author: values.author,
  });
  const { slug } = values;
  switch (command) {
    case "list":
      return listResumes(ctx, {
        limit: count("limit", values.limit, 1),
        offset: count("offset", values.offset, 0),
      });
    case "show":
      return getResume(ctx, words[0]);
    case "create":
      return createResume(ctx, await readJson(words[0]), { slug });
    case "copy":
      return copyResume(ctx, words[0], await readJson(words[1]), { slug });
    case "update":
      return updateResume(ctx, words[0], await readJson(words[1]), {
        newSlug: slug,
        expectVersion: values["expect-version"],
      });
    default:
      return reindexResumes(ctx);
  }
}

async function main() {
  try {
    const result = await run(process.argv.slice(2));
    process.stdout.write(
      `${typeof result === "string" ? result : JSON.stringify(result, null, 2)}\n`,
    );
  } catch (error) {
    const object = toErrorObject(error);
    process.stderr.write(`${JSON.stringify(object, null, 2)}\n`);
    process.exitCode = object.error.code === "usage" ? 2 : 1;
  } finally {
    await closeCachedEnvironments();
  }
}

/* tsx runs this file as CommonJS, as the recipe editor's CLI. */
if (require.main === module) void main();
