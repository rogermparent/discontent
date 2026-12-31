import type { ReactNode } from "react";
import type { MassagedRecipeEntry } from "../../controller/data/read";
import { featuredRecipePages } from "../../controller/data/readFeaturedRecipePages";
import { groupPages } from "../../controller/data/readGroupPages";
import { recipePages } from "../../controller/data/readRecipePages";
import { groupTagReads } from "../../controller/data/readGroupTagIndex";
import { recipeTagReads } from "../../controller/data/readRecipeTagIndex";
import {
  readTagBoard,
  readTagVocabulary,
} from "../../controller/data/readTermPage";
import { tagTermReads } from "../../controller/data/readTagTerms";
import {
  aliasedRows,
  subtreeKeys,
  vocabularyOfRows,
} from "../../controller/tagVocabulary";
import { groupItems } from "../../controller/data/readGroupItem";
import {
  resolveGroupItems,
  type ResolvedGroupItem,
} from "../../controller/data/resolveGroupItems";
import { scaleOf } from "../GroupDetailPage/GroupItems";
import {
  HOLIDAYS_ROOT,
  courseLabels,
  featureCandidates,
  findTermNode,
  termSummary,
} from "../../controller/homepageComingUp";
import { DRINK_ROOT } from "../../controller/drinksPage";
import { holidayChildren } from "../../controller/holidaysPage";
import { feastCounts, feastEntries } from "../../controller/homepageFeasts";
import {
  holidayPlans,
  holidaysOfPlan,
} from "../../controller/homepageHolidayPlans";
import {
  DATED_CANDIDATES,
  datedCandidates,
  explicitShape,
  mayLead,
  planDay,
  planSpan,
  yearLeads,
  type DayPlan,
} from "../../controller/homepagePlans";
import { freshBatches, freshCuisines } from "../../controller/homepageFresh";
import { homepageFacets } from "../../controller/homepageFacets";
import { homepageIntents, termTotals } from "../../controller/homepageIntents";
import type { GroupListEntry } from "../../controller/groupPaginationConfig";
import type { Group } from "../../controller/types";
import { groupCountLabel } from "../../util/groupCountLabel";
import {
  addDays,
  dayKey,
  localDay,
  nextOccurrence,
  type CalendarDay,
} from "../../util/holidays";
import { planPrep, rowDays } from "../../util/planCalendar";
import {
  LOOK_BACK_HOME_DAYS,
  lookBackOf,
  lookBackRows,
  nextPlanLine,
  planOverDay,
  type PlanLookBack,
} from "../../util/planLookBack";
import { readPrepSteps } from "../../util/prepSteps";
import { recipeOnPath } from "../../util/readChoices";
import { readPlanHoliday } from "../../controller/data/readPlanPage";
import Homepage from ".";
import { BROWSE_CHILD_LIMIT } from "./BrowseTerms";
import type { FeaturedStripEntry } from "./FeaturedPanel";
import type { FeastView, PlanView } from "./Feasts";
import type { AskedPlan } from "./HomeLookBack";
import type { NewRecipe } from "./NewInCollection";
import type { PlanLine } from "./PlanPanel";
import { LEAD_LINES, STRIP_LINES, distinctLines } from "./planLines";
import { RecipeThumb } from "./RecipeThumb";
import type { PlanTask } from "../PlanPrep";

/** How many rows "New in the collection" and "Featured" each show. */
const STRIP_SIZE = 6;
/**
 * Featured's rows. Canvas B draws five; six stays (De4), the count every
 * featured spec and the `/featured-recipes` "first six" rule were written to.
 */
const FEATURED_SIZE = STRIP_SIZE;

/**
 * A plan's lines for the homepage (42f): its record (cached,
 * `item:groups:<slug>`) and each line's recipe or sub-plan (cached item
 * reads, `resolveGroupItems`), in the plan's order. A dangling line is left
 * out — the plan's own page says "not found"; the homepage is no place for a
 * hole. `undefined` when the record cannot be read.
 */
async function readPlanLines(
  plan: Pick<GroupListEntry, "slug"> | undefined,
): Promise<PlanLine[] | undefined> {
  return (await readPlan(plan))?.lines;
}

/** A plan's record and its lines (`readPlanLines`); `undefined` unread. */
async function readPlan(
  plan: Pick<GroupListEntry, "slug"> | undefined,
): Promise<
  { group: Group; lines: PlanLine[]; resolved: ResolvedGroupItem[] } | undefined
> {
  if (!plan) return undefined;
  const group = await groupItems.read(plan.slug).catch(() => undefined);
  if (!group) return undefined;
  const resolved = await resolveGroupItems(group);
  const lines = resolved.flatMap(
    ({ item, recipe, group: child }): PlanLine[] => {
      if (item.recipe !== undefined) {
        if (!recipe) return [];
        /* The plan page's own rule: a 1× or unreadable scale links plainly. */
        const scale = scaleOf(item);
        return [
          {
            href: scale
              ? `/recipe/${item.recipe}?scale=${encodeURIComponent(scale.value)}`
              : `/recipe/${item.recipe}`,
            name: recipe.name,
            ...(item.label ? { label: item.label } : {}),
            recipe: {
              slug: item.recipe,
              ...(recipe.image ? { image: recipe.image } : {}),
            },
          },
        ];
      }
      if (!child) return [];
      return [
        {
          href: `/group/${item.group}`,
          name: child.name,
          ...(item.label ? { label: item.label } : {}),
        },
      ];
    },
  );
  return { group, lines, resolved };
}

/**
 * How many pages of the group index the route walks for dated plans at
 * most (66a review): past the head, since a dozen saves crowd it.
 */
const DATED_PAGES_MAX = 20;

/** The group index from the head page on, newest date first. */
async function* groupRowsByDate(
  head: Awaited<ReturnType<typeof groupPages.readHead>>,
): AsyncGenerator<GroupListEntry> {
  yield* head.items;
  let older = head.olderPage;
  for (let read = 0; older !== null && read < DATED_PAGES_MAX; read++) {
    const page = await groupPages.readPage(older);
    if (!page) return;
    yield* page.items;
    older = page.olderPage;
  }
}

/** `datedCandidates` over the async index walk, stopping once it has them. */
async function readDatedCandidates(
  head: Awaited<ReturnType<typeof groupPages.readHead>>,
): Promise<GroupListEntry[]> {
  const plans: GroupListEntry[] = [];
  for await (const row of groupRowsByDate(head)) {
    if (row.kind === "meal-plan") {
      plans.push(row);
      if (plans.length >= DATED_CANDIDATES) break;
    }
  }
  return datedCandidates(plans);
}

/** Whether a read plan has whole days (`day` rows, 58e1). */
function wholeDay(read: { group: Group } | undefined): boolean {
  return (
    read?.group.items.some((item) => typeof item.day === "number") ?? false
  );
}

/** How many days on from the server's the homepage's make-ahead work covers. */
const PREP_DAYS = 7;

/**
 * What the plans read need started from yesterday to a week from the server's
 * day: the browser shows its own day's, and a page left open overnight still
 * has the next. Each plan's days are worked out first, so only one eaten in
 * reach (a thaw or a cure can take a week) has its recipes' steps read.
 */
async function readHomePrep(
  plans: ReadonlyArray<{
    row: GroupListEntry;
    read: { group: Group; resolved: ResolvedGroupItem[] };
  }>,
  serverDay: CalendarDay,
): Promise<PlanTask[]> {
  const from = dayKey(addDays(serverDay, -1));
  const to = dayKey(addDays(serverDay, PREP_DAYS));
  const now = Date.now();
  const found = await Promise.all(
    plans.map(async ({ row, read: { group, resolved } }) => {
      const holiday = await readPlanHoliday(group.tags);
      const when = {
        date: row.date,
        ...(holiday?.rule ? { rule: holiday.rule } : {}),
      };
      const days = rowDays(
        when,
        resolved.map(({ item }) => item),
        now,
      );
      if (!days.some((day) => day && day >= from)) return [];
      return planPrep(
        when,
        resolved.map(({ item, recipe }) => ({
          item,
          ...(recipe && item.recipe !== undefined
            ? {
                recipe: {
                  slug: item.recipe,
                  name: recipe.name,
                  prep: readPrepSteps(
                    recipeOnPath(recipe, item.variation?.picks),
                  ),
                },
              }
            : {}),
        })),
        now,
      )
        .filter(({ start }) => start >= from && start <= to)
        .map((task) => ({ ...task, plan: { slug: row.slug, name: row.name } }));
    }),
  );
  /* A dish on two plans for one day is started once. */
  const tasks = new Map<string, PlanTask>();
  for (const task of found.flat()) {
    if (!tasks.has(task.key)) tasks.set(task.key, task);
  }
  return [...tasks.values()];
}

/** What a plan made from this one starts with (72b), and whether that is the
 * cook's answers or the plan as it stands. */
function againLine(
  { slug, date }: Pick<GroupListEntry, "slug" | "date">,
  { group, resolved }: { group: Group; resolved: ResolvedGroupItem[] },
  lookBacks: readonly PlanLookBack[],
): { line: string; asked: boolean } {
  const lookBack = lookBackOf(
    lookBacks,
    { slug, formerSlugs: group.formerSlugs },
    planDay(date),
  );
  const names = Object.fromEntries(
    resolved.flatMap(({ item, recipe }) =>
      item.recipe && recipe ? [[item.recipe, recipe.name]] : [],
    ),
  );
  return {
    line: nextPlanLine(group.items, lookBack, names),
    asked: lookBack !== undefined,
  };
}

/** What the editor's page adds to the reader's (48e: "editor only"). */
export interface HomepageEditor {
  /** A signed-in editor: plan prompts and the shopping list. */
  signedIn?: boolean;
  /** A model is set up: Ask beside the search field, and the curator. */
  ask?: (field: ReactNode) => ReactNode;
  /** `/curator` with an ask filled in (`curatorHref`), when it is offered. */
  curatorHref?: (prompt: string) => string;
  /**
   * 66a: "Waiting on you (N)" at the date line's end (the editor's
   * `HomeWaitingLink`), when the curator is offered. 65f's field above the
   * band went: the search bar's Ask hands curation asks to `/curator`.
   */
  waiting?: ReactNode;
  /** 72b: the plans looked back on ("How did it go?"), the cook's own. */
  lookBacks?: PlanLookBack[];
}

/**
 * The holidays' plans that may be asked about around the server's day (72b):
 * over, with dishes of their own and no answers yet. The browser's day says
 * which are (`HomeLookBack`).
 */
async function readHowItWent(
  plans: ReadonlyArray<{ row: GroupListEntry; read: { group: Group } }>,
  lookBacks: readonly PlanLookBack[],
  serverDay: CalendarDay,
): Promise<AskedPlan[]> {
  const from = dayKey(addDays(serverDay, -LOOK_BACK_HOME_DAYS - 1));
  const to = dayKey(addDays(serverDay, 1));
  const found = await Promise.all(
    plans.map(async ({ row, read: { group } }) => {
      if (lookBackRows(group.items).length === 0) return [];
      const rule = (await readPlanHoliday(group.tags))?.rule;
      if (!rule) return [];
      const over = planOverDay({ date: row.date, rule }, group.items);
      if (!over || over < from || over > to) return [];
      const { slug, name } = row;
      const { formerSlugs } = group;
      return lookBackOf(lookBacks, { slug, formerSlugs }, over)
        ? []
        : [{ slug, name, over }];
    }),
  );
  return found.flat().sort((a, b) => b.over.localeCompare(a.over));
}

/**
 * The homepage, defined once and re-exported by both apps' `page.tsx` —
 * canvas B (48e), without Tonight since 66a. It reads no session and no
 * inventory itself: the editor's page says what it adds (`editor`), so the
 * reader's parts are the same for every reader.
 *
 * What it reads, and why each read is already a cached one:
 *
 * - the recipe, featured and group **head pages** (42f: a write that dirties
 *   no page leaves them alone; `total` is on the head page);
 * - `/tags`' **board** and the recipes' and groups' whole **by-term maps**
 *   and the **tree** (38a), which Browse, the intents, every holiday's
 *   menu and its plans are computed from — `React.cache` hands the
 *   board's reads back, so the maps are read once;
 * - each holiday's **record** (its pins and description, which pick a
 *   course's lead dish — `homepageFeasts`), `item:tag-terms:<slug>`;
 * - the **plans** shown (`item:groups:<slug>` and their lines' recipes):
 *   the newest, each holiday's newest of each year (67a, `yearLeads`: the
 *   reader's day picks which leads), and the
 *   `DATED_CANDIDATES` latest-dated meal plans, read page by page past
 *   the head, each marked with its shape (`explicitShape`) and whole days;
 *   which are dated entries is the browser's call at render time
 *   (`datedEntry`) — no server clock decides (66a review: a frozen test
 *   clock and the static export read alike).
 *
 * Which holiday is next, which plans are still to come and which recipe
 * shows where are the reader's day's questions (`homepageDay`), answered in the browser: the
 * export is static, and a spec cannot freeze the server's clock (42f's trap).
 */
export async function homepageRoute({
  showShopping = false,
  editor = {},
}: {
  /**
   * The reader is a signed-in editor: the plan panel links the shopping
   * list. Only the editor's page passes it, from its session; the export's
   * never does, so the static build cannot link a page it does not have.
   */
  showShopping?: boolean;
  editor?: HomepageEditor;
} = {}) {
  /*
   * The server's day, for the first render only — the browser replaces it
   * with its own (`useToday`). On the static export this is the build's
   * day, which is exactly why it is never the final answer.
   */
  const serverToday = localDay(new Date());
  const serverDay = dayKey(serverToday);
  const [
    recipeHead,
    featuredHead,
    groupHead,
    board,
    byRecipeTag,
    byGroupTag,
    termTree,
  ] = await Promise.all([
    recipePages.readHead(),
    featuredRecipePages.readHead(),
    groupPages.readHead(),
    readTagBoard(),
    recipeTagReads.byTerm.read(),
    groupTagReads.byTerm.read(),
    tagTermReads.tree.read(),
  ]);
  const holidaySlugs = holidayChildren(termTree);
  const records = await Promise.all(
    holidaySlugs.map((slug) => tagTermReads.items.read(slug)),
  );
  const recordOf = new Map(holidaySlugs.map((slug, i) => [slug, records[i]]));

  const tagTree = board.roots;
  const allFacets = homepageFacets(tagTree, { limit: BROWSE_CHILD_LIMIT });
  /*
   * The intent chips (38a): a term the board draws counts its distinct
   * carriers, aliases included (D2); any other slug, a bare tag, counts
   * from the flat vocabulary of the maps already read.
   */
  const vocabulary = vocabularyOfRows({
    recipeRows: byRecipeTag,
    groupRows: byGroupTag,
    tree: termTree,
  });
  const intents = homepageIntents(
    termTotals([...board.roots, ...board.loose]),
    vocabulary,
  );
  const recipeRows = aliasedRows(termTree, byRecipeTag);
  const groupRows = aliasedRows(termTree, byGroupTag);
  const aliased = new Set(board.aliased);
  /*
   * The flat chips, only for a corpus with no facets: `/tags`' own
   * vocabulary read, after the board rather than beside it, so a site with
   * a hierarchy never expires on the term clouds.
   */
  const tags =
    allFacets.length === 0
      ? (await readTagVocabulary())
          .filter(
            (entry) =>
              !aliased.has(entry.slug) &&
              (entry.count > 0 ||
                recipeRows(entry.slug).length + groupRows(entry.slug).length >
                  0),
          )
          .map((entry) => entry.label)
      : [];

  /*
   * The holidays as menus (48e). A featured holiday term is marked on its
   * row, and Featured leaves it out while the row shows (42f's Df1); the
   * mark comes from the features the list could show (`featureCandidates`).
   */
  const byKey = (key: string) => byRecipeTag?.[key];
  const menus = feastEntries({
    tree: termTree,
    records: (slug) => recordOf.get(slug),
    recipeRows: byKey,
  });
  const feastRecipes = menus.recipes;
  const dated = new Set(menus.feasts.map((feast) => feast.slug));
  const isSeasonal = (entry: (typeof featuredHead.items)[number]) =>
    Boolean(entry.term && dated.has(entry.term));
  const marked = featureCandidates(
    featuredHead.items,
    isSeasonal,
    FEATURED_SIZE,
  );
  /* Twice as many as shown: the day leaves some out (`homepageDay`). */
  const candidates = featureCandidates(
    featuredHead.items,
    isSeasonal,
    FEATURED_SIZE * 2,
  );
  const featuredTerms = new Set(
    marked.flatMap((entry) =>
      entry.term && entry.termLabel ? [entry.term] : [],
    ),
  );
  const feasts = menus.feasts.map((feast) =>
    featuredTerms.has(feast.slug) ? { ...feast, featured: true } : feast,
  );
  /* Browse leaves the holidays root to the menus above it. */
  const facets =
    feasts.length > 0
      ? allFacets.filter((facet) => facet.slug !== HOLIDAYS_ROOT)
      : allFacets;

  /*
   * Each holiday's plans (66a): every group filed under its subtree
   * (`tag:`'s own reach, 43f). Which show, in what order, is the browser's
   * (67a, `holidayPlanYears`); the server reads the lines of each year's
   * newest, any of which may lead (`yearLeads`).
   */
  const feastSlugs = feasts.map((feast) => feast.slug);
  const feastPlans = holidayPlans({
    tree: termTree,
    holidays: feastSlugs,
    groupRows: (key) => byGroupTag?.[key]?.items,
  });
  /*
   * The dated candidates (66a): the latest-dated meal plans, oldest first.
   * The browser keeps the dated entries still to come or on
   * (`upcomingPlans`, `datedEntry`) and the soonest of those.
   */
  const candidateRows = await readDatedCandidates(groupHead);

  const courses = courseLabels(tagTree, recipeRows);
  const freshRows = recipeHead.items as MassagedRecipeEntry[];
  /* 47h: twice six candidates; the day shows six no section above shows. */
  const recipes: NewRecipe[] = freshRows
    .slice(0, STRIP_SIZE * 2)
    .map((recipe) => {
      const course = courses.get(recipe.slug);
      return course ? { ...recipe, course } : recipe;
    });

  /*
   * Featured's cards (22g): a dangling one keeps its slot as a placeholder
   * (the browser cuts after leaving out what the page shows); a term's
   * counts and picture come from the maps above, a plan's record is one
   * cached read, a recipe's course from the tree.
   */
  async function featuredEntries(): Promise<FeaturedStripEntry[]> {
    return Promise.all(
      candidates.map(async (entry): Promise<FeaturedStripEntry> => {
        if (!entry.recipeName && !entry.groupName && !entry.termLabel) {
          return { kind: "dangling", date: entry.date };
        }
        if (entry.term && entry.termLabel) {
          const node = findTermNode(tagTree, entry.term) ?? {
            slug: entry.term,
            children: [],
          };
          return {
            kind: "term",
            slug: entry.term,
            label: entry.termLabel,
            ...(entry.termImage ? { image: entry.termImage } : {}),
            date: entry.date,
            ...(dated.has(entry.term) ? { holiday: true } : {}),
            summary: termSummary(
              { ...node, image: entry.termImage },
              recipeRows,
              groupRows,
            ),
          };
        }
        if (entry.group && entry.groupName) {
          const group = await groupItems
            .read(entry.group)
            .catch(() => undefined);
          return {
            kind: "group",
            slug: entry.group,
            name: entry.groupName,
            groupKind: entry.groupKind,
            date: entry.date,
            ...(group?.image ? { image: group.image } : {}),
            ...(group ? { items: group.items } : {}),
          };
        }
        const course = courses.get(entry.recipe!);
        return {
          kind: "recipe",
          recipe: {
            slug: entry.recipe!,
            date: entry.date,
            name: entry.recipeName!,
            image: entry.recipeImage,
          } satisfies MassagedRecipeEntry,
          ...(course ? { meta: course } : {}),
        };
      }),
    );
  }

  /*
   * 67a review: only the years a reader's day can pick — the highest, and
   * from two before the server's next occurrence on (a static export is
   * read for a while after its build day; the order is still the
   * browser's).
   */
  const leadRows = feastPlans.map(({ filed }, index) => {
    const rule = feasts[index].rule;
    const next = nextOccurrence(rule, serverToday)?.year ?? serverToday.year;
    return yearLeads(filed, rule, next - 2);
  });
  const [featured, planLines, feastLeads, candidateReads] = await Promise.all([
    featuredEntries(),
    readPlanLines(groupHead.items[0]),
    Promise.all(
      leadRows.map((rows) => Promise.all(rows.map((row) => readPlan(row)))),
    ),
    Promise.all(candidateRows.map((row) => readPlan(row))),
  ]);
  const datedFound = candidateRows.flatMap((row, index) => {
    const read = candidateReads[index];
    return read ? [{ row, read }] : [];
  });
  const prep = editor.signedIn
    ? await readHomePrep(datedFound, serverToday)
    : [];
  const howItWent = editor.lookBacks
    ? await readHowItWent(datedFound, editor.lookBacks, serverToday)
    : [];

  /*
   * The plans that may lead Next up with their recipes (`mayLead`): these
   * hand over every line, and larger pictures; the rest only a strip's. From
   * the day before the server's, since a reader may be a time zone behind.
   */
  const leading = new Set(
    feastPlans.flatMap(({ filed }, index) => [
      ...mayLead(filed, feasts[index].rule, addDays(serverToday, -1)),
    ]),
  );

  /* What a plan's row is when it doesn't say: a plan, a drink, or its course. */
  const drinks = new Set(
    subtreeKeys(termTree, DRINK_ROOT).flatMap((key) =>
      (byKey(key)?.items ?? []).map((recipe) => recipe.slug),
    ),
  );
  const lineLabel = (line: PlanLine): string | undefined => {
    if (line.label) return line.label;
    if (!line.recipe) return "Plan";
    return drinks.has(line.recipe.slug)
      ? "Drinks"
      : courses.get(line.recipe.slug);
  };

  /* Every plan the page may show, by slug: name, count, days and lines. */
  const planViews: Record<string, PlanView> = {};
  const viewOf = (
    row: GroupListEntry,
    read?: {
      group: Group;
      lines: PlanLine[];
      resolved: ResolvedGroupItem[];
    },
  ): PlanView => {
    const span = read
      ? planSpan(row.date, read.group.items)
      : { start: planDay(row.date), end: planDay(row.date) };
    return {
      slug: row.slug,
      name: row.name,
      /* 66a review: whether it is dated is the browser's call. */
      date: row.date,
      ...(explicitShape(row.date) ? { shape: true } : {}),
      ...(wholeDay(read) ? { wholeDay: true } : {}),
      count: groupCountLabel(
        row.itemCount - (row.groupCount ?? 0),
        row.groupCount ?? 0,
      ),
      ...span,
      ...(read && editor.lookBacks
        ? { again: againLine(row, read, editor.lookBacks) }
        : {}),
      ...(read
        ? {
            lines: (leading.has(row.slug)
              ? distinctLines(read.lines)
              : read.lines.slice(0, STRIP_LINES)
            ).map((line) => {
              const label = leading.has(row.slug) ? lineLabel(line) : undefined;
              return {
                href: line.href,
                name: line.name,
                ...(line.recipe ? { slug: line.recipe.slug } : {}),
                ...(label ? { label } : {}),
              };
            }),
          }
        : {}),
    };
  };
  /* A view read with its lines is never replaced by one without (66a
   * review: a plan leading one holiday and listed under another). */
  const keepView = (view: PlanView) => {
    if (!planViews[view.slug]?.lines || view.lines) {
      planViews[view.slug] = view;
    }
    return planViews[view.slug];
  };
  feastPlans.forEach(({ filed }, index) => {
    const leads = new Map(
      leadRows[index].map((row, at) => [row.slug, feastLeads[index][at]]),
    );
    for (const row of filed) keepView(viewOf(row, leads.get(row.slug)));
  });
  const datedPlans: DayPlan[] = datedFound.map(({ row, read }) => {
    const view = keepView(viewOf(row, read));
    return {
      slug: row.slug,
      date: row.date,
      ...(view.shape ? { shape: true } : {}),
      ...(view.wholeDay ? { wholeDay: true } : {}),
      start: view.start,
      end: view.end,
      holidays: holidaysOfPlan(
        row.slug,
        feastSlugs,
        feastPlans.map(({ filed }) => filed),
      ),
    };
  });

  /*
   * The pictures any island may show, rendered here (an image transform is
   * a server's job) and handed down once by slug: small squares for the
   * holidays' top recipes and the plans' lines; larger ones for the course
   * candidates and the recipes of a plan that may lead. A recipe without a
   * photo gets its monogram in the island.
   */
  const small = new Map<string, { image?: string; name: string }>();
  const large = new Map<string, { image?: string; name: string }>();
  for (const feast of feasts) {
    for (const slug of feast.top) {
      const recipe = feastRecipes.get(slug);
      if (recipe) small.set(slug, recipe);
    }
    for (const slug of feast.cards.flatMap((card) => card.picks)) {
      const recipe = feastRecipes.get(slug);
      if (recipe) large.set(slug, recipe);
    }
  }
  const shownReads = [
    ...leadRows.flatMap((rows, index) =>
      rows.map((row, at) => ({ row, read: feastLeads[index][at] })),
    ),
    ...datedFound,
  ];
  for (const { row, read } of shownReads) {
    if (!read) continue;
    /* As many as a plan's strip shows (`planThumbs`), or as Next up does. */
    for (const line of read.lines.slice(0, STRIP_LINES)) {
      if (line.recipe) {
        small.set(line.recipe.slug, { ...line.recipe, name: line.name });
      }
    }
    if (!leading.has(row.slug)) continue;
    for (const line of distinctLines(read.lines).slice(0, LEAD_LINES)) {
      if (line.recipe) {
        large.set(line.recipe.slug, { ...line.recipe, name: line.name });
      }
    }
  }
  const thumbs: Record<string, ReactNode> = {};
  for (const [slug, { image, name }] of small) {
    if (image) {
      thumbs[slug] = <RecipeThumb slug={slug} image={image} name={name} />;
    }
  }
  const cards: Record<string, ReactNode> = {};
  for (const [slug, { image, name }] of large) {
    if (image) {
      cards[slug] = (
        <RecipeThumb slug={slug} image={image} name={name} size="card" />
      );
    }
  }
  const names: Record<string, string> = {};
  for (const [slug, { name }] of [...small, ...large]) names[slug] = name;

  const feastViews: FeastView[] = feasts.map((feast, index) => {
    const { filed } = feastPlans[index];
    const picks = feast.cards.flatMap((card) =>
      card.picks[0] ? [{ recipe: card.picks[0], label: card.label }] : [],
    );
    const courseWords = feast.cards
      .map((card) => card.label.toLowerCase())
      .join(", ");
    return {
      slug: feast.slug,
      rule: feast.rule,
      label: feast.label,
      counts: feastCounts(feast.counts, feast.featured),
      cards: feast.cards,
      also: feast.also,
      top: feast.top,
      plans: filed.map((plan) => plan.slug),
      ...(editor.signedIn
        ? {
            startPlan: {
              name: feast.label,
              tags: [feast.slug],
              items: picks,
            },
          }
        : {}),
      ...(editor.signedIn && editor.curatorHref
        ? {
            curatorHref: editor.curatorHref(
              `Plan ${feast.label} from its menu on this site (${courseWords}) as a meal plan tagged ${feast.slug}.`,
            ),
          }
        : {}),
    };
  });

  return (
    <Homepage
      intents={intents}
      recipeCount={recipeHead.total}
      serverDay={serverDay}
      ask={editor.ask}
      waiting={editor.waiting}
      feasts={feastViews}
      plans={planViews}
      datedPlans={datedPlans}
      names={names}
      thumbs={thumbs}
      cards={cards}
      featured={featured}
      featuredLimit={FEATURED_SIZE}
      plan={groupHead.items[0]}
      planLines={planLines}
      showShopping={showShopping}
      prep={prep}
      howItWent={howItWent}
      recipes={recipes}
      batches={freshBatches(freshRows, termTree)}
      cuisines={freshCuisines(freshRows, termTree)}
      freshLimit={STRIP_SIZE}
      moreRecipes={recipeHead.total > STRIP_SIZE}
      facets={facets}
      tags={tags}
    />
  );
}

export default homepageRoute;
