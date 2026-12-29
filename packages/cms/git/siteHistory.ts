/**
 * A small site's history: every save of everything it keeps, what each one
 * changed, and putting back what a save replaced or deleted.
 *
 * A save is a commit, so the list is the repository's log read as the site's
 * own things (`HistoryKind`: a page, a menu, a resume). Each row is one thing
 * one save changed, and "Put back" on it means *as it was before this save*:
 * the row that says what was lost is the one that brings it back, a deleted
 * thing included. Putting back is a new save over the version the page
 * compared, never a git restore, so nothing after it is lost and a change
 * made meanwhile is never written over.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { contentVersion } from "../content/contentVersion";
import { createContent } from "../content/createContent";
import { indexKeyOf } from "../content/drafts";
import { ContentChangedError, ContentGoneError } from "../content/errors";
import {
  getTypeUploadsDirectory,
  readContentFromFilesystem,
} from "../content/filesystem";
import { isContentSlug } from "../content/slugShape";
import type { ContentTypeConfig, UploadSpec } from "../content/types";
import { updateContent } from "../content/updateContent";
import { commitContentChanges } from "./commit";
import { OUTSIDE_CHANGES } from "./keepHistory";
import { blobIds, hasCommits, inRepo, readBlob, readObjects } from "./objects";
import { directoryIsGitRepo, runGit } from "./run";
import { withWriteLock } from "./writeLock";

/** How many rows a page shows before "Show older saves". */
export const HISTORY_PAGE = 30;
/** And the most saves it ever reads. */
export const HISTORY_SCAN = 2000;
/** A save that added more things than this says how many, not each one. */
const ADDED_SHOWN = 3;

type StoredRecord = Record<string, unknown>;

interface Author {
  name: string;
  email: string;
}

/** One part of a thing, as a person would name it. */
export interface HistoryPart {
  /** The record's field. */
  key: string;
  label: string;
  /** How its value reads, line by line; `valueLines` without it. */
  lines?(value: unknown): string[];
  /** The field names an uploaded file, kept beside the record. */
  file?: true;
}

export interface PutBackWrite {
  contentDirectory: string;
  /** Where the thing lives now, or lived. */
  slug: string;
  record: StoredRecord;
  /** As it is stored now; undefined when it isn't there any more. */
  current?: StoredRecord;
  /** `current`'s version: the write is refused over any other. */
  base?: string;
  uploads: Record<string, UploadSpec>;
  author?: Author;
  message: string;
}

/** One kind of thing a site keeps, one JSON file each. */
export interface HistoryKind {
  /** In web addresses: "page". */
  id: string;
  /** "Page". */
  label: string;
  /** `<directory>/<slug>/<filename>`; with `only`, `<directory>/<filename>`. */
  directory: string;
  filename: string;
  /** There is just one of these, and this is its slug. */
  only?: string;
  /** `<uploads>/<slug>/uploads/<file>`. */
  uploads?: string;
  name(record: StoredRecord, slug: string): string;
  parts: readonly HistoryPart[];
  /** As stored now, where that isn't the committed file as it is. */
  read?(
    contentDirectory: string,
    slug: string,
  ): Promise<StoredRecord | undefined>;
  /**
   * Save the thing as it is now, when that isn't its own files as they are.
   * `putBackVersion` calls it so that an edit made by hand is in the history
   * before it is replaced.
   */
  keepNow?(
    contentDirectory: string,
    commit: { author?: Author; commitMessage: string },
  ): Promise<void>;
  write(put: PutBackWrite): Promise<unknown>;
}

/** One part that differs between two versions of a thing. */
export interface HistoryChange {
  key: string;
  label: string;
  before: string[];
  after: string[];
}

export interface HistoryItemRow {
  commit: string;
  /** Epoch ms. */
  at: number;
  /** Who saved it, when that isn't the reader. */
  by?: string;
  kind: string;
  kindLabel: string;
  /** What it was called at that save. */
  slug: string;
  name: string;
  act: "added" | "changed" | "deleted" | "renamed";
  changes: HistoryChange[];
}

/** Many things added in one save: a history that started, a folder copied in. */
export interface HistoryAddedRow {
  commit: string;
  at: number;
  added: number;
}

export type HistoryRow = HistoryItemRow | HistoryAddedRow;

export interface SiteHistory {
  rows: HistoryRow[];
  more: boolean;
}

export class NoSuchVersionError extends Error {
  constructor() {
    super("There is no such earlier version.");
    this.name = "NoSuchVersionError";
  }
}

/** Why a put-back can't be done as asked, for the person who asked. */
export class PutBackRefusal extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PutBackRefusal";
  }
}

/* --- kinds ---------------------------------------------------------------- */

/** A content type as a kind: put back through the engine's own writes. */
export function contentKind<TData, TIndexValue, TKey extends [number, string]>(
  config: ContentTypeConfig<TData, TIndexValue, TKey>,
  kind: Pick<HistoryKind, "id" | "label" | "name" | "parts">,
): HistoryKind {
  return {
    ...kind,
    directory: config.dataDirectory,
    filename: config.dataFilename,
    uploads: inRepo("/", getTypeUploadsDirectory(config, "/")),
    /* As the engine reads it: a save's version check compares with that. */
    read: (contentDirectory, slug) =>
      readContentFromFilesystem(config, slug, contentDirectory).then(
        (data) => data as StoredRecord,
        () => undefined,
      ),
    write: async ({
      contentDirectory,
      slug,
      record,
      current,
      base,
      uploads,
      author,
      message,
    }) => {
      const write = {
        config,
        slug,
        data: record as TData,
        uploads,
        contentDirectory,
        author,
        commitMessage: message,
      };
      return current
        ? updateContent({
            ...write,
            currentSlug: slug,
            currentIndexKey: indexKeyOf(config, slug, current as TData),
            expectVersion: base,
          })
        : createContent(write);
    },
  };
}

/* --- reading the log ------------------------------------------------------ */

interface Touched {
  kind: HistoryKind;
  /** What it was called after the save. */
  slug: string;
  act: HistoryItemRow["act"];
  /** What it was called before a rename. */
  from?: string;
  /** What the version before this save is called today. */
  today: string;
}

interface Save {
  commit: string;
  at: number;
  author: string;
  touched: Touched[];
}

const recordPath = (kind: HistoryKind, slug: string) =>
  kind.only
    ? `${kind.directory}/${kind.filename}`
    : `${kind.directory}/${slug}/${kind.filename}`;

/** All of one thing's files: its record, what lies beside it, its uploads. */
const itemPaths = (kind: HistoryKind, slug: string) =>
  kind.only
    ? [recordPath(kind, slug)]
    : [
        `${kind.directory}/${slug}`,
        ...(kind.uploads ? [`${kind.uploads}/${slug}`] : []),
      ];

const uploadPath = (kind: HistoryKind, slug: string, file: string) =>
  `${kind.uploads}/${slug}/uploads/${file}`;

/** Which thing's record, or upload, a path is. */
function thingAt(
  kinds: readonly HistoryKind[],
  file: string,
): { kind: HistoryKind; slug: string; upload?: true } | undefined {
  for (const kind of kinds) {
    if (kind.only) {
      if (file === recordPath(kind, kind.only))
        return { kind, slug: kind.only };
      continue;
    }
    if (file.startsWith(`${kind.directory}/`)) {
      const [slug, ...rest] = file.slice(kind.directory.length + 1).split("/");
      if (rest.join("/") === kind.filename && isContentSlug(slug)) {
        return { kind, slug };
      }
    }
    if (kind.uploads && file.startsWith(`${kind.uploads}/`)) {
      const slug = file.slice(kind.uploads.length + 1).split("/")[0];
      if (isContentSlug(slug)) return { kind, slug, upload: true };
    }
  }
  return undefined;
}

const ACTS: Partial<Record<string, HistoryItemRow["act"]>> = {
  A: "added",
  D: "deleted",
  M: "changed",
  T: "changed",
};

/** What one save did, from git's name-status tokens. */
function touchedBy(
  kinds: readonly HistoryKind[],
  tokens: readonly string[],
): Touched[] {
  const touched = new Map<string, Touched>();
  const uploads: { kind: HistoryKind; slug: string }[] = [];
  const add = (
    { kind, slug }: { kind: HistoryKind; slug: string },
    act: Touched["act"],
    from?: string,
  ) =>
    touched.set(`${kind.id}/${slug}`, {
      kind,
      slug,
      act,
      today: slug,
      ...(from === undefined ? {} : { from }),
    });
  for (let i = 0; i + 1 < tokens.length; i += 2) {
    const status = tokens[i][0];
    const found = thingAt(kinds, tokens[i + 1]);
    if (status === "R") {
      const to = thingAt(kinds, tokens[i + 2]);
      i += 1;
      if (found?.upload || to?.upload) {
        if (to) uploads.push(to);
      } else if (found && to && found.kind === to.kind) {
        add(to, "renamed", found.slug);
      } else {
        if (found) add(found, "deleted");
        if (to) add(to, "added");
      }
      continue;
    }
    if (!found) continue;
    if (found.upload) uploads.push(found);
    else add(found, ACTS[status] ?? "changed");
  }
  /* A picture replaced by another of the same name: no word of the record
   * changed. One that went with its thing is that thing's row already. */
  const known = new Set(
    [...touched.values()].flatMap(({ kind, slug, from }) => [
      `${kind.id}/${slug}`,
      `${kind.id}/${from ?? slug}`,
    ]),
  );
  for (const one of uploads) {
    if (!known.has(`${one.kind.id}/${one.slug}`)) add(one, "changed");
  }
  return [...touched.values()];
}

/** Every save of these kinds, newest first. */
async function readSaves(
  contentDirectory: string,
  kinds: readonly HistoryKind[],
): Promise<Save[]> {
  if (!(await directoryIsGitRepo(contentDirectory))) return [];
  if (!(await hasCommits(contentDirectory))) return [];
  const out = await runGit(contentDirectory, [
    "-c",
    "log.showRoot=true",
    "log",
    "--topo-order",
    `--max-count=${HISTORY_SCAN}`,
    "-z",
    "--name-status",
    "-M",
    "--format=%x01%H%x00%at%x00%an%x00",
    "--",
    ...kinds.flatMap((kind) => [
      kind.only ? recordPath(kind, kind.only) : kind.directory,
      ...(kind.uploads ? [kind.uploads] : []),
    ]),
  ]);
  const saves = out
    .split("\x01")
    .slice(1)
    .map((text): Save => {
      const [commit, at, author, ...rest] = text.split("\0");
      const tokens = rest.map((token) => token.replace(/^\n/, ""));
      return {
        commit,
        at: Number(at) * 1000,
        author,
        touched: touchedBy(kinds, tokens.filter(Boolean)),
      };
    });
  /* Back through the renames, so an old version knows where its thing is. */
  const today = new Map<string, string>();
  for (const { touched } of saves) {
    const moved: [string, string][] = [];
    for (const one of touched) {
      const key = `${one.kind.id}/${one.slug}`;
      one.today = today.get(key) ?? one.slug;
      if (one.from !== undefined) {
        moved.push([`${one.kind.id}/${one.from}`, one.today]);
        today.delete(key);
      }
    }
    for (const [key, slug] of moved) today.set(key, slug);
  }
  return saves;
}

/* --- what differs --------------------------------------------------------- */

interface State {
  record: StoredRecord;
  /** Each file part's blob, when the repository has it. */
  files: Record<string, string | undefined>;
}

function parsed(text: string | undefined): StoredRecord | undefined {
  if (text === undefined) return undefined;
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === "object" && !Array.isArray(value)
      ? (value as StoredRecord)
      : undefined;
  } catch {
    /* A half-merged or half-typed file, committed as it was. */
    return undefined;
  }
}

/** Blank is none: a field left empty and one never filled say the same. */
function tidied(value: unknown): unknown {
  if (value === "" || value === null || value === false) return undefined;
  if (typeof value === "string") return value.replace(/\r\n/g, "\n");
  if (Array.isArray(value)) {
    return value.length === 0 ? undefined : value.map(tidied);
  }
  if (typeof value === "object") {
    const fields = Object.entries(value as StoredRecord)
      .map(([key, field]) => [key, tidied(field)] as const)
      .filter(([, field]) => field !== undefined);
    return fields.length === 0 ? undefined : Object.fromEntries(fields);
  }
  return value;
}

const sameValue = (a: unknown, b: unknown) =>
  contentVersion([tidied(a)]) === contentVersion([tidied(b)]);

/**
 * A stored value as lines a person can read: a text's own lines, a list's
 * items, and for an item with fields its short ones on one line with the
 * long text and the lists under it.
 */
export function valueLines(value: unknown): string[] {
  const tidy = tidied(value);
  if (tidy === undefined) return [];
  if (tidy === true) return ["Yes"];
  if (typeof tidy === "string") return tidy.split("\n");
  if (Array.isArray(tidy)) return tidy.flatMap(valueLines);
  if (typeof tidy !== "object") return [String(tidy)];
  const short: string[] = [];
  const under: string[] = [];
  for (const field of Object.values(tidy as StoredRecord)) {
    if (
      typeof field === "object" ||
      (typeof field === "string" && (field.includes("\n") || field.length > 80))
    ) {
      under.push(...valueLines(field).map((line) => `  ${line}`));
    } else short.push(String(field));
  }
  return [...(short.length > 0 ? [short.join(" · ")] : []), ...under];
}

/** "Dec 24, 2026, 5:02 PM" for a stored time, in UTC as the forms show it. */
export function timeLines(value: unknown): string[] {
  return typeof value === "number"
    ? [
        new Date(value).toLocaleString("en-US", {
          dateStyle: "medium",
          timeStyle: "short",
          timeZone: "UTC",
        }),
      ]
    : [];
}

/** Never put back: where it lives, and what the engine keeps itself. */
const KEPT = ["slug", "formerSlugs", "schemaVersion"];
const OTHER = "other";

function otherFields(kind: HistoryKind, record: StoredRecord): StoredRecord {
  const known = new Set([...KEPT, ...kind.parts.map(({ key }) => key)]);
  return Object.fromEntries(
    Object.entries(record).filter(([key]) => !known.has(key)),
  );
}

function changesBetween(
  kind: HistoryKind,
  before: State | undefined,
  after: State | undefined,
): HistoryChange[] {
  const changes: HistoryChange[] = [];
  for (const { key, label, lines = valueLines, file } of kind.parts) {
    const [a, b] = [before?.record[key], after?.record[key]];
    if (
      sameValue(a, b) &&
      (!file || before?.files[key] === after?.files[key])
    ) {
      continue;
    }
    changes.push({ key, label, before: lines(a), after: lines(b) });
  }
  const [a, b] = [before, after].map((state) =>
    otherFields(kind, state?.record ?? {}),
  );
  if (!sameValue(a, b)) {
    const lines = (fields: StoredRecord) =>
      Object.entries(fields).map(
        ([key, value]) => `${key}: ${JSON.stringify(value)}`,
      );
    changes.push({
      key: OTHER,
      label: "Other details",
      before: lines(a),
      after: lines(b),
    });
  }
  return changes;
}

const isStoredFile = (name: unknown): name is string =>
  typeof name === "string" &&
  name !== "" &&
  !/^https?:\/\//i.test(name) &&
  !/[\n\0/]/.test(name);

interface Asked {
  kind: HistoryKind;
  slug: string;
  /** A commit, or `<commit>^`. */
  at: string;
}

/** Each asked version, in two gits however many there are. */
async function readStates(
  contentDirectory: string,
  asked: readonly (Asked | undefined)[],
): Promise<(State | undefined)[]> {
  const wanted = asked.filter((one) => one !== undefined);
  const texts = await readObjects(
    contentDirectory,
    wanted.map(({ kind, slug, at }) => `${at}:${recordPath(kind, slug)}`),
  );
  const states = new Map<Asked, State>();
  wanted.forEach((one, index) => {
    const record = parsed(texts[index]);
    if (record) states.set(one, { record, files: {} });
  });
  await findFiles(contentDirectory, states);
  return asked.map((one) => one && states.get(one));
}

async function findFiles(
  contentDirectory: string,
  states: ReadonlyMap<Asked, State>,
): Promise<void> {
  const files: { state: State; key: string; name: string }[] = [];
  for (const [{ kind, slug, at }, state] of states) {
    if (!kind.uploads) continue;
    for (const { key, file } of kind.parts) {
      const name = state.record[key];
      if (!file || !isStoredFile(name)) continue;
      files.push({
        state,
        key,
        name: `${at}:${uploadPath(kind, slug, name)}`,
      });
    }
  }
  const ids = await blobIds(
    contentDirectory,
    files.map(({ name }) => name),
  );
  files.forEach(({ state, key }, index) => {
    state.files[key] = ids[index];
  });
}

/* --- the list ------------------------------------------------------------- */

/** `page/about`: which one thing's saves to list. */
export interface HistoryItem {
  kind: string;
  slug: string;
}

export interface ReadHistoryOptions {
  /** Only this thing's, through its renames. */
  item?: HistoryItem;
  /** Every row, not the first page of them. */
  all?: boolean;
  /** The reader, whose own saves needn't say who made them. */
  me?: string;
}

/**
 * What each save changed, newest first. A save that changed nothing a person
 * would see (a file written again the same) is left out.
 */
export async function readSiteHistory(
  contentDirectory: string,
  kinds: readonly HistoryKind[],
  { item, all = false, me }: ReadHistoryOptions = {},
): Promise<SiteHistory> {
  const saves = await readSaves(contentDirectory, kinds);
  const rows: HistoryRow[] = [];
  const queue: ({ save: Save; one: Touched } | HistoryAddedRow)[] = [];
  for (const save of saves) {
    const touched = item
      ? save.touched.filter(
          ({ kind, today }) => kind.id === item.kind && today === item.slug,
        )
      : save.touched;
    const added = touched.filter(({ act }) => act === "added");
    const grouped = added.length > ADDED_SHOWN;
    for (const one of touched) {
      if (!grouped || one.act !== "added") queue.push({ save, one });
    }
    if (grouped) {
      queue.push({ commit: save.commit, at: save.at, added: added.length });
    }
  }
  /* A page at a time, since a save can turn out to have changed nothing. */
  for (let from = 0; from < queue.length; from += HISTORY_PAGE) {
    const chunk = queue.slice(from, from + HISTORY_PAGE);
    const states = await readStates(
      contentDirectory,
      chunk.flatMap((entry): (Asked | undefined)[] => {
        if ("added" in entry) return [undefined, undefined];
        const { save, one } = entry;
        return [
          one.act === "added"
            ? undefined
            : {
                kind: one.kind,
                slug: one.from ?? one.slug,
                at: `${save.commit}^`,
              },
          one.act === "deleted"
            ? undefined
            : { kind: one.kind, slug: one.slug, at: save.commit },
        ];
      }),
    );
    for (const [index, entry] of chunk.entries()) {
      let row: HistoryRow;
      if ("added" in entry) row = entry;
      else {
        const { save, one } = entry;
        const { kind, slug, act, from } = one;
        const [before, after] = states.slice(index * 2, index * 2 + 2);
        const shown = after ?? before;
        const changes =
          act === "changed" || act === "renamed"
            ? changesBetween(kind, before, after)
            : [];
        if (from !== undefined) {
          changes.push({
            key: "address",
            label: "Address",
            before: [from],
            after: [slug],
          });
        }
        if (act === "changed" && changes.length === 0) continue;
        row = {
          commit: save.commit,
          at: save.at,
          ...(me && save.author !== me ? { by: save.author } : {}),
          kind: kind.id,
          kindLabel: kind.label,
          slug,
          name: (shown && kind.name(shown.record, slug)) || slug,
          act,
          changes,
        };
      }
      if (!all && rows.length === HISTORY_PAGE) return { rows, more: true };
      rows.push(row);
    }
  }
  return { rows, more: false };
}

/** Whether a thing has a version to go back to: its edit page's link. */
export async function hasEarlierVersions(
  contentDirectory: string,
  kinds: readonly HistoryKind[],
  item: HistoryItem,
): Promise<boolean> {
  try {
    const kind = kinds.find(({ id }) => id === item.kind);
    if (!kind) return false;
    return (await readSaves(contentDirectory, [kind])).some(({ touched }) =>
      touched.some(({ act, today }) => act !== "added" && today === item.slug),
    );
  } catch {
    return false;
  }
}

/* --- one version, and putting it back -------------------------------------- */

/** A save and the thing it changed: the version before that save. */
export interface VersionRef extends HistoryItem {
  commit: string;
}

export interface VersionPart extends HistoryChange {
  /** Why this part can't be put back, when it can't. */
  unavailable?: string;
}

export interface SiteVersion extends VersionRef {
  /** When the save that replaced it was made. */
  at: number;
  kindLabel: string;
  /** What it was called then. */
  name: string;
  /** What differs: as it is now, and as it was. */
  parts: VersionPart[];
  /** Not there now, so all of it comes back or none. */
  gone: boolean;
  /** The version the parts were compared with; none when it is gone. */
  base?: string;
}

const NOT_KEPT =
  "This file isn't kept in the history here, so it can't be put back.";
const COMMIT = /^[0-9a-f]{40,64}$/;

/** The record as stored now, its files as last committed. */
async function readNow(
  contentDirectory: string,
  kind: HistoryKind,
  slug: string,
): Promise<State | undefined> {
  const record = kind.read
    ? await kind.read(contentDirectory, slug)
    : parsed(
        await readFile(
          path.join(
            /*turbopackIgnore: true*/ contentDirectory,
            recordPath(kind, slug),
          ),
          "utf8",
        ).catch(() => undefined),
      );
  if (!record) return undefined;
  const state: State = { record, files: {} };
  await findFiles(
    contentDirectory,
    new Map([[{ kind, slug, at: "HEAD" }, state]]),
  );
  return state;
}

/** The version before the named save, which must be one the list shows. */
async function requireVersion(
  contentDirectory: string,
  kinds: readonly HistoryKind[],
  { commit, kind: kindId, slug }: VersionRef,
): Promise<{ kind: HistoryKind; then: State; today: string; at: number }> {
  const save = COMMIT.test(commit)
    ? (await readSaves(contentDirectory, kinds)).find(
        (one) => one.commit === commit,
      )
    : undefined;
  const one = save?.touched.find(
    ({ kind, slug: at }) => kind.id === kindId && at === slug,
  );
  if (!save || !one || one.act === "added") throw new NoSuchVersionError();
  const [then] = await readStates(contentDirectory, [
    { kind: one.kind, slug: one.from ?? one.slug, at: `${commit}^` },
  ]);
  if (!then) throw new NoSuchVersionError();
  return { kind: one.kind, then, today: one.today, at: save.at };
}

/** A thing as it was before a save, against how it is now. */
export async function readSiteVersion(
  contentDirectory: string,
  kinds: readonly HistoryKind[],
  ref: VersionRef,
): Promise<SiteVersion> {
  const { kind, then, today, at } = await requireVersion(
    contentDirectory,
    kinds,
    ref,
  );
  const now = await readNow(contentDirectory, kind, today);
  const parts: VersionPart[] = changesBetween(kind, now, then);
  for (const { key, file } of kind.parts) {
    const part = file && parts.find((one) => one.key === key);
    if (!part || !isStoredFile(then.record[key])) continue;
    if (!(await readBlob(contentDirectory, then.files[key]))) {
      part.unavailable = NOT_KEPT;
    }
  }
  return {
    commit: ref.commit,
    kind: kind.id,
    slug: ref.slug,
    at,
    kindLabel: kind.label,
    name: kind.name(then.record, today) || today,
    parts,
    gone: !now,
    ...(now ? { base: contentVersion(now.record) } : {}),
  };
}

export interface PutBackRequest extends VersionRef {
  /** The parts to put back; all of them for a thing that is gone. */
  parts: readonly string[];
  /** The version the page compared with; none when it was gone. */
  base?: string;
}

/**
 * Put back `parts` of the version before a save, as a new save over `base`.
 * Any other change since then refuses it (`ContentChangedError`, or
 * `ContentGoneError` when the thing was deleted meanwhile).
 */
export async function putBackVersion(
  contentDirectory: string,
  kinds: readonly HistoryKind[],
  { parts: picked, base, ...ref }: PutBackRequest,
  author?: Author,
): Promise<{ kind: string; slug: string }> {
  const { kind, then, today } = await requireVersion(
    contentDirectory,
    kinds,
    ref,
  );
  const wanted = (key: string) => base === undefined || picked.includes(key);
  if (base !== undefined && picked.length === 0) {
    throw new PutBackRefusal("Pick what to put back.");
  }
  /* The files before the lock: the write waits for nothing but itself. */
  const files = new Map<string, Buffer | undefined>();
  for (const { key, file } of kind.parts) {
    if (!file || !wanted(key)) continue;
    const bytes = await readBlob(contentDirectory, then.files[key]);
    if (isStoredFile(then.record[key]) && !bytes) {
      /* A thing that is gone still comes back, without the lost file. */
      if (base !== undefined) throw new PutBackRefusal(NOT_KEPT);
      continue;
    }
    files.set(key, bytes);
  }

  return withWriteLock(
    contentDirectory,
    `put back ${kind.id} ${today}`,
    async () => {
      const current = (await readNow(contentDirectory, kind, today))?.record;
      if (base === undefined && current) {
        throw new ContentChangedError(today, contentVersion(current), current);
      }
      if (base !== undefined && !current) throw new ContentGoneError(today);
      if (current && contentVersion(current) !== base) {
        throw new ContentChangedError(today, contentVersion(current), current);
      }
      /* What was changed by hand since the last save is in no version yet. */
      if (kind.keepNow) {
        await kind.keepNow(contentDirectory, {
          author,
          commitMessage: OUTSIDE_CHANGES,
        });
      } else {
        await commitContentChanges(
          OUTSIDE_CHANGES,
          author,
          itemPaths(kind, today),
          contentDirectory,
        );
      }
      const record: StoredRecord = { ...current };
      const take = (key: string) => {
        if (then.record[key] === undefined) delete record[key];
        else record[key] = then.record[key];
      };
      const others = [current ?? {}, then.record].flatMap((one) =>
        Object.keys(otherFields(kind, one)),
      );
      for (const { key, file } of kind.parts) {
        if (!wanted(key)) continue;
        if (file && !files.has(key)) delete record[key];
        else take(key);
      }
      if (wanted(OTHER)) others.forEach(take);
      if (!current && then.record.schemaVersion !== undefined) {
        record.schemaVersion = then.record.schemaVersion;
      }
      const uploads = Object.fromEntries(
        [...files].map(([key, bytes]): [string, UploadSpec] => {
          const name = then.record[key];
          const stored = current?.[key];
          const existingFile = isStoredFile(stored) ? stored : undefined;
          return [
            key,
            isStoredFile(name) && bytes
              ? { file: new File([new Uint8Array(bytes)], name), existingFile }
              : { clearFile: true, existingFile },
          ];
        }),
      );
      await kind.write({
        contentDirectory,
        slug: today,
        record,
        current,
        base,
        uploads,
        author,
        message: `Put back ${kind.label.toLowerCase()}: ${today} (from before ${ref.commit.slice(0, 7)})`,
      });
      return { kind: kind.id, slug: today };
    },
  );
}
