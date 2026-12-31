import { spawnSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import { getSettingsDirectory } from "@discontent/cms/settings";

/** Where a path really is, through links, whether or not it exists yet. */
function realPath(path: string): string {
  if (existsSync(path)) return realpathSync(path);
  const parent = dirname(path);
  return parent === path ? path : join(realPath(parent), basename(path));
}

export function isWithin(folder: string, path: string): boolean {
  const from = relative(realPath(folder), realPath(path));
  return from === "" || !(from === ".." || from.startsWith(`..${sep}`));
}

/**
 * The git repository around a folder that would take it in: not one of the
 * folder's own, nor one that ignores it.
 */
function takenInBy(folder: string): string | undefined {
  const real = realPath(folder);
  let around = dirname(real);
  while (!existsSync(join(around, ".git"))) {
    if (dirname(around) === around) return undefined;
    around = dirname(around);
  }
  const asked = spawnSync("git", ["check-ignore", "-q", real], { cwd: around });
  /* Without git on this computer nothing here pushes. */
  return asked.status === 0 || asked.error ? undefined : around;
}

const safe = new Set<string>();

/**
 * The private folder: the cases, the site's settings, and who may sign in
 * (`SETTINGS_DIRECTORY`). Never inside the articles' folder, which may be a
 * repository that is pushed somewhere, nor in the public site's, nor in any
 * other repository that would take it in. Put there, every read and write of
 * it is refused, rather than let it go out with the rest.
 */
export function privateFolder(): string {
  const folder = resolve(/*turbopackIgnore: true*/ getSettingsDirectory());
  const content = resolve(/*turbopackIgnore: true*/ getContentDirectory());
  const asked = `${folder}\n${content}`;
  if (safe.has(asked)) return folder;
  const place = isWithin(content, folder)
    ? "the articles' folder (CONTENT_DIRECTORY)"
    : isWithin(exportFolder(), folder)
      ? "the public site's folder"
      : takenInBy(folder);
  if (place) {
    throw new Error(
      `The private folder (SETTINGS_DIRECTORY, ${folder}) is inside ${place}, and could be published with it. Move it out.`,
    );
  }
  safe.add(asked);
  return folder;
}

/** The export app, beside this one: both run from their own folder. */
export const exportFolder = () =>
  resolve(
    /*turbopackIgnore: true*/ process.env.EXPORT_DIRECTORY || "../export",
  );
