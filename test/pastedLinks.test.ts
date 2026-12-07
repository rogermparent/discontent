// @vitest-environment node
//
// 62m: the links in a paste — every http(s) URL, in order, each page once,
// what is not the URL's own taken off its end — and the batch page's words
// (the count line, the rows' order).

import { describe, expect, it } from "vitest";

import {
  PASTED_LINKS_MAX,
  extractLinks,
  trimPastedUrl,
} from "recipe-website-common/util/pastedLinks";

import {
  batchStatusWords,
  countLine,
  orderedLinks,
} from "../websites/recipe-website/editor/controller/linkBatchWords";
import {
  countLinks,
  type LinkBatchItem,
} from "../websites/recipe-website/editor/controller/curation/linkBatchStore";

describe("extractLinks", () => {
  it("takes one per line, keeps their order, and drops blank lines", () => {
    expect(
      extractLinks(
        [
          "https://example.com/pie/",
          "",
          "   http://example.org/stew  ",
          "https://www.example.net/a?b=1",
        ].join("\n"),
      ),
    ).toEqual({
      links: [
        "https://example.com/pie/",
        "http://example.org/stew",
        "https://www.example.net/a?b=1",
      ],
      duplicates: 0,
      over: 0,
    });
  });

  it("pulls every link out of prose, markdown and a list, without the punctuation after it", () => {
    const text = [
      "Try these: https://a.example/soup, and https://b.example/stew.",
      "- [Bread](https://c.example/bread)",
      "(see https://d.example/pie) or <https://e.example/tart>",
      "A wiki page https://f.example/wiki/Pie_(dessert) too!",
      "Not this: ftp://g.example/x or example.com/y",
    ].join("\n");
    expect(extractLinks(text).links).toEqual([
      "https://a.example/soup",
      "https://b.example/stew",
      "https://c.example/bread",
      "https://d.example/pie",
      "https://e.example/tart",
      "https://f.example/wiki/Pie_(dessert)",
    ]);
  });

  it("takes each page once: www, a trailing slash, a fragment and a YouTube spelling are the same page", () => {
    const { links, duplicates } = extractLinks(
      [
        "https://example.com/pie/",
        "https://www.example.com/pie",
        "https://example.com/pie/#recipe",
        "https://www.youtube.com/watch?v=abc123",
        "https://youtu.be/abc123",
        "https://example.com/cake#jump",
      ].join("\n"),
    );
    expect(links).toEqual([
      "https://example.com/pie/",
      "https://www.youtube.com/watch?v=abc123",
      "https://example.com/cake",
    ]);
    expect(duplicates).toBe(3);
  });

  it("takes at most the cap and counts the rest", () => {
    const text = Array.from(
      { length: PASTED_LINKS_MAX + 3 },
      (_, index) => `https://example.com/r/${index}`,
    ).join("\n");
    const { links, over } = extractLinks(text);
    expect(links).toHaveLength(PASTED_LINKS_MAX);
    expect(over).toBe(3);
    expect(extractLinks(text, 2).links).toEqual([
      "https://example.com/r/0",
      "https://example.com/r/1",
    ]);
  });

  it("finds nothing in text with no links", () => {
    expect(extractLinks("pie, stew and bread")).toEqual({
      links: [],
      duplicates: 0,
      over: 0,
    });
  });

  it("trims what closes a sentence or a bracket, not a paren the URL opened", () => {
    expect(trimPastedUrl("https://a.example/x).")).toBe("https://a.example/x");
    expect(trimPastedUrl("https://a.example/x_(y)")).toBe(
      "https://a.example/x_(y)",
    );
    expect(trimPastedUrl("https://a.example/x]")).toBe("https://a.example/x");
    expect(trimPastedUrl("https://a.example/x”;")).toBe("https://a.example/x");
  });
});

describe("the batch page's words", () => {
  const item = (n: number, state: LinkBatchItem["state"]): LinkBatchItem => ({
    n,
    url: `https://example.com/${n}`,
    state,
    updatedAt: 0,
  });
  const items = [
    item(1, "imported"),
    item(2, "needs-you"),
    item(3, "waiting"),
    item(4, "failed"),
    item(5, "needs-you"),
    item(6, "existing"),
    item(7, "skipped"),
    item(8, "importing"),
  ];

  it("counts by state, in one line, the zero parts left out", () => {
    expect(countLine(countLinks(items))).toBe(
      "1 imported · 2 need you · 1 failed · 1 already here · 1 skipped · 1 importing · 1 waiting",
    );
    expect(
      countLine(countLinks([item(1, "imported"), item(2, "needs-you")])),
    ).toBe("1 imported · 1 needs you");
    expect(countLine(countLinks([]))).toBe("No links");
  });

  it("puts what needs you first, then failed, moving, settled — each in pasted order", () => {
    expect(orderedLinks(items).map((row) => row.n)).toEqual([
      2, 5, 4, 8, 3, 1, 6, 7,
    ]);
  });

  it("says what the batch is doing", () => {
    const counts = countLinks(items);
    expect(batchStatusWords("running", counts)).toMatch(/leave this page/);
    expect(batchStatusWords("stopped", counts)).toBe(
      "Stopped — 1 link still to import.",
    );
    expect(batchStatusWords("done", counts)).toBe("Done — 2 links need you.");
  });
});
