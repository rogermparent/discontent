import { lstat, readFile, readlink } from "node:fs/promises";
import { join } from "node:path";
import { runGit } from "../git/run";
import type {
  CollectionLayout,
  ContentTx,
  MediaRef,
  MediaState,
  MediaStore,
} from "./types";

/** What git holds for an annexed file: a line naming its content's key. */
const POINTER = /^\/annex\/objects\//;
const POINTER_MAX_BYTES = 32 * 1024;

/**
 * Media beside the records, in the same tree and the same commit: today's
 * `uploads/<type>/<id>/uploads/<name>`.
 *
 * With git-annex set up in the repository, nothing about a write changes: the
 * repository's own `annex.largefiles` rule decides which files git stores and
 * which it only names. What annex adds is that a file can be `elsewhere`, that
 * it can be fetched, and that this copy can be let go once others are proven.
 */
export function treeMedia({
  directory,
  layouts,
  annex = false,
}: {
  directory: string;
  layouts: CollectionLayout[];
  annex?: boolean;
}): MediaStore {
  const roots = new Map(layouts.map((l) => [l.collection, l.media]));
  const pathOf = ({ collection, id, name }: MediaRef) => {
    if (!name || name !== name.split(/[\\/]/).at(-1) || name.startsWith(".")) {
      throw new Error(`Not a file name: ${JSON.stringify(name)}`);
    }
    return `${roots.get(collection)}/${id}/uploads/${name}`;
  };
  const filesOf = (tx: ContentTx) => {
    if (!tx.files) throw new Error("This content store holds no files");
    return tx.files;
  };

  async function pointerOrBytes(
    ref: MediaRef,
  ): Promise<{ bytes?: Uint8Array; pointer?: true } | undefined> {
    const path = join(directory, pathOf(ref));
    try {
      const info = await lstat(path);
      /* A locked annex file is a link into .git/annex, broken when not here. */
      if (info.isSymbolicLink()) {
        const target = await readlink(path);
        if (!target.includes("annex/objects/")) return undefined;
        const bytes = await readFile(path).catch(() => undefined);
        return bytes ? { bytes } : { pointer: true };
      }
      const bytes = await readFile(path);
      return bytes.length <= POINTER_MAX_BYTES &&
        POINTER.test(bytes.subarray(0, 64).toString("latin1"))
        ? { pointer: true }
        : { bytes };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw error;
    }
  }
  const needsAnnex = () => {
    if (!annex) throw new Error("This repository does not use git-annex");
  };

  return {
    kind: annex ? "git-annex" : "git",
    insideContent: true,
    put: (tx, ref, bytes) => filesOf(tx).write(pathOf(ref), bytes),
    remove: (tx, ref) => filesOf(tx).remove(pathOf(ref)),
    /* The content store moves a record's uploads with it. */
    move: async () => {},
    async state(ref): Promise<MediaState> {
      const found = await pointerOrBytes(ref);
      if (!found) return "missing";
      if (found.bytes) return "here";
      if (!annex) return "missing";
      const out = await runGit(directory, [
        "annex",
        "whereis",
        "--json",
        "--",
        pathOf(ref),
      ]).catch(() => "");
      const known = out
        ? (JSON.parse(out.split("\n")[0]) as { whereis?: unknown[] }).whereis
        : [];
      return known && known.length > 0 ? "elsewhere" : "missing";
    },
    async read(ref) {
      return (await pointerOrBytes(ref))?.bytes;
    },
    async fetch(ref) {
      if ((await pointerOrBytes(ref))?.bytes) return;
      needsAnnex();
      await runGit(directory, ["annex", "get", "--", pathOf(ref)]);
    },
    async release(ref) {
      needsAnnex();
      await runGit(directory, ["annex", "drop", "--", pathOf(ref)]);
    },
  };
}
