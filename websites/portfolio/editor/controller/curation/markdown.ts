import { readSources } from "@discontent/component-library/components/Citations/sources";
import { normalizeLineEndings } from "@discontent/component-library/components/Markdown/normalize";
import { compiler } from "markdown-to-jsx";
import { isValidElement, type ReactNode } from "react";

/** A picture from this site: a path here, however a browser would read it. */
function isOwnPicture(address: unknown): boolean {
  const here = "https://this-site.invalid";
  return (
    typeof address === "string" &&
    address.startsWith("/") &&
    URL.canParse(address, here) &&
    new URL(address, here).origin === here
  );
}

/** A table's own alignment, and no other style. */
const isAlignment = (style: unknown) =>
  !!style &&
  typeof style === "object" &&
  Object.keys(style).every((name) => name === "textAlign");

/** What Markdown itself puts on an element; anything else was typed as HTML. */
const ALLOWED: Record<string, readonly string[]> = {
  a: ["href", "title"],
  img: ["src", "alt", "title"],
  code: ["className"],
  ol: ["start"],
  input: ["type", "checked", "readOnly"],
  td: ["style"],
  th: ["style"],
};

/**
 * Why this Markdown can't be stored by a tool, or `undefined`.
 *
 * The page draws HTML and pictures, and both can fetch an address the moment
 * it is opened, or lay a form over the editor. Words that came by way of
 * somebody else's page have no business doing either, so HTML may carry no
 * attributes and a picture has to be one of this site's own.
 *
 * It looks at the elements the page would draw, not at the text or the
 * parser's tree: both of those can be written so that they say one thing and
 * draw another (an unclosed comment before an `<img>` did it).
 */
export function markdownProblem(markdown: string): string | undefined {
  /* And as a page draws it, with its sources out: without their lines, what
   * was code before could be drawn after. */
  const waiting: ReactNode[] = [
    normalizeLineEndings(markdown),
    readSources(markdown).body,
  ].map((text) => compiler(text, { forceWrapper: true }));
  while (waiting.length > 0) {
    const node = waiting.pop();
    if (Array.isArray(node)) {
      for (const child of node) waiting.push(child);
      continue;
    }
    if (!isValidElement<Record<string, unknown>>(node)) continue;
    const { children, ...props } = node.props;
    const tag = typeof node.type === "string" ? node.type : "";
    for (const [name, value] of Object.entries(props)) {
      if (value === undefined || name === "id") continue;
      if (
        !ALLOWED[tag]?.includes(name) ||
        (name === "style" && !isAlignment(value))
      ) {
        return "HTML can't have attributes. Use Markdown, or put a sample in a code block.";
      }
      if (name === "src" && !isOwnPicture(value)) {
        return "A picture has to be one of this site's own, starting with /.";
      }
    }
    waiting.push(children as ReactNode);
  }
  return undefined;
}
