/**
 * Read a roundup ("meta-list") page: which recipes it lists (epic 34, D11).
 *
 * A roundup — "40+ Thanksgiving Pie Recipes", "Top Christmas Cookies" — is an
 * article whose body is a list of links to recipe pages. This module turns its
 * HTML into `{title, items: [{url, name, image?}]}` and fetches nothing; the
 * curation layer's `inspectList` / `importList` (`editor/controller/curation/
 * importList.ts`) fetch, mark what the corpus already has and import.
 *
 * Two sources, in order:
 *
 * 1. **schema.org `ItemList` JSON-LD** — what WP Recipe Maker and Tasty
 *    Roundups emit for a roundup, in a Yoast `@graph` or on its own. Its order
 *    is the list's order. It often carries only URLs (Sally's does), so names
 *    and pictures still come from the body.
 * 2. **Recipe links in the article body**, when there is no ItemList: links in
 *    the article's content (`.entry-content`, else `<article>`, `<main>`,
 *    `<body>`), with navigation, category/tag/author, comment, share,
 *    pagination, print and affiliate links dropped and every URL deduped by
 *    its canonical form. When at least three of them look like list entries —
 *    a picture inside the link, or a heading of their own — only those are
 *    kept: a roundup presents its items, and the inline "my favourite pie
 *    crust" links in its prose are not items. Same-site links come first.
 *
 * Pure, Node-safe and fixture-tested (`test/roundupPage.test.ts`): the hast
 * parser `pageMetadata.ts` uses, and no I/O.
 */
import { fromHtml } from "hast-util-from-html";
import type { Element, Root } from "hast";
import { getDomain } from "tldts";
import { parseJsonLd } from "./pageMetadata";
import { isPrivateHost } from "./privateHost";
import { COMMENT_PAGE, sourceUrlKey } from "./sourceUrlKey";
import {
  articleRoot,
  attr,
  classes,
  elements,
  textOf,
  walk,
  type Parent,
} from "./hastQuery";

export interface RoundupLink {
  /** The canonical URL: no query, no fragment, no `comment-page-N`. */
  url: string;
  name: string;
  image?: string;
}

/**
 * Where `items` came from: the page's schema.org `ItemList`, the links in
 * its article body, or (62l) the post cards of a category or archive page.
 */
export type RoundupSource = "itemlist" | "links" | "archive";

/**
 * 62l: an archive page's pagination, when it goes on past this page. Only
 * this page is read (Dl2); `next` is a list page of its own, to inspect or
 * import the same way.
 */
export interface RoundupPages {
  /** This page's number: 1 unless its URL names one (`/page/3/`). */
  page: number;
  /** The highest page number the pagination links name, when they name one. */
  last?: number;
  /** The next page's URL. */
  next: string;
}

export interface ParsedRoundup {
  /** The roundup's own title: its `<h1>`, else `og:title`, else `<title>`. */
  title?: string;
  canonical?: string;
  source?: RoundupSource;
  items: RoundupLink[];
  /** Why `items` is empty, when it is. */
  reason?: string;
  /** The page has a schema.org Recipe node of its own. */
  hasRecipe: boolean;
  /** 62l: more pages of this list, not read. */
  pages?: RoundupPages;
}

/** Fewer body links than this is not a list. */
export const MIN_LINK_ITEMS = 3;

/**
 * 62l: same-site post cards it takes for a page with no other sign of being
 * a list (no archive path, `CollectionPage` or archive body class) to be
 * read as one — more than a recipe page's "you may also like" row.
 */
export const MIN_ARCHIVE_CARDS = 6;

/* ------------------------------------------------------------------ */
/* URLs                                                                */
/* ------------------------------------------------------------------ */

/**
 * The URL a list item is known by: absolute http(s), no query string, no
 * fragment and no `comment-page-N` segment. `undefined` for anything else
 * (`mailto:`, `javascript:`, a bare `#…`).
 */
export function canonicalItemUrl(
  raw: string | undefined,
  base: string,
): string | undefined {
  if (!raw) return;
  let url: URL;
  try {
    url = new URL(raw.trim(), base);
  } catch {
    return;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return;
  url.hash = "";
  url.search = "";
  url.pathname = url.pathname.replace(COMMENT_PAGE, "") || "/";
  return url.href;
}

/* `sourceUrlKey` (with `COMMENT_PAGE`) lives in `./sourceUrlKey`, light
 * enough for a client component (57d); re-exported here. */
export { sourceUrlKey };

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

/**
 * Registrable domains that are shared hosting: each subdomain is someone
 * else's site (a Jetpack image CDN host, a wordpress.com blog), and the
 * public-suffix list does not say so. `paceKey` keys such a host by itself.
 */
const SHARED_HOSTS = new Set(["wp.com", "wordpress.com"]);

/**
 * `url`'s host, lowercased and without a trailing dot — or, when it is not
 * a name a public-suffix list can read (an IP address, a single label like
 * `localhost`), the host *with its port*, which keeps two local fixture
 * servers apart. `undefined` for something that is not a URL.
 */
function hostOf(
  raw: string,
): { name: string } | { literal: string } | undefined {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return;
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (
    IPV4.test(host) ||
    host.includes(":") ||
    host.startsWith("[") ||
    !host.includes(".")
  ) {
    return { literal: url.host.toLowerCase() };
  }
  return { name: host };
}

/**
 * The site a host belongs to, for the page parsers (share targets, a
 * roundup's same-site-first order): its registrable domain by the
 * public-suffix list's ICANN section (`tldts`, 39e De1), so
 * `cdn.example.com` and `www.example.com` are one site and
 * `bbcgoodfood.co.uk` is not `co.uk`. A CDN on a shared suffix
 * (`*.cloudfront.net`) is still one site here — which only the pacer must
 * not do (`paceKey`). An IP address or a single-label host (`localhost`) is
 * its own site, port included.
 */
export function siteKey(raw: string): string | undefined {
  const host = hostOf(raw);
  if (!host) return;
  if ("literal" in host) return host.literal;
  return getDomain(host.name, { extractHostname: false }) ?? host.name;
}

/**
 * The site a request is paced and dropped under (30-D5; 38-Db6; 39e De1):
 * its **registrable domain**, by the whole public-suffix list (`tldts`,
 * private section included) — so `a.example.co.uk` ≡ `b.example.co.uk` ≡
 * `example.co.uk`, and `www.x.com` ≡ `cdn.x.com` ≡ `x.com`, but
 * `example.co.uk` ≢ `other.co.uk`, and `d1.cloudfront.net`,
 * `me.github.io` or `me.blogspot.com` are each their own. A host on a
 * shared host the list doesn't know (`SHARED_HOSTS`: `i0.wp.com`, a
 * wordpress.com blog) is keyed by the host itself, less a leading `www.`,
 * as is a host that is itself a public suffix. An IP address or a
 * single-label host keeps its port.
 *
 * Why it matters (38b): a drop is the machine's and outlives the process,
 * so a key that reaches too far (every `.co.uk` site, every Jetpack image)
 * stops sites that never refused anything; one that reaches too little
 * paces one site's hosts apart.
 */
export function paceKey(raw: string): string | undefined {
  const host = hostOf(raw);
  if (!host) return;
  if ("literal" in host) return host.literal;
  const domain = getDomain(host.name, {
    allowPrivateDomains: true,
    extractHostname: false,
  });
  if (domain && !SHARED_HOSTS.has(domain)) return domain;
  return host.name.replace(/^www\.(?=[^.]+\.)/, "");
}

/**
 * Blog platforms whose every subdomain is someone's own blog, beyond what
 * the public-suffix list's private section says (`SHARED_HOSTS` and
 * Substack): `registrableDomain` keeps such a host whole.
 */
const BLOG_PLATFORMS = new Set([...SHARED_HOSTS, "substack.com"]);

/**
 * A bare host name's registrable domain by the whole public-suffix list,
 * its private section too, or `undefined` for an IP address, a single label
 * or a public suffix itself (51g: the preferred-sources check). 53b review:
 * one hosted blog is its own site — `myblog.blogspot.com` and `x.github.io`
 * by the list, `x.wordpress.com` and `x.substack.com` by `BLOG_PLATFORMS`
 * (less a leading `www.`) — so a preferred blog never trusts every blog of
 * its platform, and a bare platform (`blogspot.com`, `wordpress.com`) is no
 * site at all.
 */
export function registrableDomain(host: string): string | undefined {
  const domain = getDomain(host, {
    allowPrivateDomains: true,
    extractHostname: false,
  });
  if (!domain || !BLOG_PLATFORMS.has(domain)) return domain ?? undefined;
  const own = host.replace(/^www\./, "");
  return own === domain ? undefined : own;
}

/** Path segments that name an archive, an account page or a utility, not a recipe. */
const SKIP_SEGMENTS = new Set([
  "about",
  "about-us",
  "accessibility",
  "accessibility-statement",
  "account",
  "author",
  "authors",
  "cart",
  "categories",
  "category",
  "checkout",
  "comments",
  "contact",
  "contact-us",
  "disclosure",
  "disclosure-policy",
  "feed",
  "ingredient-index",
  "login",
  "my-account",
  "newsletter",
  "page",
  "print",
  "privacy",
  "privacy-policy",
  "recipe-index",
  "search",
  "shop",
  "subscribe",
  "tag",
  "tags",
  "terms",
  "wp-admin",
  "wp-content",
  "wp-json",
  "wp-login.php",
  "wprm_print",
]);

const FILE_EXTENSION = /\.(jpe?g|png|gif|webp|avif|svg|pdf|mp4|zip)$/i;

/** Share targets, social sites and affiliate redirectors, by `siteKey`. */
const SKIP_SITES = new Set([
  "a.co",
  "akismet.com",
  "amzn.com",
  "amzn.to",
  "anrdoezrs.net",
  "awin1.com",
  "bit.ly",
  "ck.page",
  "dpbolvw.net",
  "facebook.com",
  "flipboard.com",
  "google.com",
  "gravatar.com",
  "instagram.com",
  "jdoqocy.com",
  "kqzyfj.com",
  "liketk.it",
  "linkedin.com",
  "linksynergy.com",
  "pin.it",
  "pinterest.com",
  "reddit.com",
  "rstyle.me",
  "shareasale.com",
  "shopstyle.com",
  "skimresources.com",
  "t.co",
  "threads.net",
  "tiktok.com",
  "tkqlhce.com",
  "twitter.com",
  "whatsapp.com",
  "wordpress.org",
  "x.com",
  "youtu.be",
  "youtube.com",
  "yummly.com",
]);

/* `isPrivateHost` lives in `privateHost.ts` since 46a, so the SSRF guard
 * can load it without the page parsers; it is re-exported here. */
export { isPrivateHost };

interface SkipContext {
  /** The page's own keys (its URL, its canonical): self-links. */
  pageKeys: Set<string>;
  /** Private links are kept: a test's fixture page (46a; see below). */
  allowPrivate: boolean;
}

/** `true` when `url` is certainly not a recipe: the page itself, a share target, an archive. */
function skipUrl(url: string, context: SkipContext): boolean {
  const parsed = new URL(url);
  const key = sourceUrlKey(url);
  if (!key || context.pageKeys.has(key)) return true;
  if (!context.allowPrivate && isPrivateHost(url)) return true;
  const site = siteKey(url) ?? "";
  if (SKIP_SITES.has(site) || /(^|\.)amazon\.[a-z.]+$/.test(parsed.hostname)) {
    return true;
  }
  const segments = parsed.pathname.split("/").filter(Boolean);
  if (segments.length === 0) return true;
  if (FILE_EXTENSION.test(parsed.pathname)) return true;
  return segments.some((segment) => SKIP_SEGMENTS.has(segment.toLowerCase()));
}

/**
 * `true` when a link out of the page at `pageUrl` is certainly not a recipe
 * page (50e, `linkedRecipes.ts`): the page itself (or `canonical`), a share
 * target or shop, an archive, account or utility path, a file, a private
 * host unless `allowPrivate` — the roundup's own rule (`skipUrl`), so the
 * two readers drop the same links.
 */
export function isNonRecipeLink(
  url: string,
  pageUrl: string,
  {
    canonical,
    allowPrivate = false,
  }: { canonical?: string; allowPrivate?: boolean } = {},
): boolean {
  const pageKeys = new Set(
    [sourceUrlKey(pageUrl), canonical && sourceUrlKey(canonical)].filter(
      (key): key is string => Boolean(key),
    ),
  );
  try {
    return skipUrl(url, { pageKeys, allowPrivate });
  } catch {
    return true;
  }
}

/* ------------------------------------------------------------------ */
/* hast helpers (the shared ones are in `hastQuery.ts`)                */
/* ------------------------------------------------------------------ */

function clean(value: string | undefined): string | undefined {
  const trimmed = value?.replace(/\s+/g, " ").trim();
  return trimmed || undefined;
}

const HEADING = /^h[1-6]$/;
const CARD_HEADING = /^h[2-5]$/;

/* ------------------------------------------------------------------ */
/* The article body                                                    */
/* ------------------------------------------------------------------ */

/**
 * Regions whose links are never list items, by class or id: comments, share
 * bars, related posts, breadcrumbs, menus, sidebars, pagination, the
 * affiliate disclosure, and an embedded recipe card's own links (its
 * equipment and ingredient shopping links).
 */
const EXCLUDED_REGION =
  /\b(comments?|comment-list|respond|share|sharing|social|related|breadcrumbs?|navigation|nav|menu|sidebar|widget|pagination|pager|byline|jump|subscribe|newsletter|disclosure|tasty-recipes|wprm-recipe-container|post-meta)\b/i;

const EXCLUDED_TAGS = new Set([
  "nav",
  "aside",
  "form",
  "button",
  "script",
  "style",
  "noscript",
  "template",
]);

/**
 * 62l: the page's chrome, which an archive reading (the whole page, not one
 * article) also leaves out — the site header and its banner, an off-canvas
 * menu, the footer and the block area above it (Sally's "Sally's Classics"
 * row sits in `.block-area-before-footer` on every page). Whole class
 * tokens and ids only (62l review): `.off-canvas-content` or
 * `.has-footer-reveal` wraps the page, not its chrome. A `<header>` is
 * judged by where it is (`isChrome`), not by its class.
 */
const ARCHIVE_CHROME = new Set([
  "block-area-before-footer",
  "before-footer",
  "pre-footer",
  "prefooter",
  "footer",
  "site-footer",
  "footer-widgets",
  "site-header",
  "masthead",
  "top-banner",
  "top-bar",
  "topbar",
  "header-search",
  "search-form",
  "searchform",
  "drawer",
  "drawer-nav",
  "offcanvas",
  "off-canvas",
  "off-canvas-menu",
  "mobile-menu",
  "menu",
  "site-nav",
  "site-navigation",
  "main-navigation",
  "sidebar",
  "widget-area",
]);

/** An element's class tokens and its id, lowercased (`classes`). */
function classTokens(element: Element): string[] {
  return classes(element).toLowerCase().split(/\s+/).filter(Boolean);
}

/**
 * 62l: a class token that names one item of a grid (`.recipe-card`,
 * `.post-item`, `.grid-item`, `.entry-tile`): a `<header>` inside one is
 * the item's own, whatever the theme calls it.
 */
const ITEM_TOKEN = /(^|[-_])(card|item|post|entry|tile|teaser)([-_]|$)/;

/**
 * 62l: a recipe plugin's card, which only a recipe page carries: WP Recipe
 * Maker, Tasty Recipes, Mediavine Create, or a theme's `.recipe-card` with
 * its ingredients in it (a grid's `.recipe-card` is a post card with none).
 */
const RECIPE_PLUGIN_TOKENS = new Set([
  "wprm-recipe-container",
  "wprm-recipe",
  "tasty-recipes",
  "mv-create-card",
]);

function hasRecipeCard(tree: Root): boolean {
  let found = false;
  walk(tree, (element) => {
    if (found) return "skip";
    const tokens = classTokens(element);
    if (tokens.some((token) => RECIPE_PLUGIN_TOKENS.has(token))) {
      found = true;
      return "skip";
    }
    if (
      tokens.includes("recipe-card") &&
      elements(element, (child) =>
        /ingredient/i.test(attr(child, "className") ?? ""),
      ).length > 0
    ) {
      found = true;
      return "skip";
    }
    return;
  });
  return found;
}

/**
 * 62l: an element that is one post's card on an archive page: an
 * `<article>`, or a theme's card class.
 */
const CARD_CLASS =
  /(^|\s)(hentry|type-post|post-card|entry-card|post-summary|archive-post|card)(\s|$)/i;

function isCardElement(element: Element): boolean {
  return (
    element.tagName === "article" ||
    CARD_CLASS.test(attr(element, "className") ?? "")
  );
}

/* ------------------------------------------------------------------ */
/* Names and pictures                                                  */
/* ------------------------------------------------------------------ */

/** "View the recipe", "Get it here" — link text that names nothing. */
const GENERIC_TEXT =
  /^(get|view|see|read|grab|find|click|print|jump|go|try|make|check)\b|^(here|this|link|recipe|the recipe|full recipe|this recipe|more|continue|continue reading)$/i;

/** `1. Pecan Pie`, `#2 – Apple Pie`, `3) Tart` → the name alone. */
function cleanName(value: string | undefined): string | undefined {
  const text = clean(value)
    ?.replace(/^#?\d{1,3}\s*[.):\-–—]\s*/, "")
    .replace(/^#\d{1,3}\s+/, "");
  if (!text || text.length < 2) return;
  return text.length > 200 ? `${text.slice(0, 199)}…` : text;
}

/** `the-great-pumpkin-pie-recipe` → `The Great Pumpkin Pie Recipe`. */
export function nameFromUrl(url: string): string {
  const segments = new URL(url).pathname.split("/").filter(Boolean);
  const last = decodeURIComponent(segments.at(-1) ?? "")
    .replace(/\.[a-z0-9]+$/i, "")
    .replace(/[-_]+/g, " ")
    .trim();
  if (!last) return new URL(url).hostname;
  return last.replace(/\b\p{L}/gu, (letter) => letter.toUpperCase());
}

/** The largest `w` candidate in a `srcset`. */
function largestFromSrcset(srcset: string): string | undefined {
  let best: { url: string; width: number } | undefined;
  for (const part of srcset.split(",")) {
    const [url, descriptor] = part.trim().split(/\s+/);
    const width = descriptor?.endsWith("w") ? parseInt(descriptor, 10) : 0;
    if (url && (!best || width > best.width)) best = { url, width };
  }
  return best?.url;
}

/** An `<img>`'s real picture: lazy-loading attributes first, never a `data:` placeholder. */
function imageUrl(img: Element, base: string): string | undefined {
  const srcset = attr(img, "dataLazySrcset") ?? attr(img, "dataSrcset");
  const candidates = [
    attr(img, "dataLazySrc"),
    attr(img, "dataSrc"),
    srcset ? largestFromSrcset(srcset) : undefined,
    attr(img, "src"),
    attr(img, "srcSet") ? largestFromSrcset(attr(img, "srcSet")!) : undefined,
  ];
  for (const candidate of candidates) {
    if (!candidate || candidate.startsWith("data:")) continue;
    try {
      const url = new URL(candidate, base);
      if (url.protocol === "http:" || url.protocol === "https:") {
        return url.href;
      }
    } catch {
      /* not a URL */
    }
  }
  return;
}

/** What the body says about one URL, gathered across every link to it. */
interface Evidence {
  url: string;
  /** First appearance in document order. */
  order: number;
  linkInHeading?: string;
  cardHeading?: string;
  precedingHeading?: string;
  texts: string[];
  image?: string;
  /** A picture inside a link to it, or a heading of its own: a list entry. */
  strong: boolean;
  /**
   * When it first looked like a list entry. A roundup's intro often names a
   * few of its recipes in prose before the list starts; the list's order is
   * the entries', not the first mentions'.
   */
  strongAt?: number;
}

/** A card's name and the URL it names (`gatherEvidence`). */
interface CardInfo {
  heading?: string;
  primary?: string;
  /** 62l: a post card on an archive reading, not a heading's container. */
  post?: true;
}

/**
 * Every candidate link in `root`, grouped by canonical URL.
 *
 * A **card** is the nearest ancestor of a link that holds exactly one heading
 * (h2–h5): a Tasty Roundups or WPRM roundup item, or a theme's post card. Its
 * heading names the card's *primary* URL — the one its heading links to, or
 * else the one its picture links to, or else its only URL — and nothing else
 * in it; Sally's cards also link her cookbook, which must not take the card's
 * name. A link with no card takes the nearest heading before it in document
 * order, if no other URL has claimed that heading first.
 *
 * 62l, `archive`: the root is the whole page, so its chrome is left out too
 * (`ARCHIVE_CHROME`, a `<header>` outside a card, every `<footer>`), and a
 * post's card is first its own `<article>` (or card class) — with or
 * without a heading, its primary URL is a list entry.
 */
function gatherEvidence(
  root: Element | Root,
  base: string,
  context: SkipContext,
  { archive = false }: { archive?: boolean } = {},
): Map<string, Evidence> {
  const evidence = new Map<string, Evidence>();
  const parents = new Map<Element, Parent>();
  const cardCache = new Map<Element, CardInfo>();
  let lastHeading: { element: Element; claimedBy?: string } | undefined;
  let order = 0;
  let strongOrder = 0;

  const hrefOf = (anchor: Element) =>
    canonicalItemUrl(attr(anchor, "href"), base);

  const isCandidate = (url: string | undefined): url is string =>
    url !== undefined && !skipUrl(url, context);
  /* Two spellings of one page (`www.`, a trailing slash) are one item. */
  const keyOf = (url: string) => sourceUrlKey(url) ?? url;

  /* 62l: the post card (`<article>`, a card class) around `node`, if any. */
  const postCardOf = (node: Element): Element | undefined => {
    let at: Parent | undefined = parents.get(node);
    while (at && at !== root && at.type === "element") {
      if (isCardElement(at)) return at;
      at = parents.get(at);
    }
    return;
  };

  /* The card around `anchor` and its primary URL, or `undefined`. */
  const cardOf = (anchor: Element): CardInfo | undefined => {
    const post = archive ? postCardOf(anchor) : undefined;
    if (post) {
      const cached = cardCache.get(post);
      if (cached) return cached;
      const headings = elements(post, (element) =>
        CARD_HEADING.test(element.tagName),
      );
      const card: CardInfo = {
        ...describeCard(post, headings.length === 1 ? headings[0] : undefined),
        post: true,
      };
      cardCache.set(post, card);
      return card;
    }
    let node: Parent | undefined = parents.get(anchor);
    while (node && node !== root && node.type === "element") {
      const cached = cardCache.get(node);
      if (cached) return cached;
      const headings = elements(node, (element) =>
        CARD_HEADING.test(element.tagName),
      );
      if (headings.length > 1) return;
      if (headings.length === 1) {
        const card = describeCard(node, headings[0]);
        cardCache.set(node, card);
        return card;
      }
      node = parents.get(node);
    }
    return;
  };

  const describeCard = (card: Element, heading: Element | undefined) => {
    const anchors = elements(card, (element) => element.tagName === "a");
    const urls = anchors.map(hrefOf).filter(isCandidate);
    const distinct = [...new Set(urls)];
    const headingLink = heading
      ? elements(heading, (element) => element.tagName === "a")
          .map(hrefOf)
          .find(isCandidate)
      : undefined;
    const pictureLink = anchors
      .filter((anchor) =>
        elements(anchor, (element) => element.tagName === "img").some((img) =>
          imageUrl(img, base),
        ),
      )
      .map(hrefOf)
      .find(isCandidate);
    const primary =
      headingLink ??
      pictureLink ??
      (distinct.length === 1 ? distinct[0] : undefined);
    return {
      heading: heading ? cleanName(textOf(heading)) : undefined,
      primary,
    };
  };

  /*
   * 62l: on an archive reading, the elements that hold the page's main
   * region (`<main>`, `role="main"`) and the region itself. A wrapper's
   * class never drops them: Genesis wraps the posts in
   * `.content-sidebar-wrap`, a theme in `.has-sidebar` (62l review).
   */
  const holdsMain = new Set<Element>();
  if (archive) {
    const mark = (node: Parent): boolean => {
      let found = false;
      for (const child of node.children) {
        if (child.type !== "element") continue;
        const inside = mark(child);
        if (
          inside ||
          child.tagName === "main" ||
          attr(child, "role") === "main"
        ) {
          holdsMain.add(child);
          found = true;
        }
      }
      return found;
    };
    mark(root);
  }

  /* 62l: a `<header>` inside a card, an article, a list item or the main
   * region is the content's own (`.entry-header`, a `.recipe-card`'s). */
  const withinContent = (node: Element) => {
    let at: Parent | undefined = parents.get(node);
    while (at && at !== root && at.type === "element") {
      if (
        at.tagName === "article" ||
        at.tagName === "li" ||
        at.tagName === "main" ||
        attr(at, "role") === "main" ||
        isCardElement(at) ||
        classTokens(at).some((token) => ITEM_TOKEN.test(token))
      ) {
        return true;
      }
      at = parents.get(at);
    }
    return false;
  };

  /* 62l: the page's chrome, on an archive reading. */
  const isChrome = (element: Element) => {
    if (element.tagName === "footer") return true;
    if (element.tagName === "header") {
      return attr(element, "role") === "banner" || !withinContent(element);
    }
    if (holdsMain.has(element)) return false;
    return classTokens(element).some((token) => ARCHIVE_CHROME.has(token));
  };

  walk(root, (element, parent) => {
    parents.set(element, parent);
    if (EXCLUDED_TAGS.has(element.tagName)) return "skip";
    if (
      (element.tagName === "header" || element.tagName === "footer") &&
      (parent === root ||
        (parent.type === "element" && parent.tagName === "body"))
    ) {
      return "skip";
    }
    if (EXCLUDED_REGION.test(classes(element)) && !holdsMain.has(element)) {
      return "skip";
    }
    if (archive && isChrome(element)) return "skip";

    if (HEADING.test(element.tagName)) {
      lastHeading = { element };
      return;
    }
    if (element.tagName !== "a") return;

    const url = hrefOf(element);
    if (!isCandidate(url)) return "skip";
    if (/\bsponsored\b/i.test(attr(element, "rel") ?? "")) return "skip";

    /* The anchor's subtree is read here, so the walk need not descend. */
    const key = keyOf(url);
    const entry: Evidence = evidence.get(key) ?? {
      url,
      order: order++,
      texts: [],
      strong: false,
    };
    evidence.set(key, entry);

    const text = cleanName(textOf(element));
    if (text) entry.texts.push(text);
    const markStrong = () => {
      entry.strong = true;
      entry.strongAt ??= strongOrder++;
    };

    /* `<h3><a>Name</a></h3>`, or a card theme's `<a><h3>Name</h3></a>`. */
    let ancestor: Parent | undefined = parent;
    while (ancestor && ancestor !== root && ancestor.type === "element") {
      if (HEADING.test(ancestor.tagName)) {
        entry.linkInHeading ??= text;
        markStrong();
        break;
      }
      ancestor = parents.get(ancestor);
    }
    const [inner] = elements(element, (child) => HEADING.test(child.tagName));
    if (inner) {
      entry.linkInHeading ??= cleanName(textOf(inner));
      markStrong();
    }

    const picture = elements(element, (child) => child.tagName === "img")
      .map((img) => imageUrl(img, base))
      .find(Boolean);
    if (picture) {
      entry.image ??= picture;
      markStrong();
    }

    const card = cardOf(element);
    if (card?.primary && keyOf(card.primary) === key) {
      if (card.heading) {
        entry.cardHeading ??= card.heading;
        markStrong();
      } else if (card.post) {
        /* 62l: a post card's one URL is an entry, heading or not. */
        markStrong();
      }
    }

    if (
      lastHeading &&
      (!lastHeading.claimedBy || lastHeading.claimedBy === key)
    ) {
      lastHeading.claimedBy = key;
      entry.precedingHeading ??= cleanName(textOf(lastHeading.element));
    }
    return "skip";
  });

  /* A card's picture names its primary URL even when the link holding it is
   * a different element from the heading's. */
  for (const [card, { primary }] of cardCache) {
    if (!primary) continue;
    const entry = evidence.get(keyOf(primary));
    if (!entry || entry.image) continue;
    entry.image = elements(card, (element) => element.tagName === "img")
      .map((img) => imageUrl(img, base))
      .find(Boolean);
  }

  return evidence;
}

/**
 * A heading beats link text, and link text beats the URL. A list entry's
 * own heading (`1. Gingerbread Cookies` above its picture) beats what the
 * intro called it in passing; a prose link's text beats a section heading
 * that happens to precede it.
 */
function nameFor(entry: Evidence | undefined, url: string): string {
  if (!entry) return nameFromUrl(url);
  const text = entry.texts.find((value) => !GENERIC_TEXT.test(value));
  return (
    entry.linkInHeading ??
    entry.cardHeading ??
    (entry.strong ? entry.precedingHeading : undefined) ??
    text ??
    entry.precedingHeading ??
    nameFromUrl(url)
  );
}

/* ------------------------------------------------------------------ */
/* JSON-LD                                                             */
/* ------------------------------------------------------------------ */

type JsonNode = Record<string, unknown>;

function hasType(node: JsonNode, type: string): boolean {
  const value = node["@type"];
  return Array.isArray(value) ? value.includes(type) : value === type;
}

/** Every node of the page's JSON-LD, depth first, through `@graph` and arrays. */
function jsonLdNodes(tree: Root): JsonNode[] {
  const nodes: JsonNode[] = [];
  const collect = (value: unknown) => {
    if (Array.isArray(value)) {
      value.forEach(collect);
      return;
    }
    if (!value || typeof value !== "object") return;
    const node = value as JsonNode;
    nodes.push(node);
    /* A Recipe's children are its fields; an ItemList's are its entries. */
    if (hasType(node, "Recipe") || hasType(node, "ItemList")) return;
    Object.values(node).forEach(collect);
  };
  walk(tree, (element) => {
    if (element.tagName !== "script") return;
    if (!(attr(element, "type") ?? "").toLowerCase().includes("ld+json")) {
      return "skip";
    }
    collect(parseJsonLd(textOf(element)));
    return "skip";
  });
  return nodes;
}

function firstString(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    for (const entry of value) {
      const found = firstString(entry);
      if (found) return found;
    }
    return;
  }
  if (value && typeof value === "object") {
    const node = value as JsonNode;
    return firstString(node.url ?? node.contentUrl ?? node["@id"]);
  }
  return;
}

interface ListEntry {
  url: string;
  name?: string;
  image?: string;
}

/** An `ItemList`'s entries in `position` order: `url`, or `item` as a string or a node. */
function itemListEntries(list: JsonNode, base: string): ListEntry[] {
  const raw = list.itemListElement;
  const elementsList = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const entries = elementsList
    .map((value, index) => {
      if (typeof value === "string") {
        return { index, position: index, url: value } as const;
      }
      if (!value || typeof value !== "object") return;
      const element = value as JsonNode;
      const item =
        element.item && typeof element.item === "object"
          ? (element.item as JsonNode)
          : undefined;
      const url =
        firstString(element.url) ??
        (typeof element.item === "string" ? element.item : undefined) ??
        firstString(item?.url ?? item?.["@id"]);
      const position = Number(element.position);
      return {
        index,
        position: Number.isFinite(position) ? position : index,
        url,
        name:
          typeof element.name === "string"
            ? element.name
            : typeof item?.name === "string"
              ? item.name
              : undefined,
        image: firstString(element.image ?? item?.image),
      };
    })
    .filter((entry) => entry !== undefined)
    .sort((a, b) => a.position - b.position || a.index - b.index);

  const out: ListEntry[] = [];
  for (const entry of entries) {
    const url = canonicalItemUrl(entry.url, base);
    if (!url) continue;
    out.push({
      url,
      ...("name" in entry && entry.name ? { name: entry.name } : {}),
      ...("image" in entry && entry.image
        ? { image: canonicalImage(entry.image, base) }
        : {}),
    });
  }
  return out;
}

function canonicalImage(raw: string, base: string): string | undefined {
  try {
    const url = new URL(raw, base);
    return url.protocol === "http:" || url.protocol === "https:"
      ? url.href
      : undefined;
  } catch {
    return;
  }
}

/* ------------------------------------------------------------------ */
/* Title                                                               */
/* ------------------------------------------------------------------ */

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function pageTitle(tree: Root): string | undefined {
  let ogTitle: string | undefined;
  let siteName: string | undefined;
  let title: string | undefined;
  let h1: string | undefined;
  let fallbackH1: string | undefined;
  const inArticle = new Set<Element>();
  walk(tree, (element) => {
    if (element.tagName === "article" || element.tagName === "main") {
      for (const heading of elements(element, (e) => e.tagName === "h1")) {
        inArticle.add(heading);
      }
    }
    switch (element.tagName) {
      case "title":
        title ??= clean(textOf(element));
        return;
      case "meta": {
        const key = (attr(element, "property") ?? attr(element, "name") ?? "")
          .toLowerCase()
          .trim();
        if (key === "og:title") ogTitle ??= clean(attr(element, "content"));
        if (key === "og:site_name") {
          siteName ??= clean(attr(element, "content"));
        }
        return;
      }
      case "h1": {
        if (/\b(site-title|logo)\b/i.test(classes(element))) return;
        const text = clean(textOf(element));
        if (!text) return;
        if (inArticle.has(element)) h1 ??= text;
        else fallbackH1 ??= text;
        return;
      }
    }
  });
  /* "Sally's Cookie Palooza - Sally's Baking" → the page's own name (62l:
   * an archive's `og:title` carries the site's, as its `<title>` does). */
  const withoutSite = (value: string) =>
    siteName
      ? (clean(
          value.replace(
            new RegExp(`\\s*[-|–—:·]\\s*${escapeRegExp(siteName)}.*$`, "i"),
            "",
          ),
        ) ?? value)
      : value;
  if (h1) return h1;
  if (ogTitle) return withoutSite(ogTitle);
  if (title) return withoutSite(title);
  return fallbackH1;
}

/* ------------------------------------------------------------------ */
/* Category and archive pages (62l)                                    */
/* ------------------------------------------------------------------ */

/** Path segments that name a list of posts: a category, tag or collection. */
const ARCHIVE_SEGMENTS = new Set([
  "archive",
  "archives",
  "categories",
  "category",
  "collection",
  "collections",
  "series",
  "tag",
  "tags",
  "topic",
  "topics",
]);

/** The `<body>` classes WordPress gives a list of posts. */
const ARCHIVE_BODY_CLASSES = new Set(["archive", "blog", "category", "tag"]);

/**
 * The page number a list page's URL names — `/page/3/`, `?paged=3`,
 * `?page=3` — or 1 when it names none.
 */
export function pageNumberOf(raw: string): number {
  if (!URL.canParse(raw)) return 1;
  const url = new URL(raw);
  const match = /\/page\/(\d{1,4})\/?$/i.exec(url.pathname);
  if (match) return Number(match[1]);
  for (const key of ["paged", "page"]) {
    const value = url.searchParams.get(key);
    if (value && /^\d{1,4}$/.test(value)) return Number(value);
  }
  return 1;
}

/**
 * How surely the page says it is a list of posts, whatever its SEO data
 * names. `"strong"`: a schema.org `CollectionPage` (Yoast's for an archive)
 * or WordPress's archive body class — what a theme says of the page itself.
 * `"path"`: only a category, tag or collection path segment (its URL's or
 * its canonical's) or a later page number (`/page/2/`), which a post's own
 * URL can carry too (`/archives/123`, `/series/holiday/cake/`, `?page=2`).
 */
function archiveSign(
  tree: Root,
  nodes: JsonNode[],
  urls: (string | undefined)[],
): "strong" | "path" | undefined {
  if (nodes.some((node) => hasType(node, "CollectionPage"))) return "strong";
  const [body] = elements(tree, (element) => element.tagName === "body");
  const tokens = (body ? (attr(body, "className") ?? "") : "").split(/\s+/);
  if (tokens.some((token) => ARCHIVE_BODY_CLASSES.has(token.toLowerCase()))) {
    return "strong";
  }
  for (const raw of urls) {
    if (!raw || !URL.canParse(raw)) continue;
    const segments = new URL(raw).pathname.split("/").filter(Boolean);
    if (segments.some((segment) => ARCHIVE_SEGMENTS.has(segment.toLowerCase())))
      return "path";
    if (pageNumberOf(raw) > 1) return "path";
  }
  return;
}

/**
 * A list page's path less its page part (`/category/x/page/3/` →
 * `/category/x/`), with a trailing slash: a later page of the same list
 * has the same one.
 */
function listPathOf(url: URL): string {
  const path = url.pathname.replace(/\/page\/\d{1,4}\/?$/i, "/");
  return path.endsWith("/") ? path : `${path}/`;
}

/**
 * The page read as an archive: every same-site post card on it, outside its
 * chrome, in the order the cards first appear (each URL once). A category
 * page is a grid of cards, not an article: the body reader's root is its
 * first card, so it sees one link (Sally's Cookie Palooza, 2026-12-07).
 */
function readArchive(
  tree: Root,
  base: string,
  context: SkipContext,
  pageSite: string | undefined,
): Evidence[] {
  const [body] = elements(tree, (element) => element.tagName === "body");
  const evidence = gatherEvidence(body ?? tree, base, context, {
    archive: true,
  });
  return [...evidence.values()]
    .filter(
      (entry) =>
        entry.strong &&
        siteKey(entry.url) === pageSite &&
        !context.pageKeys.has(sourceUrlKey(entry.url) ?? ""),
    )
    .sort((a, b) => (a.strongAt ?? 0) - (b.strongAt ?? 0));
}

/** Pagination's own regions: WordPress's, a theme's, WP-PageNavi's. */
const PAGINATION_REGION =
  /\b(pagination|page-numbers|nav-links|pager|paging|wp-pagenavi)\b/i;

/**
 * The list's later pages, when it has any: the next page (`<link
 * rel="next">`, an `<a rel="next">`, else the pagination's link to this
 * page's number plus one) and the highest page number its pagination
 * links name. Only a same-site URL on this list's path (the page's or its
 * canonical's, less the page part) whose page number is past this page's
 * counts, so a post's "next post" link, or another category's page 2, is
 * never a next page.
 */
function readPages(
  tree: Root,
  pageUrl: string,
  canonical: string | undefined,
  base: string,
  context: SkipContext,
): RoundupPages | undefined {
  const page = pageNumberOf(pageUrl);
  const site = siteKey(pageUrl);
  const listPaths = new Set(
    [pageUrl, canonical]
      .filter((raw): raw is string => Boolean(raw && URL.canParse(raw)))
      .map((raw) => listPathOf(new URL(raw))),
  );
  let next: string | undefined;
  let nextByRel = false;
  let last: number | undefined;

  const later = (href: string | undefined) => {
    if (!href || !URL.canParse(href.trim(), base)) return;
    const url = new URL(href.trim(), base);
    if (url.protocol !== "http:" && url.protocol !== "https:") return;
    url.hash = "";
    if (siteKey(url.href) !== site) return;
    if (!listPaths.has(listPathOf(url))) return;
    if (!context.allowPrivate && isPrivateHost(url.href)) return;
    const number = pageNumberOf(url.href);
    return number > page ? { url: url.href, number } : undefined;
  };
  const relNext = (element: Element) =>
    (attr(element, "rel") ?? "").toLowerCase().split(/\s+/).includes("next");

  walk(tree, (element) => {
    if (
      (element.tagName === "link" || element.tagName === "a") &&
      relNext(element)
    ) {
      const found = later(attr(element, "href"));
      if (found && !nextByRel) {
        next = found.url;
        nextByRel = true;
      }
      return;
    }
    if (
      !PAGINATION_REGION.test(classes(element)) &&
      !/pagination/i.test(attr(element, "ariaLabel") ?? "")
    ) {
      return;
    }
    for (const anchor of elements(element, (child) => child.tagName === "a")) {
      const found = later(attr(anchor, "href"));
      if (!found) continue;
      last = Math.max(last ?? 0, found.number);
      if (!next && found.number === page + 1) next = found.url;
    }
    return "skip";
  });
  if (!next) return;
  const lastPage = last !== undefined && last > page ? last : undefined;
  return { page, ...(lastPage ? { last: lastPage } : {}), next };
}

/* ------------------------------------------------------------------ */
/* The page                                                            */
/* ------------------------------------------------------------------ */

/**
 * `allowPrivateLinks` (46a): keep links to local and private hosts. Off by
 * default — before 46a a list page on a private host kept them (a LAN wiki,
 * a fixture); now the importer refuses to fetch such a page at all, and only
 * a test's allowed fixture host turns this on (`isTestAllowedUrl`).
 */
export function parseRoundupPage(
  html: string,
  pageUrl: string,
  { allowPrivateLinks = false }: { allowPrivateLinks?: boolean } = {},
): ParsedRoundup {
  const tree = fromHtml(html);
  const nodes = jsonLdNodes(tree);
  const hasRecipe = nodes.some((node) => hasType(node, "Recipe"));

  let canonical: string | undefined;
  walk(tree, (element) => {
    if (canonical || element.tagName !== "link") return;
    const rel = (attr(element, "rel") ?? "").toLowerCase().split(/\s+/);
    if (rel.includes("canonical")) {
      canonical = canonicalItemUrl(attr(element, "href"), pageUrl);
    }
  });
  /*
   * Relative links resolve against the page's own URL (or its `<base>`), as a
   * browser would; the canonical only says which links are the page itself.
   */
  let baseHref: string | undefined;
  walk(tree, (element) => {
    if (baseHref === undefined && element.tagName === "base") {
      baseHref = attr(element, "href");
    }
  });
  const base =
    baseHref && URL.canParse(baseHref, pageUrl)
      ? new URL(baseHref, pageUrl).href
      : pageUrl;
  /* Self-links (`#respond`, the canonical) are never items. */
  const pageKeys = new Set(
    [sourceUrlKey(pageUrl), canonical && sourceUrlKey(canonical)].filter(
      (key): key is string => Boolean(key),
    ),
  );
  const context: SkipContext = {
    pageKeys,
    allowPrivate: allowPrivateLinks,
  };

  const root = articleRoot(tree);
  const evidence = gatherEvidence(root, base, context);
  const title = pageTitle(tree);

  /* 1. The ItemList, when the page has one. */
  const listed: ListEntry[] = [];
  const seen = new Set<string>();
  for (const node of nodes) {
    if (!hasType(node, "ItemList")) continue;
    for (const entry of itemListEntries(node, base)) {
      const key = sourceUrlKey(entry.url);
      if (!key || seen.has(key)) continue;
      if (skipUrl(entry.url, context)) continue;
      seen.add(key);
      listed.push(entry);
    }
  }

  const shared = {
    ...(title ? { title } : {}),
    ...(canonical ? { canonical } : {}),
    hasRecipe,
  };
  const pageSite = siteKey(pageUrl);
  const toItem = (entry: Evidence): RoundupLink => ({
    url: entry.url,
    name: nameFor(entry, entry.url),
    ...(entry.image ? { image: entry.image } : {}),
  });
  /* 62l: a list page goes on past this one; only this one is read (Dl2). */
  const withPages = (parsed: ParsedRoundup): ParsedRoundup => {
    if (parsed.items.length === 0) return parsed;
    const pages = readPages(tree, pageUrl, canonical, base, context);
    return pages ? { ...parsed, pages } : parsed;
  };

  /* 1. The ItemList, when it names more than one recipe. One entry is not
   * a list (62l, Dl1): a category page's SEO data can name a single post. */
  const fromItemList = (): ParsedRoundup => ({
    ...shared,
    source: "itemlist",
    items: listed.map((entry) => {
      const found = evidence.get(sourceUrlKey(entry.url) ?? entry.url);
      const name = cleanName(entry.name) ?? nameFor(found, entry.url);
      const image = entry.image ?? found?.image;
      return { url: entry.url, name, ...(image ? { image } : {}) };
    }),
  });
  if (listed.length > 1) return withPages(fromItemList());

  /* 2. The body's links. */
  const all = [...evidence.values()].filter(
    (entry) => !pageKeys.has(sourceUrlKey(entry.url) ?? ""),
  );
  const strong = all
    .filter((entry) => entry.strong)
    .sort((a, b) => (a.strongAt ?? 0) - (b.strongAt ?? 0));
  const chosen = strong.length >= MIN_LINK_ITEMS ? strong : all;
  const bodyCount = chosen.length >= MIN_LINK_ITEMS ? chosen.length : 0;

  /*
   * 3. 62l: the page's post cards, only when the body reads as no list (a
   * roundup's own list always wins over the cards around it, 62l review).
   * A list page takes three cards or more; a page with no sign of being one,
   * and no Recipe of its own, takes `MIN_ARCHIVE_CARDS`. A page with its
   * own Recipe (or a recipe plugin's card) is a list page only on a strong
   * sign — a path segment or page number alone is a post's URL as often
   * (`/archives/123`). The cards also win over an ItemList of one.
   */
  const ownRecipe = hasRecipe || (bodyCount === 0 && hasRecipeCard(tree));
  const sign = archiveSign(tree, nodes, [pageUrl, canonical]);
  const listPage = sign === "strong" || (sign === "path" && !ownRecipe);
  let cards: Evidence[] | undefined;
  if (bodyCount === 0 && (listPage || !ownRecipe)) {
    cards = readArchive(tree, base, context, pageSite);
    const enough = listPage
      ? cards.length >= MIN_LINK_ITEMS
      : cards.length >= MIN_ARCHIVE_CARDS;
    if (enough) {
      return withPages({
        ...shared,
        source: "archive",
        items: cards.map(toItem),
      });
    }
  }

  if (listed.length === 1) return withPages(fromItemList());

  if (bodyCount === 0) {
    const found =
      chosen.length === 0
        ? "no recipe links"
        : `only ${chosen.length} candidate link${chosen.length === 1 ? "" : "s"}`;
    const onCards =
      listPage && cards
        ? `, and ${cards.length === 0 ? "no" : `only ${cards.length}`} post card${cards.length === 1 ? "" : "s"} on this list page`
        : "";
    return {
      ...shared,
      items: [],
      reason:
        `No schema.org ItemList and ${found} in the article body${onCards} — this does not look like a roundup.` +
        (hasRecipe
          ? " The page has a Recipe of its own: inspect or import it as one recipe."
          : ""),
    };
  }

  const ordered = [
    ...chosen.filter((entry) => siteKey(entry.url) === pageSite),
    ...chosen.filter((entry) => siteKey(entry.url) !== pageSite),
  ];
  return withPages({
    ...shared,
    source: "links",
    items: ordered.map(toItem),
  });
}
