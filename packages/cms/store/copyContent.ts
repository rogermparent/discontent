import type { ContentStore, MediaRef, MediaStore } from "./types";

export interface CopyResult {
  records: number;
  files: number;
  revision: string | null;
}

/**
 * Copy every record (and the files named) from one store to another, in one
 * write, then read each one back and compare. The old store is only read, so
 * going back is pointing the site at it again.
 *
 * What moves is the content as it is now. Its history stays readable in the
 * store it came from.
 */
export async function copyContent({
  from,
  to,
  collections,
  media,
}: {
  from: ContentStore;
  to: ContentStore;
  collections: string[];
  media?: { from: MediaStore; to: MediaStore; refs: MediaRef[] };
}): Promise<CopyResult> {
  for (const collection of collections) {
    if ((await to.ids(collection)).length > 0) {
      throw new Error(`The new store already has ${collection}`);
    }
  }
  let records = 0;
  const { revision } = await to.transact(
    { message: `Copy the content from ${from.kind}` },
    async (tx) => {
      for (const collection of collections) {
        for (const id of await from.ids(collection)) {
          const data = await from.read(collection, id);
          if (!data) continue;
          await tx.put(collection, id, data);
          records += 1;
        }
      }
      for (const ref of media?.refs ?? []) {
        await media!.from.fetch(ref);
        const bytes = await media!.from.read(ref);
        if (!bytes)
          throw new Error(`${ref.name} of ${ref.id} has no copy here`);
        await media!.to.put(tx, ref, bytes);
      }
    },
  );
  for (const collection of collections) {
    for (const id of await from.ids(collection)) {
      const [a, b] = await Promise.all([
        from.read(collection, id),
        to.read(collection, id),
      ]);
      /* As text, so a store that reorders fields is caught too. */
      if (JSON.stringify(a) !== JSON.stringify(b)) {
        throw new Error(`${collection}/${id} differs after the copy`);
      }
    }
  }
  return { records, files: media?.refs.length ?? 0, revision };
}
