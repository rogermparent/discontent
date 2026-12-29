import { rebuildIndex } from "@discontent/cms/content/rebuildIndex";
import type { ContentTypeConfig } from "@discontent/cms/content/types";
import { copyContent, fileRecords } from "@discontent/cms/store/copyContent";
import { recordsOf } from "@discontent/cms/store/records";
import { demoContentTypes } from "@/lib/contentTypes";

/**
 * The fixtures are files. When the demo keeps its records in a database, move
 * the ones just put in the content directory there, as a site would move:
 * copy the records, then make the lists.
 */
export async function loadFixture(contentDirectory: string): Promise<void> {
  const to = recordsOf(contentDirectory);
  if (!to) return;
  await copyContent({
    from: fileRecords(contentDirectory, demoContentTypes),
    to,
    types: demoContentTypes,
  });
  for (const config of demoContentTypes) {
    await rebuildIndex({
      config: config as unknown as ContentTypeConfig,
      contentDirectory,
      cascadeDependents: false,
    });
  }
}
