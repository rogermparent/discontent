/**
 * The editor's copy of each person's saved recipes (`docs/saved-everywhere.md`):
 * a device sends its own when it says something new, the two are made one
 * (`src/saved/savedStore.ts`), and the device hears the result.
 *
 * Kept in this editor's settings (`<settings>/saved/<who>.json`, mode 600),
 * never the content repository: who likes what is no part of the recipes. If it
 * is lost, the next device to visit brings its whole copy back.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { getSettingsDirectory } from "@discontent/cms/settings";
import {
  mergeSaved,
  newSaved,
  readSaved,
  savedRows,
  versionOf,
  writeSaved,
} from "@/saved/savedStore";
import type { SavedAnswer, SavedVisit } from "@/saved/savedSync";
import { z } from "zod";
import { ValidationError } from "../curation/errors";
import { parseInput } from "../curation/schema";
import { withPushLock, writePrivateJson } from "../push/store";

/** Thousands of saved recipes, and every one ever taken out. */
const CONTENT_MAX = 4 * 1024 * 1024;
const RECIPES_MAX = 5_000;

const VisitSchema = z.strictObject({
  owner: z.string().max(100),
  heard: z.string().max(100).optional(),
  content: z.string().max(CONTENT_MAX).optional(),
});

export function parseSavedVisit(raw: unknown): SavedVisit {
  return parseInput(VisitSchema, raw);
}

function savedDirectory(): string {
  return path.join(getSettingsDirectory(), "saved");
}

/** `owner` is `sessionKeyOf`'s: hex, and so a file's name. */
export async function visitSaved(
  owner: string,
  { heard, content }: Omit<SavedVisit, "owner">,
  dir = savedDirectory(),
): Promise<SavedAnswer> {
  if (!/^[0-9a-f]{1,64}$/.test(owner))
    throw new ValidationError("Not a person");
  const theirs = content === undefined ? undefined : readSaved(content);
  if (content !== undefined && !theirs) {
    throw new ValidationError("These saved recipes can't be read.");
  }
  if (theirs && savedRows(theirs).length > RECIPES_MAX) {
    throw new ValidationError("Too many saved recipes.");
  }
  const file = path.join(dir, `${owner}.json`);
  return withPushLock(dir, owner, async () => {
    const store = (await readCopy(file)) ?? newSaved();
    const before = versionOf(store);
    if (theirs) mergeSaved(store, theirs);
    const version = versionOf(store);
    if (version !== before) {
      await writePrivateJson(file, { v: 1, content: writeSaved(store) });
    }
    const has = theirs ? versionOf(theirs) : heard;
    return {
      version,
      ...(has === version ? {} : { content: writeSaved(store) }),
    };
  });
}

async function readCopy(file: string) {
  let text: string;
  try {
    text = await readFile(/*turbopackIgnore: true*/ file, "utf8");
  } catch (error) {
    if ((error as { code?: unknown }).code === "ENOENT") return undefined;
    throw error;
  }
  try {
    return readSaved((JSON.parse(text) as { content?: unknown }).content);
  } catch {
    /* Unreadable: the devices have it. */
    return undefined;
  }
}
