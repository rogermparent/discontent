/**
 * A recipe rename's links (52b): every `/recipe/<old>` in a text names
 * `/recipe/<new>` instead.
 *
 * **What counts as a link.** The path wherever it starts a URL — a markdown
 * target (`[pie](/recipe/pie)`, `(</recipe/pie>)`, `[pie]: /recipe/pie`), an
 * autolink, an HTML `href`, or bare in prose — with whatever follows it kept:
 * `#step-3`, `?scale=2`, `/cook`, a title. The slug must end there: `pie`
 * never touches `/recipe/pie-crust` or `/recipe/pie_2`. A path inside another
 * one (`/uploads/recipe/pie/…`, `/en/recipe/pie`), or anywhere in an absolute
 * URL but right after its host (`https://ex.com/x?next=/recipe/pie`), is not
 * this site's recipe page and is left alone.
 *
 * **Absolute links on this site's hosts only.** The readers take
 * `/recipe/<slug>` on any host as a recipe link (`recipeLinkSlugs`, because
 * `http://uraninite:3000/recipe/…` is in the corpus), but a rename must not
 * rewrite another site's page: `https://example.com/recipe/pie` is that
 * site's pie. So an absolute link is rewritten when its host is one a LAN
 * serves this site on — a bare name (`uraninite`, `localhost`), a private or
 * loopback address, or a `.local` / `.lan` / `.home.arpa` / `.internal` name
 * — and left alone on a public name (Db1 in `agent-epic-52.md`).
 *
 * Pure, no imports beyond the private-host test, so the engine's dependents
 * pass (through `recipeContentConfig.referencedBy`), the tests and any reader
 * share it.
 */
import { isPrivateHost } from "./privateHost";

/** Names a LAN serves this site on (Db1). */
const LOCAL_SUFFIXES = [".local", ".lan", ".home.arpa", ".internal"];

/** Whether an absolute link's `host[:port]` is one this site is served on. */
export function isSiteHost(host: string): boolean {
  const name = host
    .replace(/^[^@]*@/, "")
    .replace(/:\d*$/, "")
    .toLowerCase();
  if (!name) return false;
  if (name.startsWith("[")) return isPrivateHost(`http://${name}/`);
  if (isPrivateHost(`http://${name}/`)) return true;
  if (!name.includes(".")) return true;
  return LOCAL_SUFFIXES.some((suffix) => name.endsWith(suffix));
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Starts a URL: the start of the text, whitespace, or markdown / HTML
 * punctuation that opens one. Anything else — a letter, a `/`, a `.` — means
 * the path is the tail of something longer.
 */
const OPENS = String.raw`(?<![^\s(<\[{"'=|>*_,;])`;
/** The slug ends: not followed by a slug character, `%`, `~`, or `.x`. */
const ENDS = String.raw`(?![\w%~-]|\.[\w%~-])`;

/**
 * An absolute URL, taken whole so a path inside it is never read as a link
 * of its own — `https://ex.com/x?next=/recipe/pie` and
 * `https://ex.com/a,/recipe/pie` are that site's URLs (Db1). It ends at
 * whitespace, at what closes an HTML attribute or an autolink, or before
 * the next markdown link's `](`; a markdown target's `)` stays in it, which
 * the slug's own check (`ENDS`) allows.
 */
const URL_TOKEN = String.raw`https?:\/\/(?:(?!\]\()[^\s<>"'\x60])+`;

/**
 * Either an absolute URL (group 1, checked whole by `absoluteLink`) or a
 * bare `/recipe/<slug>` path where a URL starts.
 */
function linkPattern(slug: string): RegExp {
  return new RegExp(
    String.raw`(${URL_TOKEN})|${OPENS}\/recipe\/${escapeRegExp(slug)}${ENDS}`,
    "g",
  );
}

/** An absolute URL that is `<origin>/recipe/<slug>`, and its host. */
function absoluteLink(slug: string): RegExp {
  return new RegExp(
    String.raw`^(https?:\/\/([^\/\s)>"'\]]+))\/recipe\/${escapeRegExp(slug)}${ENDS}`,
  );
}

/**
 * `text` with every link to `/recipe/<oldSlug>` naming `newSlug`, and how
 * many it rewrote. Unchanged (and `count: 0`) when the slugs are equal or
 * there is nothing to rewrite.
 */
export function rewriteRecipeLinks(
  text: string,
  oldSlug: string,
  newSlug: string,
): { text: string; count: number } {
  if (!oldSlug || oldSlug === newSlug || !text.includes(oldSlug)) {
    return { text, count: 0 };
  }
  let count = 0;
  const absolute = absoluteLink(oldSlug);
  const rewritten = text.replace(
    linkPattern(oldSlug),
    (match: string, url: string | undefined) => {
      if (url !== undefined) {
        /* Only this site's recipe page itself, at the start of the URL. */
        const link = absolute.exec(url);
        if (!link || !isSiteHost(link[2])) return match;
        count += 1;
        return `${link[1]}/recipe/${newSlug}${url.slice(link[0].length)}`;
      }
      count += 1;
      return `/recipe/${newSlug}`;
    },
  );
  return { text: count > 0 ? rewritten : text, count };
}

/**
 * Every string anywhere in `value` (objects and arrays, walked), rewritten
 * **in place** by `rewriteRecipeLinks`; returns how many links it rewrote.
 * Keys are never rewritten, and a string that names the slug bare — a group
 * item's `recipe`, a term's `pinned` — is not a link and is left alone.
 */
export function rewriteRecipeLinksDeep(
  value: unknown,
  oldSlug: string,
  newSlug: string,
): number {
  let count = 0;
  const visit = (container: Record<string, unknown> | unknown[]) => {
    const keys: (string | number)[] = Array.isArray(container)
      ? container.map((_, index) => index)
      : Object.keys(container);
    for (const key of keys) {
      const child = (container as Record<string | number, unknown>)[key];
      if (typeof child === "string") {
        const result = rewriteRecipeLinks(child, oldSlug, newSlug);
        if (result.count > 0) {
          (container as Record<string | number, unknown>)[key] = result.text;
          count += result.count;
        }
      } else if (typeof child === "object" && child !== null) {
        visit(child as Record<string, unknown> | unknown[]);
      }
    }
  };
  if (typeof value === "object" && value !== null) {
    visit(value as Record<string, unknown> | unknown[]);
  }
  return count;
}
