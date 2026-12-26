/**
 * The open bar, as a file in this editor's settings directory
 * (`<settings>/bar/bar.json`, mode 600): the menu guests order from and their
 * orders. Never in the content repository, since it holds guests' names.
 * Closing the bar deletes it.
 *
 * Every change re-reads the file under its lock, so a restart loses nothing
 * and an old and a new editor side by side during an update agree.
 */
import { existsSync } from "node:fs";
import { readFile, rm } from "node:fs/promises";
import path from "node:path";
import { getSettingsDirectory } from "@discontent/cms/settings";
import type { Theme } from "@discontent/component-library/theming";
import type { GuestDrink } from "recipe-website-common/controller/data/readDrinkMenu";
import type { BarOrder } from "recipe-website-common/util/bar";
import { withPushLock, writePrivateJson } from "../push/store";

export interface BarDrink extends GuestDrink {
  slug: string;
}

export interface BarFile {
  v: 1;
  /** In the code's address: only who was shown the code can order. */
  key: string;
  host: string;
  port: number;
  closesAt: number;
  title: string;
  also: string;
  drinks: BarDrink[];
  theme?: Theme;
  orders: BarOrder[];
}

export const barDirectory = () => path.join(getSettingsDirectory(), "bar");
const barPath = () => path.join(barDirectory(), "bar.json");

/** The open bar; undefined when there is none, or its night is over. */
export async function readBar(now = Date.now()): Promise<BarFile | undefined> {
  try {
    const bar = JSON.parse(
      await readFile(/*turbopackIgnore: true*/ barPath(), "utf8"),
    ) as BarFile;
    return bar.v === 1 && bar.closesAt > now ? bar : undefined;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    if (error instanceof SyntaxError) return undefined;
    throw error;
  }
}

export const withBarLock = <T>(fn: () => Promise<T>) =>
  withPushLock(barDirectory(), "bar", fn);

/** Inside `withBarLock`. */
export const writeBar = (bar: BarFile) => writePrivateJson(barPath(), bar);

/** Inside `withBarLock`. */
export const deleteBar = () =>
  rm(/*turbopackIgnore: true*/ barPath(), { force: true });

/** After its time: the file, and the names in it, go. */
export async function deleteFinishedBar(): Promise<void> {
  if (!existsSync(/*turbopackIgnore: true*/ barPath())) return;
  await withBarLock(async () => {
    if (!(await readBar())) await deleteBar();
  });
}

/** Changes the open bar; `change` answers undefined to leave it as it is. */
export async function changeBar(
  change: (bar: BarFile) => BarFile | undefined,
): Promise<BarFile | undefined> {
  return withBarLock(async () => {
    const bar = await readBar();
    if (!bar) return undefined;
    const next = change(bar);
    if (next) await writeBar(next);
    return next ?? bar;
  });
}
