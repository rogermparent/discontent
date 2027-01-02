import { saveFiles, type FileChanges } from "@discontent/cms/content/saveFiles";
import { changeNote } from "./committedBefore";
import type { CurationContext } from "./context";

/**
 * One change to files that are in no list (what's on hand, the conversions),
 * as one save: the read, the change and the commit are under one write lock
 * (34d, epic 34 D6), so two at once never both start from the old file, and it
 * is kept whole or not at all. `what` is what the lock says is going on; the
 * change names its commit with `files.message`. Inside a batch (`batch.ts`) it
 * is part of the batch's commit.
 */
export function saveFilesFor<T>(
  { contentDirectory, author, batch, change: id }: CurationContext,
  what: string,
  change: (files: FileChanges) => Promise<T>,
): Promise<T> {
  const note = changeNote(id);
  return saveFiles(
    { contentDirectory, author, message: what, batch },
    note
      ? async (files) => {
          const answer = await change(files);
          files.message += `\n\n${note}`;
          return answer;
        }
      : change,
  );
}
