import { readJson, readdir } from "fs-extra";
import { getContentDirectory } from "../fs/getContentDirectory";
import { assertNoMergeInProgress, commitContentChanges } from "../git/commit";
import { allOrNothing } from "../git/journal";
import { withWriteLock } from "../git/writeLock";
import {
  getContentFilePath,
  getDataDirectory,
  writeContentToFilesystem,
} from "./filesystem";
import { isNewerRecord, schemaVersionOf, upgradeRecord } from "./schema";
import type { AnyContentTypeConfig, ContentTypeConfig } from "./types";

export interface UpgradeContentResult {
  /** Stored in an older shape: rewritten, or would be. */
  upgraded: string[];
  /** Written by newer code, and left alone. */
  newer: string[];
  /** Could not be read or upgraded. With any, nothing is written at all. */
  failed: { slug: string; error: string }[];
}

/**
 * Store every older record of a type in its current shape (`schema.ts`), in
 * one commit. Never needed: an older record is upgraded wherever it is read,
 * and stored when it is next saved. It is for files that read the same all
 * through, or for dropping an upgrade step nobody's old commits need.
 *
 * The lists are not touched. They were made from the upgraded records.
 */
export async function upgradeContent(options: {
  config: AnyContentTypeConfig;
  contentDirectory?: string;
  author?: { name: string; email: string };
  /** Say what would be rewritten and write nothing. */
  dryRun?: boolean;
}): Promise<UpgradeContentResult> {
  const config = options.config as ContentTypeConfig;
  const contentDirectory = options.contentDirectory || getContentDirectory();
  return withWriteLock(
    contentDirectory,
    `upgrade ${config.contentType}`,
    async () => {
      await assertNoMergeInProgress(contentDirectory);
      const slugs = await readdir(
        getDataDirectory(config, contentDirectory),
      ).catch((): string[] => []);
      const records = new Map<string, Record<string, unknown>>();
      const newer: string[] = [];
      const failed: UpgradeContentResult["failed"] = [];
      for (const slug of slugs.sort()) {
        try {
          const stored = (await readJson(
            getContentFilePath(config, slug, contentDirectory),
          )) as Record<string, unknown>;
          if (isNewerRecord(config, stored)) newer.push(slug);
          else if (schemaVersionOf(stored) < (config.schema?.version ?? 1)) {
            records.set(slug, upgradeRecord(config, slug, stored));
          }
        } catch (error) {
          failed.push({
            slug,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
      const upgraded = [...records.keys()];
      if (options.dryRun || failed.length > 0 || upgraded.length === 0) {
        return { upgraded, newer, failed };
      }
      await allOrNothing(contentDirectory, async () => {
        const paths: string[] = [];
        for (const [slug, record] of records) {
          paths.push(
            await writeContentToFilesystem(
              config,
              slug,
              record,
              contentDirectory,
            ),
          );
        }
        await commitContentChanges(
          `Upgrade ${upgraded.length} ${config.contentType} to version ${config.schema!.version}`,
          options.author,
          paths,
          contentDirectory,
        );
      });
      return { upgraded, newer, failed };
    },
  );
}

export default upgradeContent;
