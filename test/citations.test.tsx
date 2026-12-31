/** Citations in a page's text (`packages/component-library/components/Citations`). */
import { StrictMode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { CitedMarkdown } from "@discontent/component-library/components/Citations";
import StyledMarkdown from "@discontent/component-library/components/Markdown";
import {
  closestKey,
  readableDate,
  readSources,
  webAddress,
} from "@discontent/component-library/components/Citations/sources";
import {
  EMPTY_SOURCE,
  gapBefore,
  markPlace,
  newKey,
  sourceText,
} from "@discontent/component-library/components/Citations/write";
import PageFields from "@discontent/pages-collection/components/Form";
import { PageView } from "@discontent/pages-collection/components/View";
import { markdownProblem } from "../websites/portfolio/editor/controller/curation/markdown";

beforeAll(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});
afterAll(() => {
  vi.unstubAllGlobals();
});

const ARTICLE = `The harbour opened in 1902.[^review] It was rebuilt later.[^log]

It still floods in spring.[^Review]

[^review]: Harbour review
by: Ada Reed
publisher: Port Office
url: https://www.example.org/review_a_b
published: 2024-03-02
read: 2026-12-01
archive: https://archive.example/1
quote: “Built in 1902,
and rebuilt since.”

[^log]: Keeper's log, 1931
`;

const cite = (text: string, showProblems = false) =>
  render(<CitedMarkdown showProblems={showProblems}>{text}</CitedMarkdown>);

describe("a text's sources", () => {
  it("reads every line of a source", () => {
    const { body, sources, problems } = readSources(ARTICLE);
    expect(problems).toEqual([]);
    expect(body.trim().endsWith("spring.[^Review]")).toBe(true);
    expect(sources.get("review")).toEqual({
      key: "review",
      title: "Harbour review",
      by: ["Ada Reed", "Port Office"],
      url: "https://www.example.org/review_a_b",
      published: "2024-03-02",
      read: "2026-12-01",
      archive: "https://archive.example/1",
      quote: "Built in 1902, and rebuilt since.",
    });
    expect(sources.get("log")).toMatchObject({ title: "Keeper's log, 1931" });
  });

  it("reads what a phone's keyboard makes of it", () => {
    const { sources, problems } = readSources(
      "[^A Note]: A note\r\n  - By: Someone\r\n  - Url:https://example.org/x\r\nPublished : 2023",
    );
    expect(problems).toEqual([]);
    expect(sources.get("a-note")).toMatchObject({
      by: ["Someone"],
      url: "https://example.org/x",
      published: "2023",
    });
  });

  it("takes a link or a bare address for the first line", () => {
    const { sources, problems } = readSources(
      "[^a]: [A title](https://example.org/a)\n\n[^b]: https://www.example.org/b",
    );
    expect(sources.get("a")).toMatchObject({
      title: "A title",
      url: "https://example.org/a",
    });
    expect(sources.get("b")).toMatchObject({
      title: "example.org",
      url: "https://www.example.org/b",
    });
    expect(problems).toEqual(["[^b] has no title."]);
  });

  it("leaves a sample in a code block alone", () => {
    const text = "```\n[^a]: Title\n```\n\n    [^b]: Title";
    expect(readSources(text)).toMatchObject({ body: text, problems: [] });
  });

  it("allows only web addresses", () => {
    for (const bad of [
      "javascript:alert(1)",
      "data:text/html,x",
      "//example.org",
      "example.org",
      "mailto:a@example.org",
      "https://",
    ]) {
      expect(webAddress(bad)).toBeUndefined();
      const { sources, problems } = readSources(`[^a]: T\nurl: ${bad}`);
      expect(sources.get("a")?.url).toBeUndefined();
      expect(problems).toHaveLength(1);
    }
  });

  it("names a line it doesn't know, and a source described twice", () => {
    expect(readSources("[^a]: T\npubished: 2024\n\n[^A]: U").problems).toEqual([
      expect.stringContaining("“pubished:”"),
      "[^A] is described twice. The first one is used.",
    ]);
  });

  it("writes a date out, and leaves one that isn't as typed", () => {
    expect(readableDate("2024-03-02")).toBe("March 2, 2024");
    expect(readableDate("2024-03")).toBe("March 2024");
    for (const same of ["2024", "Spring 2024", "2024-02-30", "2024-13-01"]) {
      expect(readableDate(same)).toBe(same);
    }
  });

  it("guesses a misspelt key, and not a different one", () => {
    expect(closestKey("reveiw", ["review", "log"])).toBe("review");
    expect(closestKey("map", ["review", "log"])).toBeUndefined();
  });
});

describe("a page with citations", () => {
  it("numbers them in order and links both ways", () => {
    const { container } = cite(ARTICLE);
    const marks = screen.getAllByRole("doc-noteref");
    expect(marks.map((mark) => mark.textContent)).toEqual([
      "[1]",
      "[2]",
      "[1]",
    ]);
    expect(marks[0]).toHaveAccessibleName("Source 1: Harbour review");
    for (const link of container.querySelectorAll('a[href^="#"]')) {
      const id = decodeURIComponent(link.getAttribute("href")!.slice(1));
      expect(container.querySelectorAll(`[id="${id}"]`)).toHaveLength(1);
    }
    const list = screen.getByRole("doc-endnotes", { name: "Sources" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent(
      "Ada Reed · Port Office · March 2, 2024 · example.org",
    );
    expect(items[0]).toHaveTextContent("“Built in 1902, and rebuilt since.”");
    expect(items[0]).toHaveTextContent("Read December 1, 2026");
    expect(
      within(items[0]).getByRole("link", { name: "Harbour review" }),
    ).toHaveAttribute("href", "https://www.example.org/review_a_b");
    expect(
      within(items[0]).getByRole("link", {
        name: "Archived copy of Harbour review",
      }),
    ).toHaveAttribute("href", "https://archive.example/1");
    expect(within(items[0]).getAllByRole("doc-backlink")).toHaveLength(2);
    expect(within(items[1]).getAllByRole("doc-backlink")).toHaveLength(1);
    expect(screen.queryByRole("complementary")).toBeNull();
  });

  it("counts the same when React draws it twice", () => {
    const once = cite(ARTICLE).container.innerHTML;
    const { container } = render(
      <StrictMode>
        <CitedMarkdown>{ARTICLE}</CitedMarkdown>
      </StrictMode>,
    );
    expect(container.innerHTML).toBe(once);
  });

  it("works in lists, tables, quotes and bold, in reading order", () => {
    cite(
      "| a | b |\n|---|---|\n| x[^one] | y[^two] |\n\n- **z[^three]**\n\n> q[^one][^four_a]\n\n[^four_a]: 4\n[^three]: 3\n[^two]: 2\n[^one]: 1\n",
    );
    expect(
      screen.getAllByRole("doc-noteref").map((mark) => mark.textContent),
    ).toEqual(["[1]", "[2]", "[3]", "[1]", "[4]"]);
  });

  it("puts a mark written inside a link after it", () => {
    const { container } = cite("[the log[^a]](/log) says.\n\n[^a]: Log");
    expect(container.querySelector("a a")).toBeNull();
    expect(container.querySelector("p")).toHaveTextContent("the log[1] says.");
  });

  it("leaves code as it is", () => {
    const { container } = cite("Write `[^a]`.[^a]\n\n[^a]: T");
    expect(container.querySelector("code")).toHaveTextContent("[^a]");
    expect(screen.getAllByRole("doc-noteref")).toHaveLength(1);
  });

  it("draws a source as plain text", () => {
    const { container } = cite(
      "x[^a]\n\n[^a]: <img src=x onerror=alert(1)> *T*\nby: <b>B</b>\nurl: javascript:alert(1)\nquote: [q](https://example.org)",
    );
    expect(container.querySelector("img, b, em")).toBeNull();
    const item = screen.getByRole("listitem");
    expect(item).toHaveTextContent("<img src=x onerror=alert(1)> *T*");
    expect(within(item).queryByRole("link")).toBeNull();
  });

  it("names the list by a heading typed over the sources", () => {
    cite("x[^a]\n\n## Further reading\n\n[^a]: T");
    expect(screen.getAllByRole("heading").map((h) => h.textContent)).toEqual([
      "Further reading",
    ]);
    screen.getByRole("doc-endnotes", { name: "Further reading" });
  });

  it("tells its writer what is wrong, and a reader nothing", () => {
    const text =
      "x[^reveiw] y[^none] z[^review]\n\n[^review]: T\n\n[^spare]: U";
    const reader = cite(text);
    expect(reader.container).toHaveTextContent("x[^reveiw] y[^none] z[1]");
    expect(screen.queryByRole("complementary")).toBeNull();
    reader.unmount();

    cite(text, true);
    const notes = screen.getByRole("complementary", {
      name: "Citations to put right",
    });
    expect(
      within(notes)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual([
      "There is no source called “reveiw”. Did you mean [^review]?",
      "There is no source called “none”. Add a line that starts [^none]: and its title.",
      "Nothing cites [^spare], so it isn't in the list.",
    ]);
    screen.getByText("[^none] has no source");
  });

  it("draws a page with no sources as it always was", () => {
    for (const content of [
      "Plain *text* [link](https://example.org).\n\n## Sources\n",
      "One paragraph",
      "A stray [^mark] and `[^x]`.",
    ]) {
      const { container } = render(
        <PageView page={{ name: "P", date: 0, content }} />,
      );
      expect(container.innerHTML).toContain(
        renderToStaticMarkup(
          <StyledMarkdown forceBlock={true}>{content}</StyledMarkdown>,
        ),
      );
    }
  });
});

describe("writing one", () => {
  it("makes a short free key and the source's lines", () => {
    expect(newKey("The Harbour Review of 1902", [])).toBe("the-harbour-review");
    expect(newKey("Log", ["log", "log-2"])).toBe("log-3");
    expect(newKey("日本", [])).toBe("source");
    const draft = { ...EMPTY_SOURCE, title: " A\nB ", quote: "q" };
    expect(sourceText("a", draft)).toBe("[^a]: A B\nquote: q");
  });

  it("puts the mark at the cursor, before a space left there", () => {
    expect(markPlace("A claim. ", 9)).toBe(8);
    expect(markPlace("A claim. More", 8)).toBe(8);
    expect(markPlace("A claim.\n\n[^a]: T", 0)).toBe(8);
    expect(gapBefore("a")).toBe("\n\n");
    expect(gapBefore("a\n")).toBe("\n");
    expect(gapBefore("")).toBe("");
  });

  const open = (content: string) => {
    const onSubmit = vi.fn((event) => event.preventDefault());
    render(
      <form onSubmit={onSubmit}>
        <PageFields page={{ content }} state={{ message: "", errors: {} }} />
      </form>,
    );
    const field = screen.getByLabelText<HTMLTextAreaElement>("Content");
    return { field, onSubmit };
  };
  const press = (name: string) =>
    fireEvent.click(screen.getByRole("button", { name }));
  const type = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });

  it("adds a source from the page form, then cites it again", () => {
    const { field, onSubmit } = open("One claim. Two claims.");
    field.setSelectionRange(10, 10);
    press("Cite");
    fireEvent.keyDown(screen.getByLabelText("Title"), { key: "Enter" });
    expect(screen.getByRole("alert")).toHaveTextContent("Give it a title.");
    expect(screen.getByLabelText("Title")).toHaveFocus();
    type("Title", "Harbour review");
    type("Web address", "not an address");
    press("Add and cite");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "That isn't a web address.",
    );
    type("Web address", "example.org/review");
    type("Date you read it", "2026-12-01");
    fireEvent.keyDown(screen.getByLabelText("Title"), { key: "Enter" });
    expect(field.value).toBe(
      "One claim.[^harbour-review] Two claims.\n\n[^harbour-review]: Harbour review\nurl: https://example.org/review\nread: 2026-12-01\n",
    );
    expect(field).toHaveFocus();
    expect(onSubmit).not.toHaveBeenCalled();

    const end = field.value.indexOf("\n");
    field.setSelectionRange(end, end);
    press("Cite");
    press("Harbour review");
    expect(field.value).toContain("Two claims.[^harbour-review]\n");

    press("Preview");
    expect(screen.getAllByRole("doc-noteref")).toHaveLength(2);
    expect(screen.queryByRole("complementary")).toBeNull();
  });

  it("closes on Escape and changes nothing", () => {
    const { field } = open("A claim.");
    press("Cite");
    fireEvent.keyDown(screen.getByLabelText("Title"), { key: "Escape" });
    expect(screen.queryByLabelText("Title")).toBeNull();
    expect(screen.getByRole("button", { name: "Cite" })).toHaveFocus();
    expect(field.value).toBe("A claim.");
  });
});

describe("who to credit", () => {
  const box = (container: HTMLElement) => container.querySelector("details")!;

  it("reads a name and what they did, a line each", () => {
    const { body, credits, sources } = readSources(
      "Text.[^a]\n\n## Sources\n\n[^a]: T\n\n## Credits\n\n[^credits]:\nAda Reed: found the plans\n\n- b_c_9: copied the page: twice\n<b>Dee</b>\nre:mark: drew the map\n",
    );
    expect(credits).toEqual([
      { name: "Ada Reed", did: "found the plans" },
      { name: "b_c_9", did: "copied the page: twice" },
      { name: "<b>Dee</b>", did: "" },
      { name: "re:mark", did: "drew the map" },
    ]);
    expect(body.trim()).toBe("Text.[^a]\n\n## Sources");
    expect([...sources.keys()]).toEqual(["a"]);
  });

  it("leaves no name in the open, however it was typed", () => {
    for (const text of [
      "[^credits]: Ada: found it",
      "[^Credit]:\nAda: found it",
      "[^credits]\nAda: found it",
      "      [^credits]:\n\nBo: x\n\n\nAda: found it",
      "[^credits]:\nBo: x\n```\nAda: found it\n```",
      "[^credits]:\nBo: x\n[^credits]:\nAda: found it",
    ]) {
      const { container, unmount } = cite(`Text.\n\n${text}`);
      expect(box(container)).toHaveTextContent("Ada");
      const rest = container.cloneNode(true) as HTMLElement;
      box(rest).remove();
      expect(rest.textContent).toBe("Text.");
      unmount();
    }
  });

  it("goes on with the page at the next heading or source", () => {
    const { body, credits, sources } = readSources(
      "[^credits]:\nAda: x\n\n## More\n\nWords.\n\n[^credits]:\nBo: y\n[^a]: T",
    );
    expect(body.trim()).toBe("## More\n\nWords.");
    expect(credits.map(({ name }) => name)).toEqual(["Ada", "Bo"]);
    expect(sources.has("a")).toBe(true);
  });

  it("is one closed box after the sources, saying what it holds", () => {
    const { container } = cite(
      "A.[^a]\n\n[^a]: T\n\n[^credits]:\nAda Reed: found the plans",
    );
    const details = box(container);
    expect(details.open).toBe(false);
    expect(details.previousElementSibling).toBe(
      screen.getByRole("doc-endnotes"),
    );
    expect(details.querySelector("summary")).toHaveTextContent(
      "Credits Opens a list of names, some of which may offend.",
    );
    /* Not displayed while closed, so a browser's Find can't open it. */
    expect(details.querySelector("ul")).toHaveClass(
      "hidden",
      "group-open/credits:block",
    );
    expect(details).toHaveAttribute("data-nosnippet");
    expect(details).toHaveTextContent("Ada Reed: found the plans");
  });

  it("can't be cited", () => {
    cite("A.[^credits]\n\n[^credits]:\nAda: x", true);
    expect(screen.getByRole("complementary")).toHaveTextContent(
      "“credits” is the Credits box, so it can't be cited.",
    );
  });

  it("closes as the reader leaves, so Back finds it closed", () => {
    const { container } = cite("A.\n\n[^credits]:\nAda: x");
    box(container).open = true;
    fireEvent(window, new Event("pagehide"));
    expect(box(container).open).toBe(false);
  });

  it("keeps a sample in a code block, and the heading of a page without one", () => {
    const sample = "```\n[^credits]:\nAda: x\n```";
    expect(readSources(sample)).toMatchObject({ body: sample, credits: [] });
    const { container } = cite("A.\n\n## Last words\n\n[^credits]: Ada");
    expect(container.querySelector("h2")).toHaveTextContent("Last words");
  });
});

describe("the portfolio's tools", () => {
  it("take an article with sources", () => {
    expect(markdownProblem(ARTICLE)).toBeUndefined();
  });

  /* As written the picture is inside code; the page takes out the line that
   * closes it, and draws the picture. */
  it("refuse what shows only once the sources are out", () => {
    const text = "`\n<img src=https://example.org/x>\n[^a]: `";
    const drawn = render(<CitedMarkdown>{text}</CitedMarkdown>);
    expect(drawn.container.querySelector("img")).not.toBeNull();
    expect(markdownProblem(text)).toContain("picture");
  });
});
