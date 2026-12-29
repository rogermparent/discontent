/**
 * What the portfolio's history is made of: its works, pages, menus and site
 * details, each with the names a person knows its parts by.
 */
import { derivedContentPaths } from "@discontent/cms/content/derivedPaths";
import { revalidateDerivedState } from "@discontent/cms/content/next/revalidateDerived";
import { createHistoryActions } from "@discontent/cms/git/historyActions";
import {
  contentKind,
  timeLines,
  type HistoryKind,
} from "@discontent/cms/git/siteHistory";
import { writeMenu } from "@discontent/menus-collection/controller/write";
import { pageContentConfig } from "@discontent/pages-collection/controller/pageContentConfig";
import { projectContentConfig } from "@discontent/projects-collection/controller/projectContentConfig";
import { revalidatePath } from "next/cache";
import {
  copySettings,
  readSettingsFresh,
  SETTINGS_COPY,
  writeSettings,
  type Settings,
} from "@/settings";
import { authenticateUser } from "./actions/shared";
import { portfolioContentTypes } from "./contentTypes";

const nameOf = (record: { name?: unknown }) =>
  typeof record.name === "string" ? record.name : "";

const MENUS: Partial<Record<string, string>> = {
  header: "Header menu",
  footer: "Footer menu",
};

export const portfolioHistoryKinds: readonly HistoryKind[] = [
  contentKind(projectContentConfig, {
    id: "project",
    label: "Project",
    name: nameOf,
    parts: [
      { key: "name", label: "Name" },
      { key: "summary", label: "Summary" },
      { key: "content", label: "Content" },
      { key: "image", label: "Image", file: true },
      { key: "date", label: "Date", lines: timeLines },
      { key: "role", label: "Role" },
      { key: "client", label: "Client" },
      { key: "status", label: "Status" },
      { key: "featured", label: "Featured" },
      { key: "tags", label: "Tags" },
      { key: "links", label: "Links" },
      { key: "draft", label: "Draft" },
    ],
  }),
  contentKind(pageContentConfig, {
    id: "page",
    label: "Page",
    name: nameOf,
    parts: [
      { key: "name", label: "Name" },
      { key: "content", label: "Content" },
      { key: "date", label: "Date", lines: timeLines },
      { key: "draft", label: "Draft" },
    ],
  }),
  {
    id: "menu",
    label: "Menu",
    directory: "menus",
    filename: "menu.json",
    name: (_record, slug) => MENUS[slug] ?? slug,
    parts: [{ key: "items", label: "Items" }],
    write: ({ contentDirectory, slug, record, base, author, message }) =>
      writeMenu(slug, record, {
        contentDirectory,
        author,
        commitMessage: message,
        expectVersion: base,
      }),
  },
  {
    id: "site",
    label: "Setup",
    ...SETTINGS_COPY,
    only: "details",
    name: () => "Site details",
    parts: [
      { key: "title", label: "Title" },
      { key: "description", label: "Description" },
      { key: "statement", label: "Statement" },
      { key: "intro", label: "Introduction" },
      { key: "contactLinks", label: "Contact links" },
      { key: "siteAddress", label: "Site address" },
      { key: "posture", label: "Layout" },
      { key: "theme", label: "Colors and type" },
      { key: "presets", label: "Saved themes" },
    ],
    read: async () => ({ ...(await readSettingsFresh()) }),
    /* The settings file itself may have been edited, not its copy. */
    keepNow: async (contentDirectory, commit) =>
      copySettings(await readSettingsFresh(), { ...commit, contentDirectory }),
    write: ({ record, author, message }) =>
      writeSettings(record as Settings, { author, commitMessage: message }),
  },
];

export const portfolioHistory = createHistoryActions({
  kinds: portfolioHistoryKinds,
  authenticate: async () => {
    const email = await authenticateUser();
    return email ? { email } : null;
  },
  revalidate: () => {
    revalidateDerivedState(portfolioContentTypes);
    revalidatePath("/", "layout");
  },
  ignore: derivedContentPaths(portfolioContentTypes),
  committer: "Portfolio editor",
  onStart: async () => copySettings(await readSettingsFresh()),
});
