/**
 * Which content folder a site's tools work on, and who its commits name.
 *
 * In order: the `--content-dir` flag, the site's own variable
 * (`RESUME_CONTENT_DIRECTORY`, …), the `CONTENT_DIRECTORY` in the app's own
 * `.env.local` or `.env` (what the app itself runs on), then `content/`
 * beside the app, its default.
 *
 * **`CONTENT_DIRECTORY` in the shell is not read.** The recipe site's tools
 * read that name, and `.mcp.json` starts every site's server from one shell:
 * set for the recipes, it would have a resume written into the recipes'
 * repository.
 *
 * A folder that isn't there is refused, never made: a mistyped path should
 * not look like a site with nothing in it.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";
import { ToolError } from "./errors";

export interface ContentTarget {
  /** Absolute. Every engine call is given it, so none falls back to another. */
  contentDirectory: string;
  /** Who the commit says wrote the change; git's own identity without it. */
  author?: { name: string; email: string };
}

export interface TargetOverrides {
  contentDir?: string;
  author?: string;
}

type Env = Record<string, string | undefined>;

/** `""` is what `.mcp.json` passes for a variable the shell doesn't have. */
export const given = (value: string | undefined) => value?.trim() || undefined;

/** A path typed by a person: pnpm runs the script from the package. */
export const fromCaller = (typed: string, env: Env = process.env) =>
  path.resolve(given(env.INIT_CWD) ?? process.cwd(), typed);

/** What the app's own env files say, as Next reads them: `.env.local` first. */
export function appVariable(
  appDirectory: string,
  name: string,
): string | undefined {
  for (const file of [".env.local", ".env"]) {
    const from = path.join(appDirectory, file);
    if (!existsSync(from)) continue;
    const value = given(parseEnv(readFileSync(from, "utf8"))[name]);
    if (value) return value;
  }
  return undefined;
}

/** `Name <email>`, or an email alone. */
export function parseAuthor(
  value: string | undefined,
): ContentTarget["author"] {
  const author = given(value);
  if (!author) return undefined;
  const [, name, email] = /^(.*?)\s*<([^<>\s]+@[^<>\s]+)>$/.exec(author) ?? [
    "",
    "",
    /^[^<>\s]+@[^<>\s]+$/.test(author) ? author : "",
  ];
  if (!email) {
    throw new ToolError(
      "usage",
      `"${author}" isn't an author. Write it as "Name <email>".`,
    );
  }
  return { name: name || email, email };
}

export interface TargetOptions {
  /** The app whose content it is; its env files and `content/` are here. */
  appDirectory: string;
  /** The start of this site's variables: `RESUME` for `RESUME_AUTHOR`. */
  prefix: string;
  env?: Env;
}

export function resolveTarget(
  overrides: TargetOverrides,
  { appDirectory, prefix, env = process.env }: TargetOptions,
): ContentTarget & {
  /** A flag or the site's variable said it, not the app's own setup. */
  named: boolean;
} {
  if (overrides.contentDir?.trim() === "") {
    /* `--content-dir "$EMPTY"` meant some other folder, not the real one. */
    throw new ToolError("usage", "--content-dir was given nothing.");
  }
  const variable = `${prefix}_CONTENT_DIRECTORY`;
  const typed = given(overrides.contentDir) ?? given(env[variable]);
  const contentDirectory = typed
    ? fromCaller(typed, env)
    : path.resolve(
        appDirectory,
        appVariable(appDirectory, "CONTENT_DIRECTORY") ?? "content",
      );
  if (!statSync(contentDirectory, { throwIfNoEntry: false })?.isDirectory()) {
    throw new ToolError(
      "usage",
      `There is no folder at ${contentDirectory}. Point ${variable} or --content-dir at your content, or make that folder to start fresh.`,
    );
  }
  return {
    contentDirectory,
    author: parseAuthor(overrides.author ?? env[`${prefix}_AUTHOR`]),
    named: typed !== undefined,
  };
}
