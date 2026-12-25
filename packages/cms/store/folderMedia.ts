import { createHash } from "node:crypto";
import { access, readFile } from "node:fs/promises";
import { join } from "node:path";
import { writeFileAtomic } from "../fs/atomicWrite";
import type { MediaRef, MediaStore } from "./types";

const COLLECTION = "discontent-media";

/**
 * Media outside the content: each file is stored once under the hash of its
 * bytes, and a small record says which file is which. The bytes are written
 * first, so a record never names a file that is not there; a write that then
 * fails leaves at most a file nobody names.
 *
 * A folder here; a bucket has the same shape (put, get and head by name).
 */
export function folderMedia({
  directory,
  content,
}: {
  directory: string;
  content: {
    read(
      collection: string,
      id: string,
    ): Promise<Record<string, unknown> | undefined>;
  };
}): MediaStore {
  const recordId = ({ collection, id }: MediaRef) => `${collection}--${id}`;
  const blob = (hash: string) => join(directory, hash.slice(0, 2), hash);
  const hashOf = async (ref: MediaRef) =>
    (await content.read(COLLECTION, recordId(ref)))?.[ref.name] as
      string | undefined;
  return {
    kind: "folder",
    insideContent: false,
    async put(tx, ref, bytes) {
      const hash = createHash("sha256").update(bytes).digest("hex");
      await writeFileAtomic(blob(hash), bytes);
      const names = await tx.read(COLLECTION, recordId(ref));
      await tx.put(COLLECTION, recordId(ref), { ...names, [ref.name]: hash });
    },
    async remove(tx, ref) {
      const { [ref.name]: gone, ...rest } =
        (await tx.read(COLLECTION, recordId(ref))) ?? {};
      if (gone === undefined) return;
      if (Object.keys(rest).length === 0) {
        await tx.delete(COLLECTION, recordId(ref));
      } else await tx.put(COLLECTION, recordId(ref), rest);
    },
    async move(tx, collection, from, to) {
      const of = (id: string) => recordId({ collection, id, name: "" });
      const names = await tx.read(COLLECTION, of(from));
      if (!names) return;
      await tx.delete(COLLECTION, of(from));
      await tx.put(COLLECTION, of(to), names);
    },
    async state(ref) {
      const hash = await hashOf(ref);
      if (!hash) return "missing";
      return access(blob(hash)).then(
        () => "here" as const,
        () => "missing" as const,
      );
    },
    async read(ref) {
      const hash = await hashOf(ref);
      return hash ? readFile(blob(hash)).catch(() => undefined) : undefined;
    },
    async fetch(ref) {
      if (!(await this.read(ref))) throw new Error(`No copy of ${ref.name}`);
    },
    async release() {
      throw new Error("This is the only copy, so it is not let go");
    },
  };
}

export { COLLECTION as MEDIA_COLLECTION };
