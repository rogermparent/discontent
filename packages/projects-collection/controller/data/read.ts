import { publishedOnly } from "@discontent/cms/content/drafts";
import { readJson } from "fs-extra";
import {
  getProjectDirectory,
  getProjectFilePath,
} from "../filesystemDirectories";
import { projectContentConfig } from "../projectContentConfig";
import type { Project } from "../types";

/**
 * Read one project's full data, including its case-study body, a draft's too:
 * for the editor. A page anyone can open reads `getPublishedProject`.
 *
 * Throws ENOENT for an unknown slug — callers rendering a route must catch and
 * `notFound()`, in the page *and* in generateMetadata, since Next runs them
 * independently and an unguarded metadata call turns a 404 into a 500.
 */
export async function getProjectBySlug(
  slug: string,
  contentDirectory?: string,
): Promise<Project> {
  return readJson(
    getProjectFilePath(getProjectDirectory(slug, contentDirectory)),
  );
}

/** The same, but for a draft, which is as unknown as a slug nobody used. */
export async function getPublishedProject(
  slug: string,
  contentDirectory?: string,
): Promise<Project> {
  return publishedOnly(
    projectContentConfig,
    await getProjectBySlug(slug, contentDirectory),
  );
}

export default getProjectBySlug;
