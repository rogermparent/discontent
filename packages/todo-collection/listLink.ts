/**
 * A list as a link, from one Discontent app to another. The whole list is in
 * the part after the `#`, which a browser never sends to the host:
 *
 *     #t=Cabin&a=Produce&i=4+lemons&i=2+onions&n=2
 *
 * `t` is its title; `a` an aisle, for the `i` lines after it; `l` a list of its
 * own, for the aisles after it, where one link holds several; `n`, last, how
 * many lines there are, which tells a link cut short on its way.
 */

export interface SharedListSection {
  /** The aisle, or the store, or both; "" where the list has neither. */
  name: string;
  /** The list it goes on, where one link holds several: a list a store. */
  list?: string;
  lines: string[];
}

export interface SharedList {
  title: string;
  sections: SharedListSection[];
}

export const LIST_TITLE_LIMIT = 80;
export const LIST_AISLE_LIMIT = 80;
export const LIST_LINE_LIMIT = 200;
/** As many as the editor adds at once. */
export const LIST_LINES_LIMIT = 200;
const tidy = (text: string, limit: number) =>
  text.replace(/\s+/g, " ").trim().slice(0, limit).trim();

/**
 * `encodeURIComponent`, and the marks it leaves that an app may take for the
 * end of a link: "(diced)", "Mom's", "ripe!".
 */
function encode(text: string): string {
  return encodeURIComponent(text)
    .replace(
      /[!'()*]/g,
      (mark) => `%${mark.charCodeAt(0).toString(16).toUpperCase()}`,
    )
    .replace(/%20/g, "+");
}

function decode(text: string): string {
  try {
    return decodeURIComponent(text.replace(/\+/g, " "));
  } catch {
    return "";
  }
}

/** The part after the `#`; "" for a list with nothing on it. */
export function listHash({ title, sections }: SharedList): string {
  const parts: string[] = [];
  const shownTitle = tidy(title, LIST_TITLE_LIMIT);
  if (shownTitle) parts.push(`t=${encode(shownTitle)}`);
  let count = 0;
  let aisle = "";
  let on = "";
  for (const section of sections) {
    const lines = section.lines.flatMap((line) => {
      const text = tidy(line, LIST_LINE_LIMIT);
      return text ? [text] : [];
    });
    if (lines.length === 0) continue;
    const list = tidy(section.list ?? "", LIST_TITLE_LIMIT);
    if (list !== on) {
      parts.push(`l=${encode(list)}`);
      aisle = "";
    }
    on = list;
    const name = tidy(section.name, LIST_AISLE_LIMIT);
    if (name !== aisle) parts.push(`a=${encode(name)}`);
    aisle = name;
    for (const line of lines) parts.push(`i=${encode(line)}`);
    count += lines.length;
  }
  if (count === 0) return "";
  return [...parts, `n=${count}`].join("&");
}

/** A list from a link's part after the `#`, and how many lines never came. */
export function readListHash(hash: string): SharedList & { missing: number } {
  const list: SharedList = { title: "", sections: [] };
  let section: SharedListSection | undefined;
  let on = "";
  const start = (name: string) => {
    section = { name, ...(on ? { list: on } : {}), lines: [] };
    list.sections.push(section);
    return section;
  };
  let said: number | undefined;
  let count = 0;
  for (const part of hash.replace(/^#/, "").split("&")) {
    const at = part.indexOf("=");
    const key = part.slice(0, Math.max(at, 0));
    const value = part.slice(at + 1);
    if (key === "t") list.title = tidy(decode(value), LIST_TITLE_LIMIT);
    else if (key === "n") said = Number(value) || 0;
    else if (key === "l") {
      on = tidy(decode(value), LIST_TITLE_LIMIT);
      section = undefined;
    } else if (key === "a") start(tidy(decode(value), LIST_AISLE_LIMIT));
    else if (key === "i") {
      const line = tidy(decode(value), LIST_LINE_LIMIT);
      if (!line || count >= LIST_LINES_LIMIT) continue;
      (section ?? start("")).lines.push(line);
      count += 1;
    }
  }
  return {
    title: list.title,
    sections: list.sections.filter((each) => each.lines.length > 0),
    /* No count at all: the end of the link is gone, one line at least. */
    missing: Math.max(0, (said ?? count + 1) - count),
  };
}
