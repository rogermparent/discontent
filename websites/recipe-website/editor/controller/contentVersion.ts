/**
 * This site's content version (67r): `readContentStamps` over the registry,
 * one short stamp per content type, each moving on every write to that
 * type's indexes.
 *
 * `GET /search/version` answers it, and every `/search/*` document carries
 * the version it was read at (`CONTENT_VERSION_HEADER`, taken **before** the
 * read, so a write that lands during it makes the document look older, never
 * newer). The browser compares the two per document and fetches again only
 * the documents whose types moved — a group write never sends it after the
 * ~476 KB recipe corpus.
 */
import {
  formatContentStamps,
  readContentStamps,
} from "@discontent/cms/lmdb/contentStamp";
import { recipeContentTypes } from "./contentTypes";

/** The header each `/search/*` document carries its version in. */
export const CONTENT_VERSION_HEADER = "x-content-version";

export function currentContentStamps(
  contentDirectory?: string,
): Record<string, string> {
  return readContentStamps(recipeContentTypes, contentDirectory);
}

/** The version as the header and the endpoint say it: `recipes:…,groups:…`. */
export function currentContentVersion(contentDirectory?: string): string {
  return formatContentStamps(currentContentStamps(contentDirectory));
}

/**
 * A `/search/*` document's answer: `read()`'s JSON with the version taken
 * before it, uncached by the browser's HTTP cache (the stamp decides).
 */
export async function versionedJson(
  read: () => Promise<unknown>,
): Promise<Response> {
  const version = currentContentVersion();
  return Response.json(await read(), {
    headers: {
      [CONTENT_VERSION_HEADER]: version,
      "cache-control": "no-store",
    },
  });
}
