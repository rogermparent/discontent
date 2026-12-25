/* Rebuilds the index from the post files: `tsx scripts/reindex.ts`. */
import { rebuildIndex } from "@discontent/cms/content/rebuildIndex";
import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import { postConfig } from "../lib/posts";

void rebuildIndex({
  config: postConfig,
  contentDirectory: getContentDirectory(),
});
