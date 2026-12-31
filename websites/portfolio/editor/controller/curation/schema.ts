/**
 * What the portfolio's tools accept: the one place their fields are written.
 *
 * A field added to `Project` or `Page` without a line here is a type error
 * (`projectFields`, `pageFields`), and until it has one the tools name it
 * under `withheld` instead of showing it.
 *
 * Strict on purpose: a misspelled field is refused by name instead of being
 * stored where no page shows it.
 */
import {
  line,
  link,
  list,
  text,
  webAddress,
} from "@discontent/content-tools/fields";
import type { Page } from "@discontent/pages-collection/controller/types";
import type { Project } from "@discontent/projects-collection/controller/types";
import {
  POSTURE_OPTIONS,
  type Posture,
} from "portfolio-website-common/config/site";
import { z } from "zod";
import { markdownProblem } from "./markdown";

/** A case study can run long; a whole book has gone to the wrong place. */
const body = () =>
  text(200_000)
    .superRefine((value, ctx) => {
      const message = markdownProblem(value);
      if (message) ctx.addIssue({ code: "custom", message });
    })
    .describe(
      "Markdown. Pictures only from this site (/…), and no HTML attributes.",
    );

const name = line().trim().min(1);

/** Stored as midnight UTC, which is how the site reads the year. */
const day = z.iso
  .date()
  .describe("YYYY-MM-DD. Orders the list and gives the year shown.");

const draft = z
  .boolean()
  .describe(
    "Keep it as a draft, which only its editor sees. False publishes it.",
  );

const projectOptional = {
  summary: line().describe("One or two lines, shown in the list."),
  tags: list(line().trim().min(1)),
  role: line().describe('What was done on it, e.g. "Design and build".'),
  client: line(),
  status: z.enum(["shipped", "wip", "archived"]),
  featured: z.boolean(),
  links: list(
    z.strictObject({ label: line().trim().min(1), url: webAddress() }),
  ),
  draft,
};

/** The picture has a tool of its own, since it is a file. */
const projectFields: Record<keyof Project, true> = {
  name: true,
  date: true,
  content: true,
  image: true,
  summary: true,
  tags: true,
  role: true,
  client: true,
  status: true,
  featured: true,
  links: true,
  draft: true,
};
export const PROJECT_FIELDS = Object.keys(projectFields);

const pageFields: Record<keyof Page, true> = {
  name: true,
  date: true,
  content: true,
  draft: true,
};
export const PAGE_FIELDS = Object.keys(pageFields);

const clearable = {
  summary: projectOptional.summary.nullable(),
  tags: projectOptional.tags.nullable(),
  role: projectOptional.role.nullable(),
  client: projectOptional.client.nullable(),
  status: projectOptional.status.nullable(),
  featured: projectOptional.featured.nullable(),
  links: projectOptional.links.nullable(),
  draft: draft.nullable(),
} satisfies Record<keyof typeof projectOptional, z.ZodType>;

export const ProjectInputSchema = z.strictObject({
  name,
  content: body().optional(),
  date: day.optional(),
  ...z.strictObject(projectOptional).partial().shape,
});

/** Only the fields to change: a list replaces the whole list, null clears. */
export const ProjectPatchSchema = z
  .strictObject({ name, content: body(), date: day, ...clearable })
  .partial();

const pageBody = body().describe(
  "Markdown. Pictures only from this site (/…), and no HTML attributes. Cite a source with [^key] after a claim, and describe it once on lines of its own: [^key]: Title, then by:, url:, published:, read:, archive: and quote:, all optional, up to a blank line. Credit people last of all, in a box the page keeps closed: [^credits]: and then a line each, Name: what they did.",
);

export const PageInputSchema = z.strictObject({
  name,
  content: pageBody,
  date: day.optional(),
  draft: draft.optional(),
});
export const PagePatchSchema = PageInputSchema.partial();

/** Where a menu item goes: a page here, a place on it, or an address. */
const menuHref = link().refine(
  (value) => /^(?:[/#]|https?:\/\/|mailto:)/i.test(value.trim()),
  { message: "Start with /, #, https:// or mailto:." },
);
const menuItem = { name, href: menuHref };
export const MenuItemsSchema = list(
  z.strictObject({
    ...menuItem,
    children: list(z.strictObject(menuItem)).optional(),
  }),
);

const contactHref = link().refine(
  (value) => /^(?:https?:\/\/|mailto:|tel:)\S+$/i.test(value.trim()),
  { message: "Start with https://, mailto: or tel:." },
);
const postures = POSTURE_OPTIONS.map(({ value }) => value) as [
  Posture,
  ...Posture[],
];

export const SitePatchSchema = z
  .strictObject({
    title: line().trim().min(1).nullable(),
    description: line().nullable(),
    statement: line()
      .nullable()
      .describe("Above the list of work; two lines at most."),
    posture: z
      .enum(postures)
      .describe(
        `The layout. ${POSTURE_OPTIONS.map(({ value, hint }) => `${value}: ${hint}`).join(" ")}`,
      ),
    contactLinks: list(
      z.strictObject({ label: line().trim().min(1), url: contactHref }),
    )
      .nullable()
      .describe("Shown in the footer."),
  })
  .partial();
export const SITE_FIELDS = Object.keys(SitePatchSchema.shape) as (keyof z.infer<
  typeof SitePatchSchema
>)[];
