/**
 * The terminal's side: JSON in from a file or standard input, JSON out.
 *
 * Every answer goes to stdout. A refusal is `{error: {code, message, …}}` on
 * stderr with exit code 1, or 2 when the command itself was wrong.
 */
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import { z } from "zod";
import { ToolError, toErrorObject } from "./errors";
import type { Tool } from "./mcp";
import { fromCaller, type TargetOverrides } from "./target";

export const usage = (message: string) => new ToolError("usage", message);

function parseJson(raw: string, from: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    /* Not the parser's message: it quotes the text it was given. */
    throw usage(`${from} isn't JSON.`);
  }
}

/** The JSON in `file`, or on standard input for `-`. */
export async function readJson(file: string): Promise<unknown> {
  let raw: string;
  if (file === "-") {
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
    raw = Buffer.concat(chunks).toString("utf8");
  } else {
    raw = await readFile(fromCaller(file), "utf8").catch(() => {
      throw usage(`Can't read ${file}.`);
    });
  }
  return parseJson(raw, file === "-" ? "Standard input" : file);
}

/**
 * A command line that is the tools themselves: `<tool> [input]`, the input
 * being the tool's own arguments as JSON. `help <tool>` shows its fields.
 */
export async function runTools(
  argv: string[],
  {
    command,
    prefix,
    tools,
  }: {
    command: string;
    /** The start of the site's variables, for the help text. */
    prefix: string;
    tools: (overrides: TargetOverrides) => Tool[];
  },
): Promise<unknown> {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      options: {
        "content-dir": { type: "string" },
        author: { type: "string" },
        help: { type: "boolean", short: "h" },
      },
      allowPositionals: true,
    });
  } catch (error) {
    throw usage((error as Error).message);
  }
  const { values, positionals } = parsed;
  const wantsHelp = values.help || positionals[0] === "help";
  const [name, input, ...rest] =
    positionals[0] === "help" ? positionals.slice(1) : positionals;
  const all = tools({
    contentDir: values["content-dir"],
    author: values.author,
  });
  if (!name) {
    const width = Math.max(...all.map((each) => each.name.length)) + 2;
    return [
      `Usage: ${command} <tool> [input] [options]`,
      "",
      ...all.map((each) => `  ${each.name.padEnd(width)}${each.title}`),
      "",
      "input is the tool's arguments as JSON: typed here, in a file, or - to read",
      `standard input. \`${command} help <tool>\` shows its fields.`,
      "",
      `  --content-dir <dir>        the content folder; else ${prefix}_CONTENT_DIRECTORY,`,
      "                             else the app's own",
      `  --author "Name <email>"    who the commit names; else ${prefix}_AUTHOR`,
    ].join("\n");
  }
  const chosen = all.find((each) => each.name === name);
  if (!chosen) throw usage(`There is no tool "${name}". See --help.`);
  if (wantsHelp) {
    return {
      name,
      description: chosen.description,
      input: z.toJSONSchema(chosen.inputSchema, { io: "input" }),
    };
  }
  if (rest.length > 0) throw usage("The input is one argument. Quote it.");
  const args =
    input === undefined
      ? {}
      : input.trimStart().startsWith("{")
        ? parseJson(input, "The input")
        : await readJson(input);
  return chosen.run(chosen.inputSchema.parse(args) as never);
}

/** Run the command in `process.argv` and leave with the right exit code. */
export async function main(
  run: (argv: string[]) => Promise<unknown>,
): Promise<void> {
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
