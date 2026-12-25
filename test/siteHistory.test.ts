// @vitest-environment node
//
// The portfolio's and the resume builder's history: what each save changed,
// putting back what one replaced or deleted, and never over a newer change.
// The sites' own actions and kinds, over a scratch folder; never real content.

import {
  mkdtemp,
  outputFile,
  outputJson,
  pathExists,
  readFile,
  readJson,
  rm,
} from "fs-extra";
import { simpleGit } from "simple-git";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import { readHistoryPage } from "@discontent/cms/git/historyActions";
import {
  hasEarlierVersions,
  readSiteHistory,
  readSiteVersion,
  valueLines,
  type HistoryItemRow,
  type HistoryKind,
} from "@discontent/cms/git/siteHistory";
import { runGit } from "@discontent/cms/git/run";
import { auth } from "./stub_auth.js";
import * as buttons from "../websites/portfolio/editor/controller/actions/history";
import {
  deleteMenu,
  updateMenu,
} from "../websites/portfolio/editor/controller/actions/menus";
import {
  createPage,
  deletePage,
  updatePage,
} from "../websites/portfolio/editor/controller/actions/pages";
import {
  createProject,
  updateProject,
} from "../websites/portfolio/editor/controller/actions/projects";
import { portfolioHistoryKinds as kinds } from "../websites/portfolio/editor/controller/history";
import { updateSettings } from "../websites/portfolio/editor/src/app/(editor)/(settings)/settings/actions";
import { readSettingsFresh } from "../websites/portfolio/editor/src/settings";
import createResume from "../websites/resume-builder/src/controller/actions/create";
import deleteResume from "../websites/resume-builder/src/controller/actions/delete";
import * as resumeButtons from "../websites/resume-builder/src/controller/actions/history";
import updateResume from "../websites/resume-builder/src/controller/actions/update";
import { resumeHistoryKinds } from "../websites/resume-builder/src/controller/history";

const ME = "me@test.local";
const DAY = Date.UTC(2026, 0, 2);
const date = "2026-01-02T00:00";
let root: string;
let content: string;

const file = (...parts: string[]) => join(content, ...parts);
const git = () => simpleGit({ baseDir: content });
const messages = async () =>
  (await git().log()).all.map(({ message }) => message);

function form(fields: Record<string, string | File>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

const list = async (
  of: readonly HistoryKind[] = kinds,
  item?: { kind: string; slug: string },
) => (await readSiteHistory(content, of, { item })).rows;
/** The newest row about one thing. */
async function row(name: string, of = kinds): Promise<HistoryItemRow> {
  const found = (await list(of)).find(
    (one) => "kind" in one && one.name === name,
  );
  if (!found || !("kind" in found)) throw new Error(`no row for ${name}`);
  return found;
}
/** Open a row's version and press the button, as the page does. */
async function putBack(
  { commit, kind, slug }: HistoryItemRow,
  {
    of = kinds,
    press = buttons.putBackVersion,
    parts,
  }: {
    of?: readonly HistoryKind[];
    press?: typeof buttons.putBackVersion;
    parts?: string[];
  } = {},
) {
  const version = await readSiteVersion(content, of, { commit, kind, slug });
  return press({
    commit,
    kind,
    slug,
    parts: parts ?? version.parts.map(({ key }) => key),
    ...(version.base ? { base: version.base } : {}),
  });
}

const page = (slug: string) => readJson(file("pages/data", slug, "page.json"));
const savePage = (fields: Record<string, string>, slug = "about") =>
  updatePage(
    DAY,
    slug,
    null,
    form({ name: "About", content: "Old words", date, ...fields }),
  );

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "site-history-"));
  content = join(root, "content");
  vi.stubEnv("CONTENT_DIRECTORY", content);
  vi.stubEnv("SETTINGS_DIRECTORY", join(root, "settings"));
  vi.stubEnv("GIT_CONFIG_GLOBAL", "/dev/null");
  vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");
  auth.mockResolvedValue({ user: { email: ME } });
});

afterEach(async () => {
  await closeCachedEnvironments();
  vi.unstubAllEnvs();
  auth.mockReset();
  await rm(root, { recursive: true, force: true });
});

describe("keeping history", () => {
  it("starts it with everything there is, and never who may sign in", async () => {
    await createPage(null, form({ name: "About", content: "Old words", date }));
    await outputFile(file("users", ME), "a hash");
    await updateSettings(null, form({ title: "My works" }));
    expect(await messages().catch(() => [])).toEqual([]);

    expect(await buttons.startHistory()).toEqual({ ok: true });
    expect(await messages()).toEqual([
      "Update site details",
      "Start keeping history",
    ]);
    const kept = await git().raw(["ls-files"]);
    expect(kept.split("\n").filter(Boolean).sort()).toEqual([
      ".gitignore",
      "pages/data/about/page.json",
      "site/details.json",
    ]);
    /* A computer where git has no name for anyone still saves. */
    await savePage({ content: "New words" });
    expect(await messages()).toHaveLength(3);
    /* Pressed twice, it is still one history. */
    expect(await buttons.startHistory()).toEqual({ ok: true });
    expect(await messages()).toHaveLength(3);
  });

  it("refuses inside a repository that keeps the folder already", async () => {
    await outputJson(file("pages/data/about/page.json"), { name: "About" });
    const outer = simpleGit({ baseDir: root });
    await outer.init();
    await outer.add(".");
    expect(await buttons.startHistory()).toMatchObject({
      error: expect.stringContaining("larger git repository"),
    });
    expect(await pathExists(file(".git"))).toBe(false);
  });

  it("never adds the sign-in files, in a folder with a history of its own", async () => {
    await createPage(null, form({ name: "About", content: "Old words" }));
    await outputFile(file("users", ME), "a hash");
    await git().init();
    await git().addConfig("user.name", "Me");
    await git().addConfig("user.email", ME);
    expect(await buttons.setBackup(join(root, "copy"))).toMatchObject({
      error: expect.any(String),
    });
    expect(await buttons.keepOutsideChanges()).toEqual({ ok: true });
    expect(await buttons.setBackup(join(root, "copy"))).toEqual({ ok: true });
    expect(await buttons.backUpNow()).toEqual({ ok: true });
    const copied = await simpleGit({ baseDir: join(root, "copy") }).raw([
      "ls-tree",
      "-r",
      "--name-only",
      "HEAD",
    ]);
    expect(copied.trim().split("\n")).toEqual([
      ".gitignore",
      "pages/data/about/page.json",
    ]);
  });

  it("asks for a sign-in on every button", async () => {
    auth.mockResolvedValue(null);
    for (const press of Object.values(buttons)) {
      expect(await press("/tmp/x")).toEqual({ error: "Sign in first." });
    }
    expect(await pathExists(file(".git"))).toBe(false);
  });

  it("says when files were changed by hand, and adds them", async () => {
    await createPage(null, form({ name: "About", content: "Old words" }));
    await buttons.startHistory();
    await outputJson(file("pages/data/about/page.json"), {
      name: "About",
      content: "By hand",
    });
    await outputJson(file("menus/header/menu.json"), { items: [] });
    const state = async () => {
      const data = await readHistoryPage(kinds, {}, ME);
      return data?.view === "list" ? data.state : undefined;
    };
    expect(await state()).toEqual({ kept: true, outside: 2 });
    expect(await buttons.keepOutsideChanges()).toEqual({ ok: true });
    expect(await state()).toEqual({ kept: true, outside: 0 });
    expect(await row("About")).toMatchObject({ act: "changed" });
  });
});

describe("the portfolio's saves", () => {
  beforeEach(async () => {
    await createPage(null, form({ name: "About", content: "Old words", date }));
    await buttons.startHistory();
  });

  it("says what each save changed, and by whom when it isn't the reader", async () => {
    await savePage({ name: "About me", content: "Old words\nand more" });
    expect(await list()).toMatchObject([
      {
        kind: "page",
        kindLabel: "Page",
        slug: "about",
        name: "About me",
        act: "changed",
        changes: [
          {
            key: "name",
            label: "Name",
            before: ["About"],
            after: ["About me"],
          },
          {
            key: "content",
            before: ["Old words"],
            after: ["Old words", "and more"],
          },
        ],
      },
      { act: "added", name: "About", changes: [] },
    ]);
    const [mine] = (await readSiteHistory(content, kinds, { me: ME })).rows;
    expect(mine).not.toHaveProperty("by");
    const [theirs] = (
      await readSiteHistory(content, kinds, { me: "you@test.local" })
    ).rows;
    expect(theirs).toHaveProperty("by", ME);
  });

  it("puts the old words back, and the newer ones stay in the list", async () => {
    await savePage({ content: "New words" });
    await savePage({ name: "Me", content: "New words" });
    const [, words] = await list();
    if (!("kind" in words)) throw new Error("not a row");
    const version = await readSiteVersion(content, kinds, words);
    expect(version).toMatchObject({
      name: "About",
      gone: false,
      parts: [
        { key: "name", before: ["Me"], after: ["About"] },
        { key: "content", before: ["New words"], after: ["Old words"] },
      ],
    });
    expect(await putBack(words, { parts: ["content"] })).toEqual({ ok: true });
    expect(await page("about")).toMatchObject({
      name: "Me",
      content: "Old words",
      date: DAY,
    });
    expect((await messages())[0]).toMatch(
      /^Put back page: about \(from before [0-9a-f]{7}\)$/,
    );
    expect(await putBack(await row("Me"))).toEqual({ ok: true });
    expect(await page("about")).toMatchObject({ content: "New words" });
  });

  it("never writes over a change made since the page was opened", async () => {
    await savePage({ content: "New words" });
    const { commit, kind, slug } = await row("About");
    const { base } = await readSiteVersion(content, kinds, {
      commit,
      kind,
      slug,
    });
    await savePage({ content: "Newest words" });
    const ask = { commit, kind, slug, parts: ["content"], base };
    expect(await buttons.putBackVersion(ask)).toEqual({ changed: true });
    await deletePage(DAY, "about");
    expect(await buttons.putBackVersion(ask)).toMatchObject({
      error: expect.stringContaining("deleted"),
    });
    expect(await pathExists(file("pages/data/about"))).toBe(false);
  });

  it("keeps an edit made by hand before it puts older words back", async () => {
    await savePage({ content: "New words" });
    const stored = await page("about");
    await outputJson(file("pages/data/about/page.json"), {
      ...stored,
      content: "HAND WRITTEN",
    });
    await outputFile(file("elsewhere.txt"), "not this page's");
    expect(await putBack(await row("About"))).toEqual({ ok: true });
    expect(await page("about")).toMatchObject({ content: "Old words" });
    expect((await messages()).slice(0, 2)).toEqual([
      expect.stringMatching(/^Put back page: about/),
      "Changes made outside the editor",
    ]);
    expect(await git().raw(["ls-files"])).not.toContain("elsewhere");
    expect((await row("About")).changes).toMatchObject([
      { before: ["HAND WRITTEN"], after: ["Old words"] },
    ]);
    expect(await putBack(await row("About"))).toEqual({ ok: true });
    expect(await page("about")).toMatchObject({ content: "HAND WRITTEN" });
  });

  it("keeps site details changed outside the form the same way", async () => {
    await updateSettings(null, form({ title: "First" }));
    await updateSettings(null, form({ title: "Second" }));
    await outputJson(join(root, "settings", "settings.json"), {
      title: "HAND WRITTEN",
    });
    expect(await putBack(await row("Site details"))).toEqual({ ok: true });
    expect(await readSettingsFresh()).toMatchObject({ title: "First" });
    expect((await row("Site details")).changes).toMatchObject([
      { before: ["HAND WRITTEN"], after: ["First"] },
    ]);

    /* A plain save over such a change keeps it too. */
    await outputJson(join(root, "settings", "settings.json"), {
      title: "By a tool",
    });
    await updateSettings(null, form({ title: "Last" }));
    expect((await row("Site details")).changes).toMatchObject([
      { before: ["By a tool"], after: ["Last"] },
    ]);
  });

  it("brings a deleted page back, and refuses when one is there by now", async () => {
    await deletePage(DAY, "about");
    const gone = await row("About");
    expect(gone).toMatchObject({ act: "deleted", slug: "about" });
    const { commit, kind, slug } = gone;
    expect(await putBack(gone)).toEqual({ ok: true });
    expect(await page("about")).toEqual({
      name: "About",
      content: "Old words",
      date: DAY,
    });
    expect(
      await buttons.putBackVersion({ commit, kind, slug, parts: [] }),
    ).toEqual({ changed: true });
  });

  it("follows a page to its new address", async () => {
    await savePage({ content: "New words" });
    await savePage({ content: "New words", slug: "me" });
    const [moved, words] = await list(kinds, { kind: "page", slug: "me" });
    expect(moved).toMatchObject({
      act: "renamed",
      changes: [{ key: "address", before: ["about"], after: ["me"] }],
    });
    if (!("kind" in words)) throw new Error("not a row");
    expect(await putBack(words)).toEqual({ ok: true });
    expect(await page("me")).toMatchObject({ content: "Old words" });
    expect(await pathExists(file("pages/data/about"))).toBe(false);
    expect(
      await hasEarlierVersions(content, kinds, { kind: "page", slug: "me" }),
    ).toBe(true);
    expect(
      await hasEarlierVersions(content, kinds, { kind: "page", slug: "about" }),
    ).toBe(false);
  });

  it("records a menu's changes, the items under an item too, and its delete", async () => {
    const items = {
      "items[0].name": "Talks",
      "items[0].href": "/talks",
      "items[0].children[0].name": "2026",
      "items[0].children[0].href": "/talks/2026",
    };
    await updateMenu("header", { message: "" }, form(items));
    await updateMenu(
      "header",
      { message: "" },
      form({ "items[0].name": "Talks", "items[0].href": "/speaking" }),
    );
    expect((await messages()).slice(0, 2)).toEqual([
      "Update menu: header",
      "Update menu: header",
    ]);
    expect(await row("Header menu")).toMatchObject({
      changes: [
        {
          key: "items",
          before: ["Talks · /talks", "  2026 · /talks/2026"],
          after: ["Talks · /speaking"],
        },
      ],
    });
    expect(await putBack(await row("Header menu"))).toEqual({ ok: true });
    const stored = await readJson(file("menus/header/menu.json"));
    expect(stored.items[0].children).toEqual([
      { name: "2026", href: "/talks/2026" },
    ]);

    await deleteMenu("header");
    expect((await messages())[0]).toBe("Delete menu: header");
    expect(await putBack(await row("Header menu"))).toEqual({ ok: true });
    expect(await readJson(file("menus/header/menu.json"))).toEqual(stored);
  });

  it("records site details, and puts them back where the site reads them", async () => {
    await updateSettings(null, form({ title: "My works", statement: "Hello" }));
    await updateSettings(null, form({ title: "Works" }));
    expect(await row("Site details")).toMatchObject({
      changes: [{ key: "title", before: ["My works"], after: ["Works"] }],
    });
    expect(await putBack(await row("Site details"))).toEqual({ ok: true });
    expect(await readSettingsFresh()).toEqual({
      title: "My works",
      statement: "Hello",
    });
    expect((await list())[0]).toMatchObject({
      kind: "site",
      changes: [{ after: ["My works"] }],
    });
  });

  it("puts a project's picture back, one with the same name included", async () => {
    const fields = { name: "Kiln", content: "", date };
    const picture = (bytes: string) =>
      new File([bytes], "kiln.png", { type: "image/png" });
    const bytes = () =>
      readFile(file("uploads/project/kiln/uploads/kiln.png"), "utf8");
    await createProject(null, form({ ...fields, image: picture("first") }));
    await updateProject(
      DAY,
      "kiln",
      null,
      form({ ...fields, image: picture("second") }),
    );
    expect(await bytes()).toBe("second");
    expect(await row("Kiln")).toMatchObject({
      act: "changed",
      changes: [{ key: "image" }],
    });
    expect(await putBack(await row("Kiln"))).toEqual({ ok: true });
    expect(await bytes()).toBe("first");

    await updateProject(
      DAY,
      "kiln",
      null,
      form({ ...fields, clearImage: "true" }),
    );
    expect(
      await pathExists(file("uploads/project/kiln/uploads/kiln.png")),
    ).toBe(false);
    expect(await putBack(await row("Kiln"))).toEqual({ ok: true });
    expect(await bytes()).toBe("first");
    expect(
      await readJson(file("projects/data/kiln/project.json")),
    ).toMatchObject({ image: "kiln.png" });
  });

  it("answers no version the list doesn't show", async () => {
    await savePage({ content: "New words" });
    const { commit } = await row("About");
    for (const search of [
      { version: "HEAD", item: "page/about" },
      { version: commit, item: "page/other" },
      { version: commit, item: "secret/about" },
      { version: commit },
    ]) {
      expect(await readHistoryPage(kinds, search, ME)).toBeUndefined();
    }
    expect(
      await buttons.putBackVersion({
        commit,
        kind: "page",
        slug: "../../x",
        parts: ["name"],
      }),
    ).toMatchObject({ error: expect.any(String) });
    expect(await buttons.putBackVersion({ commit })).toMatchObject({
      error: expect.any(String),
    });
  });
});

describe("the resume builder's saves", () => {
  const fields = {
    company: "Acme",
    job: "Engineer",
    date,
    "experience[0].title": "Baker",
    "experience[0].company": "Bread Co",
    "experience[0].startDate": "2020",
    "experience[0].endDate": "2023",
    "experience[0].description": "Baked.\nCleaned.",
  };
  const state = { message: "", errors: {} };
  const options = {
    of: resumeHistoryKinds,
    press: resumeButtons.putBackVersion,
  };

  it("shows a job's lines, and brings a deleted resume back whole", async () => {
    await createResume(state, form(fields));
    expect(await resumeButtons.startHistory()).toEqual({ ok: true });
    const stored = await readJson(
      file("resumes/data/acme-engineer/resume.json"),
    );
    await updateResume(
      DAY,
      "acme-engineer",
      state,
      form({
        ...fields,
        slug: "acme-engineer",
        "experience[0].description": "Baked.",
      }),
    );
    expect(await row("Acme, Engineer", resumeHistoryKinds)).toMatchObject({
      kindLabel: "Resume",
      changes: [
        {
          key: "experience",
          before: ["Bread Co · Baker · 2020 · 2023", "  Baked.", "  Cleaned."],
        },
      ],
    });
    expect(
      await putBack(await row("Acme, Engineer", resumeHistoryKinds), options),
    ).toEqual({ ok: true });
    await deleteResume(DAY, "acme-engineer");
    expect(
      await putBack(await row("Acme, Engineer", resumeHistoryKinds), options),
    ).toEqual({ ok: true });
    expect(
      await readJson(file("resumes/data/acme-engineer/resume.json")),
    ).toEqual(stored);
  });

  it("says how many came in one save, and pages the rest", async () => {
    for (let i = 0; i < 5; i += 1) {
      await outputJson(file(`resumes/data/r${i}/resume.json`), {
        company: `C${i}`,
        job: "J",
        date: i,
      });
    }
    await resumeButtons.startHistory();
    expect(await list(resumeHistoryKinds)).toMatchObject([{ added: 5 }]);
    const commits = Array.from({ length: 31 }, (_, i) => {
      const text = JSON.stringify({ company: `C0 ${i}`, job: "J", date: 0 });
      return `commit refs/heads/main\ncommitter a <a@b> ${i + 2e9} +0000\ndata 1\nx\n${i === 0 ? "from refs/heads/main^0\n" : ""}M 644 inline resumes/data/r0/resume.json\ndata ${text.length}\n${text}\n`;
    });
    await runGit(content, ["fast-import", "--quiet"], {
      input: commits.join(""),
    });
    const first = await readSiteHistory(content, resumeHistoryKinds);
    expect(first.rows).toHaveLength(30);
    expect(first.more).toBe(true);
    const all = await readSiteHistory(content, resumeHistoryKinds, {
      all: true,
    });
    expect(all.rows).toHaveLength(32);
    expect(all.more).toBe(false);
  });
});

it("reads a stored value as lines", () => {
  expect(valueLines(["a", "b"])).toEqual(["a", "b"]);
  expect(valueLines({ label: "Code", url: "https://x.test" })).toEqual([
    "Code · https://x.test",
  ]);
  expect(valueLines(true)).toEqual(["Yes"]);
  expect(valueLines("")).toEqual([]);
  expect(valueLines([{ name: "" }])).toEqual([]);
});
