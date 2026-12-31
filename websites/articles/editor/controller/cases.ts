/**
 * The cases behind the articles, published or not: a JSON file each, in
 * `<private folder>/cases`. They are no content type of the site's, so no
 * list, index, export or backup of the articles has them. When the private
 * folder is a git repository of its own, each save is a commit there.
 */
import { readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { contentVersion } from "@discontent/cms/content/contentVersion";
import { writeJsonAtomic } from "@discontent/cms/fs/atomicWrite";
import { resolveWithin } from "@discontent/cms/fs/resolveWithin";
import {
  commitContentChanges,
  type CommitAuthor,
} from "@discontent/cms/git/commit";
import { proposeSlug } from "@discontent/cms/util/proposeSlug";
import { z } from "zod";
import { privateFolder } from "./privateFolder";

const text = z
  .string()
  .default("")
  .transform((value) => value.replaceAll("\r\n", "\n").trim());

/* Opened with a tap, so never `javascript:` and the like. */
const link = text.refine(
  (value) => value === "" || /^https?:\/\/[^\s]+$/i.test(value),
  "A link starts with https:// or http://.",
);

export const sourceSchema = z.object({
  title: text,
  url: link,
  /** A saved copy of it, for when the page is gone. */
  archive: link,
});

export const caseSchema = z.object({
  title: text.refine((value) => value !== "", "Give the case a title."),
  subject: text,
  /** Ids from the settings; a case can rest on several kinds. */
  evidence: z.array(z.string()).default([]),
  /** An id from the settings, or nothing yet. */
  status: text,
  /** What would back it up. */
  corroborate: text,
  /** Where someone already looked. */
  looked: text,
  sources: z
    .array(sourceSchema)
    .default([])
    .transform((sources) =>
      sources.filter(({ title, url, archive }) => title || url || archive),
    ),
  notes: text,
  /** The address of the article that uses it. */
  article: text,
});

export type CaseFields = z.output<typeof caseSchema>;
export type Source = z.output<typeof sourceSchema>;

export interface Case extends CaseFields {
  /** Its file's name, given once from its title. */
  id: string;
  /** When it was last saved, epoch ms. */
  changed: number;
}

export class CaseChangedError extends Error {
  constructor() {
    super(
      "This case changed since you opened it. Save again to keep what you typed instead.",
    );
  }
}

const casesFolder = () => join(privateFolder(), "cases");
const caseFile = (id: string) =>
  resolveWithin(casesFolder(), `${id}.json`, "case");

export async function readCase(id: string): Promise<Case | null> {
  let raw: string;
  try {
    raw = await readFile(caseFile(id), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  const record = JSON.parse(raw);
  return {
    ...caseSchema.parse(record),
    id,
    changed: Number(record.changed) || 0,
  };
}

/** Every case. One that can't be read is named, never left out in silence. */
export async function readCases(): Promise<{
  cases: Case[];
  unreadable: string[];
}> {
  const names = await readdir(casesFolder()).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return [];
      throw error;
    },
  );
  const unreadable: string[] = [];
  const read = await Promise.all(
    names
      .filter((name) => name.endsWith(".json") && !name.startsWith("."))
      .map((name) =>
        readCase(name.slice(0, -".json".length)).catch(() => {
          unreadable.push(name);
          return null;
        }),
      ),
  );
  return { cases: read.filter((found) => found !== null), unreadable };
}

export const caseVersion = (stored: Case) => contentVersion(stored);

async function commit(message: string, ids: string[], author?: CommitAuthor) {
  await commitContentChanges(
    message,
    author,
    ids.map((id) => `cases/${id}.json`),
    privateFolder(),
  );
}

const write = (id: string, fields: CaseFields) =>
  writeJsonAtomic(
    caseFile(id),
    { ...fields, changed: Date.now() },
    { spaces: 2 },
  );

/** The id a title gives, before one that is taken gets a number. */
export const caseIdFor = (title: string) => proposeSlug(title) || "case";

/** Save new cases, all in one commit; the ids they got. */
export async function addCases(
  added: CaseFields[],
  author?: CommitAuthor,
): Promise<string[]> {
  const taken = new Set((await readdir(casesFolder()).catch(() => [])) ?? []);
  const ids: string[] = [];
  for (const fields of added) {
    const base = caseIdFor(fields.title);
    let id = base;
    for (let n = 2; taken.has(`${id}.json`); n++) id = `${base}-${n}`;
    taken.add(`${id}.json`);
    await write(id, fields);
    ids.push(id);
  }
  if (ids.length > 0) {
    await commit(
      ids.length === 1 ? `Add case: ${ids[0]}` : `Add ${ids.length} cases`,
      ids,
      author,
    );
  }
  return ids;
}

/** Save over a case, unless it is another than the one that was opened. */
export async function changeCase(
  id: string,
  fields: CaseFields,
  openedVersion: string,
  author?: CommitAuthor,
): Promise<void> {
  const stored = await readCase(id);
  if (!stored || caseVersion(stored) !== openedVersion) {
    throw new CaseChangedError();
  }
  await write(id, fields);
  await commit(`Change case: ${id}`, [id], author);
}

export async function removeCase(
  id: string,
  author?: CommitAuthor,
): Promise<void> {
  await rm(caseFile(id), { force: true });
  await commit(`Delete case: ${id}`, [id], author);
}

/** An article that moved takes its cases with it. */
export async function moveCasesTo(
  from: string,
  to: string,
  author?: CommitAuthor,
): Promise<void> {
  const { cases } = await readCases();
  const moved = cases.filter(({ article }) => article === from);
  for (const { id, ...fields } of moved) {
    await write(id, { ...fields, article: to });
  }
  if (moved.length > 0) {
    await commit(
      `Follow the article at ${to}`,
      moved.map(({ id }) => id),
      author,
    );
  }
}
