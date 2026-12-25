/*
 * What the home page's editor can edit: three kinds of content, each with its
 * own fields, its own file and its own page.
 *
 * This is the demonstration's whole point, so it is shaped like the engine's
 * `ContentTypeConfig`: a kind says where its file lives and which fields it
 * has, and everything around it (saving, history, addresses, the diff) is the
 * same code for all three.
 */

export type Kind = "recipe" | "project" | "resume";

export const KINDS: Kind[] = ["recipe", "project", "resume"];

/** What the form holds: every field as the text the visitor typed. */
export type Values = Record<string, string>;

export interface Field {
  name: string;
  label: string;
  /** `lines`: one item to a line. `words`: items between commas. */
  type: "text" | "lines" | "words";
  hint?: string;
}

export interface KindConfig {
  /** As the engine's commit messages say it: "Update recipe: linzer-cookies". */
  label: string;
  /** The editor pane's title. */
  editorTitle: string;
  directory: string;
  filename: string;
  /** Where its pages live: `/recipe/linzer-cookies`. */
  route: string;
  /**
   * Whether an item leaves its old address behind when it moves, sending readers
   * on. A content type turns this on in the engine (`formerSlugs`), and so far
   * only the recipe site's do.
   */
  keepsOldAddress: boolean;
  fields: Field[];
  /** The form's values as the JSON that would be saved. */
  toRecord: (values: Values) => Record<string, unknown>;
}

/** The address is every kind's last field, and never part of the file. */
export const ADDRESS_FIELD: Field = {
  name: "slug",
  label: "Address",
  type: "text",
  hint: "Stays the same when the name changes, unless you change it too.",
};

export function splitLines(text: string | undefined): string[] {
  return (text ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

/** Between commas, each once, in the order typed. */
export function splitWords(text: string | undefined): string[] {
  return [
    ...new Set(
      (text ?? "")
        .split(",")
        .map((word) => word.trim())
        .filter(Boolean),
    ),
  ];
}

/** Drops what the visitor left empty: an empty field stores no key. */
function present(record: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(record).filter(([, value]) =>
      Array.isArray(value) ? value.length > 0 : Boolean(value),
    ),
  );
}

const trimmed = (text: string | undefined) => (text ?? "").trim();

export const KIND_CONFIGS: Record<Kind, KindConfig> = {
  recipe: {
    label: "recipe",
    editorTitle: "The recipe editor",
    directory: "recipes/data",
    filename: "recipe.json",
    route: "/recipe",
    keepsOldAddress: true,
    fields: [
      { name: "name", label: "Name", type: "text" },
      { name: "makes", label: "Makes", type: "text" },
      {
        name: "ingredients",
        label: "Ingredients",
        type: "lines",
        hint: "One to a line. Amounts can be fractions.",
      },
      { name: "tags", label: "Tags", type: "words", hint: "Between commas." },
    ],
    toRecord: (values) =>
      present({
        name: trimmed(values.name),
        recipeYield: trimmed(values.makes),
        ingredients: splitLines(values.ingredients).map((ingredient) => ({
          ingredient,
        })),
        tags: splitWords(values.tags),
      }),
  },
  project: {
    label: "project",
    editorTitle: "The portfolio editor",
    directory: "projects/data",
    filename: "project.json",
    route: "/project",
    keepsOldAddress: false,
    fields: [
      { name: "name", label: "Name", type: "text" },
      { name: "summary", label: "Summary", type: "lines" },
      { name: "role", label: "Role", type: "text" },
      { name: "tags", label: "Tags", type: "words", hint: "Between commas." },
    ],
    toRecord: (values) =>
      present({
        name: trimmed(values.name),
        summary: splitLines(values.summary).join(" "),
        role: trimmed(values.role),
        tags: splitWords(values.tags),
      }),
  },
  resume: {
    label: "resume",
    editorTitle: "The résumé editor",
    directory: "resumes/data",
    filename: "resume.json",
    route: "/resume",
    keepsOldAddress: false,
    fields: [
      { name: "name", label: "Name", type: "text" },
      { name: "job", label: "Applying for", type: "text" },
      { name: "company", label: "At", type: "text" },
      {
        name: "skills",
        label: "Skills",
        type: "words",
        hint: "Between commas.",
      },
    ],
    toRecord: (values) =>
      present({
        name: trimmed(values.name),
        job: trimmed(values.job),
        company: trimmed(values.company),
        skills: splitWords(values.skills),
      }),
  },
};

/** A kind's starting history, oldest first. */
export type Sample = Array<{ slug: string; values: Values }>;

const LINZER: Values = {
  name: "Linzer cookies",
  makes: "24 cookies",
  ingredients: [
    "2 cups flour",
    "1 cup ground almonds",
    "1 cup butter",
    "1/2 cup raspberry jam",
  ].join("\n"),
  tags: "cookies",
};

/**
 * Two saves each, not one: the page explains a save by what it touched, so it
 * opens on one that has already happened rather than on an empty list.
 */
export const RECIPE_SAMPLE: Sample = [
  { slug: "linzer-cookies", values: LINZER },
  {
    slug: "linzer-cookies",
    values: { ...LINZER, tags: "cookies, christmas" },
  },
];

const RESUME_VALUES: Values = {
  name: "Sam Example",
  job: "Pastry chef",
  company: "The Corner Bakery",
  skills: "laminated dough, bread",
};

export const RESUME_SAMPLE: Sample = [
  { slug: "pastry-chef-corner-bakery", values: RESUME_VALUES },
  {
    slug: "pastry-chef-corner-bakery",
    values: { ...RESUME_VALUES, skills: "laminated dough, bread, chocolate" },
  },
];

/** Used only when the site has no work of its own to open with. */
export const PROJECT_SAMPLE: Sample = [
  {
    slug: "a-first-project",
    values: { name: "A first project", summary: "", role: "", tags: "" },
  },
  {
    slug: "a-first-project",
    values: {
      name: "A first project",
      summary: "What it is, in a line or two.",
      role: "Design & build",
      tags: "sample",
    },
  },
];

/** The other recipes in the sample book, which a save should leave alone. */
export const OTHER_RECIPES = [
  "Gingerbread",
  "Spritz cookies",
  "Potato bread",
  "Cranberry relish",
  "Hot chocolate",
];
