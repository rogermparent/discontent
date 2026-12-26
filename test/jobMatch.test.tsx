// "Match a job ad" in the resume builder: what an ad is read to ask for, and
// which of it a resume says. Every resume and ad here is made up.

import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { JobMatch } from "../websites/resume-builder/src/components/Resume/JobMatch";
import {
  matchAd,
  type ResumeToMatch,
} from "../websites/resume-builder/src/components/Resume/JobMatch/matchAd";
import { readAd } from "../websites/resume-builder/src/components/Resume/JobMatch/readAd";
import {
  plainLine,
  resumeLines,
} from "../websites/resume-builder/src/components/Resume/JobMatch/resumeLines";
import { wordKey } from "../websites/resume-builder/src/components/Resume/JobMatch/words";

const resume = (
  slug: string,
  skills: string[],
  description = "",
): ResumeToMatch => ({
  slug,
  name: `Engineer for ${slug}`,
  lines: resumeLines({
    date: 1,
    job: "Engineer",
    company: slug,
    skills,
    experience: [{ title: "Builder", company: "Oracle", description }],
  }),
});

const asked = (ad: string, options?: Parameters<typeof readAd>[1]) =>
  readAd(ad, options).terms.map(({ label }) => label);

describe("wordKey", () => {
  it.each([
    ["managed", "managing", "management", "manages"],
    ["operate", "operating", "operations"],
    ["plan", "planning", "planned"],
    ["library", "libraries"],
    ["install", "installing", "installed"],
    ["API", "APIs", "api"],
    ["process", "processes", "processed"],
    ["résumé", "resume", "resumes"],
  ])("reads %s and its forms as one word", (...forms) => {
    expect(new Set(forms.map(wordKey)).size).toBe(1);
  });

  it.each([
    ["accounts", "accounting"],
    ["market", "marketing"],
    ["manager", "management"],
    ["C", "C++"],
    ["C", "C#"],
    ["Java", "JavaScript"],
  ])("keeps %s and %s apart", (one, other) => {
    expect(wordKey(one)).not.toBe(wordKey(other));
  });
});

describe("readAd", () => {
  it("reads an ad for a software job", () => {
    const { terms, checks, skipped } = readAd(
      `Senior Front-End Engineer
About Acme
Acme makes widgets. We use Salesforce internally.

What you'll do
- Build interfaces in React and TypeScript
- Own CI/CD for our front end, running on AWS and K8s

Requirements:
• 5+ years of experience with HTML/CSS and Node.js
• Strong knowledge of relational databases such as Postgres
• Excellent communication skills

Nice to have
• Familiarity with Datadog and event-driven architecture

Benefits
• 401(k), dental, Shopify discount

Acme is an equal opportunity employer, regardless of GAAP.`,
      { ignore: ["Acme"] },
    );
    const labels = terms.map(({ label }) => label);
    expect(labels).toEqual(
      expect.arrayContaining([
        "React",
        "TypeScript",
        "CI/CD",
        "AWS",
        "K8s",
        "HTML",
        "CSS",
        "Node.js",
        "Postgres",
        "communication",
        "Datadog",
        "event-driven architecture",
      ]),
    );
    for (const not of ["Salesforce", "Shopify", "GAAP", "Acme", "Senior"]) {
      expect(labels).not.toContain(not);
    }
    expect(terms.find(({ label }) => label === "Datadog")?.nice).toBe(true);
    expect(terms.find(({ label }) => label === "React")?.nice).toBe(false);
    expect(terms[0]).toMatchObject({ label: "Front-End", count: 2 });
    expect(checks).toEqual([
      "5+ years of experience with HTML/CSS and Node.js",
    ]);
    expect(skipped).toEqual(["About Acme", "Benefits"]);
  });

  it("reads an ad for a job that isn't software", () => {
    const { terms, checks } = readAd(`Warehouse Associate needed! Pay: $22/hr
We're hiring for our Newark facility. You will operate a sit-down forklift.
Job Requirements
Experience with inventory control, order picking and RF scanners
Basic computer skills (Excel, Outlook)
Ability to lift 50 lbs
High school diploma or GED
Bilingual a plus
We offer: health insurance, paid time off`);
    const labels = terms.map(({ label }) => label);
    expect(labels).toEqual(
      expect.arrayContaining([
        "forklift",
        "inventory control",
        "order picking",
        "RF scanners",
        "Excel",
        "Outlook",
        "Bilingual",
      ]),
    );
    expect(labels.join()).not.toMatch(/Newark|hr|insurance|diploma|GED/);
    expect(checks).toEqual([
      "Ability to lift 50 lbs",
      "High school diploma or GED",
    ]);
  });

  it("tells a name from the ordinary word", () => {
    expect(
      asked("Excel in a fast team. Go above and beyond. The rest is easy."),
    ).toEqual([]);
    expect(asked("You know Go, Excel and R.")).toEqual(["Go", "Excel", "R"]);
    expect(asked("Our Series C is closed. We do R&D.")).not.toContain("C");
    expect(asked("Write C and C++.")).toEqual(["C", "C++"]);
  });

  it("looks for the person's own skills in the ad", () => {
    const ad = "You will repair harpsichords for the museum.";
    expect(asked(ad)).toEqual([]);
    expect(asked(ad, { ownSkills: ["Harpsichord (repair, tuning)"] })).toEqual(
      expect.arrayContaining(["harpsichords", "repair"]),
    );
  });

  it("reads the parts it left out when asked to", () => {
    const ad = "About us\nWe run on Kubernetes.\nBenefits: Dental";
    expect(readAd(ad)).toMatchObject({
      terms: [],
      skipped: ["About us", "Benefits"],
    });
    expect(asked(ad, { readAll: true })).toEqual(["Kubernetes"]);
  });

  it("reads a name with a sign in it as one", () => {
    expect(asked("Experience with B&Q Foods, wine&spirits/beer")).toEqual([
      "B&Q Foods",
      "wine&spirits",
      "beer",
    ]);
  });

  it("answers nothing for an empty paste, and quickly for a huge one", () => {
    expect(readAd(" \n ").terms).toEqual([]);
    const start = performance.now();
    readAd("experience with and , or / & skills requirements ".repeat(2000));
    readAd("a".repeat(100_000));
    expect(performance.now() - start).toBeLessThan(5000);
  });
});

describe("resumeLines", () => {
  it("shows a description's lines without their marks", () => {
    expect(plainLine("- Ran **Kafka** for [Acme](https://a.b/x_y)")).toBe(
      "Ran Kafka for Acme",
    );
    expect(plainLine("1. Kept snake_case_names and C*")).toBe(
      "Kept snake_case_names and C*",
    );
  });

  it("leaves out employers, contact details and the company aimed at", () => {
    const said = JSON.stringify(
      resumeLines({
        date: 1,
        job: "Engineer",
        company: "Acme",
        name: "Jane Doe",
        email: "jane@example.com",
        phone: "555-1234",
        address: "123 Main St",
        website: "janedoe.dev",
        experience: [{ company: "Oracle", title: "Clerk" }],
        education: [{ school: "State", achievement: "BSc" }],
      }),
    );
    expect(said).toContain("Clerk");
    expect(said).toContain("BSc");
    expect(said).not.toMatch(/Acme|Jane|jane|555|Main St|Oracle|State/);
  });
});

describe("matchAd", () => {
  const ad = `Requirements:
- Kubernetes
- Oracle
- Inventory control
- Postgres
- Welding`;

  it("sorts what the ad names by where it is said", () => {
    const { has, elsewhere, nowhere } = matchAd(
      ad,
      resume("here", ["K8s"], "- Controlled the inventory of two shops"),
      [
        resume("newer", ["PostgreSQL"], "- Moved a shop to PostgreSQL"),
        resume("older", ["PostgreSQL"]),
      ],
    );
    expect(has).toMatchObject([
      { label: "Kubernetes", as: "K8s", where: "Skills" },
      {
        label: "Inventory control",
        as: "Controlled the inventory",
        where: "Builder",
      },
    ]);
    /* The older copy's same line is shown once. */
    expect(elsewhere).toMatchObject([
      {
        label: "Postgres",
        lines: [
          { text: "PostgreSQL", slug: "newer", where: "Skills" },
          { text: "Moved a shop to PostgreSQL", slug: "newer" },
        ],
      },
    ]);
    /* Having worked at Oracle isn't knowing it. */
    expect(nowhere.map(({ label }) => label)).toEqual(["Oracle", "Welding"]);
  });

  it("only ever offers lines the person wrote", () => {
    const others = [resume("newer", ["PostgreSQL", "Welder"])];
    const wrote = others.flatMap(({ lines }) => lines.map(({ text }) => text));
    const { elsewhere } = matchAd(ad, resume("here", []), others);
    expect(elsewhere).toHaveLength(2);
    for (const { lines } of elsewhere) {
      for (const { text } of lines) expect(wrote).toContain(text);
    }
  });
});

describe("the Match a job ad page", () => {
  const show = () =>
    render(
      <JobMatch
        company="Acme"
        resume={resume("here", ["JavaScript"])}
        others={[resume("other", [], "- Welded gates")]}
      />,
    );
  const paste = (value: string) =>
    fireEvent.change(screen.getByLabelText("The job ad"), {
      target: { value },
    });

  beforeEach(() => {
    sessionStorage.clear();
    vi.stubGlobal("fetch", vi.fn());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("says what is missing, and sends nothing", async () => {
    show();
    expect(screen.queryByText(/This resume says/)).toBeNull();
    paste("Requirements:\n- JS\n- Welding\n- Kafka\n- 3 years at a forge");
    expect(
      await screen.findByText(
        "This resume says 1 of the 3 things the ad names.",
      ),
    ).toBeTruthy();

    const elsewhere = screen.getByRole("region", {
      name: "Missing here, but on another of your resumes",
    });
    expect(within(elsewhere).getByText("Welding")).toBeTruthy();
    expect(within(elsewhere).getByText("Welded gates")).toBeTruthy();
    expect(
      within(elsewhere).getByRole("link", { name: "Engineer for other" }),
    ).toHaveProperty("href", expect.stringMatching(/\/resume\/other$/));
    const nowhere = screen.getByRole("region", {
      name: "Not on any of your resumes",
    });
    expect(within(nowhere).getByText("Kafka")).toBeTruthy();
    const here = screen.getByRole("region", { name: "On this resume" });
    expect(here.textContent).toContain("JS as “JavaScript” under Skills");
    expect(
      screen.getByRole("region", { name: "Check these yourself" }).textContent,
    ).toContain("3 years at a forge");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("copies a line, and says so when it can't", async () => {
    const writeText = vi.fn().mockResolvedValueOnce(undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    show();
    paste("Requirements:\n- Welding");
    const copy = await screen.findByRole("button", {
      name: "Copy “Welded gates”",
    });
    fireEvent.click(copy);
    expect(await screen.findByText("Copied")).toBeTruthy();
    expect(writeText).toHaveBeenCalledWith("Welded gates");
    writeText.mockRejectedValueOnce(new Error("no"));
    fireEvent.click(copy);
    expect(await screen.findByText(/Couldn’t copy it/)).toBeTruthy();
  });

  it("keeps the ad for this tab until it is cleared", async () => {
    const first = show();
    paste("Requirements:\n- Kafka");
    first.unmount();

    show();
    expect(await screen.findByText("Kafka")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.getByLabelText("The job ad")).toHaveProperty("value", "");
    expect(screen.queryByText("Kafka")).toBeNull();
    expect(sessionStorage).toHaveLength(0);
  });
});
