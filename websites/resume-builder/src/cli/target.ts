/**
 * Which folder of resumes the command line and the MCP server work on.
 *
 * In order: `--content-dir`, `RESUME_CONTENT_DIRECTORY`, the
 * `CONTENT_DIRECTORY` in this app's own `.env.local` or `.env` (what the app
 * itself runs on), then `content/` beside the app, its default.
 *
 * **`CONTENT_DIRECTORY` in the shell is not read.** The recipe site's tools
 * read that name, and `.mcp.json` starts both servers from one shell: set for
 * the recipes, it would have resumes written into the recipes' repository.
 *
 * A folder that isn't there is refused, never made: a mistyped path should
 * not look like an empty set of resumes.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";
import { ResumeError } from "../controller/curation/errors";
import type { CurationContext } from "../controller/curation/resumes";

/** `websites/resume-builder`. */
export const APP_DIRECTORY = path.resolve(__dirname, "../..");

export interface TargetOverrides {
  contentDir?: string;
  author?: string;
}

/** `""` is what `.mcp.json` passes for a variable the shell doesn't have. */
const given = (value: string | undefined) => value?.trim() || undefined;

function appContentDirectory(appDirectory: string): string {
  for (const name of [".env.local", ".env"]) {
    const file = path.join(appDirectory, name);
    if (!existsSync(file)) continue;
    const named = given(parseEnv(readFileSync(file, "utf8")).CONTENT_DIRECTORY);
    if (named) return path.resolve(appDirectory, named);
  }
  return path.join(appDirectory, "content");
}

/** `Name <email>`, or an email alone. */
export function parseAuthor(
  value: string | undefined,
): CurationContext["author"] {
  const text = given(value);
  if (!text) return undefined;
  const [, name, email] = /^(.*?)\s*<([^<>\s]+@[^<>\s]+)>$/.exec(text) ?? [
    "",
    "",
    /^[^<>\s]+@[^<>\s]+$/.test(text) ? text : "",
  ];
  if (!email) {
    throw new ResumeError(
      "usage",
      `"${text}" isn't an author. Write it as "Name <email>".`,
    );
  }
  return { name: name || email, email };
}

export function resolveTarget(
  overrides: TargetOverrides = {},
  env: Record<string, string | undefined> = process.env,
  appDirectory = APP_DIRECTORY,
): CurationContext {
  if (overrides.contentDir?.trim() === "") {
    /* `--content-dir "$EMPTY"` meant some other folder, not the real one. */
    throw new ResumeError("usage", "--content-dir was given nothing.");
  }
  const named =
    given(overrides.contentDir) ?? given(env.RESUME_CONTENT_DIRECTORY);
  const contentDirectory = named
    ? /* pnpm runs a script from the package; the path was typed elsewhere. */
      path.resolve(given(env.INIT_CWD) ?? process.cwd(), named)
    : appContentDirectory(appDirectory);
  if (!statSync(contentDirectory, { throwIfNoEntry: false })?.isDirectory()) {
    throw new ResumeError(
      "usage",
      `There is no folder at ${contentDirectory}. Point RESUME_CONTENT_DIRECTORY or --content-dir at your resumes, or make that folder to start a new set.`,
    );
  }
  return {
    contentDirectory,
    author: parseAuthor(overrides.author ?? env.RESUME_AUTHOR),
  };
}
