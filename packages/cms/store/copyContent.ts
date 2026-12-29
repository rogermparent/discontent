import { readdir } from "node:fs/promises";
import { posix, resolve } from "node:path";
import { pathExists, readJson } from "fs-extra";
import { recordSpace } from "../content/records";
import { saveFiles } from "../content/saveFiles";
import type { AnyContentTypeConfig } from "../content/types";
import { resolveWithin } from "../fs/resolveWithin";
import type { RecordStore } from "./types";

type Records = Pick<RecordStore, "kind" | "read" | "ids" | "apply">;

/**
 * The records a content directory has as files, whatever `setRecordStore` says,
 * for `copyContent`. What it is given to write is saved as the engine saves
 * files: all or none of them, in one commit where the directory is a
 * repository.
 */
export function fileRecords(
  contentDirectory: string,
  types: readonly AnyContentTypeConfig[],
): Records {
  const base = resolve(/*turbopackIgnore: true*/ contentDirectory);
  const at = (space: string, id = "") => {
    const type = types.find((config) => recordSpace(config) === space);
    if (!type) throw new Error(`No content type is kept in ${space}`);
    return id
      ? resolveWithin(base, posix.join(space, id, type.dataFilename))
      : resolveWithin(base, space);
  };
  return {
    kind: "files",
    async read(space, id) {
      const path = at(space, id);
      if (!(await pathExists(path))) return undefined;
      return JSON.stringify(await readJson(path));
    },
    async ids(space) {
      const names = await readdir(at(space)).catch(
        (error: NodeJS.ErrnoException) => {
          if (error.code === "ENOENT") return [];
          throw error;
        },
      );
      const ids = await Promise.all(
        names.map(async (id) => ((await pathExists(at(space, id))) ? id : "")),
      );
      return ids.filter(Boolean).sort();
    },
    apply: (changes, { message, author }) =>
      saveFiles({ contentDirectory, message, author }, async (files) => {
        for (const { space, id, data } of changes) {
          const path = at(space, id);
          if (data === null) await files.remove(posix.dirname(path));
          else await files.writeJson(path, JSON.parse(data), { spaces: 2 });
        }
        return null;
      }),
  };
}

/**
 * Copy every record of `types` from one store to another, in one save, then
 * read each one back and compare. The old store is only read, so going back is
 * pointing the site at it again.
 *
 * It moves records as they are now. Their history stays in the store they came
 * from, the lists are the new site's to make (`rebuildIndex`), and uploads and
 * other files stay where they are: copy the folder if the site moves too.
 */
export async function copyContent({
  from,
  to,
  types,
  author,
}: {
  from: Pick<Records, "kind" | "read" | "ids">;
  to: Records;
  types: readonly AnyContentTypeConfig[];
  author?: { name: string; email: string };
}): Promise<{ records: number }> {
  const changes: { space: string; id: string; data: string }[] = [];
  for (const space of types.map(recordSpace)) {
    if ((await to.ids(space)).length > 0) {
      throw new Error(`There are records in ${space} already; nothing copied.`);
    }
    for (const id of await from.ids(space)) {
      const data = await from.read(space, id);
      if (data === undefined) throw new Error(`${space}/${id} went missing`);
      changes.push({ space, id, data });
    }
  }
  if (changes.length > 0) {
    await to.apply(changes, {
      message: `Copy ${changes.length} records from ${from.kind}`,
      author,
    });
  }
  for (const { space, id, data } of changes) {
    /* As text, so a store that reorders a record's fields is caught too. */
    if ((await to.read(space, id)) !== data) {
      throw new Error(`${space}/${id} is not the same after the copy`);
    }
  }
  return { records: changes.length };
}
