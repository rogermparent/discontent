// @vitest-environment node
//
// The articles site: where the private folder may be, the cases and their
// overview, a list read from a file, and who sees the editor.
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bySubject } from "../websites/articles/common/controller/bySubject";
import {
  addCases,
  CaseChangedError,
  caseSchema,
  caseVersion,
  changeCase,
  moveCasesTo,
  readCase,
  readCases,
  removeCase,
  type CaseFields,
} from "../websites/articles/editor/controller/cases";
import { articleProblems } from "../websites/articles/editor/controller/checkArticle";
import {
  overviewHref,
  overviewOf,
  readAsked,
} from "../websites/articles/editor/controller/overview";
import { privateFolder } from "../websites/articles/editor/controller/privateFolder";
import { readRows } from "../websites/articles/editor/controller/readRows";
import {
  STARTING_CHOICES,
  withChoice,
} from "../websites/articles/editor/controller/settings";

const SITE = resolve(__dirname, "../websites/articles");
let folder: string;
const git = (...args: string[]) =>
  execFileSync("git", args, { cwd: folder, stdio: "pipe" }).toString();

function use(content: string, settings: string) {
  vi.stubEnv("CONTENT_DIRECTORY", join(folder, content));
  vi.stubEnv("SETTINGS_DIRECTORY", join(folder, settings));
}

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "articles-"));
  use("content", "private");
  for (const who of ["AUTHOR", "COMMITTER"]) {
    vi.stubEnv(`GIT_${who}_NAME`, "Ada");
    vi.stubEnv(`GIT_${who}_EMAIL`, "ada@example.com");
  }
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(folder, { recursive: true, force: true });
});

const aCase = (fields: Partial<CaseFields>) => caseSchema.parse(fields);

describe("the private folder", () => {
  it("is refused inside the articles' folder, through a link too", () => {
    expect(privateFolder()).toBe(join(folder, "private"));
    use("content", "content/private");
    expect(privateFolder).toThrow(/inside the articles' folder/);
    mkdirSync(join(folder, "content"));
    symlinkSync(join(folder, "content"), join(folder, "elsewhere"));
    use("content", "elsewhere/private");
    expect(privateFolder).toThrow(/inside the articles' folder/);
  });

  it("is refused in the public site's folder", () => {
    vi.stubEnv("EXPORT_DIRECTORY", join(folder, "export"));
    use("content", "export/public/private");
    expect(privateFolder).toThrow(/inside the public site's folder/);
  });

  it("is refused in a repository that would take it in, and not in one that ignores it", () => {
    git("init");
    use("content", "private-2");
    expect(privateFolder).toThrow(/could be published with it/);
    writeFileSync(join(folder, ".gitignore"), "/private-2\n");
    expect(privateFolder()).toBe(join(folder, "private-2"));
  });

  it("stops a case from being read or saved while it is misplaced", async () => {
    use("content", "content/private");
    await expect(addCases([aCase({ title: "One" })])).rejects.toThrow(/inside/);
    await expect(readCases()).rejects.toThrow(/inside/);
  });

  it("is ignored by this repository where the editor keeps it by default", () => {
    const ignored = execFileSync(
      "git",
      ["check-ignore", "settings/cases/a.json", "content/pages/a.json"],
      { cwd: join(SITE, "editor") },
    );
    expect(ignored.toString().trim().split("\n")).toHaveLength(2);
  });
});

describe("the cases", () => {
  it("are saved, changed over what was opened alone, and deleted", async () => {
    const [id, second] = await addCases([
      aCase({ title: "The pier" }),
      aCase({
        title: "The pier",
        sources: [{ title: "", url: "", archive: "" }],
      }),
    ]);
    expect([id, second]).toEqual(["the-pier", "the-pier-2"]);
    expect((await readCase(second))!.sources).toEqual([]);
    const opened = caseVersion((await readCase(id))!);
    await changeCase(id, aCase({ title: "The pier", notes: "Yes" }), opened);
    expect((await readCase(id))!.notes).toBe("Yes");
    await expect(
      changeCase(id, aCase({ title: "The pier", notes: "No" }), opened),
    ).rejects.toThrow(CaseChangedError);
    expect((await readCase(id))!.notes).toBe("Yes");
    await removeCase(id);
    expect(await readCase(id)).toBeNull();
    expect((await readCases()).cases).toHaveLength(1);
  });

  it("names a file it can't read", async () => {
    await addCases([aCase({ title: "One" })]);
    writeFileSync(join(folder, "private/cases/broken.json"), "{");
    const { cases, unreadable } = await readCases();
    expect(cases).toHaveLength(1);
    expect(unreadable).toEqual(["broken.json"]);
  });

  it("follow an article to its new address", async () => {
    await addCases([
      aCase({ title: "One", article: "old" }),
      aCase({ title: "Two", article: "other" }),
    ]);
    await moveCasesTo("old", "new");
    expect((await readCase("one"))!.article).toBe("new");
    expect((await readCase("two"))!.article).toBe("other");
  });

  it("are commits when the private folder is a repository, and only cases are", async () => {
    mkdirSync(join(folder, "private/users"), { recursive: true });
    writeFileSync(join(folder, "private/users/ada@example.com"), "{}");
    git("init", "private");
    await addCases([aCase({ title: "One" }), aCase({ title: "Two" })]);
    await removeCase("one");
    const inside = (...args: string[]) => git("-C", "private", ...args).trim();
    expect(inside("log", "--format=%s").split("\n")).toEqual([
      "Delete case: one",
      "Add 2 cases",
    ]);
    expect(inside("ls-files")).toBe("cases/two.json");
  });

  it("take no address outside their folder, and no link but a web one", async () => {
    await expect(readCase("../settings")).rejects.toThrow(/outside/);
    const sources = [{ title: "", url: "javascript:alert(1)", archive: "" }];
    expect(caseSchema.safeParse({ title: "One", sources }).success).toBe(false);
  });
});

describe("a list from a file", () => {
  const read = (text: string, existing: string[] = []) =>
    readRows(text, { ...STARTING_CHOICES, existing });

  it("reads a spreadsheet's rows, its quotes, and its own words for things", () => {
    const { cases, newChoices, unknownColumns, problems } = read(
      [
        "\uFEFFTitle,Subject,Evidence,Status,Sources,Owner",
        '"The pier, again",Boats,"own words; Decided",NEEDS CORROBORATION,"Survey | https://example.org/a | https://archive.example.org/a',
        'A ""plain"" line",Ada',
        "The oven,Food,Hearsay,,https://example.org/b,Leo",
      ].join("\r\n"),
    );
    expect(problems).toEqual([]);
    expect(cases[0]).toMatchObject({
      title: "The pier, again",
      evidence: ["own-words", "decided"],
      status: "needs-corroboration",
      sources: [
        {
          title: "Survey",
          url: "https://example.org/a",
          archive: "https://archive.example.org/a",
        },
        { title: 'A "plain" line', url: "", archive: "" },
      ],
    });
    expect(cases[1]).toMatchObject({ evidence: ["hearsay"], status: "" });
    expect(newChoices).toEqual(["Hearsay"]);
    expect(unknownColumns).toEqual(["owner"]);
  });

  it("reads JSON the same", () => {
    const { cases } = read(
      JSON.stringify([
        {
          title: "The pier",
          evidence: ["reported"],
          sources: [{ title: "Survey", url: "https://example.org/a" }],
        },
      ]),
    );
    expect(cases[0]).toMatchObject({
      evidence: ["reported"],
      sources: [{ title: "Survey", url: "https://example.org/a", archive: "" }],
    });
  });

  it("leaves out what is there already, and says which rows it can't read", () => {
    const { cases, already, problems } = read(
      "title,notes\nThe pier,a\n\nthe pier,b\n,c\nThe oven,d",
      ["The Pier"],
    );
    expect(cases.map(({ title }) => title)).toEqual(["The oven"]);
    expect(already).toEqual(["The pier", "the pier"]);
    expect(problems).toEqual([
      { row: 5, title: "", problem: "Give the case a title." },
    ]);
    expect(() => read("name\nThe pier")).toThrow(/column called "title"/);
    expect(() => read('title\n"The pier')).toThrow(/never closed/);
  });
});

describe("the overview", () => {
  const cases = [
    {
      title: "A",
      subject: "Boats",
      evidence: ["own-words"],
      status: "reserve",
    },
    { title: "B", subject: "boats", evidence: ["own-words", "decided"] },
    { title: "C", subject: "Food", evidence: ["reported"], status: "article" },
  ].map((fields, at) => ({
    ...aCase(fields),
    id: fields.title,
    changed: at,
  }));
  const ask = (params: Record<string, string>) =>
    overviewOf(cases, readAsked(params), STARTING_CHOICES);
  const titles = (params: Record<string, string>) =>
    ask(params)
      .shown.map(({ title }) => title)
      .join("");

  it("counts by subject, kind and status, whatever the case of a subject", () => {
    const { counts } = ask({});
    const told = (facet: keyof typeof counts) =>
      counts[facet].map(({ label, count }) => `${label} ${count}`);
    expect(told("subject")).toEqual(["boats 2", "Food 1"]);
    expect(told("evidence")).toEqual([
      "Own words 2",
      "Reported 1",
      "Decided 1",
    ]);
    expect(told("status")).toEqual([
      "Article 1",
      "Reserve 1",
      "Needs corroboration 0",
      "Not given 1",
    ]);
    expect(counts.evidence[0].alone).toBe(1);
  });

  it("shows what is asked for, and counts the rest among it", () => {
    expect(titles({ subject: "boats" })).toBe("BA");
    expect(titles({ evidence: "own-words", only: "1" })).toBe("A");
    expect(titles({ status: "-" })).toBe("B");
    expect(titles({ q: "FOOD c" })).toBe("C");
    expect(titles({ sort: "title" })).toBe("ABC");
    expect(titles({ sort: "status" })).toBe("BCA");
    const { counts } = ask({ subject: "boats" });
    expect(counts.status.find(({ value }) => value === "article")!.count).toBe(
      0,
    );
    expect(counts.subject).toHaveLength(2);
  });

  it("counts a kind the settings no longer have by its id", () => {
    const { counts } = overviewOf(cases, readAsked({}), {
      evidence: [],
      statuses: [],
    });
    expect(counts.evidence.map(({ label }) => label)).toContain("own-words");
  });

  it("keeps what is asked in the address", () => {
    const asked = readAsked({ q: "a b", subject: "boats" });
    expect(overviewHref(asked, { subject: "" })).toBe("/cases?q=a+b");
    expect(overviewHref(readAsked({}))).toBe("/cases");
  });
});

it("gives a new choice an id of its own", () => {
  const made = withChoice(withChoice([], "Heard"), "heard!");
  expect(made.map(({ id }) => id)).toEqual(["heard", "heard-2"]);
  expect(withChoice(made, " HEARD ")).toHaveLength(2);
});

it("puts articles under their subjects, and pages about the site apart", () => {
  const entry = (name: string, subject?: string) => ({
    slug: name,
    name,
    subject,
    date: 0,
  });
  const { sections, about } = bySubject([
    entry("1", "Boats"),
    entry("2", "Food"),
    entry("3", " boats "),
    entry("Corrections"),
    entry("About"),
  ]);
  expect(
    sections.map(({ subject, articles }) => [
      subject,
      articles.map(({ name }) => name).join(""),
    ]),
  ).toEqual([
    ["Boats", "13"],
    ["Food", "2"],
  ]);
  expect(about.map(({ name }) => name)).toEqual(["About", "Corrections"]);
});

it("finds headings out of order and pictures with no description", () => {
  expect(
    articleProblems(
      "Text\n\n## One\n\n### Two\n\n## Three\n\n![A pier](/a.png)\n\n```\n# not one\n```",
    ),
  ).toEqual([]);
  const problems = articleProblems("# Top\n\n### Deep\n\n![](/a.png)");
  expect(problems).toHaveLength(3);
  expect(problems[0]).toMatch(/Start it with ##/);
  expect(problems[1]).toMatch(/skips a level: use ## there/);
  expect(problems[2]).toMatch(/no description/);
});

describe("who and what sees the cases", () => {
  const sources = (directory: string) =>
    execFileSync("git", ["ls-files", "-co", "--exclude-standard", directory], {
      cwd: SITE,
    })
      .toString()
      .trim()
      .split("\n")
      .filter((path) => /\.(tsx?|mjs|css|json)$/.test(path))
      .map((path) => join(SITE, path));

  it("no code of the public site knows of the editor", () => {
    const read = [...sources("export"), ...sources("common")];
    expect(read.length).toBeGreaterThan(8);
    for (const path of read) {
      expect(readFileSync(path, "utf8"), path).not.toMatch(
        /articles-website-editor|\/editor\/|SETTINGS_DIRECTORY|cms\/settings/,
      );
    }
  });

  it("every page of the editor asks who is there before anything else", () => {
    const pages = sources("editor/src/app").filter(
      (path) => path.endsWith("page.tsx") && !path.endsWith("login/page.tsx"),
    );
    expect(pages.length).toBeGreaterThan(8);
    for (const path of pages) {
      const body = readFileSync(path, "utf8").split("export default")[1];
      const [before] = body.split("await signedIn(");
      expect(before.length, path).toBeLessThan(body.length);
      /* Only what the address says is read first. */
      expect(
        before.replace(/await (params|searchParams)/g, ""),
        path,
      ).not.toMatch(/await |read[A-Z]\w*\((?!await searchParams)(?!\))/);
    }
  });
});

describe("the colours", () => {
  const css = readFileSync(join(SITE, "common/site.css"), "utf8");
  const [light, dark] = [...css.matchAll(/:root \{([^}]*)\}/g)].map(
    ([, body]) =>
      Object.fromEntries(
        [...body.matchAll(/--([\w-]+): (#\w{6});/g)].map(([, name, hex]) => [
          name,
          hex,
        ]),
      ),
  );
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5]
      .map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)
      .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: string, b: string) => {
    const [dim, bright] = [luminance(a), luminance(b)].sort((x, y) => x - y);
    return (bright + 0.05) / (dim + 0.05);
  };

  it.each([
    ["light", light],
    ["dark", dark],
  ])("can be read, %s", (_name, colors) => {
    for (const ground of [
      "background",
      "card",
      "secondary",
      "muted",
      "accent",
    ]) {
      for (const words of ["foreground", "muted-foreground", "destructive"]) {
        if (words === "destructive" && ground === "accent") continue;
        expect(
          contrast(colors[words], colors[ground]),
          `${words} on ${ground}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(
      contrast(colors["primary-foreground"], colors.primary),
    ).toBeGreaterThanOrEqual(4.5);
    for (const edge of ["input", "ring"]) {
      for (const ground of ["background", "card"]) {
        expect(
          contrast(colors[edge], colors[ground]),
          `${edge} on ${ground}`,
        ).toBeGreaterThanOrEqual(3);
      }
    }
  });
});
