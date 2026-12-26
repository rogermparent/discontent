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
import { CONTENT_VERSION_HEADER } from "recipe-website-common/context/contentVersionHeader";
import { readSearchCorpus } from "recipe-website-common/controller/data/read";
import { recipeContentTypes } from "./contentTypes";

export function currentContentStamps(
  contentDirectory?: string,
): Promise<Record<string, string>> {
  return readContentStamps(recipeContentTypes, contentDirectory);
}

/** The version as the header and the endpoint say it: `recipes:…,groups:…`. */
export async function currentContentVersion(
  contentDirectory?: string,
): Promise<string> {
  return formatContentStamps(await currentContentStamps(contentDirectory));
}

/** The version, or `undefined` (logged) when the indexes can't be stamped. */
async function versionOrNothing(): Promise<string | undefined> {
  try {
    return await currentContentVersion();
  } catch (error) {
    console.error("[search] content version unavailable:", error);
    return undefined;
  }
}

/**
 * A `/search/*` document's answer: the JSON, with the version it was read
 * at, uncached by the browser's HTTP cache (the stamp decides). A stamp
 * that fails never fails the document: it goes without the header, which
 * the browser takes as "unknown", so the next check fetches it again.
 */
export function versionedResponse(
  body: unknown,
  version: string | undefined,
): Response {
  return Response.json(body, {
    headers: {
      ...(version === undefined ? {} : { [CONTENT_VERSION_HEADER]: version }),
      "cache-control": "no-store",
    },
  });
}

/** `read()`'s JSON with the version taken before it began. */
export async function versionedJson(
  read: () => Promise<unknown>,
): Promise<Response> {
  const version = await versionOrNothing();
  return versionedResponse(await read(), version);
}

/**
 * The recipe corpus both `/search/all` and `/search/ingredients` serve, from
 * one shared read (`readSearchCorpus`), with **that read's** version: a
 * request that joins a read already in flight is told the version the read
 * began at, not its own later one.
 */
export async function versionedSearchCorpus() {
  return readSearchCorpus(currentContentVersion);
}
