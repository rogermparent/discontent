import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ProjectIndexEntry } from "@discontent/projects-collection/controller/data/readIndex";
import {
  ProjectView,
  splitEmbeds,
} from "@discontent/projects-collection/components/View";
import {
  sharedTags,
  splitHistory,
} from "../websites/portfolio/common/components/Index/history";
import { IndexSearchProvider } from "../websites/portfolio/common/components/Index/SearchContext";
import { PostureShell } from "../websites/portfolio/common/components/Index/PostureShell";

/*
 * The portfolio's History posture: the owner, then the featured works in the
 * order they happened, then the rest. And the live pieces a case study holds.
 */

const work = (
  slug: string,
  year: number,
  extra: Partial<ProjectIndexEntry> = {},
) =>
  ({
    slug,
    name: slug,
    date: Date.UTC(year, 5, 1),
    ...extra,
  }) as ProjectIndexEntry;

// Newest first, as the index hands them over.
const WORKS = [
  work("now", 2025, { featured: true, tags: ["react", "next.js"] }),
  work("aside", 2024),
  work("then", 2020, { featured: true, tags: ["gatsby", "react"] }),
];

describe("splitting a history", () => {
  const slugs = (works: ProjectIndexEntry[]) => works.map(({ slug }) => slug);

  it("tells the featured works oldest first, and lists the rest", () => {
    const { story, rest } = splitHistory(WORKS);
    expect(slugs(story)).toEqual(["then", "now"]);
    expect(slugs(rest)).toEqual(["aside"]);
  });

  it("tells every work when none is featured", () => {
    const { story, rest } = splitHistory([work("b", 2022), work("a", 2021)]);
    expect(slugs(story)).toEqual(["a", "b"]);
    expect(rest).toEqual([]);
  });

  it("finds only the tags every work carries", () => {
    expect(sharedTags(splitHistory(WORKS).story)).toEqual(["react"]);
    expect(sharedTags(WORKS)).toEqual([]);
    expect(sharedTags([WORKS[0]])).toEqual([]);
  });
});

describe("the page", () => {
  beforeEach(() => sessionStorage.clear());
  afterEach(cleanup);

  it("opens with the owner, and a filter reaches every work", () => {
    render(
      <IndexSearchProvider projects={WORKS}>
        <PostureShell
          posture="history"
          title="Ada Lovelace"
          statement="I write programs."
          intro={<p>First the notes.</p>}
        />
      </IndexSearchProvider>,
    );
    const main = screen.getByRole("main").textContent!;
    const order = [
      "Ada Lovelace",
      "I write programs.",
      "First the notes.",
      "Work",
    ];
    expect(order.map((text) => main.indexOf(text))).toEqual(
      order.map((text) => main.indexOf(text)).sort((a, b) => a - b),
    );
    const links = () =>
      screen.getAllByRole("link").map((a) => a.getAttribute("href"));
    expect(links()).toEqual([
      "/project/then",
      "/project/now",
      "/project/aside",
    ]);

    fireEvent.change(screen.getByLabelText("Filter works"), {
      target: { value: "aside" },
    });
    expect(links()).toEqual(["/project/aside"]);
  });
});

describe("a case study's live pieces", () => {
  afterEach(cleanup);

  it("cuts the prose only at a line that names one", () => {
    expect(splitEmbeds("One.\r\n\r\n<TryIt />\r\n\r\nTwo.", ["TryIt"])).toEqual(
      ["One.\r\n\r\n", "TryIt", "\n\r\nTwo."],
    );
    const inline = "Write `<TryIt />` on a line.\n\n<Other />";
    expect(splitEmbeds(inline, ["TryIt"])).toEqual([inline]);
    expect(splitEmbeds("<TryIt />", [])).toEqual(["<TryIt />"]);
  });

  it("puts it between the prose, outside the prose's styles", () => {
    render(
      <ProjectView
        project={{ name: "A", date: 0, content: "One.\n\n<TryIt />\n\nTwo." }}
        embeds={{ TryIt: <button>Live</button> }}
      />,
    );
    const live = screen.getByRole("button", { name: "Live" });
    expect(live.closest(".markdown-body")).toBeNull();
    expect(live.parentElement!.textContent).toMatch(/One\.\s*Live\s*Two\./);
  });
});
