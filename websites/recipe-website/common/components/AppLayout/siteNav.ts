import type { ComponentType } from "react";
import {
  BookOpenIcon,
  BookmarkIcon,
  CalendarDaysIcon,
  CalendarHeartIcon,
  CookingPotIcon,
  LightbulbIcon,
  MartiniIcon,
  SearchIcon,
  ShoppingCartIcon,
} from "lucide-react";
import { IN_SEASON_HREF } from "../InSeason/shared";

/**
 * The site's own destinations (usability pass, U2 — the design's new
 * navigation): what the masthead lists, what the phone tab bar picks from,
 * and what the footer's default Browse column links. One list, so the three
 * cannot drift.
 *
 * URLs never changed; labels did. `/groups` reads "Plans" (groups are meal
 * plans now) and `/bookmarks` reads "Saved" (the verb people use). "Home" is
 * gone: the wordmark links home.
 */
export interface SiteNavItem {
  /** The label in the masthead, the sheet and the footer. */
  name: string;
  href: string;
  icon: ComponentType<{ className?: string }>;
  /** A shorter label for tight spots: the phone tab, the narrow masthead. */
  shortName?: string;
  /**
   * In the phone's bottom bar until the reader picks their own four
   * (`phoneBarItems`). What isn't in the bar lives in the sheet.
   */
  tab?: boolean;
  /** Signed-in only — the page itself sends a guest to sign in. */
  ownerOnly?: boolean;
  /**
   * 66d2: an owner-only destination every reader of the static export has
   * (the export's shopping lists are kept in the browser).
   */
  inExport?: boolean;
  /** Drawn in the accent: the one destination the design promotes. */
  promoted?: boolean;
}

export const SHOPPING_HREF = "/shopping";

export const SITE_NAV: SiteNavItem[] = [
  { name: "Recipes", href: "/recipes", icon: BookOpenIcon, tab: true },
  { name: "Drinks", href: "/drinks", icon: MartiniIcon, tab: true },
  {
    name: "What can I make?",
    shortName: "Make",
    href: "/make",
    icon: CookingPotIcon,
    tab: true,
    promoted: true,
  },
  { name: "Plans", href: "/groups", icon: CalendarDaysIcon },
  /* In the editor, signed in only: the shopping list lives in the content
   * repo and its page redirects a guest to sign in. 66d2: the export keeps
   * each reader's lists in their own browser, so there every reader has it
   * (`inExport`). */
  {
    name: "Shopping",
    href: SHOPPING_HREF,
    icon: ShoppingCartIcon,
    ownerOnly: true,
    inExport: true,
  },
  { name: "Saved", href: "/bookmarks", icon: BookmarkIcon, tab: true },
];

/**
 * Which app this is: the editor's build sets `NEXT_PUBLIC_RECIPE_APP=editor`
 * (as `useInventory` reads it); the static export leaves it unset.
 */
const IN_EXPORT = process.env.NEXT_PUBLIC_RECIPE_APP !== "editor";

/**
 * In season (`/in-season`), which the editor links from Plans, and
 * 67b: Suggestions without a model (`/suggest`), the export's own page — in
 * its footer only: the masthead's row is full at `md` and a new entry would
 * move every full-page baseline (66b's Db4). The editor's footer has none
 * here; its Suggestions open the curator's builder, owner-only (66e).
 */
export const SUGGEST_HREF = "/suggest";

export function exportFooterItems(
  inExport: boolean = IN_EXPORT,
): Array<{ name: string; href: string }> {
  return inExport
    ? [
        { name: "In season", href: IN_SEASON_HREF },
        { name: "Suggestions", href: SUGGEST_HREF },
      ]
    : [];
}

/**
 * The destinations a viewer sees: every item, less owner ones for a guest —
 * except, on the export, the ones it has for every reader (66d2).
 */
export function siteNavFor(
  isOwner: boolean,
  inExport: boolean = IN_EXPORT,
): SiteNavItem[] {
  return SITE_NAV.filter(
    (item) => isOwner || !item.ownerOnly || (inExport && item.inExport),
  );
}

/** How many destinations the phone's bottom bar holds, the app's Tabs apart. */
export const PHONE_BAR_SIZE = 4;

/**
 * The bar's order, whatever is picked: a tab never moves because another was
 * ticked later. The four `tab` ones keep the order they always had.
 */
const PHONE_BAR_ORDER = [
  "/recipes",
  "/drinks",
  "/groups",
  "/shopping",
  "/make",
  "/bookmarks",
];

/** What this viewer may put in the bottom bar: only pages they can open. */
export function phoneBarChoices(
  isOwner: boolean,
  inExport: boolean = IN_EXPORT,
): SiteNavItem[] {
  return siteNavFor(isOwner, inExport).sort(
    (a, b) => PHONE_BAR_ORDER.indexOf(a.href) - PHONE_BAR_ORDER.indexOf(b.href),
  );
}

/**
 * The bottom bar for this viewer: the pages picked on this device (`phoneBar`
 * in `state/kinds.ts`), or the four it starts with. A picked page they can't
 * open (Shopping, signed out) gives its place to one of those four.
 */
export function phoneBarItems(
  picked: readonly string[] | undefined,
  isOwner: boolean,
  inExport: boolean = IN_EXPORT,
): SiteNavItem[] {
  const choices = phoneBarChoices(isOwner, inExport);
  const wanted = picked?.length
    ? picked.slice(0, PHONE_BAR_SIZE)
    : choices.filter((item) => item.tab).map((item) => item.href);
  const shown = new Set(
    wanted.filter((href) => choices.some((item) => item.href === href)),
  );
  for (const item of choices) {
    if (shown.size < wanted.length && item.tab) shown.add(item.href);
  }
  return choices.filter((item) => shown.has(item.href));
}

/**
 * The almanac (42e), on a site that has holidays: the footer's default
 * Browse column, the menu sheet and — from `xl`, since six destinations
 * already fill the row at `md` — the masthead (47h). A site without a
 * `holidays` root (every fixture but a few) keeps the masthead it had, so
 * its full-page baselines do not move.
 */
export const HOLIDAYS_HREF = "/holidays";

/** The Holidays destination (47h). */
export const HOLIDAYS_ITEM: SiteNavItem = {
  name: "Holidays",
  href: HOLIDAYS_HREF,
  icon: CalendarHeartIcon,
};

/** `items` with Holidays after Drinks when the site has holidays (47h). */
export function withHolidaysItem(
  items: SiteNavItem[],
  hasHolidays: boolean,
): SiteNavItem[] {
  if (!hasHolidays) return items;
  const at = items.findIndex((item) => item.href === "/drinks") + 1;
  return [...items.slice(0, at), HOLIDAYS_ITEM, ...items.slice(at)];
}

/** Leading glyphs by href, for links built from menu data (the footer). */
export const NAV_ICONS: Record<
  string,
  ComponentType<{ className?: string }>
> = {
  ...Object.fromEntries(SITE_NAV.map((item) => [item.href, item.icon])),
  "/search": SearchIcon,
  [SUGGEST_HREF]: LightbulbIcon,
  [HOLIDAYS_HREF]: CalendarHeartIcon,
};

/**
 * Is `href` the page at `pathname`? Its own numbered pages count
 * (`/recipes/3`, `/groups/2`); a recipe or a plan of its own (`/recipe/x`,
 * `/group/x`) does not — `aria-current="page"` claims the page, not a section.
 */
export function isCurrentPath(pathname: string | null, href: string): boolean {
  if (!pathname) return false;
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * The pages a destination is the *section* of, though not the page (43p1,
 * 42j's finding): a plan of its own is in Plans.
 */
const SECTIONS: Record<string, readonly string[]> = {
  "/groups": ["/group/"],
};

/**
 * `aria-current` for a destination: `"page"` on its page (`isCurrentPath`),
 * `"true"` on a page in its section (`/group/x` in Plans), else nothing —
 * so the masthead marks where the reader is without claiming the page.
 */
export function navCurrent(
  pathname: string | null,
  href: string,
): "page" | "true" | undefined {
  if (isCurrentPath(pathname, href)) return "page";
  if (
    pathname &&
    SECTIONS[href]?.some((prefix) => pathname.startsWith(prefix))
  ) {
    return "true";
  }
  return undefined;
}
