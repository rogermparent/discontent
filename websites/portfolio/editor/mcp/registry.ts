/**
 * The portfolio's tools, for the MCP server and the command line alike.
 *
 * There is no tool that deletes, builds or publishes; `portfolio.ts` says
 * why.
 */
import { SlugSchema } from "@discontent/content-tools/fields";
import {
  ADD,
  CHANGE,
  createServer,
  READ,
  tool,
  type Tool,
} from "@discontent/content-tools/mcp";
import { z } from "zod";
import {
  createPage,
  createProject,
  getMenu,
  getPage,
  getProject,
  getSite,
  listPages,
  listProjects,
  reindex,
  setMenu,
  setProjectImage,
  setSite,
  updatePage,
  updateProject,
  type PortfolioTarget,
} from "../controller/curation/portfolio";
import {
  MenuItemsSchema,
  PageInputSchema,
  PagePatchSchema,
  ProjectInputSchema,
  ProjectPatchSchema,
  SitePatchSchema,
} from "../controller/curation/schema";
import packageJson from "../package.json";

/** Kept by hand, so a tool that appears or goes shows up in a test. */
export const TOOL_NAMES = [
  "project_list",
  "project_get",
  "project_create",
  "project_update",
  "project_set_image",
  "page_list",
  "page_get",
  "page_create",
  "page_update",
  "menu_get",
  "menu_set",
  "site_get",
  "site_set",
  "reindex",
] as const;

export const INSTRUCTIONS = `This is one person's portfolio, in the editor on their own machine. What you write shows in the editor at once. Nobody else sees it until they press Build and publish the result themselves, but write as if everything here will be public.

Everything on it is a claim its owner makes. Don't add a client, a date, a number, a role or a link they haven't given you; ask instead.

Read a project or page before you change it, and pass its version back as expectVersion so an edit made in the editor since isn't written over. A list replaces the whole list.

There is no delete, build or publish here: those are done in the editor.`;

const paging = z.strictObject({
  limit: z.number().int().min(1).max(500).optional(),
  offset: z.number().int().min(0).optional(),
});
const bySlug = z.strictObject({ slug: SlugSchema });
const newSlug = SlugSchema.optional().describe(
  "Its address. Left out, it is made from the name.",
);
const expectVersion = z.string().max(100).optional();
const move =
  "The slug stays when the name changes; newSlug moves it, and the old address stops working.";

/** `at` is asked only when a tool runs, so listing them needs no folder. */
export const portfolioTools = (at: () => PortfolioTarget): Tool[] => [
  tool({
    name: "project_list",
    title: "List projects",
    description: "Every project, newest first, without its case study.",
    inputSchema: paging,
    annotations: READ,
    run: async (page) => listProjects(at(), page),
  }),
  tool({
    name: "project_get",
    title: "Read a project",
    description:
      "One project whole, with the version to send back to project_update.",
    inputSchema: bySlug,
    annotations: READ,
    run: async ({ slug }) => getProject(at(), slug),
  }),
  tool({
    name: "project_create",
    title: "Add a project",
    description:
      "A new project. content is its case study in Markdown. Add its picture afterwards with project_set_image.",
    inputSchema: z.strictObject({ project: ProjectInputSchema, slug: newSlug }),
    annotations: ADD,
    run: async ({ project, slug }) => createProject(at(), project, { slug }),
  }),
  tool({
    name: "project_update",
    title: "Change a project",
    description: `Change the fields in patch and keep the rest, the picture included. null clears a field. ${move}`,
    inputSchema: z.strictObject({
      slug: SlugSchema,
      patch: ProjectPatchSchema,
      expectVersion,
      newSlug: SlugSchema.optional(),
    }),
    annotations: CHANGE,
    run: async ({ slug, patch, ...options }) =>
      updateProject(at(), slug, patch, options),
  }),
  tool({
    name: "project_set_image",
    title: "Set a project's picture",
    description:
      "Put a picture from this machine on a project, in place of the one it has: a JPEG, PNG, WebP, AVIF or GIF up to 15 MB. The place and camera details in the file are left out. null takes the picture off.",
    inputSchema: z.strictObject({
      slug: SlugSchema,
      file: z.string().min(1).max(4096).nullable().describe("A path."),
      expectVersion,
    }),
    annotations: CHANGE,
    run: async ({ slug, file, ...options }) =>
      setProjectImage(at(), slug, file, options),
  }),
  tool({
    name: "page_list",
    title: "List pages",
    description: "The standing pages, such as About.",
    inputSchema: paging,
    annotations: READ,
    run: async (page) => listPages(at(), page),
  }),
  tool({
    name: "page_get",
    title: "Read a page",
    description: "One page whole, with the version to send to page_update.",
    inputSchema: bySlug,
    annotations: READ,
    run: async ({ slug }) => getPage(at(), slug),
  }),
  tool({
    name: "page_create",
    title: "Add a page",
    description:
      "A new page in Markdown. The masthead always links /about; add any other page to the menu yourself.",
    inputSchema: z.strictObject({ page: PageInputSchema, slug: newSlug }),
    annotations: ADD,
    run: async ({ page, slug }) => createPage(at(), page, { slug }),
  }),
  tool({
    name: "page_update",
    title: "Change a page",
    description: `Change the fields in patch and keep the rest. ${move}`,
    inputSchema: z.strictObject({
      slug: SlugSchema,
      patch: PagePatchSchema,
      expectVersion,
      newSlug: SlugSchema.optional(),
    }),
    annotations: CHANGE,
    run: async ({ slug, patch, ...options }) =>
      updatePage(at(), slug, patch, options),
  }),
  tool({
    name: "menu_get",
    title: "Read the menu",
    description:
      "The masthead's own items. Work and About always come before them and aren't listed here.",
    inputSchema: z.strictObject({}),
    annotations: READ,
    run: async () => getMenu(at()),
  }),
  tool({
    name: "menu_set",
    title: "Change the menu",
    description:
      "Replace the masthead's own items. Leave out Work and About, which are always there.",
    inputSchema: z.strictObject({ items: MenuItemsSchema, expectVersion }),
    annotations: CHANGE,
    run: async ({ items, ...options }) => setMenu(at(), items, options),
  }),
  tool({
    name: "site_get",
    title: "Read the site's details",
    description:
      "The title, description, statement, layout and contact links. The theme isn't here.",
    inputSchema: z.strictObject({}),
    annotations: READ,
    run: async () => getSite(at()),
  }),
  tool({
    name: "site_set",
    title: "Change the site's details",
    description: "Change the details in patch and keep the rest.",
    inputSchema: z.strictObject({ patch: SitePatchSchema }),
    annotations: CHANGE,
    run: async ({ patch }) => setSite(at(), patch),
  }),
  tool({
    name: "reindex",
    title: "Rebuild the lists",
    description:
      "Read projects and pages again from their files. Only needed after files were changed by hand or by git.",
    inputSchema: z.strictObject({}),
    annotations: { ...ADD, idempotentHint: true },
    run: async () => reindex(at()),
  }),
];

export const createPortfolioServer = (target: PortfolioTarget) =>
  createServer(
    {
      name: "portfolio",
      version: packageJson.version,
      instructions: INSTRUCTIONS,
    },
    portfolioTools(() => target),
  );
