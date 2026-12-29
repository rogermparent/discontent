import type { ComponentType } from "react";
import {
  BookOpen,
  Home,
  Search,
  Bookmark,
  UtensilsCrossed,
  Star,
  CalendarDays,
  Martini,
  CalendarHeart,
  Store,
  Palette,
  CopyMinus,
  ListTree,
  FileText,
  RefreshCw,
  Download,
  Wrench,
  UserRound,
  UsersRound,
  FilePlus,
  Columns2,
  CookingPot,
  NotebookPen,
  Refrigerator,
  ShoppingCart,
  Bot,
  Sparkles,
  History,
  Carrot,
} from "lucide-react";
import { IN_SEASON_HREF } from "../InSeason/shared";

export type DestinationGroup = "Browse" | "Setup" | "Content" | "System";

export interface NavDestination {
  name: string;
  href: string;
  icon: ComponentType<{ className?: string }>;
  group: DestinationGroup;
  /** Rendered only when the viewer is the site owner (signed-in editor). */
  ownerOnly?: boolean;
  /** Left out until something is typed: found by name, never offered. */
  typedOnly?: boolean;
  /** Extra terms folded into the palette's substring match. */
  keywords?: string[];
}

/**
 * The palette's static "Go to" destinations: reader routes always, owner routes
 * only when signed in. The owner entries intentionally *duplicate* editor's
 * `SettingsNav` `NAV_GROUPS` (same labels + icons) rather than importing them —
 * this module lives in `common/` (shared with the static `export` app), and
 * importing editor code here would invert the dependency so `export` couldn't
 * build. A later PR can flip it (editor→common is allowed) and have `SettingsNav`
 * read the owner subset from here. Keep the two lists in sync until then.
 */
export const NAV_DESTINATIONS: NavDestination[] = [
  // Reader destinations — present in both apps.
  { name: "Home", href: "/", icon: Home, group: "Browse", keywords: ["index"] },
  {
    name: "Search",
    href: "/search",
    icon: Search,
    group: "Browse",
    keywords: ["find", "recipes"],
  },
  /* Labels follow the masthead (U2): "Saved" and "Plans", with the old
   * names kept as keywords so a reader who types them still lands. */
  {
    name: "Saved",
    href: "/bookmarks",
    icon: Bookmark,
    group: "Browse",
    keywords: ["bookmarks", "favorites"],
  },
  {
    name: "All recipes",
    href: "/recipes",
    icon: UtensilsCrossed,
    group: "Browse",
    keywords: ["list", "browse"],
  },
  {
    name: "Featured recipes",
    href: "/featured-recipes",
    icon: Star,
    group: "Browse",
    keywords: ["highlights"],
  },
  {
    name: "Plans",
    href: "/groups",
    icon: CalendarDays,
    group: "Browse",
    keywords: [
      "groups",
      "meal plan",
      "meal plans",
      "collection",
      "collections",
    ],
  },
  {
    name: "Drinks",
    href: "/drinks",
    icon: Martini,
    group: "Browse",
    keywords: ["bar", "cocktails", "mix", "spirits"],
  },
  /* The almanac (42e), and each holiday's menu under it (46e). */
  {
    name: "Holidays",
    href: "/holidays",
    icon: CalendarHeart,
    group: "Browse",
    keywords: ["almanac", "holiday", "seasonal", "calendar", "menus"],
  },
  /* The month's produce; Plans, and the public footer, link it. */
  {
    name: "In season",
    href: IN_SEASON_HREF,
    icon: Carrot,
    group: "Browse",
    typedOnly: true,
    keywords: ["season", "seasonal", "produce", "fruit", "vegetables", "fresh"],
  },
  {
    name: "What can I make?",
    href: "/make",
    icon: CookingPot,
    group: "Browse",
    keywords: ["make", "inventory", "on hand", "pantry"],
  },
  /* Found by name: the way in for most is a button beside the recipes. */
  {
    name: "Compare recipes",
    href: "/compare",
    icon: Columns2,
    group: "Browse",
    typedOnly: true,
    keywords: ["side by side", "versus", "vs", "difference"],
  },
  /* The editor's shared shopping list (35d): signed-in only, like its page. */
  {
    name: "Shopping list",
    href: "/shopping",
    icon: ShoppingCart,
    group: "Browse",
    ownerOnly: true,
    keywords: ["groceries", "shop", "buy", "store", "list"],
  },
  /* What is in the fridge and the freezer: the cook's own, editor only. */
  {
    name: "Leftovers",
    href: "/leftovers",
    icon: Refrigerator,
    group: "Browse",
    ownerOnly: true,
    keywords: ["fridge", "freezer", "eat by", "frozen", "put away"],
  },
  /* The Made it log by month (72c): the cook's own, editor only. */
  {
    name: "Kitchen diary",
    href: "/made",
    icon: NotebookPen,
    group: "Browse",
    ownerOnly: true,
    keywords: ["made it", "cooked", "photos", "log"],
  },
  /* A page for the turn of the year, so not a row all year round. */
  {
    name: "Your year in the kitchen",
    href: "/year",
    icon: History,
    group: "Browse",
    ownerOnly: true,
    typedOnly: true,
    keywords: ["looking back", "year in review", "recap"],
  },

  // Owner destinations — mirror editor's SettingsNav (NAV_GROUPS).
  {
    name: "New Recipe",
    href: "/new-recipe",
    icon: FilePlus,
    group: "Content",
    ownerOnly: true,
    keywords: ["create", "add"],
  },
  /* Now and then, not every day: found by name. */
  {
    name: "Recipes you have twice",
    href: "/duplicates",
    icon: CopyMinus,
    group: "Content",
    ownerOnly: true,
    typedOnly: true,
    keywords: ["duplicates", "duplicate recipes", "copies", "merge", "same"],
  },
  {
    name: "Your cookbooks",
    href: "/books",
    icon: BookOpen,
    group: "Content",
    ownerOnly: true,
    typedOnly: true,
    keywords: ["books", "paper", "shelf"],
  },
  {
    name: "Site details",
    href: "/settings",
    icon: Store,
    group: "Setup",
    ownerOnly: true,
    keywords: ["settings"],
  },
  {
    name: "Appearance",
    href: "/settings/theme",
    icon: Palette,
    group: "Setup",
    ownerOnly: true,
    keywords: ["theme", "colors", "settings"],
  },
  {
    name: "Navigation",
    href: "/menus",
    icon: ListTree,
    group: "Content",
    ownerOnly: true,
    keywords: ["menus", "links"],
  },
  {
    name: "Pages",
    href: "/pages",
    icon: FileText,
    group: "Content",
    ownerOnly: true,
  },
  {
    name: "Sync & upkeep",
    href: "/git",
    icon: RefreshCw,
    group: "System",
    ownerOnly: true,
    keywords: [
      "content sync",
      "git",
      "commit",
      "push",
      "pull",
      "mirror",
      "maintenance",
      "reindex",
      "rebuild",
    ],
  },
  {
    name: "Export",
    href: "/export",
    icon: Download,
    group: "System",
    ownerOnly: true,
    keywords: ["static", "build"],
  },
  {
    name: "Tools",
    href: "/settings/tools",
    icon: Wrench,
    group: "System",
    ownerOnly: true,
    keywords: ["settings", "yt-dlp"],
  },
  {
    name: "People",
    href: "/settings/people",
    icon: UsersRound,
    group: "System",
    ownerOnly: true,
    keywords: [
      "invite",
      "accounts",
      "users",
      "add someone",
      "forgot password",
      "reset link",
    ],
  },
  {
    name: "Account & devices",
    href: "/settings/account",
    icon: UserRound,
    group: "System",
    ownerOnly: true,
    keywords: [
      "sign out",
      "sessions",
      "change password",
      "api tokens",
      "token",
      "devices",
    ],
  },
];

/**
 * The curator (44d): the editor's, signed in, with a model set up — so not
 * in the static list above, whose owner rows show whenever the owner is
 * signed in. The palette adds it after New Recipe once the editor's Ask
 * slot registers a curator hand-off (`PaletteAskHandler.curator`).
 */
export const CURATOR_DESTINATION: NavDestination = {
  name: "Curator",
  href: "/curator",
  icon: Bot,
  group: "Content",
  ownerOnly: true,
  keywords: ["agent", "assistant", "fetch", "import"],
};

/**
 * Suggestions (66b): the curator's ready asks and Tonight's ideas, on
 * `/curator` itself (`/suggest` redirects there) — so it follows the
 * curator's rule and sits after it.
 */
export const SUGGEST_DESTINATION: NavDestination = {
  name: "Suggestions",
  href: "/suggest",
  icon: Sparkles,
  group: "Content",
  ownerOnly: true,
  keywords: ["tonight", "ideas", "suggest"],
};
