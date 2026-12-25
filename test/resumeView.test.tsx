// What a resume shows and links to, and how many pages it is said to print on.

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { countPages } from "../websites/resume-builder/src/components/Resume/Checks/countPages";
import {
  descriptionHref,
  emailLink,
  githubLink,
  linkedinLink,
  unlinkedAddresses,
  webAddress,
} from "../websites/resume-builder/src/components/Resume/links";
import { resumeTitle } from "../websites/resume-builder/src/components/Resume/title";
import { ResumeView } from "../websites/resume-builder/src/components/Resume/View";
import type { Resume } from "../websites/resume-builder/src/controller/types";

const BASE: Resume = { date: 1, job: "Engineer", company: "Acme" };

describe("webAddress", () => {
  it.each([
    ["janedoe.dev", "https://janedoe.dev/"],
    [" www.janedoe.dev/work?a=1 ", "https://www.janedoe.dev/work?a=1"],
    ["janedoe.dev:8080", "https://janedoe.dev:8080/"],
    ["//janedoe.dev", "https://janedoe.dev/"],
    ["http://janedoe.dev", "http://janedoe.dev/"],
    ["HTTPS://janedoe.dev/a", "https://janedoe.dev/a"],
  ])("reads %j", (typed, address) => {
    expect(webAddress(typed)).toBe(address);
  });

  it.each([
    "",
    "janedoe",
    "coming soon.",
    "/resume/other",
    "javascript:alert(1)//a.b",
    "javascript://a.b/%0aalert(1)",
    "jane@example.com",
    "https://",
  ])("refuses %j", (typed) => {
    expect(webAddress(typed)).toBeUndefined();
  });
});

describe("profile links", () => {
  it.each([
    "janedoe",
    "@janedoe",
    "github.com/janedoe",
    "https://github.com/janedoe/",
    "http://www.github.com/janedoe?tab=repositories",
  ])("reads the GitHub profile %j", (typed) => {
    expect(githubLink(typed)).toEqual({
      href: "https://github.com/janedoe",
      label: "github.com/janedoe",
    });
  });

  it.each([
    "janedoe",
    "in/janedoe",
    "/in/janedoe/",
    "linkedin.com/in/janedoe",
    "https://www.linkedin.com/in/janedoe/",
  ])("reads the LinkedIn profile %j", (typed) => {
    expect(linkedinLink(typed)).toEqual({
      href: "https://www.linkedin.com/in/janedoe",
      label: "linkedin.com/in/janedoe",
    });
  });

  it("leaves an address on another site alone", () => {
    expect(githubLink("https://codeberg.org/janedoe")).toEqual({
      href: "https://codeberg.org/janedoe",
      label: "https://codeberg.org/janedoe",
    });
  });

  it("keeps a name with a dot in it a name", () => {
    expect(linkedinLink("in/jane.doe").href).toBe(
      "https://www.linkedin.com/in/jane.doe",
    );
  });

  it("makes no link of words", () => {
    expect(githubLink("ask me")).toEqual({ label: "ask me" });
    expect(emailLink("ask me")).toEqual({ label: "ask me" });
  });
});

describe("a description's links", () => {
  it("keeps mail and phone links, completes a bare site, drops the rest", () => {
    expect(descriptionHref("mailto:jane@example.com")).toBe(
      "mailto:jane@example.com",
    );
    expect(descriptionHref("tel:555-1234")).toBe("tel:555-1234");
    expect(descriptionHref("janedoe.dev")).toBe("https://janedoe.dev/");
    expect(descriptionHref("other-page")).toBeUndefined();
  });
});

describe("unlinkedAddresses", () => {
  it("names the field and what was typed", () => {
    expect(
      unlinkedAddresses({
        ...BASE,
        email: "jane@example.com",
        website: "coming soon",
        github: "",
        projects: [{ name: "Notes", url: ["notes.example", "soon", ""] }],
      }),
    ).toEqual([
      { field: "Website", typed: "coming soon" },
      { field: "Project Notes", typed: "soon" },
    ]);
  });
});

describe("resumeTitle", () => {
  it("names the person and the job, never the company", () => {
    expect(resumeTitle({ ...BASE, name: "Jane Doe" })).toBe(
      "Jane Doe - Engineer",
    );
    expect(resumeTitle(BASE)).toBe("Engineer");
  });
});

describe("ResumeView", () => {
  it("sends a bare website to the website", () => {
    render(<ResumeView resume={{ ...BASE, website: "janedoe.dev" }} />);
    expect(screen.getByRole("link", { name: "janedoe.dev" })).toHaveAttribute(
      "href",
      "https://janedoe.dev/",
    );
  });

  it("shows a lone end date, and both when there are two", () => {
    render(
      <ResumeView
        resume={{
          ...BASE,
          education: [
            { school: "State", startDate: "", endDate: "2012" },
            { school: "City", startDate: "2004", endDate: "2008" },
          ],
          experience: [{ title: "Welder", startDate: "2015", endDate: "" }],
        }}
      />,
    );
    expect(screen.getByText("2012")).toBeInTheDocument();
    expect(screen.getByText("2004 - 2008")).toBeInTheDocument();
    expect(screen.getByText("2015")).toBeInTheDocument();
  });

  it("has a Skills heading only with skills under it", () => {
    const { rerender } = render(<ResumeView resume={BASE} />);
    expect(screen.queryByText("Skills")).toBeNull();
    rerender(<ResumeView resume={{ ...BASE, skills: ["Welding"] }} />);
    expect(screen.getByText("Skills")).toBeInTheDocument();
  });

  it("completes the links in a description", () => {
    render(
      <ResumeView
        resume={{
          ...BASE,
          experience: [
            { title: "Welder", description: "See [it](janedoe.dev/it)." },
          ],
        }}
      />,
    );
    expect(screen.getByRole("link", { name: "it" })).toHaveAttribute(
      "href",
      "https://janedoe.dev/it",
    );
  });
});

describe("countPages", () => {
  it("is one page up to a full page", () => {
    expect(countPages(0, [], 100)).toBe(1);
    expect(countPages(100, [], 100)).toBe(1);
    expect(countPages(101, [], 100)).toBe(2);
  });

  it("moves a block that would cross a page, and what follows it", () => {
    const blocks = [
      { top: 0, bottom: 60 },
      { top: 60, bottom: 120 },
      { top: 120, bottom: 180 },
    ];
    /* 180 would fit two pages; kept whole, each block takes its own. */
    expect(countPages(180, blocks, 100)).toBe(3);
  });

  it("starts a block longer than a page on a fresh one, once", () => {
    const blocks = [
      { top: 10, bottom: 160 },
      { top: 160, bottom: 200 },
    ];
    expect(countPages(200, blocks, 100)).toBe(3);
    expect(countPages(150, [{ top: 0, bottom: 150 }], 100)).toBe(2);
  });
});
