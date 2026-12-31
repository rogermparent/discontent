/**
 * One shopping list's whole history (`docs/shopping-rewind.md`), from the
 * content repository: nothing is kept for it anywhere else, so it goes back to
 * before there was a Rewind.
 */
import path from "node:path";
import { readObjects } from "@discontent/cms/git/objects";
import { runGit } from "@discontent/cms/git/run";
import { readFilesTimeline } from "@discontent/cms/git/timeline";
import type { Timeline } from "@discontent/cms/git/timelineView";
import {
  parseShoppingLayer,
  type ShoppingLayer,
} from "recipe-website-common/util/shoppingLayers";
import {
  REWIND_ITEM,
  REWIND_LAYER,
} from "recipe-website-common/util/shoppingRewind";
import {
  parseShoppingItem,
  type ShoppingItem,
} from "recipe-website-common/util/shoppingTypes";

/** The most changes the page has, newest first: some months of a busy list. */
export const REWIND_SAVES = 300;

/** Where a list keeps its items and layers (`shoppingListPaths`). */
interface ListFolders {
  items: string;
  layers: string;
}

const posix = (folder: string) => folder.split(path.sep).join("/");

/** Which record a path of this list is, and how each kind is read. */
function readerOf(folders: ListFolders) {
  const kinds = [
    {
      kind: REWIND_ITEM,
      folder: posix(folders.items),
      parse: parseShoppingItem,
    },
    {
      kind: REWIND_LAYER,
      folder: posix(folders.layers),
      parse: parseShoppingLayer,
    },
  ];
  return {
    folders: kinds.map(({ folder }) => folder),
    keyOf(file: string): string | undefined {
      const own = kinds.find(
        ({ folder }) => path.posix.dirname(file) === folder,
      );
      const id = /^([0-9a-z]{10,64})\.json$/i.exec(
        path.posix.basename(file),
      )?.[1];
      return own && id ? `${own.kind}${id}` : undefined;
    },
    read(key: string, raw: unknown) {
      const own = kinds.find(({ kind }) => key.startsWith(kind))!;
      const id = key.slice(own.kind.length);
      const record = own.parse(raw, id);
      return record ? { ...record, id } : undefined;
    },
  };
}

export function readShoppingTimeline(
  ctx: { contentDirectory: string },
  folders: ListFolders,
): Promise<Timeline> {
  return readFilesTimeline(
    ctx.contentDirectory,
    { ...readerOf(folders), only: true },
    { limit: REWIND_SAVES },
  );
}

/** The list as one save left it; empty for a save that isn't there. */
export async function readShoppingAt(
  ctx: { contentDirectory: string },
  folders: ListFolders,
  save: string,
): Promise<{ items: ShoppingItem[]; layers: ShoppingLayer[] }> {
  const reader = readerOf(folders);
  const files = await runGit(ctx.contentDirectory, [
    "ls-tree",
    "-r",
    "-z",
    "--name-only",
    save,
    "--",
    ...reader.folders,
  ]).then(
    (out) => out.split("\0").filter((file) => reader.keyOf(file)),
    () => [],
  );
  const texts = await readObjects(
    ctx.contentDirectory,
    files.map((file) => `${save}:${file}`),
  );
  const items: ShoppingItem[] = [];
  const layers: ShoppingLayer[] = [];
  files.forEach((file, index) => {
    const key = reader.keyOf(file)!;
    let raw: unknown;
    try {
      raw = JSON.parse(texts[index] ?? "");
    } catch {
      return;
    }
    const record = reader.read(key, raw);
    if (!record) return;
    if (key.startsWith(REWIND_ITEM)) items.push(record as ShoppingItem);
    else layers.push(record as ShoppingLayer);
  });
  return { items, layers };
}
