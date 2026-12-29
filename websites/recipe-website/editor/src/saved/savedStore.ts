/**
 * The saved recipes as two devices can both change them (`docs/saved-everywhere.md`):
 * a TinyBase mergeable store, one row a recipe, the newest change to each part
 * standing. Pure, and read by both ends: a device's copy (`savedSync.ts`) and
 * the editor's (`controller/saved/store.ts`).
 */
import {
  createMergeableStore,
  type MergeableContent,
  type MergeableStore,
} from "tinybase/mergeable-store";
import {
  bookmarkSnapshot,
  type BookmarkSnapshot,
} from "recipe-website-common/util/bookmarkRefresh";

const TABLE = "saved";
/** What a row keeps. `saved` is the row's own word that it is there: a part
 * written on one device after another took the recipe out brings back that part
 * and not the recipe. */
const CELLS = ["saved", "name", "date", "image", "savedAt", "dateShared"];
const KINDS: Record<string, string> = {
  saved: "boolean",
  name: "string",
  date: "number",
  image: "string",
  savedAt: "number",
  dateShared: "boolean",
};

export type SavedStore = MergeableStore;

/**
 * An empty one. TinyBase would refuse what a device with a clock over five
 * minutes fast wrote, without a word. Its own order of changes copes with a
 * wrong clock (each change is after what the device had seen), so all are taken.
 */
export function newSaved(now: () => number = Date.now): SavedStore {
  return createMergeableStore(undefined, now, Infinity);
}

/* A part taken out is `undefined`, which JSON has no word for. TinyBase keeps
 * this character for it, and refuses it in a text. */
const GONE = "\uFFFC";

export function writeSaved(store: SavedStore): string {
  return JSON.stringify(store.getMergeableContent(), (_key, value: unknown) =>
    value === undefined ? GONE : value,
  );
}

function revive(value: unknown): unknown {
  if (value === GONE) return undefined;
  if (Array.isArray(value)) return value.map(revive);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, part]) => [key, revive(part)]),
    );
  }
  return value;
}

/** Read what `writeSaved` wrote; undefined when it is anything else. */
export function readSaved(
  text: unknown,
  now?: () => number,
): SavedStore | undefined {
  if (typeof text !== "string") return undefined;
  const store = newSaved(now);
  try {
    const content = revive(JSON.parse(text)) as MergeableContent;
    store.setMergeableContent(content);
    /* Anything it can't read it leaves alone: empty, and says nothing. */
    if (
      versionOf(store) === versionOf(newSaved(now)) &&
      Object.keys(content[0][0]).length > 0
    ) {
      return undefined;
    }
    return onlySaved(store) ? store : undefined;
  } catch {
    return undefined;
  }
}

/** Nothing in it but saved recipes. */
function onlySaved(store: SavedStore): boolean {
  if (Object.keys(store.getValues()).length > 0) return false;
  return store
    .getTableIds()
    .every(
      (table) =>
        table === TABLE &&
        Object.values(store.getTable(TABLE)).every((row) =>
          Object.entries(row).every(
            ([cell, value]) =>
              CELLS.includes(cell) && typeof value === KINDS[cell],
          ),
        ),
    );
}

/** The same for two stores that say the same, whoever changed what. */
export function versionOf(store: SavedStore): string {
  return store.getMergeableContentHashes().join(".");
}

export function savedRows(store: SavedStore): BookmarkSnapshot[] {
  return store.getRowIds(TABLE).flatMap((slug) => {
    const { saved, ...row } = store.getRow(TABLE, slug) as {
      saved?: boolean;
    } & Partial<BookmarkSnapshot>;
    return saved && typeof row.name === "string"
      ? [bookmarkSnapshot({ ...row, slug } as BookmarkSnapshot)]
      : [];
  });
}

/** TinyBase refuses a text that starts as its own marks do. */
function storable(value: unknown): unknown {
  return typeof value === "string"
    ? value.replace(/^[\uFFFC\uFFFD]+/, "")
    : value;
}

function put(store: SavedStore, recipe: BookmarkSnapshot): void {
  const { slug, ...row } = bookmarkSnapshot(recipe);
  const next: Record<string, unknown> = { ...row, saved: true };
  for (const cell of CELLS) {
    const value = storable(next[cell]);
    const before = store.getCell(TABLE, slug, cell);
    if (typeof value !== KINDS[cell]) {
      if (before !== undefined) store.delCell(TABLE, slug, cell, true);
    } else if (value !== before) {
      store.setCell(TABLE, slug, cell, value as string | number | boolean);
    }
  }
}

/** What the person changed on this device since: `list` is what it shows. */
export function recordSaved(
  store: SavedStore,
  list: readonly BookmarkSnapshot[],
): void {
  const here = new Set(list.map(({ slug }) => slug));
  store.transaction(() => {
    for (const { slug } of savedRows(store)) {
      if (!here.has(slug)) store.delRow(TABLE, slug);
    }
    for (const recipe of list) put(store, recipe);
  });
}

/** A list from before the devices knew of each other: nothing in either goes. */
export function joinSaved(
  store: SavedStore,
  list: readonly BookmarkSnapshot[],
): void {
  const there = new Set(savedRows(store).map(({ slug }) => slug));
  store.transaction(() => {
    for (const recipe of list) if (!there.has(recipe.slug)) put(store, recipe);
  });
}

/** Take in what `other` has; `other` is not changed. */
export function mergeSaved(store: SavedStore, other: SavedStore): void {
  store.applyMergeableChanges(other.getMergeableContent());
}

/**
 * The list a device shows: `shown`'s order, with what is new after it, oldest
 * saved first, as each was added when it was saved.
 */
export function listSaved(
  store: SavedStore,
  shown: readonly BookmarkSnapshot[],
): BookmarkSnapshot[] {
  const rows = new Map(savedRows(store).map((row) => [row.slug, row]));
  const kept = shown.flatMap(({ slug }) => {
    const row = rows.get(slug);
    rows.delete(slug);
    return row ? [row] : [];
  });
  return [
    ...kept,
    ...[...rows.values()].sort((a, b) => (a.savedAt ?? 0) - (b.savedAt ?? 0)),
  ];
}
