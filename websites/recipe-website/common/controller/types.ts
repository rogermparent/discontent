import type {
  Term,
  TermIndexKey,
  TermIndexValue,
} from "@discontent/cms/taxonomies/termContentType";
import type { PageNutrition } from "../util/pageNutrition";
import type { IngredientFill } from "../util/fills";

export type Ingredient = {
  ingredient: string;
  type?: "heading";
  /**
   * On a heading only (45e, G1): the label of the set of alternatives whose
   * option this heading's lines belong to — the option whose group name
   * matches the heading's (`sectionKey`: "For the bagels" is `Bagels`).
   * Those lines, up to the next heading, are that option's extras: shown
   * when it is chosen, skipped when another is. Absent everywhere else.
   */
  choice?: string;
  /**
   * 65k2: the line's fill-ins — named blanks a plan row fills in, each by
   * its default words as the line has them (`util/fills.ts`):
   * `[{name: "jam", words: "raspberry"}]`. The text itself stays as
   * written, so a reader that knows nothing of fills reads the default.
   */
  fills?: IngredientFill[];
};

export interface Instruction {
  name?: string;
  text: string;
  /**
   * The ingredient lines this step brings in (47f), each by a name a person
   * would write ("heavy cream", "egg whites") — not an index, which moves
   * when a line is inserted, and not the whole line, which breaks when an
   * amount is edited. Absent: the guess from the step's text
   * (`stepIngredients.ts`). Present: exactly these lines, in this order;
   * `[]` is a step that brings nothing in. A name no line goes by is kept
   * and shown nowhere but the edit form. Resolved by `stepUses`.
   */
  uses?: string[];
  /**
   * What the step brings in, set out before cooking starts: its lines in
   * named groups, each with a note ("Dry mix", "into the mixer bowl").
   * Absent on a step nobody grouped, which reads as it always has.
   * Resolved by `stepPrep` (`docs/prep-groups.md`).
   */
  prep?: PrepGroup[];
}

/** Ingredients of one step that are measured out together. */
export interface PrepGroup {
  name?: string;
  /** What to know while measuring: usually what they go straight into. */
  note?: string;
  /**
   * Which of the step's lines, named as `Instruction.uses` names them.
   * Absent: whichever of them no other group of the step has, so a step
   * with one group stores no list.
   */
  uses?: string[];
}

export interface InstructionGroup {
  name: string;
  instructions: Instruction[];
  /**
   * Alternatives (45e, G1): consecutive groups with the same `choice` are one
   * set the reader picks an option of — the value is the set's label ("Then
   * make"), each group's `name` an option's ("Bagels"). The first option is
   * the default wherever one value is needed (G2). Absent on an ordinary
   * group, and every reader not taught it sees the groups stacked as before.
   */
  choice?: string;
  /** A choice group's own yield ("8 bagels"), shown when it is chosen. */
  recipeYield?: string;
  /**
   * A choice group's own times, in minutes (46f): the whole recipe's when
   * this option is made, as its yield is. Each replaces only that one of
   * the recipe's when chosen; a total left out is prep + cook (Df1).
   */
  prepTime?: number;
  cookTime?: number;
  totalTime?: number;
}

export type InstructionEntry = Instruction | InstructionGroup;

export interface TimelineEvent {
  name?: string;
  activeTime: boolean;
  defaultLength: number;
  minLength?: number;
  maxLength?: number;
}

export interface Timeline {
  name?: string;
  events: TimelineEvent[];
  default_offset?: number;
  note?: string;
}

/**
 * Where a recipe came from (D6/22a). Provenance lives on the recipe data file
 * only — never on `RecipeEntryValue` — so adding it needed no index-shape
 * change, no fixture regeneration and no `SEARCH_DB_NAME` bump.
 *
 * `url` is the only required part: it is the citation. `name` is the human
 * label for the link (a JSON-LD `publisher.name`, else the hostname without
 * `www.`), and `author` the byline when the source page carried one.
 */
export interface RecipeSource {
  url: string;
  name?: string;
  author?: string;
}

/**
 * How a drink is mixed (25a/D1), in the order the form offers them. A tuple so
 * both write paths' `z.enum` can be built from it.
 */
export const DRINK_METHODS = ["shake", "stir", "build", "blend"] as const;

export type DrinkMethod = (typeof DRINK_METHODS)[number];

/** What the card and the form's select show for each method. */
export const DRINK_METHOD_LABELS: Record<DrinkMethod, string> = {
  shake: "Shaken",
  stir: "Stirred",
  build: "Built",
  blend: "Blended",
};

/**
 * The bar spec of a drink (25a/D1) — the four things a bartender reads before
 * the ingredients. Its *presence* is what makes a recipe render as a drink.
 *
 * Like `source`, it lives on the data file only and never on
 * `RecipeEntryValue`, so it needed no index change. Every part is optional and
 * none is ever stored blank: both write paths trim, drop empty strings, and
 * drop the whole block when nothing is left (D3). The garnish lives here
 * rather than in `ingredients` (D2), so the ingredient list is what goes *in*
 * the drink.
 */
export interface DrinkSpec {
  method?: DrinkMethod;
  glass?: string;
  ice?: string;
  garnish?: string;
}

/**
 * Where a recipe's steps are in its video, set by a person
 * (`/recipe/<slug>/video-times`). Read by `util/videoTimes.ts` only.
 */
export interface VideoTimes {
  /** The video they are of (`videoKey`): another video has none. */
  video: string;
  /** How many steps the recipe had. */
  count: number;
  steps: {
    /** Its number in the recipe, counted through its groups. */
    step: number;
    /** Seconds. */
    at: number;
    /** What its words were (`stepMark`): a step that moves keeps its time. */
    of: string;
  }[];
}

export interface Recipe {
  name: string;
  date: number;
  description?: string;
  image?: string;
  video?: string;
  /** On the data file only, as `source` is. Never in a form or a patch. */
  videoTimes?: VideoTimes;
  /**
   * The source page has a video this recipe doesn't embed (71b): a raw file
   * or a player of the site's own, which is never stored (`videoUrl.ts`,
   * `isEmbeddableVideoUrl`). The recipe page says so beside the source link.
   * `true` or absent; dropped once the recipe has a `video` of its own or
   * moves to another source page. On the data file only, as `source` is.
   */
  pageVideo?: true;
  prepTime?: number;
  cookTime?: number;
  totalTime?: number;
  recipeYield?: string;
  ingredients?: Ingredient[];
  instructions?: InstructionEntry[];
  timelines?: Timeline[];
  tags?: string[];
  source?: RecipeSource;
  drink?: DrinkSpec;
  /**
   * The recipe's own notes (47j): substitutions, storage, make-ahead, "why
   * this works" — each entry one note, markdown, its paragraphs kept, in
   * the order the recipe numbers them ("see note 2"). Not steps: the step
   * matcher, timers, step checks and the cook view's steps never read them.
   * Absent when there are none (never `[]` on disk). Not in the search
   * index, as the steps' text is not.
   */
  notes?: string[];
  /**
   * The source page's own nutrition label (58c): its JSON-LD
   * `NutritionInformation` per serving, read by the importer and shown
   * beside the worked-out label (`pageNutrition.ts`). Only ever the page's
   * own: the import reads it, and any other write that sends one has the
   * source page read again and stores what it publishes (59b, D2); an
   * update keeps it unless the recipe moves to another source page. On the
   * data file only, as `source` is, so it needed no index change.
   */
  nutrition?: PageNutrition;
  /**
   * The slugs this recipe was renamed away from, oldest first (the former-slug
   * redirects): kept by the engine (`formerSlugs` on its content config),
   * never by a form or a patch. A rename appends the slug it leaves and drops
   * the one it lands on, so the editor's and the export's old URLs still
   * reach it. Absent when it was never renamed.
   */
  formerSlugs?: string[];
  [key: string]: unknown;
}

export type RecipeEntryKey = [date: number, slug: string];
export interface RecipeEntryValue {
  name: string;
  description?: string;
  image?: string;
  ingredients?: string[];
  tags?: string[];
  /**
   * Durations in minutes, carried on the index so the search query language's
   * `time:` filter can evaluate client-side. Stored, never tokenized — they
   * feed a numeric comparison, not the text index.
   */
  prepTime?: number;
  cookTime?: number;
  totalTime?: number;
  /**
   * Indexes into `ingredients` of the lines that are headings (25c/D8).
   * Stored, never tokenized; absent when there are none — and on any index
   * built before 25c, which is why readers fall back to `detectHeading`.
   */
  ingredientHeadings?: number[];
  /**
   * Each `/recipe/<slug>` link in a line (25c/D8), so `/make` can offer
   * "make lavender syrup first". Absent when there are none.
   */
  ingredientRecipeLinks?: IngredientRecipeLink[];
  /**
   * Indexes into `ingredients` of the lines that belong to an option other
   * than its set's default (45e, G2): `/make` counts the default option
   * only, so these are skipped there. Stored, never tokenized — the lines
   * are still searchable. Absent when the recipe has no alternatives, so
   * every recipe without them re-indexes to the bytes already on disk.
   */
  ingredientAlternates?: number[];
  /**
   * The kitchen tools its steps, notes, name and tags say it uses, for the
   * `tool:` search field (`util/recipeTools.ts`): an id of `kitchenTools.ts`,
   * with a `?` after it when the recipe can be made without. Stored, never
   * tokenized. Absent when it names none.
   */
  tools?: string[];
  /**
   * Where the recipe came from, for the `source:` search field (27d/D11):
   * `source.name` or the known-site label, and the bare hostname. Both are
   * absent on a recipe with no `source`, so one re-indexes to the bytes
   * already on disk. Stored, never tokenized — `source:` is a filter.
   */
  sourceName?: string;
  sourceHost?: string;
  /**
   * The slugs the recipe was renamed away from — on the index because the
   * engine's `former-slugs` aggregate folds the index value, never a data
   * file. Absent when there are none, so a recipe never renamed re-indexes
   * to the bytes already on disk (T16).
   */
  formerSlugs?: string[];
}

/**
 * A line's link to another recipe. An object rather than a `[line, slug]`
 * tuple, and a `type` rather than an `interface`, because the value rides to
 * the browser's FlexSearch store, whose document type takes neither a tuple
 * nor an interface (no implicit index signature).
 */
export type IngredientRecipeLink = { line: number; slug: string };

export interface RecipeEntry {
  key: RecipeEntryKey;
  value: RecipeEntryValue;
  version?: number;
}

/**
 * A `tag` term's own record (24c/D2) — the engine's `Term`, with one field on
 * top.
 *
 * `Term` is an **open** record for exactly this: a vocabulary is site-level,
 * and the arrangement below is the recipe site's business and not the engine's.
 * Everything else — `label`, `date`, `description`, `image`, `parent`, and
 * since 32i `aliases` — is the
 * engine's, so `createTermContentType`'s `buildIndexValue` and its
 * self-referencing parent edge go on working untouched.
 *
 * **Records are optional, and that is the hybrid D3 chose.** A tag with
 * carriers and no record is still a tag: the folds derive it from the carriers'
 * strings and `/tags/<slug>` renders it under the fold's label. A record with
 * no carriers still gets a page. Adopting this moved nothing already on disk.
 */
export interface TagTerm extends Term {
  /**
   * An ordered, hand-picked head of the term's recipes (D5 option 2).
   *
   * **Recipe slugs only, and the order is the point.** The pinned ones render
   * first in this order, then the term's remaining recipes newest-first, then
   * its groups — so a "collection" is a term with a curated front rather than a
   * second content type. A slug that does not actually carry the tag is ignored
   * at render time (`applyPinned` keeps only what the carrier list holds); 24e's
   * `term_update` is what refuses to store one in the first place.
   */
  pinned?: string[];
  /**
   * Slug refs: made by a tag write (the tag's first use), not by a person —
   * so `term create` fills it in rather than refusing it. `term create` and
   * `term update` clear it.
   */
  auto?: true;
}

/**
 * The term index value is the engine's, unextended (24c).
 *
 * Nothing here reads `description` or `pinned` off the *index*: the term page
 * reads the record by slug, and the tree aggregate already carries
 * `label`/`parent`/`image`/`aliases` (the engine indexes `aliases`, 32i). Indexing them would be a second copy to keep in
 * step for no reader, which is why `tagTermContentConfig` passes no
 * `buildIndexValue` extension at all. 24e decides whether `term_list` wants
 * them, and that is an additive change to this alias.
 */
export type TagTermIndexValue = TermIndexValue;

/** `[date, slug]`, the shape every content type in this repo keys by. */
export type TagTermEntryKey = TermIndexKey;

/**
 * One thing pinned to the homepage strip: a recipe, or — since 22g — a group.
 *
 * **Exactly one of `recipe` and `group` is set.** That is a form-level
 * invariant, enforced by `parseFeaturedRecipeFormData`'s refine, and
 * deliberately not an engine-level one. `resolveReferences` loops the two
 * declarations independently and a missing or empty `dataField` resolves to
 * `undefined` without touching the resolver, so a record with neither — or with
 * both — indexes cleanly and renders as whichever branch the card checks first.
 * Tolerating that is what lets every record written before 22g, all of which
 * carry `recipe` and no `group`, go on working with no migration.
 */
export interface FeaturedRecipe {
  recipe?: string; // Recipe slug/id reference
  group?: string; // Group slug/id reference (22g)
  /**
   * A term record's slug (24c). The third target, and the paragraph above holds
   * for it word for word: the invariant is "exactly one", it is enforced by the
   * form's refine and by `FeaturedInputSchema`, and the engine still indexes a
   * record naming none or several without complaint.
   */
  term?: string;
  date: number;
  note?: string;
  [key: string]: unknown;
}

export type FeaturedRecipeEntryKey = [date: number, slug: string];
export interface FeaturedRecipeEntryValue {
  recipe?: string;
  group?: string;
  note?: string;
  /**
   * Borrowed from the referenced recipe (§6.1). Optional for two independent
   * reasons: the reference can dangle, since a recipe can be deleted while
   * features of it remain, and an index built before these fields existed
   * simply will not have them.
   *
   * Carrying them is what makes the featured-recipes index covering, so a card
   * renders without the per-entry `recipe.json` read `getFeaturedRecipes` used
   * to do. `recipeImage` is a bare filename, the same as `Recipe["image"]` —
   * the card pairs it with the recipe slug itself.
   */
  recipeName?: string;
  recipeImage?: string;
  /**
   * Borrowed from the referenced group (22g), optional for the same two reasons
   * plus a third: an entry that features a *recipe* has no group to borrow from
   * at all, so absence here is the ordinary case rather than the degraded one.
   *
   * No image among them. A group has none of its own until 22h, and its card
   * picks a member's thumbnail at render time through the cached item reads
   * (D13) — a value the index could not carry, because borrowing it would mean
   * reading fields through `items[].recipe`, an array edge the engine follows
   * for renames since 31d but never borrows through (F32, epic-31 D1).
   */
  groupName?: string;
  groupKind?: GroupKind;
  /**
   * The term half (24c), borrowed from the term *record* through the third
   * `references` declaration — optional for the same reasons the two above are,
   * plus the one the group half added: an entry featuring a recipe has no term
   * to borrow from.
   *
   * Unlike a group, a term does have an image of its own, so this borrows one:
   * `termImage` is a bare filename under `uploads/tag-term/<slug>/uploads/`,
   * the same shape `recipeImage` has. There is no member-thumbnail fallback to
   * make a render-time read worth preferring — a term either has a picture or
   * shows the placeholder.
   *
   * **Written only when set** (T16). Assigning `undefined` here would rewrite
   * every featured entry already on disk, which is precisely what the byte
   * check on this phase was for.
   */
  term?: string;
  termLabel?: string;
  termImage?: string;
}

export interface FeaturedRecipeEntry {
  key: FeaturedRecipeEntryKey;
  value: FeaturedRecipeEntryValue;
  version?: number;
}

/**
 * The two things a group can be (D5/22b).
 *
 * A **meal plan** is an ordered run of meals — the items carry free-text labels
 * like "Mon · Dinner" rather than a day/meal grid, which is the decision that
 * kept the schema a flat list. A **collection** is a standing grouping
 * ("Weeknight favourites") that keeps whatever order it was authored in.
 *
 * The kind is stored, projected and rendered, but nothing branches on it: the
 * two read identically and differ only in a badge. That is deliberate —
 * "featured recipes as a group kind" is deferred, and a kind that changed the
 * rendering would make that harder to reach rather than easier.
 */
export type GroupKind = "meal-plan" | "collection";

/**
 * What one line of a group points at: a recipe, or — since 23c — another group.
 *
 * A union rather than two optional fields, so a row naming both is a type error
 * rather than a question the readers have to answer. The `never` halves are
 * what make the exclusion checkable on an object literal; the schema layer
 * states the same rule for input that arrives as JSON (D15).
 */
export type GroupItemRef =
  { recipe: string; group?: never } | { group: string; recipe?: never };

/**
 * One line of a group: what it points at, and the two free-text fields around
 * it.
 *
 * A rename follows: `groupContentConfig` declares array `references` on
 * `items[].recipe` and `items[].group` (F32, shipped in 31d), so renaming a
 * recipe or a sub-group rewrites every item that names it, in the rename's
 * commit. A delete does not — the slug dangles, and the detail page renders
 * "Recipe not found: <slug>" / "Plan not found: <slug>" rather than 404ing the
 * whole group (T31/T32). The edges borrow no fields (`fields: []`, epic-31 D1).
 */
export type GroupItem = WithItemText<GroupItemRef>;

/** 65k: a plan row's variation of its recipe (`GroupItem.variation`). */
export interface ItemVariation {
  /** Set or line key → option or side slug, as the recipe page's `?pick=`. */
  picks?: Record<string, string>;
  /**
   * 65k2: fill-in key → this row's value (`{jam: "apricot"}`), as the
   * recipe page's `?fill=`. Typed per row; "Split by" never makes them.
   */
  fills?: Record<string, string>;
  /**
   * 65k2: the batch's own name ("almond + raspberry"). Absent: its picks'
   * and fills' words joined (`defaultVariationLabel`).
   */
  label?: string;
}

/**
 * `GroupItemRef & {label?, note?, scale?}`, distributed over the union.
 *
 * The plain intersection says the same thing about values and a different thing
 * to the narrowing analysis: `(A | B) & C` is one intersection type, and
 * checking `item.group !== undefined` on it narrows nothing, so every reader
 * would have to assert the other half back. Distributing makes it the ordinary
 * two-member union the readers already treat it as.
 */
type WithItemText<TRef> = TRef extends unknown
  ? TRef & {
      /** "Mon · Dinner", "Starter", "Week 2" — whatever the curator wants. */
      label?: string;
      /** A line of prose under the item ("Leftovers for lunch"). */
      note?: string;
      /**
       * How much of the recipe this row cooks, as a multiplier string that
       * `fraction.js` reads — `"2"`, `"1/2"`, `"1.5"` (epic 32, D4). Validated
       * positive on write (`common/util/scale.ts`). The group page badges the
       * row "2×" and links to `/recipe/<slug>?scale=2`, which seeds the recipe
       * page's multiplier.
       *
       * Recipe rows only: the write schemas refuse it on a `{group}` row, which
       * has no quantities to scale. Off the index like `note` — only the detail
       * page reads it, and that page reads the data file.
       */
      scale?: string;
      /**
       * 65k: which variation of the recipe this row cooks — Roger's
       * Classic Linzer Cookies twice, one batch of almonds and one of
       * pistachios. `picks` is the recipe page's own pick (45e's
       * `Picks`): a `choice` set's key → its option's slug, or an "X or
       * Y" line's key (`almonds-or-pistachios`) → the side's slug.
       * Validated on write against the recipe; a pick the recipe no
       * longer has reads as the recipe as written, said on the row.
       *
       * Recipe rows only, and off the index like `note`.
       */
      variation?: ItemVariation;
      /*
       * 58e1 (D8, D10): a whole-day plan's structure, all optional. A plan
       * without them reads exactly as before, by its labels — which a
       * day plan still writes ("Sun · Dinner"), so every page keeps
       * working. Off the index like `note`: the detail page reads them.
       */
      /** The plan's day, 1-based from the group's `date` (≤ 31). */
      day?: number;
      /** The meal slot ("breakfast", "lunch", "dinner", "pre-workout"; ≤ 24 characters). */
      meal?: string;
      /**
       * The portions this row eats at its meal (the people at it; > 0,
       * ≤ 48). A cook's amount made is its own portions plus every
       * `from` row's, and its `scale` cooks that much.
       */
      portions?: number;
      /** An id this row's cooking goes by, unique in the group (≤ 24 characters). */
      cook?: string;
      /**
       * The `cook` this row eats from: leftovers when it names the same
       * recipe, a component when it names another (the chili in the
       * chili mac). Always a `cook` id of the same group.
       */
      from?: string;
    }
  : never;

export interface Group {
  name: string;
  date: number;
  kind: GroupKind;
  description?: string;
  /**
   * The group's own picture: a file name under
   * `uploads/group/<slug>/uploads/`, exactly as `Recipe.image` names one under
   * `uploads/recipe/<slug>/uploads/` (22h). Optional, and most groups have
   * none — the cards fall back to a member's photo and then to a placeholder.
   */
  image?: string;
  /**
   * The group's terms, as bare strings (24b/D3).
   *
   * The *same* vocabulary recipes carry — one `tag` vocabulary per site, and
   * every type that wants in declares participation (`groupTagTaxonomy`). The
   * strings are normalised at write time and never slugs: the taxonomy folds
   * them into `groups/aggregates/{tags,by-tag}`, and `/tags/<slug>` unions the
   * recipes and the groups carrying a term.
   */
  tags?: string[];
  items: GroupItem[];
  /**
   * The slugs this group was renamed away from, oldest first (the former-slug
   * redirects): kept by the engine (`formerSlugs` on its content config),
   * never by a form or a patch. A rename appends the slug it leaves and drops
   * the one it lands on, so the editor's and the export's old URLs still
   * reach it. Absent when it was never renamed.
   */
  formerSlugs?: string[];
  [key: string]: unknown;
}

export type GroupEntryKey = [date: number, slug: string];

/**
 * What the group index carries — everything the cards and the "Appears in"
 * fold need, and nothing else.
 *
 * `note` is deliberately **not** here. It is per-item prose that only the
 * detail page renders, and that page reads the data file anyway; carrying it
 * would put a value on the index that no projection and no fold reads, so every
 * note edit would dirty a page for nothing. `scale` (epic 32) is left off for
 * the same reason. `test/groups.test.ts` pins both absences.
 */
export interface GroupEntryValue {
  name: string;
  kind: GroupKind;
  /**
   * On the index by decision (D14), where `note` is deliberately not.
   *
   * The argument for `note`'s absence — a value no projection and no fold
   * reads — is exactly what does *not* apply here: `groupsByDate` projects this
   * onto `GroupListEntry`, so a list card whose group has its own picture
   * renders it with no group read at all, and the search corpus can carry it to
   * the client-rendered `/search` cards, which can run no server walk of their
   * own. Set only when the group has one, so a group without a picture stores
   * no key.
   */
  image?: string;
  /**
   * On the index because a fold reads the index value and never a data file
   * (24b): `groupTagTaxonomy` could not see a `tags` the data file alone
   * carried. Set only when the group has some, so an untagged group stores no
   * key at all and every value written before 24b re-indexes to the bytes
   * already on disk (T16).
   */
  tags?: string[];
  items: GroupEntryItem[];
  /**
   * On the index because the engine's `former-slugs` aggregate folds the
   * index value, never a data file. Set only when there are some, so an item
   * never renamed re-indexes to the bytes already on disk (T16).
   */
  formerSlugs?: string[];
}

/**
 * One item as the index carries it: the slug it points at, and the label.
 *
 * Its own type rather than a `Pick` on `GroupItem` since 23c, because the ref
 * is a union there and this is not one: an index value is *stored*, and an
 * older record written before sub-groups existed carries `recipe` alone. Both
 * fields are optional here for that reason, and the folds skip a falsy key
 * rather than asserting one.
 *
 * `note` and `scale` are deliberately absent — see `GroupEntryValue` — and `group` is
 * written only when set, so every value stored before 23c is byte-identical to
 * the one this produces today (T40).
 */
export interface GroupEntryItem {
  recipe?: string;
  group?: string;
  label?: string;
}

export interface GroupEntry {
  key: GroupEntryKey;
  value: GroupEntryValue;
  version?: number;
}
