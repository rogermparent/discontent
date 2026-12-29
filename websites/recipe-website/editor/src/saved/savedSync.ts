/**
 * This device's end of saved recipes that follow the person
 * (`docs/saved-everywhere.md`). The list itself stays where every page reads it
 * (`recipe_bookmarks`); this notes what changed in it, tells the editor, and
 * writes there what other devices did. Outside React, so it is tested with a
 * storage and an editor of its own.
 *
 * Nothing is held between two calls: other tabs change the same storage.
 */
import {
  parseBookmarks,
  type BookmarkSnapshot,
} from "recipe-website-common/util/bookmarkRefresh";
import { BOOKMARKS_STORAGE_KEY } from "recipe-website-common/context/BookmarksContext";
import { OWNER_KEY, readKept, syncKey } from "./savedKeys";
import {
  joinSaved,
  listSaved,
  mergeSaved,
  newSaved,
  readSaved,
  recordSaved,
  versionOf,
  writeSaved,
  type SavedStore,
} from "./savedStore";

/** `POST /api/saved`. */
export interface SavedVisit {
  owner: string;
  /** The editor's version as this device last heard it. */
  heard?: string;
  /** This device's copy, when it says something the editor's doesn't. */
  content?: string;
}
export interface SavedAnswer {
  version: string;
  /** The editor's copy, when it isn't what the device has. */
  content?: string;
}

export interface SavedSyncOptions {
  owner: string;
  storage: Pick<Storage, "getItem" | "setItem">;
  /** Undefined: the editor didn't answer. */
  send(visit: SavedVisit): Promise<SavedAnswer | undefined>;
  /** The list was written: whoever shows it reads it again. */
  announce(): void;
  now?: () => number;
}

function isList(text: string | null): boolean {
  try {
    return Array.isArray(JSON.parse(text ?? ""));
  } catch {
    return false;
  }
}

interface Held {
  store: SavedStore;
  heard?: string;
}

export class SavedSync {
  private visiting: Promise<boolean> | undefined;
  private again = false;

  constructor(private readonly options: SavedSyncOptions) {}

  private list(): BookmarkSnapshot[] {
    return parseBookmarks(this.options.storage.getItem(BOOKMARKS_STORAGE_KEY));
  }

  private read(owner: string): Held {
    const kept = readKept(this.options.storage, owner);
    const store = kept && readSaved(kept.content, this.options.now);
    return store
      ? { store, heard: kept.heard }
      : { store: newSaved(this.options.now) };
  }

  private write(owner: string, { store, heard }: Held): void {
    const text = JSON.stringify({
      content: writeSaved(store),
      ...(heard === undefined ? {} : { heard }),
      unsent: versionOf(store) !== heard,
    });
    if (this.options.storage.getItem(syncKey(owner)) !== text) {
      this.options.storage.setItem(syncKey(owner), text);
    }
  }

  private show(store: SavedStore, shown = this.list()): void {
    const text = JSON.stringify(listSaved(store, shown));
    if (this.options.storage.getItem(BOOKMARKS_STORAGE_KEY) === text) return;
    this.options.storage.setItem(BOOKMARKS_STORAGE_KEY, text);
    this.options.announce();
  }

  private mine(): boolean {
    return this.options.storage.getItem(OWNER_KEY) === this.options.owner;
  }

  /**
   * The list on this device is `owner`'s from now on. One that was nobody's (from
   * before devices were told, or saved while signed out) joins theirs. Another
   * person's is put away for them, and none of it joins.
   */
  adopt(): void {
    const { owner, storage } = this.options;
    if (this.mine()) {
      this.note();
      return;
    }
    const before = storage.getItem(OWNER_KEY);
    if (before) {
      const theirs = this.read(before);
      recordSaved(theirs.store, this.list());
      this.write(before, theirs);
    }
    const mine = this.read(owner);
    if (!before) joinSaved(mine.store, this.list());
    this.write(owner, mine);
    storage.setItem(OWNER_KEY, owner);
    this.show(mine.store, before ? [] : undefined);
  }

  /** Something was saved, taken out or renamed in the list here. */
  note(): boolean {
    if (!this.mine()) return false;
    const held = this.read(this.options.owner);
    if (!isList(this.options.storage.getItem(BOOKMARKS_STORAGE_KEY))) {
      /* The list is gone, or spoiled: nobody took anything out of it. */
      this.show(held.store);
    } else {
      recordSaved(held.store, this.list());
      this.write(this.options.owner, held);
    }
    return versionOf(held.store) !== held.heard;
  }

  /** Tell the editor what changed, and hear what did elsewhere. */
  visit(): Promise<boolean> {
    if (this.visiting) {
      this.again = true;
      return this.visiting;
    }
    const run = this.once()
      .catch(() => false)
      .finally(() => {
        this.visiting = undefined;
        if (this.again) {
          this.again = false;
          void this.visit();
        }
      });
    this.visiting = run;
    return run;
  }

  private async once(): Promise<boolean> {
    if (!this.mine()) return false;
    const { owner } = this.options;
    const news = this.note();
    const { store, heard } = this.read(owner);
    const answer = await this.options.send({
      owner,
      ...(heard === undefined ? {} : { heard }),
      ...(news ? { content: writeSaved(store) } : {}),
    });
    /* Signed out, or another person here, while the editor answered. */
    if (!answer || !this.mine()) return false;
    /* And something may have been saved meanwhile. */
    this.note();
    const held = this.read(owner);
    if (answer.content !== undefined) {
      const theirs = readSaved(answer.content, this.options.now);
      if (!theirs) return false;
      mergeSaved(held.store, theirs);
    }
    this.write(owner, { store: held.store, heard: answer.version });
    this.show(held.store);
    return true;
  }
}
