/**
 * What the command line and the MCP server can do with the portfolio.
 *
 * Projects and pages go through the shared `collection`; the menu and the
 * site's details are single files with no list of their own. Nothing here
 * deletes, builds or publishes: those stay buttons in the editor, so what a
 * tool writes is seen there before anybody else can see it.
 */
import path from "node:path";
import { contentVersion } from "@discontent/cms/content/contentVersion";
import { ContentChangedError } from "@discontent/cms/content/errors";
import { writeJsonAtomic } from "@discontent/cms/fs/atomicWrite";
import {
  assertNoMergeInProgress,
  commitContentChanges,
} from "@discontent/cms/git/commit";
import { withWriteLock } from "@discontent/cms/git/writeLock";
import { readSettingsChecked, updateSettings } from "@discontent/cms/settings";
import {
  assertCanCommit,
  collection,
  merge,
  type Readable,
} from "@discontent/content-tools/collection";
import { ToolError } from "@discontent/content-tools/errors";
import {
  appVariable,
  fromCaller,
  given,
  resolveTarget,
  type ContentTarget,
  type TargetOverrides,
} from "@discontent/content-tools/target";
import {
  getMenuDirectory,
  getMenuFilePath,
} from "@discontent/menus-collection/controller/filesystemDirectories";
import type { Menu } from "@discontent/menus-collection/controller/types";
import { pageContentConfig } from "@discontent/pages-collection/controller/pageContentConfig";
import type {
  Page,
  PageEntryValue,
} from "@discontent/pages-collection/controller/types";
import { projectContentConfig } from "@discontent/projects-collection/controller/projectContentConfig";
import type {
  Project,
  ProjectEntryValue,
} from "@discontent/projects-collection/controller/types";
import { readJson } from "fs-extra";
import type { Settings } from "../../src/settings";
import { readPicture } from "./picture";
import {
  MenuItemsSchema,
  PAGE_FIELDS,
  PageInputSchema,
  PagePatchSchema,
  PROJECT_FIELDS,
  ProjectInputSchema,
  ProjectPatchSchema,
  SITE_FIELDS,
  SitePatchSchema,
} from "./schema";

/* --- Which folders ------------------------------------------------------- */

export interface PortfolioTarget extends ContentTarget {
  /** Where the site's title, layout and links are; absent when unsaid. */
  settingsDirectory?: string;
}

/** `websites/portfolio/editor`. */
const APP_DIRECTORY = path.resolve(__dirname, "../..");

/**
 * The site's details live outside the content folder. A content folder named
 * by hand is some other copy of the site, so its details are not the app's
 * own either: they have to be named too, or the site tools refuse.
 */
export function portfolioTarget(
  overrides: TargetOverrides = {},
  env: Record<string, string | undefined> = process.env,
  appDirectory = APP_DIRECTORY,
): PortfolioTarget {
  const { named, ...target } = resolveTarget(overrides, {
    appDirectory,
    prefix: "PORTFOLIO",
    env,
  });
  const settings = given(env.PORTFOLIO_SETTINGS_DIRECTORY);
  return {
    ...target,
    settingsDirectory: settings
      ? fromCaller(settings, env)
      : named
        ? undefined
        : path.resolve(
            appDirectory,
            appVariable(appDirectory, "SETTINGS_DIRECTORY") ?? "settings",
          ),
  };
}

/* --- Projects and pages -------------------------------------------------- */

const projects = collection<Project, ProjectEntryValue>({
  config: projectContentConfig,
  noun: "project",
  fields: PROJECT_FIELDS,
  pathOf: (slug) => `/project/${slug}`,
});

const pages = collection<Page, PageEntryValue>({
  config: pageContentConfig,
  noun: "page",
  fields: PAGE_FIELDS,
  pathOf: (slug) => `/${slug}`,
});

const asDay = (date: number) => new Date(date).toISOString().slice(0, 10);
const dated = <T extends { date: number }>({ date, ...rest }: T) => ({
  ...rest,
  date: asDay(date),
});

/** The day as the engine stores it, when there is one. */
const stored = <T extends { date?: string }>({ date, ...rest }: T) => ({
  ...rest,
  ...(date === undefined ? {} : { date: Date.parse(date) }),
});

interface Paging {
  limit?: number;
  offset?: number;
}
interface UpdateOptions {
  newSlug?: string;
  expectVersion?: string;
}

const listed = <T extends { date: number }>(result: {
  items: T[];
  total: number;
  more: boolean;
  note?: string;
}) => {
  const { items, ...rest } = result;
  return { items: items.map(dated), ...rest };
};
const shown = <T>(result: Readable<T>) => dated(result);

export const listProjects = async (target: ContentTarget, page?: Paging) =>
  listed(await projects.list(target, page));
export const getProject = async (target: ContentTarget, slug: string) =>
  shown(await projects.get(target, slug));

export async function createProject(
  target: ContentTarget,
  input: unknown,
  options: { slug?: string } = {},
) {
  const fields = stored(ProjectInputSchema.parse(input));
  const data = { content: "", date: Date.now(), ...fields };
  return dated(await projects.create(target, data, options));
}

export async function updateProject(
  target: ContentTarget,
  slug: string,
  changes: unknown,
  options: UpdateOptions = {},
) {
  const patch = stored(ProjectPatchSchema.parse(changes));
  return dated(await projects.update(target, slug, patch, options));
}

/** Put a picture on a project, or take it off with no `file`. */
export async function setProjectImage(
  target: ContentTarget,
  slug: string,
  file: string | null,
  options: { expectVersion?: string } = {},
) {
  const picture = file === null ? undefined : await readPicture(file);
  return dated(
    await projects.update(
      target,
      slug,
      { image: picture?.name ?? null },
      {
        ...options,
        uploads: ({ image }) => ({
          image: { file: picture, clearFile: !picture, existingFile: image },
        }),
      },
    ),
  );
}

export const listPages = async (target: ContentTarget, page?: Paging) =>
  listed(await pages.list(target, page));
export const getPage = async (target: ContentTarget, slug: string) =>
  shown(await pages.get(target, slug));

export async function createPage(
  target: ContentTarget,
  input: unknown,
  options: { slug?: string } = {},
) {
  const fields = stored(PageInputSchema.parse(input));
  const data = { date: Date.now(), ...fields };
  return dated(await pages.create(target, data, options));
}

export async function updatePage(
  target: ContentTarget,
  slug: string,
  changes: unknown,
  options: UpdateOptions = {},
) {
  const patch = stored(PagePatchSchema.parse(changes));
  return dated(await pages.update(target, slug, patch, options));
}

export async function reindex(target: ContentTarget) {
  return {
    projects: (await projects.reindex(target)).total,
    pages: (await pages.reindex(target)).total,
  };
}

/* --- The menu ------------------------------------------------------------ */

/* The masthead's. The editor also has a "footer" menu, which no page draws. */
const MENU = "header";

async function readMenu({ contentDirectory }: ContentTarget): Promise<Menu> {
  return readJson(
    getMenuFilePath(getMenuDirectory(MENU, contentDirectory)),
  ).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return {};
    throw error;
  });
}

export async function getMenu(target: ContentTarget) {
  const menu = await readMenu(target);
  return { items: menu.items ?? [], version: contentVersion(menu) };
}

export async function setMenu(
  target: ContentTarget,
  input: unknown,
  { expectVersion }: { expectVersion?: string } = {},
) {
  const items = MenuItemsSchema.parse(input);
  const { contentDirectory, author } = target;
  await assertCanCommit(contentDirectory);
  return withWriteLock(contentDirectory, `update menu/${MENU}`, async () => {
    await assertNoMergeInProgress(contentDirectory);
    const menu = await readMenu(target);
    const version = contentVersion(menu);
    if (expectVersion !== undefined && expectVersion !== version) {
      throw new ContentChangedError(MENU, version, menu);
    }
    const next: Menu = { ...menu, items };
    const file = getMenuFilePath(getMenuDirectory(MENU, contentDirectory));
    await writeJsonAtomic(file, next, { spaces: 2 });
    await commitContentChanges(
      `Update menu: ${MENU}`,
      author,
      [path.relative(contentDirectory, file)],
      contentDirectory,
    );
    return { items, version: contentVersion(next) };
  });
}

/* --- The site's details -------------------------------------------------- */

/** Only these: the settings file also holds the theme and its presets. */
const siteDetails = (settings: Partial<Settings>) =>
  Object.fromEntries(
    SITE_FIELDS.filter((field) => settings[field] !== undefined).map(
      (field) => [field, settings[field]],
    ),
  );

/** The engine's settings store finds its folder in the environment. */
function pointAtSettings({ settingsDirectory }: PortfolioTarget) {
  if (!settingsDirectory) {
    throw new ToolError(
      "usage",
      "The site's details aren't in the content folder. Name their folder with PORTFOLIO_SETTINGS_DIRECTORY.",
    );
  }
  process.env.SETTINGS_DIRECTORY = settingsDirectory;
}

export async function getSite(target: PortfolioTarget) {
  pointAtSettings(target);
  /* Strict where the page is forgiving: "no settings" would be a wrong answer
   * about a file that can't be read. */
  return siteDetails(await readSettingsChecked<Settings>());
}

export async function setSite(target: PortfolioTarget, changes: unknown) {
  const patch = SitePatchSchema.parse(changes);
  if (Object.keys(patch).length === 0) {
    throw new ToolError("validation", "There is nothing to change.");
  }
  pointAtSettings(target);
  return siteDetails(
    await updateSettings<Settings>((current) => merge(current, patch)),
  );
}
