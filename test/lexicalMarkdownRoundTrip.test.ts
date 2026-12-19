import { describe, expect, it } from "vitest";
import { createEditor } from "lexical";
import { HeadingNode, QuoteNode } from "@lexical/rich-text";
import { ListItemNode, ListNode } from "@lexical/list";
import { CodeNode } from "@lexical/code";
import { LinkNode } from "@lexical/link";
import {
  $exportMarkdown,
  $importMarkdown,
  PLAIN_MARKDOWN,
  RECIPE_MARKDOWN,
  type MarkdownDialect,
} from "@discontent/component-library/components/Form/inputs/LexicalMarkdown/transformers";

/**
 * Markdown read into the rich editor and written back out, as the
 * LexicalMarkdown input does when someone edits a field in rich mode.
 */
function roundTrip(markdown: string, dialect: MarkdownDialect): string {
  const editor = createEditor({
    namespace: dialect.namespace,
    nodes: [
      HeadingNode,
      QuoteNode,
      ListNode,
      ListItemNode,
      CodeNode,
      LinkNode,
      ...dialect.nodes,
    ],
    onError: (error) => {
      throw error;
    },
  });
  editor.update(() => $importMarkdown(markdown, dialect.transformers), {
    discrete: true,
  });
  return editor.read(() => $exportMarkdown(dialect.transformers));
}

describe("LexicalMarkdown round trip", () => {
  /* Lexical 0.53+ writes a `<` that opens a tag as `&#60;`; 0.44 left it. */
  it.each([
    "Adapted from <i>Salt Fat Acid Heat</i>",
    'Add <Multiplyable baseNumber="2" /> cups of flour',
    'Adapted from <i>X</i>: add <Multiplyable baseNumber="1.5" /> cups',
    "Watch <VideoTime time={10}>0:10</VideoTime> for the fold",
    "**From <i>X</i>**, then <span>more</span> <br/>",
    "[A <i>book</i>](https://example.com/book)",
    "a < b, 3 <5 and a last <",
    "Use `<b>` and `&#60;` in code",
    "```\n<i>x</i> &#60;\n```",
  ])("recipe dialect keeps %j", (markdown) => {
    expect(roundTrip(markdown, RECIPE_MARKDOWN)).toBe(markdown);
  });

  it.each(["Adapted from <i>X</i>", "**From <i>X</i>** and *more*"])(
    "plain dialect keeps %j",
    (markdown) => {
      expect(roundTrip(markdown, PLAIN_MARKDOWN)).toBe(markdown);
    },
  );

  it("still escapes markdown markers in the same text", () => {
    expect(roundTrip("From <i>X</i> \\*not bold\\*", RECIPE_MARKDOWN)).toBe(
      "From <i>X</i> \\*not bold\\*",
    );
  });
});
