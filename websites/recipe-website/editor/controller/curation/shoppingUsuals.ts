/**
 * The shopping list's usuals (`docs/shopping-usuals.md`): one committed file,
 * `<content>/shopping/usuals.json`, for every list. Beside it, what was typed
 * and bought lately, which is not kept anywhere: the list's own history in git
 * has it, from before there were usuals too.
 *
 * No content type and no index, as the rest of `shopping/`.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { writeFileAtomic } from "@discontent/cms/fs/atomicWrite";
import { contentGit } from "@discontent/cms/git/client";
import {
  assertNoMergeInProgress,
  commitContentChanges,
} from "@discontent/cms/git/commit";
import { withWriteLock } from "@discontent/cms/git/writeLock";
import { inventoryKey } from "recipe-website-common/util/inventoryText";
import { shoppingNameOf } from "recipe-website-common/util/shoppingView";
import {
  BOUGHT_LATELY_MS,
  MAX_USUALS,
  MAX_USUAL_LENGTH,
  USUAL_WEEKS,
  distinctUsuals,
  parseUsuals,
  usualKey,
  type ShoppingUsuals,
  type UsualLine,
} from "recipe-website-common/util/shoppingUsuals";
import type { CurationContext } from "./context";
import { ValidationError } from "./errors";
import { INVENTORY_FILE } from "./inventory";
import { parseInput } from "./schema";

export const SHOPPING_USUALS_FILE = path.join("shopping", "usuals.json");

const Lines = z
  .array(
    z
      .string()
      .transform((line) => line.replace(/\s+/g, " ").trim())
      .pipe(z.string().min(1).max(MAX_USUAL_LENGTH)),
  )
  .max(MAX_USUALS);

/** `remove` and `decline` go by what a line names: "milk" takes "1 gallon milk". */
const UsualsPatchSchema = z.strictObject({
  add: Lines.optional(),
  remove: Lines.optional(),
  decline: Lines.optional(),
});

/** The usuals; none when the file has never been written. */
export async function readShoppingUsuals(
  ctx: CurationContext,
): Promise<ShoppingUsuals> {
  let text: string;
  try {
    text = await readFile(
      path.join(ctx.contentDirectory, SHOPPING_USUALS_FILE),
      "utf8",
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return { items: [], declined: [] };
  }
  return parseUsuals(JSON.parse(text));
}

/** "+milk −eggs", shortened to fit a commit subject. */
function describe(parts: string[]): string {
  const text = parts.join(" ");
  return text.length > 56 ? `${text.slice(0, 55)}…` : text;
}

/** Add, remove or turn down usuals: one commit, or none when nothing moved. */
export async function changeShoppingUsuals(
  ctx: CurationContext,
  raw: unknown,
): Promise<ShoppingUsuals> {
  const input = parseInput(UsualsPatchSchema, raw);
  return withWriteLock(ctx.contentDirectory, "shopping: usuals", async () => {
    await assertNoMergeInProgress(ctx.contentDirectory);
    const before = await readShoppingUsuals(ctx);
    const without = (lines: string[], gone: string[] = []) => {
      const keys = new Set(gone.map(usualKey));
      return lines.filter((line) => !keys.has(usualKey(line)));
    };
    const { add = [], remove, decline = [] } = input;
    /* "1 gallon milk" added over "milk" is the usual's new line. */
    const newer = new Map(add.map((line) => [usualKey(line), line]));
    const items = distinctUsuals([
      ...without(without(before.items, remove), decline).map(
        (line) => newer.get(usualKey(line)) ?? line,
      ),
      ...newer.values(),
    ]);
    /* Added after all, it may be a usual again. */
    const declined = without(
      distinctUsuals([...before.declined, ...decline]),
      items,
    );
    if (items.length > MAX_USUALS) {
      throw new ValidationError(`At most ${MAX_USUALS} usuals.`);
    }
    const after = { items, declined };
    if (JSON.stringify(after) === JSON.stringify(before)) return before;
    const label = (text: string) => shoppingNameOf(text).label;
    const message = describe([
      ...items
        .filter((line) => !before.items.includes(line))
        .map((line) => `+${label(line)}`),
      ...without(before.items, items).map((line) => `−${label(line)}`),
      ...without(declined, [...before.declined, ...before.items]).map(
        (line) => `not ${label(line)}`,
      ),
    ]);
    await writeFileAtomic(
      path.join(ctx.contentDirectory, SHOPPING_USUALS_FILE),
      `${JSON.stringify(after, null, 2)}\n`,
    );
    await commitContentChanges(
      `Update shopping usuals: ${message}`,
      ctx.author,
      [SHOPPING_USUALS_FILE],
      ctx.contentDirectory,
    );
    return after;
  });
}

// --- what was typed and bought lately ----------------------------------------------

/** One file's change in a commit: its lines added and taken away. */
interface FilePatch {
  at: number;
  plus: string[];
  minus: string[];
}

/** The patches of `git log -p` over some paths, newest first. */
async function patches(
  ctx: CurationContext,
  since: number,
  args: string[],
  paths: string[],
): Promise<FilePatch[]> {
  const out = await contentGit({ baseDir: ctx.contentDirectory }).raw([
    "log",
    `--since=${new Date(since).toISOString()}`,
    "--no-renames",
    "--unified=0",
    "--no-color",
    "--no-ext-diff",
    "--patch",
    "--format=%x00%ct",
    ...args,
    "--",
    ...paths,
  ]);
  return out.split("\0").flatMap((commit) => {
    const at = Number.parseInt(commit, 10) * 1000;
    return commit
      .split(/^diff --git .*$/m)
      .slice(1)
      .map((file): FilePatch => {
        const start = file.indexOf("\n@@");
        const lines = start < 0 ? [] : file.slice(start).split("\n");
        const side = (sign: string) =>
          lines
            .filter((line) => line.startsWith(sign))
            .map((line) => line.slice(1));
        return { at, plus: side("+"), minus: side("-") };
      });
  });
}

/** A whole item file's `text`, or none. */
function itemText(lines: string[]): string[] {
  try {
    const { text } = JSON.parse(lines.join("\n")) as { text?: unknown };
    return typeof text === "string" ? [text] : [];
  } catch {
    return [];
  }
}

/** The names on an on-hand file's changed lines (`    "eggs",`). */
function shelfNames(lines: string[]): string[] {
  return lines.flatMap((line) => {
    const name = /^\s*("(?:[^"\\]|\\.)*"),?\s*$/.exec(line)?.[1];
    return name ? [JSON.parse(name) as string] : [];
  });
}

export interface UsualsHistory {
  /** Lines typed onto any list in the last six weeks. */
  typed: UsualLine[];
  /** Lines cleared while ticked, or put on the shelf, in the last seven days. */
  bought: UsualLine[];
}

/**
 * Read from the content repository's history. Not a repository, or git
 * failing: nothing is known, and nothing is offered.
 */
export async function readUsualsHistory(
  ctx: CurationContext,
  now = Date.now(),
): Promise<UsualsHistory> {
  const lists = ["shopping/items", "shopping/lists"];
  const week = now - BOUGHT_LATELY_MS;
  try {
    const [typed, cleared, shelved] = await Promise.all([
      patches(
        ctx,
        now - USUAL_WEEKS * BOUGHT_LATELY_MS,
        ["--diff-filter=A", '-G"manual": true'],
        lists,
      ),
      patches(ctx, week, ["--diff-filter=D", '-G"checked": true'], lists),
      patches(ctx, week, [], [INVENTORY_FILE.split(path.sep).join("/")]),
    ]);
    return {
      typed: typed.flatMap(({ at, plus }) =>
        itemText(plus).map((text) => ({ text, at })),
      ),
      bought: [
        ...cleared.flatMap(({ at, minus }) =>
          itemText(minus).map((text) => ({ text, at })),
        ),
        ...shelved.flatMap(({ at, plus, minus }) => {
          /* A line that only gained its comma was there already. */
          const before = new Set(shelfNames(minus).map(inventoryKey));
          return shelfNames(plus)
            .filter((name) => !before.has(inventoryKey(name)))
            .map((text) => ({ text, at }));
        }),
      ],
    };
  } catch {
    return { typed: [], bought: [] };
  }
}
