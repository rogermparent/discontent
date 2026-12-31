import Markdown, { MarkdownToJSX } from "markdown-to-jsx/react";
import Link from "next/link";
import { ReactNode, ElementType } from "react";
import { Url } from "url";
import { normalizeLineEndings } from "./normalize";

function MarkdownLink({
  href,
  children,
}: {
  href?: Url | string;
  children?: ReactNode;
}) {
  /*
   * No address, or one markdown-to-jsx refused to pass on ("javascript:…"
   * arrives here as none): the words alone. Imported pages hold such links
   * (`[Print]()`, `<a name="x">`), and throwing took the whole page down, and
   * with it a static export of every other page.
   */
  if (!href) return <>{children}</>;
  /* A link within the page ("#recipe-note-2", 47j) stays in this tab. */
  if (typeof href === "string" && href.startsWith("#")) {
    return <a href={href}>{children}</a>;
  }
  return (
    <Link href={href} target="_blank">
      {children}
    </Link>
  );
}

/**
 * A table in its own sideways scroller (epic 31): a wide chart scrolls inside
 * the column instead of pushing the page past the viewport on a phone.
 */
function MarkdownTable({ children }: { children?: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table>{children}</table>
    </div>
  );
}

/** What the sites draw in place of a Markdown link and table. */
export const markdownOverrides: MarkdownToJSX.Overrides = {
  a: { component: MarkdownLink },
  table: { component: MarkdownTable },
};

export default function StyledMarkdown({
  children,
  components,
  forceWrapper,
  forceInline,
  forceBlock,
  className = "markdown-body",
  wrapper,
  renderRule,
}: {
  children: string;
  components?: MarkdownToJSX.Overrides;
  forceWrapper?: boolean;
  forceInline?: boolean;
  forceBlock?: boolean;
  className?: string;
  wrapper?: ElementType;
  /**
   * markdown-to-jsx's per-node render hook, passed through (42c2: the recipe
   * page turns durations in a step's text into timer buttons with it).
   */
  renderRule?: MarkdownToJSX.Options["renderRule"];
}) {
  return (
    <Markdown
      className={className}
      options={{
        overrides: { ...markdownOverrides, ...components },
        forceWrapper,
        forceInline,
        forceBlock,
        wrapper,
        renderRule,
      }}
    >
      {/*
       * Only a string is normalised. Content can reach here with no text at
       * all — until epic 31f converted them, 38 recipes carried an
       * ingredient-style `{type: "heading", name}` entry in `instructions`,
       * which rendered its step with `text` undefined — and markdown-to-jsx
       * renders that as nothing, which is what those pages did before the CRLF
       * fix made it a `.replace` on undefined and every one of them a 500
       * (found by epic 30a's export gate). The guard stays: a hand-edited or
       * Pi-written recipe can still carry the old shape.
       */}
      {typeof children === "string" ? normalizeLineEndings(children) : children}
    </Markdown>
  );
}
