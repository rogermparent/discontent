/*
 * How near a built site is to the number of files Cloudflare Pages takes, for
 * the build's log, the deploy's and the editor's Export page.
 */
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

/** Pages' limit, a site on the free plan. */
export const MAX_FILES = 20_000;
/** Say so from here, while there is time to do something about it. */
const WARN_AT = 0.8;

/* `turbopackIgnore`: the editor's build must not pack what these read. */
/** @param {string} directory @returns {number} */
function count(directory) {
  if (!existsSync(/*turbopackIgnore: true*/ directory)) return 0;
  let files = 0;
  for (const entry of readdirSync(/*turbopackIgnore: true*/ directory, {
    withFileTypes: true,
  })) {
    if (entry.isDirectory())
      files += count(join(/*turbopackIgnore: true*/ directory, entry.name));
    else files++;
  }
  return files;
}

/**
 * The files of a built site, and about how many more items of its main kind
 * fit. `kind` is the folder their pages are in. The rest of a site (lists,
 * tags, plans) grows with them, so each is counted with its share of it.
 * Undefined without a build.
 *
 * @param {string} out
 * @param {{ kind?: string, maxFiles?: number }} [options]
 */
export function siteSize(out, { kind = "recipe", maxFiles = MAX_FILES } = {}) {
  if (
    !existsSync(
      /*turbopackIgnore: true*/ join(
        /*turbopackIgnore: true*/ out,
        "index.html",
      ),
    )
  ) {
    return undefined;
  }
  const files = count(out);
  const pages = join(/*turbopackIgnore: true*/ out, kind);
  const items = existsSync(/*turbopackIgnore: true*/ pages)
    ? readdirSync(/*turbopackIgnore: true*/ pages).filter((name) =>
        name.endsWith(".html"),
      ).length
    : 0;
  return {
    files,
    maxFiles,
    /** Undefined when there are no items to go by. */
    room:
      items > 0
        ? Math.max(0, Math.floor((maxFiles - files) / (files / items)))
        : undefined,
    /** @type {"fine" | "near" | "over"} */
    state:
      files > maxFiles ? "over" : files >= maxFiles * WARN_AT ? "near" : "fine",
  };
}

/** @param {number} value */
const number = (value) => value.toLocaleString("en-US");

/**
 * The size as the build's and the deploy's logs say it.
 *
 * @param {ReturnType<typeof siteSize>} size
 */
export function sizeLine(size) {
  if (!size) return "No build to count.";
  const { files, maxFiles, room, state } = size;
  return (
    `Files: ${number(files)} of the ${number(maxFiles)} Pages takes.` +
    (state === "over"
      ? " Too many to deploy."
      : state === "near"
        ? ` Nearly full${room === undefined ? "" : `: room for about ${number(room)} more`}.`
        : "")
  );
}
