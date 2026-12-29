/**
 * A page from the "Save recipe" bookmark, cut down in the browser to what
 * the importer reads, before any of it is sent to the editor's server.
 *
 * The person may be signed in on that page, so what is theirs or the site's
 * own machinery goes: scripts (with whatever session they hold), forms and
 * their hidden fields, menus, comments, frames, and every attribute the
 * importer doesn't read. What stays is the page's recipe data (`ld+json`),
 * its title, description and pictures, and the article's words and markup.
 *
 * `DOMParser` makes a document that runs no script and loads nothing. This
 * is about privacy and size: the server treats what it gets as untrusted
 * whatever was done here.
 */
import { CLIP_HTML_MAX } from "./message";

const JSON_LD = 'script[type*="ld+json" i]';

/** Never recipe text. A `<nav>` or a form can name the person. */
const DROP = [
  `script:not([type*="ld+json" i])`,
  "style",
  "noscript",
  "template",
  "iframe",
  "frame",
  "object",
  "embed",
  "svg",
  "canvas",
  "video",
  "audio",
  "input",
  "textarea",
  "select",
  "button",
  "dialog",
  "nav",
  "base",
  '[role="navigation"]',
  '[role="dialog"]',
  /* Comments and account menus, by their usual names. */
  "#comments",
  "#respond",
  "#disqus_thread",
  "#wpadminbar",
  ".comments",
  ".comments-area",
  ".comment-list",
  ".commentlist",
  ".comment-respond",
  '[class*="user-menu" i]',
  '[class*="account-menu" i]',
  '[class*="profile-menu" i]',
].join(",");

/** The head's lines the importer reads (`parseRecipePage`). */
const META =
  /^(description|author|article:author|og:(title|description|site_name|image(:url|:secure_url|:width|:height)?)|twitter:image(:src)?)$/i;

/** An element that is, or holds, a part of the recipe. */
const RECIPE_PART = ["recipe", "ingredient", "instruction", "direction"]
  .flatMap((word) => [
    `[class*="${word}" i]`,
    `[id*="${word}" i]`,
    `[itemprop*="${word}" i]`,
  ])
  .join(",");

/** The attributes the importer's readers look at. */
const KEEP = new Set([
  "class",
  "id",
  "style",
  "hidden",
  "role",
  "rel",
  "href",
  "src",
  "srcset",
  "data-src",
  "data-srcset",
  "data-lazy-src",
  "width",
  "height",
  "itemprop",
  "itemtype",
  "type",
  "name",
  "property",
  "content",
]);
const ADDRESSES = new Set([
  "href",
  "src",
  "srcset",
  "data-src",
  "data-srcset",
  "data-lazy-src",
]);

function keepRoot(element: Element): boolean {
  return ["HTML", "HEAD", "BODY", "MAIN"].includes(element.tagName);
}

function trimAttributes(element: Element) {
  for (const { name, value } of [...element.attributes]) {
    if (
      !KEEP.has(name) ||
      /* `data:` pictures are bytes; `javascript:` and `mailto:` no page. */
      (ADDRESSES.has(name) && /^\s*(data|javascript|mailto|blob):/i.test(value))
    ) {
      element.removeAttribute(name);
    } else if (name === "style" && !/display\s*:/i.test(value)) {
      element.removeAttribute(name);
    }
  }
}

function removeComments(root: Node) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_COMMENT);
  const found: Node[] = [];
  while (walker.nextNode()) found.push(walker.currentNode);
  for (const comment of found) comment.parentNode?.removeChild(comment);
}

/** The trimmed page, or nothing when even its recipe data is too big. */
export function trimPage(
  html: string,
  max: number = CLIP_HTML_MAX,
): string | undefined {
  const page = new DOMParser().parseFromString(html, "text/html");
  const { head, body } = page;

  /* The page's recipe data first, out of the way of what is dropped. */
  const data = [...page.querySelectorAll(JSON_LD)];
  for (const script of data) script.remove();

  for (const child of [...head.children]) {
    const kept =
      child.tagName === "TITLE" ||
      (child.tagName === "META" &&
        META.test(
          child.getAttribute("property") ?? child.getAttribute("name") ?? "",
        )) ||
      (child.tagName === "LINK" &&
        /(^|\s)canonical(\s|$)/i.test(child.getAttribute("rel") ?? ""));
    if (!kept) child.remove();
  }
  for (const element of body.querySelectorAll(DROP)) {
    if (!keepRoot(element)) element.remove();
  }
  for (const element of body.querySelectorAll("header,footer")) {
    if (!element.closest("article") && !element.matches(RECIPE_PART)) {
      element.remove();
    }
  }
  for (const element of body.querySelectorAll("aside,form")) {
    if (element.matches(RECIPE_PART) || element.querySelector(RECIPE_PART)) {
      /* Some sites wrap the whole page in one form. */
      if (element.tagName === "FORM") {
        element.replaceWith(...element.childNodes);
      }
    } else {
      element.remove();
    }
  }
  removeComments(page);
  head.append(...data);
  for (const element of page.querySelectorAll("*")) trimAttributes(element);

  const whole = page.documentElement.outerHTML;
  if (whole.length <= max) return whole;
  /* A very long page: its recipe data alone, when it has some. */
  if (data.length === 0) return undefined;
  body.replaceChildren();
  const short = page.documentElement.outerHTML;
  return short.length <= max ? short : undefined;
}
